"""Mount an already verified DDI over the caller's paired connection."""
import asyncio
import hashlib
import plistlib
import stat
from contextlib import AsyncExitStack, suppress
from pathlib import Path
from typing import NamedTuple

import ddi_images
from rsd_session import _ServiceStream, abort_service_writer, check_service_delivery
from usb_services import LockdownSession, PlistService, lockdown_reply, write_chunks


_SERVICE = 'com.apple.mobile.mobile_image_mounter'
_DDI = 'DeveloperDiskImage'
# The normalized Personalized manifest pinned by ddi_images for 27B52.
_MANIFEST_SHA256 = '3c4eee2be4a0a853044dc32dbbd62699302b1dfd317aaf4f1cf36368b7639bb0'


class ImageServiceError(Exception):
    """An inconclusive device reply or unusable image. Never retry a write."""


class AlreadyMountedError(ImageServiceError):
    """Keep the existing image and its services running."""


class _Identity(NamedTuple):
    udid: str | None
    version: str | None
    ecid: int | None
    chip: int | None


def _device_id(value):
    if not isinstance(value, int) or isinstance(value, bool) or not 0 < value < 1 << 64:
        raise ImageServiceError('invalid device identifier')
    return int(value)


def device_identity(provider):
    """Take a value snapshot. A mutable RSD catalog cannot override a published ECID."""
    udid = getattr(provider, 'udid', None)
    version = getattr(provider, 'product_version', None)
    peer = getattr(provider, 'peer_info', None)
    advertised = chip = None
    if peer is not None:
        props = peer.get('Properties') if isinstance(peer, dict) else None
        if (not isinstance(props, dict) or not isinstance(udid, str) or not udid
                or not isinstance(version, str) or not version
                or props.get('UniqueDeviceID') != udid or props.get('OSVersion') != version):
            raise ImageServiceError('inconsistent RSD identity')
        if 'UniqueChipID' in props:
            advertised = _device_id(props['UniqueChipID'])
        if 'ChipID' in props:
            chip = _device_id(props['ChipID'])
    # Older providers have no ecid property. An explicit None on a newer
    # session means discovery omitted it, even if the catalog is edited later.
    ecid = getattr(provider, 'ecid', advertised)
    if ecid is not None:
        ecid = _device_id(ecid)
    if peer is not None and advertised != ecid:
        raise ImageServiceError('inconsistent RSD ECID')
    return _Identity(udid, version, ecid, chip)


