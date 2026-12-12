"""Install a verified iOS 27 Cryptex DDI over the Runner's existing RSD."""
import asyncio
import hashlib
import plistlib
import stat
from contextlib import asynccontextmanager, suppress
from inspect import iscoroutinefunction
from pathlib import Path
from typing import NamedTuple
from xml.parsers.expat import ExpatError

from packaging.version import Version

import ddi_ticket
import image_service
from usb_services import DeveloperServiceUnavailable, DeviceFeatureNotSupportedError, InvalidServiceError
from xpc_transport import RemoteXPCConnection
from xpc_values import FileTransferType, XpcInt64Type, XpcUInt64Type, encode_frame


_SERVICE = 'com.apple.security.cryptexd.remote'
_DDI = 'com.apple.MobileAsset.DDI'
_MIN_VERSION = Version('27.0')
# Same normalized 27B52 manifest as ddi_images. Verify the bytes we will
# actually use, since other processes can write the cache after fetch returns.
_MANIFEST_SHA256 = '537391eb2f37e604fc693f422c1568af97220067853e663391ba3e8258569d6e'
_COMPONENTS = {
    'image': ('Cryptex1,GenericDmg', 'Image.dmg'),
    'trustcache': ('Cryptex1,GenericTrustCache', 'Image.dmg.trustcache'),
    'info': ('Cryptex1,CryptexInfoPlist', 'Image.dmg.cryptex_info'),
    'volumehash': ('Cryptex1,GenericVolume', 'Image.dmg.root_hash'),
}
_TRANSFER_ORDER = ('image', 'trustcache', 'im4m', 'info', 'volumehash')
_MAX_METADATA = 4 << 20


class CryptexdError(image_service.ImageServiceError):
    """Cryptex state or transfer could not be verified."""


class DeveloperModeIsNotEnabledError(DeveloperServiceUnavailable):
    """Developer Mode was disabled during the mount."""


class TSSError(Exception):
    """The signing service did not return a usable ticket."""


class InstalledCryptex(NamedTuple):
    identifier: str
    version: str


def _ddi_record(identifier, version):
    if (identifier != _DDI or not isinstance(version, str) or not version
            or not version.isprintable() or version != version.strip()):
        raise CryptexdError('Invalid DDI bundle identity')
    return InstalledCryptex(identifier, version)


class _InfoFields(dict):
    def __setitem__(self, key, value):
        if key in self:
            raise CryptexdError('Duplicate Cryptex info field')
        super().__setitem__(key, value)


def _expected_ddi(data):
    # The uploaded CryptexInfoPlist names and versions the bundle. The build
    # identity's Cryptex1,Version is a separate personalization property.
    try:
        info = plistlib.loads(data, dict_type=_InfoFields)
    except (plistlib.InvalidFileException, ExpatError, TypeError, ValueError, OverflowError):
        raise CryptexdError('Invalid Cryptex info plist') from None
    if not isinstance(info, dict):
        raise CryptexdError('Invalid Cryptex info plist')
    return _ddi_record(info.get('CFBundleIdentifier'), info.get('CFBundleVersion'))


def uses_cryptex_image(rsd) -> bool:
    """The caller routes iOS 27+ USB connections to the Runner's RSD first."""
    if Version(rsd.product_version) < _MIN_VERSION:
        return False
    try:
        rsd.require_feature(_SERVICE, 'CryptexInstall')
    except (InvalidServiceError, DeviceFeatureNotSupportedError):
        return False
    return True