def _read(path: Path, limit: int) -> bytes:
    # Keep a bounded snapshot so that signing and uploading see the same bytes.
    info = path.lstat()
    size = info.st_size
    if (not stat.S_ISREG(info.st_mode) or not 0 < size <= limit
            or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ImageServiceError('invalid image component')
    with path.open('rb') as source:
        data = source.read(size + 1)
    if len(data) != size:
        raise ImageServiceError('image component changed size')
    return data


def _developer_files(release, image, signature):
    detached = _read(signature, 4096)
    data = _read(image, 256 << 20)
    if not ddi_images.developer_ddi_matches(release, data, detached):
        raise ImageServiceError('developer image or signature does not match device version')
    return data, detached


def _personalized_files(image, trust_cache):
    data = _read(image, 256 << 20)
    trust = _read(trust_cache, 4 << 20)
    return data, trust, {
        'PersonalizedDMG': hashlib.sha384(data).digest(),
        'LoadableTrustCache': hashlib.sha384(trust).digest(),
    }


def _number(value):
    if isinstance(value, str):
        value = int(value, 0)
    # RSD can expose an unsigned XPC integer subclass.
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value < 1 << 64:
        raise ImageServiceError('invalid hardware identifier')
    return int(value)


def _components(path, board, chip, digests):
    raw = _read(path, 4 << 20)
    if hashlib.sha256(raw).hexdigest() != _MANIFEST_SHA256:
        raise ImageServiceError('DDI manifest changed before signing')
    manifest = plistlib.loads(raw)
    # The split 27B52 manifest still includes a separate Cryptex1 identity.
    identities = [item for item in manifest['BuildIdentities']
                  if 'PersonalizedDMG' in item['Manifest']
                  and _number(item['ApBoardID']) == board and _number(item['ApChipID']) == chip]
    if len(identities) != 1 or _number(identities[0]['ApSecurityDomain']) != 1:
        raise ImageServiceError('no unique production DDI identity')
    components = identities[0]['Manifest']
    for name, digest in digests.items():
        entry = components[name]
        if entry.get('Trusted') is not True or entry.get('Digest') != digest:
            raise ImageServiceError('DDI component does not match build identity')
    if components['PersonalizedDMG'].get('Name') != _DDI:
        raise ImageServiceError('unexpected DDI variant')
    return components


async def _request_ticket(tags, components):
    """Only a cache miss needs a network request."""
    import ddi_ticket

    try:
        return await ddi_ticket.fetch_ticket(ddi_ticket.build_request(tags, components))
    except (ddi_ticket.TicketError, KeyError, TypeError, AttributeError):
        raise ImageServiceError('DDI personalization failed') from None


# ASN.1 class, constructed bit and tag, as returned by asn1crypto.parser.
_SEQUENCE, _SET = (0, 1, 16), (0, 1, 17)
_INTEGER, _OCTETS, _IA5 = (0, 0, 2), (0, 0, 4), (0, 0, 22)


def _der_items(data):
    """Read one level only. IM4M uses short universal tags and private FourCCs."""
    from asn1crypto import parser

    for _ in range(128):
        if not data:
            return
        # Bound high-tag parsing and exclude indefinite BER before the decoder
        # could walk a nested structure. A 1 MiB ticket needs at most 3 length bytes.
        pos = 1
        if data[0] & 0x1f == 0x1f:
            if (data[0] != 0xff or len(data) < 7 or data[5] & 0x80
                    or any(b < 0x80 for b in data[1:5])):
                raise ValueError
            pos = 6
        if len(data) <= pos or data[pos] == 0x80 or data[pos] > 0x83:
            raise ValueError
        cls, method, tag, header, content, trailer = parser.parse(data)
        if trailer or parser.emit(cls, method, tag, content) != header + content:
            raise ValueError
        yield (cls, method, tag), content
        data = data[len(header) + len(content):]
    if data:
        raise ValueError


def _content(item, expected):
    kind, data = item
    if kind != expected or not data:
        raise ValueError
    return data


def _unsigned(item):
    data = _content(item, _INTEGER)
    if len(data) > 9 or data[0] >= 128 or (len(data) > 1 and not data[0] and data[1] < 128):
        raise ValueError
    value = int.from_bytes(data, 'big')
    if value >= 1 << 64:
        raise ValueError
    return value


def _im4m_fields(item):
    fields = {}
    for (cls, method, tag), raw in _der_items(_content(item, _SET)):
        if (cls, method) != (3, 1):
            raise ValueError
        wrapper, = _der_items(raw)
        label, value = _der_items(_content(wrapper, _SEQUENCE))
        key = _content(label, _IA5)
        if (len(key) != 4 or not all(32 <= b < 127 for b in key)
                or int.from_bytes(key, 'big') != tag or key in fields):
            raise ValueError
        fields[key] = value
    return fields


def _check_ticket(ticket, digests, ecid, board=None, chip=None):
    """Check IM4M structure and binding. iOS verifies the Apple signature."""
    if not isinstance(ticket, bytes) or not 0 < len(ticket) <= 1 << 20:
        raise ImageServiceError('missing IM4M')
    try:
        root, = _der_items(ticket)
        name, version, manifest, signature, chain = _der_items(_content(root, _SEQUENCE))
        if _content(name, _IA5) != b'IM4M':
            raise ValueError
        _unsigned(version)
        _content(signature, _OCTETS)
        # Only check the certificate envelope. Never interpret the certificate
        # contents or modify any part of the ticket sent to the device.
        for kind, data in _der_items(_content(chain, _SEQUENCE)):
            if kind not in (_SEQUENCE, _OCTETS) or not data:
                raise ValueError
        fields = _im4m_fields(manifest)
        if fields.keys() != {b'MANB'}:
            raise ValueError
        body = _im4m_fields(fields[b'MANB'])
        device = _im4m_fields(body.pop(b'MANP'))
        identifiers = {k: _unsigned(device[k]) for k in (b'ECID', b'BORD', b'CHIP') if k in device}
        trust = _content(_im4m_fields(body.pop(b'ltrs'))[b'DGST'], _OCTETS)
        # Preserve the digest-based match across different image FourCCs.
        # Additional metadata sets without an image digest are not candidates.
        payloads = []
        for item in body.values():
            properties = _im4m_fields(item)
            if b'DGST' in properties:
                payloads.append(_content(properties[b'DGST'], _OCTETS))
        image = digests['PersonalizedDMG']
        valid = (identifiers[b'ECID'] == _device_id(ecid)
                 and (board is None or identifiers[b'BORD'] == board)
                 and (chip is None or identifiers[b'CHIP'] == chip)
                 and len(trust) == len(image) == 48 and trust == digests['LoadableTrustCache']
                 and image in payloads)
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ImageServiceError('invalid IM4M') from None
    if not valid:
        raise ImageServiceError('IM4M does not match device or image')


def _check_reply(reply, command, status=None):
    lockdown_reply(reply)
    # Query replies may omit Status. Each write requires an explicit acknowledgement.
    if 'Error' in reply or 'DetailedError' in reply:
        raise ImageServiceError(f'{command} failed')
    if (status or 'Status' in reply) and reply.get('Status') != (status or 'Complete'):
        raise ImageServiceError(f'{command} failed')
    return reply


async def _discard_image_stream(stream, *, aborted=False):
    if not aborted:
        abort_service_writer(getattr(stream, 'writer', None))
    with suppress(Exception):
        async with asyncio.timeout(2):
            await stream.close()


class _ImageChannel(PlistService):
    """Own one image service, including the unframed body between plist replies."""

    def __init__(self, stream, *, remote):
        super().__init__((stream.reader, stream.writer))
        self.stream = stream
        self.remote = remote or isinstance(stream, _ServiceStream)
        self.aborted = False

    def abort(self):
        if not self.aborted:
            self.aborted = True
            abort_service_writer(self.writer)

    async def send(self, request):
        if self.aborted:
            raise ConnectionError('Image stream aborted')
        try:
            await super().send(request)
        except BaseException:
            self.abort()
            raise

    async def receive(self):
        try:
            reply = await super().receive()
            if self.remote:
                check_service_delivery(self.writer)
            return reply
        except BaseException:
            self.abort()
            raise

    async def finish(self, error_type, *_):
        if error_type is not None or self.aborted:
            await _discard_image_stream(self.stream, aborted=self.aborted)
        elif isinstance(self.stream, _ServiceStream):
            await self.stream.close(strict=True)
        else:
            try:
                await self.stream.close()
            except BaseException:
                self.abort()
                raise


async def open_image_stream(provider):
    """Open only the image service, leaving ownership of the route to Runner."""
    remote = callable(getattr(provider, 'start_remote_service', None))
    name = _SERVICE + ('.shim.remote' if remote else '')
    open_raw = getattr(provider, 'start_lockdown_service_without_checkin', None)
    if not remote or not callable(open_raw):
        return await provider.start_lockdown_service(name)

    # Own the stream before either reply can block. A provider doing its own
    # check-in may never hand it back when cancelled while awaiting StartService.
    async with asyncio.timeout(15):
        stream = await open_raw(name)
        try:
            channel = PlistService((stream.reader, stream.writer))
            await channel.send({'Label': 'scrcpy-plus', 'ProtocolVersion': '2', 'Request': 'RSDCheckin'})
            for request in ('RSDCheckin', 'StartService'):
                reply = await channel.receive()
                check_service_delivery(stream.writer)
                _check_reply(reply, request)
                if (reply.get('Request') != request or reply.get('Result', 'Success') != 'Success'
                        or reply.get('Service', name) != name):
                    raise ImageServiceError('invalid RSD check-in')
            return stream
        except BaseException:
            await _discard_image_stream(stream)
            raise


class _ImageMounter:
    """The mounter owns the service stream, never the provider or tunnel."""

    def __init__(self, lockdown):
        self.lockdown = lockdown
        self._streams = AsyncExitStack()

    async def __aenter__(self):
        from packaging.version import Version

        self._target = device_identity(self.lockdown)
        if isinstance(self.lockdown, LockdownSession):
            reply = lockdown_reply(await self.lockdown.lockdown.request({
                'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'}))
            version = reply['Value']
        else:
            version = self._target.version
        release = Version(version)
        self.major = release.major
        self.release = f'{release.major}.{release.minor}'
        if self.major < 1 or (release >= Version('17.0')) != (self.IMAGE_TYPE == 'Personalized'):
            raise ImageServiceError('image type does not match device version')
        await self._connect()
        return self

    async def __aexit__(self, *exc):
        await self._streams.__aexit__(*exc)

    async def _connect(self):
        await self._streams.aclose()
        if isinstance(self.lockdown, LockdownSession):
            # Lockdown owns closing the port. Abort interrupted writes before
            # its context manager has a chance to flush the USB mux socket.
            port = await self._streams.enter_async_context(self.lockdown.service(_SERVICE))
            self.service = _ImageChannel(port, remote=False)
            return
        stream = await open_image_stream(self.lockdown)
        try:
            remote = callable(getattr(self.lockdown, 'start_remote_service', None))
            self.service = _ImageChannel(stream, remote=remote)
        except BaseException:
            await _discard_image_stream(stream)
            raise
        self._streams.push_async_exit(self.service.finish)

    async def _query(self, command, **fields):
        async with asyncio.timeout(30):
            reply = await self.service.request({'Command': command, **fields})
        self._check_target()
        return _check_reply(reply, command)

    async def is_image_mounted(self, image_type):
        if image_type != self.IMAGE_TYPE:
            raise ValueError('unexpected image type')
        reply = await self._query('LookupImage', ImageType=image_type)
        present = reply.get('ImagePresent')
        if (reply.get('ImageType', image_type) != image_type
                or ('ImagePresent' in reply and type(present) is not bool)):
            raise ImageServiceError('invalid image lookup')
        signatures = reply.get('ImageSignature', [])
        if isinstance(signatures, bytes):
            signatures = [signatures]
        if (not isinstance(signatures, list) or not all(isinstance(s, bytes) and s for s in signatures)
                or (present is not None and 'ImageSignature' in reply and present != bool(signatures))):
            raise ImageServiceError('inconsistent image lookup')
        if signatures or present:
            return True
        if present is None and 'ImageSignature' not in reply and (self.major < 14 or 'Status' not in reply):
            raise ImageServiceError('inconclusive image lookup')
        if self.major < 14:
            return False

        # A status-only response or an empty array can miss a mounted image.
        entries = (await self._query('CopyDevices')).get('EntryList')
        if not isinstance(entries, list):
            raise ImageServiceError('invalid device list')
        # A later conflicting or malformed entry invalidates a positive match.
        mounted = False
        for entry in entries:
            kind = entry.get('DiskImageType') if isinstance(entry, dict) else None
            if not isinstance(kind, str) or not kind:
                raise ImageServiceError('unknown mounted image')
            if kind == image_type and entry.get('IsMounted', True) is True:
                mounted = True
            elif kind in ('Developer', 'Personalized'):
                raise ImageServiceError('different DDI already mounted')
        return mounted

    async def _require_empty(self):
        if await self.is_image_mounted(self.IMAGE_TYPE):
            raise AlreadyMountedError()

    def _check_target(self):
        if self._target != device_identity(self.lockdown):
            raise ImageServiceError('device identity changed')

    async def raise_if_cannot_mount(self):
        await self._require_empty()
        if self.major >= 16:
            mode = (await self._query('QueryDeveloperModeStatus')).get('DeveloperModeStatus')
            if mode is False:
                raise ValueError('developer-mode')
            if mode is not True:
                raise ImageServiceError('unknown developer mode')

    async def _upload_and_mount(self, image, signature, **extras):
        # Downloads, signing and the transfer can each race another client.
        await self._require_empty()
        fields = {'ImageType': self.IMAGE_TYPE, 'ImageSignature': signature}
        async with asyncio.timeout(120):
            ack = await self.service.request({'Command': 'ReceiveBytes', 'ImageSize': len(image), **fields})
            _check_reply(ack, 'ReceiveBytes', 'ReceiveBytesAck')
            try:
                await write_chunks(self.service.writer, image)
            except BaseException:
                if isinstance(self.service, _ImageChannel):
                    self.service.abort()
                raise
            _check_reply(await self.service.receive(), 'upload', 'Complete')
        await self._require_empty()
        async with asyncio.timeout(60):
            reply = await self.service.request({'Command': 'MountImage', **fields, **extras})
        self._check_target()
        detail = reply.get('DetailedError', '')
        if isinstance(detail, str) and 'is already mounted' in detail:
            raise AlreadyMountedError()
        if isinstance(detail, str) and 'Developer mode is not enabled' in detail:
            raise ValueError('developer-mode')
        _check_reply(reply, 'MountImage', 'Complete')


class DeveloperDiskImageMounter(_ImageMounter):
    IMAGE_TYPE = 'Developer'

    async def mount(self, image: Path, signature: Path):
        await self.raise_if_cannot_mount()
        data, detached = await asyncio.to_thread(_developer_files, self.release, image, signature)
        await self._upload_and_mount(data, detached)


class PersonalizedImageMounter(_ImageMounter):
    IMAGE_TYPE = 'Personalized'

    def __init__(self, lockdown, *, rsd=None):
        super().__init__(lockdown)
        # On iOS 17–26 the service stays on USB. Keep discovery as a second
        # identity source across downloads, service reconnects and signing.
        self._rsd = rsd
        self._rsd_target = device_identity(rsd) if rsd is not None else None

    def _check_target(self):
        super()._check_target()
        if self._rsd_target is not None and device_identity(self._rsd) != self._rsd_target:
            raise ImageServiceError('RSD identity changed')

    async def _cached_ticket(self, digest):
        async with asyncio.timeout(30):
            reply = await self.service.request({
                'Command': 'QueryPersonalizationManifest', 'ImageType': _DDI,
                'PersonalizedImageType': _DDI, 'ImageSignature': digest})
        # A first mount can return an InternalError specifically for a cache miss.
        if 'ImageSignature' not in reply:
            detail = reply.get('DetailedError', '')
            if (reply.get('Error') == 'InternalError' and isinstance(detail, str)
                    and 'personalization required' in detail.lower()):
                return None
            if reply == {'Status': 'Complete'}:
                return None
        _check_reply(reply, 'QueryPersonalizationManifest')
        if not reply.get('ImageSignature'):
            raise ImageServiceError('invalid cached ticket')
        return reply['ImageSignature']

    async def mount(self, image: Path, build_manifest: Path, trust_cache: Path):
        await self.raise_if_cannot_mount()
        data, trust, digests = await asyncio.to_thread(_personalized_files, image, trust_cache)
        self._check_target()
        ticket = await self._cached_ticket(digests['PersonalizedDMG'])
        ecid, chip = self._target.ecid, self._target.chip
        board = None
        if ticket is None:
            # A failed manifest lookup can end this service, not the paired session.
            await self._connect()
            await self._require_empty()
        # A cached ticket matching discovery still needs a USB identity check.
        if ticket is None or ecid is None or self._rsd_target is not None:
            reply = await self._query('QueryPersonalizationIdentifiers')
            ids = reply.get('PersonalizationIdentifiers')
            if not isinstance(ids, dict):
                raise ImageServiceError('missing personalization identifiers')
            board, chip = _number(ids.get('BoardId')), _number(ids.get('ChipID'))
            if ecid is None and self._rsd_target is not None:
                ecid = self._rsd_target.ecid
            ecid = _number(ids.get('UniqueChipID', ecid))
            for target in (self._target, self._rsd_target):
                if target is not None and (target.ecid not in (None, ecid) or target.chip not in (None, chip)):
                    raise ImageServiceError('inconsistent device identity')
            if _number(ids.get('SecurityDomain', 1)) != 1:
                raise ImageServiceError('inconsistent device identity')
        ecid = _number(ecid)
        if not ecid:
            raise ImageServiceError('invalid ECID')
        if ticket is None:
            components = await asyncio.to_thread(_components, build_manifest, board, chip, digests)
            nonce = (await self._query('QueryNonce', PersonalizedImageType=_DDI)).get('PersonalizationNonce')
            if not isinstance(nonce, bytes) or not nonce:
                raise ImageServiceError('missing personalization nonce')
            tags = {k: v for k, v in ids.items() if k.startswith('Ap,')}
            tags.update({
                '@ApImg4Ticket': True, '@BBTicket': True, 'ApECID': ecid,
                'ApBoardID': board, 'ApChipID': chip, 'ApSecurityDomain': 1,
                'ApNonce': nonce, 'SepNonce': bytes(20), 'UID_MODE': False,
                'ApProductionMode': True, 'ApSecurityMode': True,
            })
            self._check_target()
            async with asyncio.timeout(60):
                ticket = await _request_ticket(tags, components)
        _check_ticket(ticket, digests, ecid, board, chip)
        await self._upload_and_mount(data, ticket, ImageTrustCache=trust)