def _regular(path, kind):
    entry = path.lstat()
    if not kind(entry.st_mode) or getattr(entry, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise CryptexdError('Unexpected Restore file type')
    return entry.st_size


def _read(path, limit):
    size = _regular(path, stat.S_ISREG)
    if not 0 < size <= limit:
        raise CryptexdError('Invalid Restore file size')
    with path.open('rb') as source:
        data = source.read(size)
        if len(data) != size or source.read(1):
            raise CryptexdError('Restore file changed while reading')
    return data


def _load_restore(root):
    _regular(root, stat.S_ISDIR)
    raw = _read(root / 'BuildManifest.plist', _MAX_METADATA)
    if hashlib.sha256(raw).hexdigest() != _MANIFEST_SHA256:
        raise CryptexdError('Unexpected Cryptex build manifest')
    manifest = plistlib.loads(raw)
    candidates = [item for item in manifest['BuildIdentities']
                  if item['Info'].get('Variant', '').endswith('Developer Disk Image Cryptex')]
    if len(candidates) != 1:
        raise CryptexdError('Expected one DDI Cryptex identity')
    identity = candidates[0]
    files = {}
    for name, (key, filename) in _COMPONENTS.items():
        entry = identity['Manifest'][key]
        info = entry['Info']
        personalized = name != 'image'
        if info['Path'] != filename or info['Personalize'] is not personalized:
            raise CryptexdError('Unexpected Cryptex component')
        payload = _read(root / filename, (256 << 20) if name == 'image' else _MAX_METADATA)
        if hashlib.sha384(payload).digest() != entry['Digest']:
            raise CryptexdError('Cryptex component digest mismatch')
        files[name] = payload
    return identity, files, _expected_ddi(files['info'])


def _ticket_request(identity, model, ecid, production, nonce):
    # The manifest names the Cryptex chip. Only the UDID uses the device's
    # physical chip number and ECID, each encoded as an unsigned 64-bit word.
    tags = {
        **ddi_ticket.request_fields(),
        '@Cryptex1,Ticket': True,
        'Cryptex1,ChipID': int(str(identity['Cryptex1,ChipID']), 0),
        'Cryptex1,ProductClass': int(str(identity['Cryptex1,ProductClass']), 0),
        'Cryptex1,UDID': model.to_bytes(8, 'big') + ecid.to_bytes(8, 'big'),
        'Cryptex1,ProductionMode': bool(production),
        'Cryptex1,Nonce': nonce,
        'Cryptex1,UniqueTagList': b'',
    }
    for field in ('Type', 'SubType', 'UseProductClass', 'NonceDomain', 'Version', 'PreauthorizationVersion'):
        key = 'Cryptex1,' + field
        tags[key] = identity[key]
    # _load_restore verified the pin, personalization flags and all digests.
    for component in ('trustcache', 'info', 'volumehash'):
        key = _COMPONENTS[component][0]
        tags[key] = {'Digest': identity['Manifest'][key]['Digest']}
    return tags


async def _sign(tags):
    try:
        return await ddi_ticket.fetch_ticket(tags, cryptex=True)
    except ddi_ticket.TicketError:
        raise TSSError('Cryptex personalization failed') from None


def _uint(value):
    return isinstance(value, int) and not isinstance(value, bool) and 0 < value < 1 << 64


def _target(rsd):
    try:
        target = image_service.device_identity(rsd)
    except image_service.ImageServiceError as error:
        raise CryptexdError('Invalid Cryptex RSD identity') from error
    if (not getattr(rsd, 'peer_info', None) or target.ecid is None or not target.version
            or Version(target.version) < _MIN_VERSION):
        raise CryptexdError('Invalid Cryptex RSD identity')
    return target.udid, target.ecid, target.chip


def _require_sender(client):
    methods = ('send_request', 'send_file_transfer', 'receive_response')
    if (not isinstance(client, RemoteXPCConnection)
            or not all(iscoroutinefunction(getattr(client, name, None)) for name in methods)):
        raise CryptexdError('RemoteXPC file transfer unavailable')


def _check_reply(reply):
    if not isinstance(reply, dict):
        raise CryptexdError('Missing Cryptex response')
    status = reply.get('error')
    if ('cferr' in reply or not isinstance(status, int) or isinstance(status, bool) or status != 0
            or 'progress' in reply):
        raise CryptexdError('Cryptex request failed or incomplete')
    args = reply.get('argv', {})
    if not isinstance(args, dict) or 'progress' in args or 'cferr' in args:
        raise CryptexdError('Malformed Cryptex response')
    return args


@asynccontextmanager
async def _channel(connection):
    try:
        yield connection
    finally:
        with suppress(OSError):
            async with asyncio.timeout(2):
                await connection.close()


async def _check_unmounted(rsd):
    # Use the same LookupImage, CopyDevices and developer mode rules as the
    # pre-download check. A conflicting or inactive DDI is not a usable mount.
    try:
        async with asyncio.timeout(15), image_service.PersonalizedImageMounter(rsd) as mounter:
            await mounter.raise_if_cannot_mount()
    except image_service.AlreadyMountedError:
        raise
    except image_service.ImageServiceError as error:
        raise CryptexdError('Cannot confirm image mount state') from error
    except ValueError as error:
        if str(error) != 'developer-mode':
            raise
        raise DeveloperModeIsNotEnabledError() from error


class CryptexdService:
    SERVICE_NAME = _SERVICE

    def __init__(self, rsd):
        self.rsd = rsd
        self.target = _target(rsd)
        self.version = rsd.product_version

    def _check_target(self):
        if _target(self.rsd) != self.target or self.rsd.product_version != self.version:
            raise CryptexdError('RSD identity changed')

    def _connection(self):
        self._check_target()
        return self.rsd.start_remote_service(_SERVICE)

    async def check_download(self):
        """Resolve the catalog endpoint and file API without dialing the device."""
        self.rsd.require_feature(_SERVICE, 'ReadIdentifiers')
        # start_remote_service checks the immutable UsesRemoteXPC flag. Only
        # connect() would open a socket. Discard this unused client here.
        async with _channel(self._connection()) as client:
            _require_sender(client)
        self._check_target()

    async def _call(self, routine, **args):
        async with asyncio.timeout(15), _channel(self._connection()) as client:
            await client.connect()
            self._check_target()
            result = _check_reply(await client.send_receive_request({'routine': routine, 'argv': args}))
        self._check_target()
        return result

    async def _installed(self):
        records = (await self._call('copy-installed')).get('remote-cryptex-array')
        if not isinstance(records, list):
            raise CryptexdError('Missing Cryptex inventory')
        ddi = None
        for item in records:
            identifier = item.get('remote-cryptex-identifier') if isinstance(item, dict) else None
            if not isinstance(identifier, str) or not identifier:
                raise CryptexdError('Malformed Cryptex inventory')
            if identifier == _DDI:
                if ddi is not None:
                    raise CryptexdError('Ambiguous installed DDI')
                ddi = _ddi_record(identifier, item.get('remote-cryptex-version'))
        return ddi

    async def _before_write(self, expected, sender):
        # Do both reads after opening the writer. Another client may have
        # finished a mount while we were signing or negotiating RemoteXPC.
        current = await self._installed()
        await _check_unmounted(self.rsd)
        self._check_target()
        if current != expected:
            raise CryptexdError('DDI inventory changed before write')
        if sender.writer.is_closing() or sender.reader.at_eof() or sender.reader.exception() is not None:
            raise ConnectionError('Cryptex upload stream closed')

    async def _remove_stale(self, previous, sender, identity, nonce):
        args = {'remote-cryptex-identifier': _DDI, 'remote-cryptex-version': previous.version}
        async with _channel(self._connection()) as client:
            async with asyncio.timeout(15):
                await client.connect()
            if await self._nonce(identity) != nonce:
                raise CryptexdError('Cryptex nonce changed before cleanup')
            await self._before_write(previous, sender)
            async with asyncio.timeout(15):
                _check_reply(await client.send_receive_request({'routine': 'uninstall', 'argv': args}))

    async def _nonce(self, identity):
        # The manifest supplies a handle, not an index into the nonce table.
        handle = XpcUInt64Type(identity['Cryptex1,NonceDomain'])
        reply = await self._call('get-nonce', **{'nonce-domain-handle': handle})
        blob = reply.get('nonce')
        if not isinstance(blob, bytes) or len(blob) != 56 or int.from_bytes(blob[-4:], 'little') != 48:
            raise CryptexdError('Invalid Cryptex nonce')
        return blob[2:50]

    async def _ticket(self, identity):
        chip = await self._call('read-personalization-id')
        _, ecid, chip_id = self.target
        model = chip.get('img4_chip_chip')
        production = chip.get('img4_chip_cpro')
        if (not _uint(model) or (chip_id is not None and chip_id != model)
                or not _uint(chip.get('img4_chip_ecid')) or chip['img4_chip_ecid'] != ecid
                or not isinstance(production, int) or production not in (0, 1)):
            raise CryptexdError('Invalid Cryptex chip identity')
        nonce = await self._nonce(identity)
        self._check_target()
        request = _ticket_request(identity, model, ecid, production, nonce)
        ticket = await _sign(request)
        self._check_target()
        # Both the initial ticket and any replacement after a nonce change
        # must pass before the caller can use the bytes for a device write.
        try:
            ddi_ticket.check_cryptex_ticket(ticket, request)
        except ddi_ticket.TicketError:
            raise TSSError('Unverified Cryptex personalization') from None
        return ticket, nonce

    @staticmethod
    def _install_request(identity, files):
        args = {
            'client-version': XpcUInt64Type(3), 'auth': XpcUInt64Type(0),
            'image-type-index': XpcInt64Type(10), 'nonce-persistence': XpcUInt64Type(1),
            'persistence': XpcUInt64Type(2),
            'cryptex1-properties': {
                'MountedCryptex': False,
                'Cryptex1,NonceDomain': XpcUInt64Type(identity['Cryptex1,NonceDomain']),
                'Cryptex1,SubType': XpcUInt64Type(identity['Cryptex1,SubType']),
                'Cryptex1,UseProductClass': identity['Cryptex1,UseProductClass'],
                'Cryptex1,Version': identity['Cryptex1,Version'],
                'Cryptex1,PreauthVersion': identity['Cryptex1,PreauthorizationVersion'],
            },
        }
        for index, name in enumerate(_TRANSFER_ORDER, 1):
            args[name] = FileTransferType(transfer_size=len(files[name]), transfer_id=index)
        return {'routine': 'install', 'argv': args}

    async def _upload(self, client, identity, files, progress):
        # A nonce change after cleanup may have changed the ticket length.
        request = self._install_request(identity, files)
        total = sum(len(data) for data in files.values())
        async with asyncio.timeout(180):
            await client.send_request(request, wanting_reply=True)
            sent = 0
            for name in _TRANSFER_ORDER:
                if progress is not None:
                    progress(sent, total)
                await client.send_file_transfer(request['argv'][name].transfer_id, files[name])
                sent += len(files[name])
            async with asyncio.timeout(60):
                _check_reply(await client.receive_response())
        return total

    async def auto_install_ddi(self, restore_dir: Path, *, progress=None) -> InstalledCryptex:
        """Report uploaded bytes at file boundaries, reserving total for confirmed installation."""
        self.rsd.require_feature(_SERVICE, 'CryptexInstall')
        self.rsd.require_feature(_SERVICE, 'ReadIdentifiers')
        previous = await self._installed()
        await _check_unmounted(self.rsd)
        identity, files, expected = await asyncio.to_thread(_load_restore, Path(restore_dir))
        files['im4m'], nonce = await self._ticket(identity)

        # Only the matching transport understands our file descriptors. Check
        # the sender and connect it before allowing a stale DDI to be removed.
        async with _channel(self._connection()) as client:
            _require_sender(client)
            async with asyncio.timeout(15):
                await client.connect()
            if previous:
                # Detect incompatible value types before uninstalling. Only the
                # small announcement is encoded here, without writing any bytes.
                try:
                    encode_frame(self._install_request(identity, files), wanting_reply=True)
                except (KeyError, TypeError, ValueError) as error:
                    raise CryptexdError('Invalid Cryptex file announcement') from error
                await self._remove_stale(previous, client, identity, nonce)
            if await self._nonce(identity) != nonce:
                if not previous:
                    raise CryptexdError('Cryptex nonce changed before upload')
                files['im4m'], nonce = await self._ticket(identity)
                if await self._nonce(identity) != nonce:
                    raise CryptexdError('Cryptex nonce changed after personalization')
            # Even a successful uninstall reply cannot prove the slot is empty.
            await self._before_write(None, client)
            total = await self._upload(client, identity, files, progress)
        installed = await self._installed()
        self._check_target()
        if installed != expected:
            raise CryptexdError('Installed DDI does not match the uploaded bundle')
        if progress is not None:
            progress(total, total)
        return installed
