"""Synthetic Restore, RSD, XPC and TSS fixtures. Never open a device or network."""
import asyncio
import hashlib
import plistlib
import ssl
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from hyperframe.frame import DataFrame, Frame, SettingsFrame

import cryptex_service as cryptex
import ddi_images
import ddi_ticket
from cryptex_service import CryptexdError, DeveloperModeIsNotEnabledError, TSSError
from ddi_mount import ensure_developer_image
from image_service import AlreadyMountedError
from test_image_service import ticket as im4m
from usb_services import DeviceFeatureNotSupportedError, DeviceServiceError, InvalidServiceError
from xpc_transport import RemoteXPCConnection
from xpc_values import FileTransferType, XpcFlags, XpcInt64Type, XpcUInt64Type, decode_frame, encode_frame


SERVICE = 'com.apple.security.cryptexd.remote'
MOUNTER = 'com.apple.mobile.mobile_image_mounter.shim.remote'
DDI = 'com.apple.MobileAsset.DDI'
INFO = plistlib.dumps({'CFBundleIdentifier': DDI, 'CFBundleVersion': '1.0'}, fmt=plistlib.FMT_BINARY)
SUCCESS = b'STATUS=0&MESSAGE=SUCCESS&REQUEST_STRING='
NONCE = bytes(range(48))
COMPONENTS = {
    'Cryptex1,GenericDmg': ('Image.dmg', b'fake-image'),
    'Cryptex1,GenericTrustCache': ('Image.dmg.trustcache', b'cache'),
    'Cryptex1,CryptexInfoPlist': ('Image.dmg.cryptex_info', INFO),
    'Cryptex1,GenericVolume': ('Image.dmg.root_hash', b'hash-of-volume'),
}


def synthetic_certificate():
    # Parseable X.509 envelope with inert test bytes. No keys or signing.
    from asn1crypto import x509
    name = x509.Name.build({'common_name': 'Offline fixture'})
    algorithm = {'algorithm': 'ed25519'}
    return x509.Certificate({
        'tbs_certificate': {
            'serial_number': 1, 'signature': algorithm, 'issuer': name, 'subject': name,
            'validity': {'not_before': x509.Time({'utc_time': '240101000000Z'}),
                         'not_after': x509.Time({'utc_time': '300101000000Z'})},
            'subject_public_key_info': {'algorithm': algorithm, 'public_key': bytes(32)},
        },
        'signature_algorithm': algorithm, 'signature_value': bytes(64),
    }).dump()


CERTIFICATE = synthetic_certificate()


def ticket_fields(*, chip=7654, ecid=123456, nonce=NONCE, info=INFO):
    return {
        'MANP': {'UDID': chip.to_bytes(8, 'big') + ecid.to_bytes(8, 'big'), 'BNCH': nonce},
        'gtcd': {'DGST': hashlib.sha384(b'cache').digest()},
        'ginf': {'DGST': hashlib.sha384(info).digest()},
        'gtgv': {'DGST': hashlib.sha384(b'hash-of-volume').digest()},
    }


def cryptex_ticket(fields=None, **options):
    options.setdefault('certificate', CERTIFICATE)
    return im4m(body={'MANB': ticket_fields() if fields is None else fields}, **options)


TICKET = cryptex_ticket()


def make_restore(folder):
    identity = {
        'Info': {'Variant': 'Synthetic Developer Disk Image Cryptex'},
        'Cryptex1,ChipID': '0xFF10', 'Cryptex1,ProductClass': '0xF2',
        'Cryptex1,NonceDomain': 4, 'Cryptex1,Type': 3, 'Cryptex1,SubType': 2,
        'Cryptex1,Version': '1.0', 'Cryptex1,PreauthorizationVersion': '2.0',
        'Cryptex1,UseProductClass': True, 'Manifest': {},
    }
    for key, (filename, data) in COMPONENTS.items():
        (folder / filename).write_bytes(data)
        identity['Manifest'][key] = {
            'Digest': hashlib.sha384(data).digest(),
            'Info': {'Path': filename, 'Personalize': filename != 'Image.dmg'},
        }
    return {'BuildIdentities': [{'Info': {'Variant': 'Personalized'}}, identity]}


def inventory(version=None, identifier=DDI):
    records = [] if version is None else [
        {'remote-cryptex-identifier': identifier, 'remote-cryptex-version': version}]
    return {'remote-cryptex-array': records}


class Rsd:
    udid = 'synthetic-peer'
    product_version = '27.2.1'

    def __init__(self):
        self.peer_info = {'Properties': {
            'UniqueDeviceID': self.udid, 'OSVersion': self.product_version,
            'UniqueChipID': 123456, 'ChipID': 7654,
        }}
        self.chip = {'img4_chip_chip': XpcUInt64Type(7654), 'img4_chip_ecid': XpcUInt64Type(123456),
                     'img4_chip_cpro': True}
        self.nonce = b'ab' + NONCE + b'cd' + (48).to_bytes(4, 'little')
        self.replacement_nonce = None
        self.inventory = [inventory(), inventory(), inventory('1.0')]
        self.lookup = {'Status': 'Complete', 'ImageSignature': []}
        self.images = {'EntryList': []}
        self.mode = True
        self.features = MagicMock()
        self.requests = []
        self.connections = []
        self.install = None
        self.receive = AsyncMock(return_value={'error': 0})
        self.transfer = AsyncMock()
        self.close = AsyncMock()

    def require_feature(self, name, feature):
        self.features(name, feature)

    async def start_lockdown_service(self, name):
        assert name == MOUNTER
        reader, writer = self.image_stream(checked_in=True)
        channel = SimpleNamespace(reader=reader, writer=writer, close=AsyncMock())
        self.connections.append(channel)
        return channel

    def image_stream(self, *, checked_in):
        reader = asyncio.StreamReader()
        writer = MagicMock(spec_set=asyncio.StreamWriter)

        def respond(query):
            if query == {'Command': 'LookupImage', 'ImageType': 'Personalized'}:
                return self.lookup
            if query == {'Command': 'CopyDevices'}:
                return self.images
            if query == {'Command': 'QueryDeveloperModeStatus'}:
                return {'DeveloperModeStatus': self.mode}
            raise AssertionError(query)

        def reply(value):
            data = plistlib.dumps(value, fmt=plistlib.FMT_BINARY)
            reader.feed_data(len(data).to_bytes(4, 'big') + data)

        def receive(packet):
            nonlocal checked_in
            assert int.from_bytes(packet[:4], 'big') == len(packet) - 4
            query = plistlib.loads(packet[4:])
            if not checked_in:
                assert query == {'Request': 'RSDCheckin', 'Label': 'scrcpy-plus', 'ProtocolVersion': '2'}
                checked_in = True
                reply({'Request': 'RSDCheckin'})
                reply({'Request': 'StartService'})
            else:
                reply(respond(query))

        writer.write.side_effect = receive
        return reader, writer

    def start_remote_service(self, name):
        assert name == SERVICE
        channel = MagicMock(spec=RemoteXPCConnection)
        self.connections.append(channel)
        channel.send_file_transfer = self.transfer
        channel.receive_response = self.receive
        channel.reader = asyncio.StreamReader()
        channel.writer = MagicMock(spec_set=asyncio.StreamWriter)
        channel.writer.is_closing.return_value = False

        async def respond(request):
            self.requests.append(request)
            routine = request['routine']
            if routine == 'copy-installed':
                value = self.inventory.pop(0)
            elif routine == 'read-personalization-id':
                value = self.chip
            elif routine == 'get-nonce':
                value = {'nonce': self.nonce}
            elif routine == 'uninstall':
                if self.replacement_nonce:
                    self.nonce = self.replacement_nonce
                value = {}
            else:
                raise AssertionError(routine)
            return {'error': XpcInt64Type(0), 'argv': value}

        async def announce(request, *, wanting_reply):
            assert wanting_reply and request['routine'] == 'install' and self.install is None
            # Use the production codec, without ever opening an HTTP/2 stream.
            assert decode_frame(encode_frame(request, wanting_reply=True)).payload == request
            self.install = request['argv']

        channel.send_receive_request.side_effect = respond
        channel.send_request.side_effect = announce
        return channel

    @property
    def routines(self):
        return [item['routine'] for item in self.requests]


class CryptexTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.manifest = make_restore(self.root)
        self.pin_manifest()
        self.enterContext(patch('socket.socket.connect', side_effect=AssertionError('network disabled')))
        self.enterContext(patch('socket.getaddrinfo', side_effect=AssertionError('DNS disabled')))
        self.connect = self.enterContext(patch.object(asyncio, 'open_connection', side_effect=self.tss_stream))
        self.status = 200
        self.reply = SUCCESS + plistlib.dumps({'Cryptex1,Ticket': TICKET})
        self.tss_writers = []
        self.rsd = Rsd()
        self.events = []

    async def tss_stream(self, host, port, *, ssl, server_hostname):
        self.assertEqual((host, port, server_hostname), ('gs.apple.com', 443, 'gs.apple.com'))
        writer = MagicMock(spec_set=asyncio.StreamWriter)
        self.tss_writers.append(writer)
        reader = asyncio.StreamReader()
        reader.feed_data(f'HTTP/1.1 {self.status} Result\r\nContent-Length: {len(self.reply)}\r\n\r\n'.encode())
        reader.feed_data(self.reply)
        reader.feed_eof()
        return reader, writer

    def ticket_xml(self, index=-1):
        raw = b''.join(call.args[0] for call in self.tss_writers[index].write.call_args_list)
        headers, xml = raw.split(b'\r\n\r\n', 1)
        self.assertEqual(headers.splitlines()[0], b'POST /TSS/controller?action=2 HTTP/1.1')
        self.assertIn(b'content-type: text/xml; charset=utf-8', headers.lower().splitlines())
        return xml

    def pin_manifest(self):
        data = plistlib.dumps(self.manifest)
        (self.root / 'BuildManifest.plist').write_bytes(data)
        self.enterContext(patch.object(cryptex, '_MANIFEST_SHA256', hashlib.sha256(data).hexdigest()))

    def pin_info(self, data):
        (self.root / 'Image.dmg.cryptex_info').write_bytes(data)
        entry = self.manifest['BuildIdentities'][-1]['Manifest']['Cryptex1,CryptexInfoPlist']
        entry['Digest'] = hashlib.sha384(data).digest()
        self.pin_manifest()
        self.reply = SUCCESS + plistlib.dumps({'Cryptex1,Ticket': cryptex_ticket(ticket_fields(info=data))})

    async def install(self):
        service = cryptex.CryptexdService(self.rsd)
        return await service.auto_install_ddi(restore_dir=self.root,
                                              progress=lambda count, total: self.events.append((count, total)))

    def tearDown(self):
        for writer in self.tss_writers:
            writer.close.assert_called_once_with()
            writer.wait_closed.assert_awaited_once_with()
        for channel in self.rsd.connections:
            channel.close.assert_awaited_once()
        self.rsd.close.assert_not_called()

    async def route(self, rsd=None):
        with (patch.object(ddi_images, 'fetch_cryptex_ddi', return_value=self.root),
              patch.object(ddi_images, 'fetch_personalized_ddi', side_effect=AssertionError('unexpected fallback'))):
            await ensure_developer_image(self.rsd if rsd is None else rsd)

    def test_import_without_legacy_image_dependencies(self):
        code = """
import sys
blocked = ('developer_disk_image', 'pymobiledevice3.services.cryptexd',
           'pymobiledevice3.services.mobile_image_mounter', 'pymobiledevice3.remote',
           'pymobiledevice3.restore', 'ipsw_parser')
def audit(event, args):
    if event == 'import' and args[0].startswith(blocked):
        raise AssertionError(args[0])
    if event in ('socket.connect', 'socket.getaddrinfo'):
        raise AssertionError(event)
sys.addaudithook(audit)
import cryptex_service
assert not any(module.startswith(blocked) for module in sys.modules)
"""
        subprocess.run([sys.executable, '-B', '-c', code], cwd=Path(__file__).parent, timeout=20, check=True)

    def test_route_fallback_only_for_unsupported_capability(self):
        self.rsd.product_version = '26.4'
        self.assertFalse(cryptex.uses_cryptex_image(self.rsd))
        self.rsd.features.assert_not_called()
        self.rsd.product_version = '27.0'
        self.assertTrue(cryptex.uses_cryptex_image(self.rsd))
        for error in (InvalidServiceError(), DeviceFeatureNotSupportedError()):
            self.rsd.features.side_effect = error
            self.assertFalse(cryptex.uses_cryptex_image(self.rsd))
        self.rsd.features.side_effect = ConnectionResetError()
        with self.assertRaises(ConnectionResetError):
            cryptex.uses_cryptex_image(self.rsd)

    async def test_ticket_binds_device_nonce_and_three_personalized_digests(self):
        self.assertEqual(await self.install(), (DDI, '1.0'))
        self.rsd.features.assert_any_call(SERVICE, 'CryptexInstall')
        self.rsd.features.assert_any_call(SERVICE, 'ReadIdentifiers')
        nonce = next(item['argv'] for item in self.rsd.requests if item['routine'] == 'get-nonce')
        self.assertEqual(nonce, {'nonce-domain-handle': 4})
        self.assertIs(type(nonce['nonce-domain-handle']), XpcUInt64Type)
        self.connect.assert_awaited_once()
        context = self.connect.call_args.kwargs['ssl']
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertGreater(context.cert_store_stats()['x509_ca'], 0)
        xml = self.ticket_xml()
        identifier = plistlib.loads(xml)['@UUID']
        self.assertEqual(str(uuid.UUID(identifier, version=4)).upper(), identifier)
        expected = {
            '@HostPlatformInfo': 'mac', '@VersionInfo': 'libauthinstall-1104.0.9', '@UUID': identifier,
            '@Cryptex1,Ticket': True, 'Cryptex1,ChipID': 0xFF10, 'Cryptex1,ProductClass': 0xF2,
            'Cryptex1,Type': 3, 'Cryptex1,SubType': 2, 'Cryptex1,UseProductClass': True,
            'Cryptex1,NonceDomain': 4, 'Cryptex1,Version': '1.0', 'Cryptex1,PreauthorizationVersion': '2.0',
            'Cryptex1,ProductionMode': True, 'Cryptex1,UniqueTagList': b'', 'Cryptex1,Nonce': NONCE,
            'Cryptex1,UDID': (7654).to_bytes(8, 'big') + (123456).to_bytes(8, 'big'),
        }
        for name, (filename, content) in COMPONENTS.items():
            if filename != 'Image.dmg':
                expected[name] = {'Digest': hashlib.sha384(content).digest()}
        self.assertEqual(xml, plistlib.dumps(expected))

    async def test_unsigned_device_ids_and_boolean_production_mode_are_bound_to_each_nonce(self):
        chip, ecid = (1 << 64) - 1, (1 << 63) + 1
        self.rsd.peer_info['Properties'].update(ChipID=chip, UniqueChipID=ecid)
        self.rsd.chip.update(img4_chip_chip=XpcUInt64Type(chip), img4_chip_ecid=XpcUInt64Type(ecid),
                             img4_chip_cpro=XpcUInt64Type(0), img4_chip_bord=999)
        self.rsd.inventory = [inventory('previous'), inventory('previous'), inventory(), inventory('1.0')]
        self.rsd.replacement_nonce = self.rsd.nonce.replace(NONCE, NONCE[::-1])
        original = self.tss_stream

        async def reply(*args, **kwargs):
            fields = ticket_fields(chip=chip, ecid=ecid, nonce=self.rsd.nonce[2:50])
            self.reply = SUCCESS + plistlib.dumps({'Cryptex1,Ticket': cryptex_ticket(fields)})
            return await original(*args, **kwargs)

        self.connect.side_effect = reply
        await self.install()
        self.assertEqual(self.connect.await_count, 2)
        first, second = (plistlib.loads(self.ticket_xml(i)) for i in range(2))
        self.assertNotEqual(first.pop('@UUID'), second.pop('@UUID'))
        self.assertEqual(first.pop('Cryptex1,Nonce'), NONCE)
        self.assertEqual(second.pop('Cryptex1,Nonce'), NONCE[::-1])
        self.assertEqual(first, second)
        self.assertIs(first['Cryptex1,ProductionMode'], False)
        self.assertEqual(first['Cryptex1,UDID'], bytes.fromhex('ffffffffffffffff8000000000000001'))
        self.assertNotIn('img4_chip_bord', first)

    async def test_announcement_upload_order_sizes_and_confirmed_progress(self):
        await self.install()
        args = self.rsd.install
        for key, expected in [('auth', 0), ('client-version', 3), ('nonce-persistence', 1), ('persistence', 2)]:
            self.assertEqual(args[key], expected)
            self.assertIs(type(args[key]), XpcUInt64Type)
        self.assertEqual(args['image-type-index'], 10)
        self.assertIs(type(args['image-type-index']), XpcInt64Type)
        props = args['cryptex1-properties']
        self.assertEqual(props, {'MountedCryptex': False, 'Cryptex1,UseProductClass': True,
                                 'Cryptex1,SubType': 2, 'Cryptex1,NonceDomain': 4,
                                 'Cryptex1,Version': '1.0', 'Cryptex1,PreauthVersion': '2.0'})
        for key in ('Cryptex1,SubType', 'Cryptex1,NonceDomain'):
            self.assertIs(type(props[key]), XpcUInt64Type)
        names = ['image', 'trustcache', 'im4m', 'info', 'volumehash']
        payloads = [b'fake-image', b'cache', TICKET, INFO, b'hash-of-volume']
        offsets = [0]
        for index, (name, payload) in enumerate(zip(names, payloads), 1):
            self.assertIsInstance(args[name], FileTransferType)
            self.assertEqual((args[name].transfer_id, args[name].transfer_size), (index, len(payload)))
            offsets.append(offsets[-1] + len(payload))
        self.assertEqual([call.args for call in self.rsd.transfer.await_args_list], list(enumerate(payloads, 1)))
        self.rsd.receive.assert_awaited_once_with()
        self.assertEqual(self.events, [(offset, offsets[-1]) for offset in offsets])
        self.assertNotIn('uninstall', self.rsd.routines)

    async def test_active_mount_precedes_file_access_and_signing(self):
        for lookup in ({'ImageSignature': [b'signed']}, {'ImageSignature': b'signed'},
                       {'ImagePresent': True}, {'Status': 'Complete'}):
            self.rsd.lookup = lookup
            self.rsd.images = {'EntryList': [{'DiskImageType': 'Personalized'}]}
            self.rsd.inventory = [inventory('old')]
            with self.assertRaises(AlreadyMountedError):
                await cryptex.CryptexdService(self.rsd).auto_install_ddi(self.root / 'absent')
        self.connect.assert_not_called()
        self.assertEqual(self.rsd.routines, ['copy-installed'] * 4)

    async def test_ambiguous_mount_or_disabled_developer_mode_blocks_replacement(self):
        for lookup in ({}, {'DetailedError': 'locked'}, {'Status': 'Pending'},
                       {'ImagePresent': False, 'ImageSignature': b'sig'}, {'ImageSignature': [b'']}):
            self.rsd.lookup = lookup
            self.rsd.inventory = [inventory('old')]
            with self.assertRaises(CryptexdError):
                await self.install()
        self.rsd.lookup = {'ImagePresent': False}
        self.rsd.inventory = [inventory('old'), inventory('old')]
        self.rsd.images = {}
        with self.assertRaises(CryptexdError):
            await self.install()
        self.rsd.images = {'EntryList': []}
        self.rsd.mode = False
        with self.assertRaises(DeveloperModeIsNotEnabledError):
            await self.install()
        self.connect.assert_not_called()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_route_rejects_conflicting_mount_state_after_signing(self):
        for record in ({'DiskImageType': 'Developer', 'IsMounted': True},
                       {'DiskImageType': 'Personalized', 'IsMounted': False},
                       {'DiskImageType': 'Personalized', 'IsMounted': 1},
                       {'DiskImageType': ''}):
            self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
            self.rsd.images = {'EntryList': []}

            async def sign(tags):
                self.rsd.images = {'EntryList': [record]}
                return TICKET

            with self.subTest(record=record), patch.object(cryptex, '_sign', sign):
                with self.assertRaises(CryptexdError):
                    await self.route()
                self.assertNotIn('uninstall', self.rsd.routines)
                self.assertIsNone(self.rsd.install)

    async def test_route_verifies_lookup_errors_after_signing(self):
        for lookup, error in [({**self.rsd.lookup, 'DetailedError': 'lookup failed'}, CryptexdError),
                              ({'Error': 'PasswordProtected'}, DeviceServiceError)]:
            self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
            self.rsd.lookup = {'ImageSignature': []}

            async def sign(tags):
                self.rsd.lookup = lookup
                return TICKET

            with self.subTest(lookup=lookup), patch.object(cryptex, '_sign', sign):
                with self.assertRaises(error):
                    await self.route()
                self.assertNotIn('uninstall', self.rsd.routines)
                self.assertIsNone(self.rsd.install)

    async def test_route_preserves_concurrent_personalized_mount(self):
        self.rsd.inventory = [inventory('old'), inventory('old')]

        async def sign(tags):
            self.rsd.images = {'EntryList': [{'DiskImageType': 'Personalized', 'IsMounted': True}]}
            return TICKET

        with patch.object(cryptex, '_sign', sign):
            await self.route()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_dictionary_only_xpc_cannot_remove_a_stale_ddi(self):
        original = self.rsd.start_remote_service

        for invalid in (None, MagicMock()):
            def control_only(name):
                client = original(name)
                client.send_file_transfer = invalid
                return client

            self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
            with patch.object(self.rsd, 'start_remote_service', control_only):
                with self.assertRaisesRegex(CryptexdError, 'file transfer'):
                    await self.route()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_incompatible_file_sender_cannot_remove_a_stale_ddi(self):
        # A transport with matching method names can still reject local XPC values.
        original = self.rsd.start_remote_service
        other = AsyncMock()

        def start(name):
            if self.rsd.routines[-1:] == ['get-nonce']:
                return other
            return original(name)

        self.rsd.inventory = [inventory('old'), inventory('old')]
        with (patch.object(self.rsd, 'start_remote_service', start),
              self.assertRaisesRegex(CryptexdError, 'file transfer')):
            await self.route()
        other.connect.assert_not_called()
        other.close.assert_awaited_once()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_unencodable_install_cannot_remove_a_stale_ddi(self):
        self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
        # An untyped integer cannot be encoded on the new XPC transport.
        self.manifest['BuildIdentities'][-1]['Cryptex1,Version'] = 1
        self.pin_manifest()
        with (patch.object(cryptex.CryptexdService, '_ticket', return_value=(TICKET, NONCE)),
              self.assertRaisesRegex(CryptexdError, 'announcement')):
            await self.route()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_failed_upload_connection_cannot_remove_a_stale_ddi(self):
        original = self.rsd.start_remote_service

        def start(name):
            channel = original(name)
            if self.rsd.routines[-1:] == ['get-nonce']:
                channel.connect.side_effect = ConnectionResetError()
            return channel

        self.rsd.inventory = [inventory('old'), inventory('old')]
        with patch.object(self.rsd, 'start_remote_service', start), self.assertRaises(ConnectionResetError):
            await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_upload_disconnect_during_final_lookup_preserves_stale_ddi(self):
        original = self.rsd.start_remote_service
        senders = []

        def start(name):
            channel = original(name)
            if self.rsd.routines[-1:] == ['get-nonce']:
                senders.append(channel)
                if len(senders) == 3:
                    senders[0].reader.feed_eof()
            return channel

        self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
        with patch.object(self.rsd, 'start_remote_service', start), self.assertRaises(ConnectionError):
            await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_stale_cleanup_must_be_confirmed_before_upload(self):
        for outcome in (inventory('old'), inventory('other'), {}):
            self.rsd.inventory = [inventory('old'), inventory('old'), outcome]
            with self.subTest(outcome=outcome), self.assertRaises(CryptexdError):
                await self.install()
            self.assertEqual(self.rsd.routines[-1], 'copy-installed')
            self.assertIsNone(self.rsd.install)
        self.assertEqual(self.rsd.routines.count('uninstall'), 3)

    async def test_ambiguous_stale_version_is_never_removed(self):
        duplicate = inventory('old')
        duplicate['remote-cryptex-array'] *= 2
        for entry in (duplicate, inventory(''), inventory('  '), inventory('old\0new'), {}):
            self.rsd.inventory = [inventory('old'), entry]
            with self.subTest(entry=entry), self.assertRaises(CryptexdError):
                await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def wire_install(self, *, concurrent_mount=False, reported_version='1.0'):
        # The selected USB dialer is the only replacement below RSD. Exercise
        # real discovery, raw shim check-ins, and the file sender together.
        from rsd_session import RemoteServiceDiscoveryService

        writers, shims, routines, uploads = [], [], [], []
        files = {'image': b'fake-image', 'trustcache': b'cache', 'im4m': TICKET,
                 'info': INFO, 'volumehash': b'hash-of-volume'}
        self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory(reported_version)]
        catalog = {
            'Properties': {**self.rsd.peer_info['Properties'],
                           'UniqueChipID': XpcUInt64Type(123456), 'ChipID': XpcUInt64Type(7654)},
            'Services': {
                MOUNTER: {'Port': '50100', 'Properties': {'UsesRemoteXPC': False}},
                SERVICE: {'Port': '50101', 'Properties': {'UsesRemoteXPC': True,
                                                          'Features': ['CryptexInstall', 'ReadIdentifiers']}},
            },
        }

        async def dial(host, port):
            self.assertEqual(host, 'fd00::2')
            if port == 50100:
                reader, writer = self.rsd.image_stream(checked_in=False)
                shims.append(writer)
                return reader, writer
            self.assertIn(port, (2222, 50101))
            reader = asyncio.StreamReader()
            writer = MagicMock(spec_set=asyncio.StreamWriter)
            writer.is_closing.return_value = False
            # The in-memory peer consumes each write synchronously.
            writer.transport.get_write_buffer_size.return_value = 0
            writer.get_extra_info.side_effect = lambda name, default=None: default
            writers.append(writer)
            writer.close.side_effect = reader.feed_eof
            reader.feed_data(SettingsFrame().serialize())
            if concurrent_mount and len(writers) == 6:
                # RSD, three queries, the upload sender and then cleanup.
                self.rsd.images = {'EntryList': [{'DiskImageType': 'Developer', 'IsMounted': True}]}
            announced = False
            buffer = None

            def reply(value):
                reader.feed_data(DataFrame(3, data=encode_frame(value)).serialize())

            def receive(data):
                nonlocal announced, buffer
                if data.startswith(b'PRI * HTTP/2.0'):
                    return
                frame, size = Frame.parse_frame_header(memoryview(data)[:9])
                self.assertEqual(size, len(data) - 9)
                if not isinstance(frame, DataFrame):
                    return
                frame.parse_body(memoryview(data)[9:])
                if frame.stream_id > 3:
                    self.assertTrue(announced)
                    number = len(uploads) + 1
                    self.assertEqual(frame.stream_id, 3 + 2 * number)
                    if buffer is None:
                        mark = decode_frame(frame.data)
                        self.assertTrue(mark.flags & XpcFlags.FILE_TX_STREAM_REQUEST)
                        self.assertEqual(mark.message_id, number)
                        buffer = bytearray()
                    else:
                        buffer.extend(frame.data)
                        if 'END_STREAM' in frame.flags:
                            uploads.append(bytes(buffer))
                            buffer = None
                            if number == len(files):
                                reply({'error': XpcInt64Type(0)})
                    return

                message = decode_frame(frame.data)
                request = message.payload
                if not request:
                    return
                if port == 2222:
                    self.assertEqual(request['MessageType'], 'Handshake')
                    reply(catalog)
                    return
                self.assertTrue(message.flags & XpcFlags.WANTING_REPLY)
                routine = request['routine']
                routines.append(routine)
                if routine == 'install':
                    self.assertFalse(announced)
                    for number, (name, content) in enumerate(files.items(), 1):
                        self.assertEqual(request['argv'][name], FileTransferType(len(content), number))
                    announced = True
                    return  # Reply only after all five file streams have ended.
                replies = {'read-personalization-id': self.rsd.chip, 'get-nonce': {'nonce': self.rsd.nonce},
                           'uninstall': {}}
                result = self.rsd.inventory.pop(0) if routine == 'copy-installed' else replies[routine]
                reply({'error': XpcInt64Type(0), 'argv': result})

            writer.write.side_effect = receive
            return reader, writer

        async with asyncio.timeout(5), RemoteServiceDiscoveryService(('fd00::2', 2222), open_connection=dial) as rsd:
            if concurrent_mount or reported_version != '1.0':
                with self.assertRaises(CryptexdError):
                    await self.route(rsd)
            else:
                await self.route(rsd)
            writers[0].close.assert_not_called()
            self.assertEqual(rsd.udid, self.rsd.udid)
        self.assertEqual(len(shims), 3 if concurrent_mount else 4)
        for writer in writers + shims:
            writer.close.assert_called_once()
            writer.wait_closed.assert_awaited_once()
        self.assertEqual(uploads, [] if concurrent_mount else list(files.values()))
        return routines, uploads

    async def test_wire_concurrent_mount_during_connect_blocks_cleanup(self):
        routines, uploads = await self.wire_install(concurrent_mount=True)
        self.assertEqual(routines, ['copy-installed', 'read-personalization-id', 'get-nonce', 'get-nonce',
                                    'copy-installed'])
        self.assertFalse(uploads)

    async def test_wire_stale_cleanup_and_five_transfers(self):
        routines, uploads = await self.wire_install()
        self.assertEqual(routines, ['copy-installed', 'read-personalization-id', 'get-nonce', 'get-nonce', 'copy-installed',
                                    'uninstall', 'get-nonce', 'copy-installed', 'install', 'copy-installed'])
        self.assertEqual(len(uploads), 5)

    async def test_wire_stale_version_returning_after_install_is_not_success(self):
        routines, uploads = await self.wire_install(reported_version='old')
        self.assertEqual(routines[-2:], ['install', 'copy-installed'])
        self.assertEqual(routines.count('uninstall'), 1)
        self.assertEqual(routines.count('install'), 1)
        self.assertEqual(uploads[3], INFO)

    async def test_only_unchanged_unmounted_ddi_is_replaced_by_version(self):
        self.rsd.inventory = [inventory('previous'), inventory('previous'), inventory(), inventory('1.0')]
        await self.install()
        self.assertEqual([item['argv'] for item in self.rsd.requests if item['routine'] == 'uninstall'],
                         [{'remote-cryptex-identifier': DDI, 'remote-cryptex-version': 'previous'}])

    async def test_nonce_changed_by_stale_cleanup_requires_fresh_ticket(self):
        self.rsd.inventory = [inventory('previous'), inventory('previous'), inventory(), inventory('1.0')]
        self.rsd.replacement_nonce = self.rsd.nonce.replace(NONCE, NONCE[::-1])
        fresh = cryptex_ticket(ticket_fields(nonce=NONCE[::-1]), signature=b'fresh-test-signature')
        with patch.object(cryptex, '_sign', side_effect=[TICKET, fresh]) as sign:
            await self.install()
        self.assertEqual([call.args[0]['Cryptex1,Nonce'] for call in sign.call_args_list], [NONCE, NONCE[::-1]])
        self.assertEqual(self.rsd.install['im4m'].transfer_size, len(fresh))
        self.assertEqual(self.rsd.transfer.await_args_list[2].args, (3, fresh))

    async def test_concurrent_mount_during_signing_is_preserved(self):
        self.rsd.inventory = [inventory('old'), inventory('old')]

        async def sign(tags):
            self.rsd.lookup = {'ImageSignature': b'other client'}
            return TICKET

        with patch.object(cryptex, '_sign', sign), self.assertRaises(AlreadyMountedError):
            await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_changed_installed_version_is_not_removed(self):
        self.rsd.inventory = [inventory('old'), inventory('changed')]
        with self.assertRaises(CryptexdError):
            await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_rsd_identity_change_after_tss_stops_before_upload(self):
        async def sign(tags):
            self.rsd.peer_info['Properties']['UniqueChipID'] += 1
            return TICKET

        with patch.object(cryptex, '_sign', sign), self.assertRaises(CryptexdError):
            await self.install()
        self.assertEqual(self.rsd.routines[-1], 'get-nonce')
        self.assertIsNone(self.rsd.install)

    async def test_identity_change_while_reading_nonce_stops_before_tss(self):
        self.rsd.inventory = [inventory('old')]
        service = cryptex.CryptexdService(self.rsd)
        read_nonce = service._nonce

        async def changed(identity):
            nonce = await read_nonce(identity)
            self.rsd.peer_info['Properties']['UniqueChipID'] += 1
            return nonce

        with patch.object(service, '_nonce', changed), self.assertRaisesRegex(CryptexdError, 'identity changed'):
            await service.auto_install_ddi(self.root)
        self.connect.assert_not_called()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_unsupported_identifiers_stop_before_any_service_is_opened(self):
        error = DeviceFeatureNotSupportedError('ReadIdentifiers')
        self.rsd.features.side_effect = [None, error]
        with self.assertRaises(DeviceFeatureNotSupportedError):
            await self.install()
        self.assertFalse(self.rsd.connections)
        self.connect.assert_not_called()

    async def test_mismatched_peer_or_chip_never_reaches_tss(self):
        props = self.rsd.peer_info['Properties']
        for bad in ({'UniqueDeviceID': 'other'}, {'UniqueChipID': 88}, {'ChipID': 33}, {'OSVersion': '26.0'}):
            self.rsd.inventory = [inventory()]
            with patch.dict(props, bad), self.assertRaises(CryptexdError):
                await self.install()
        for bad in ({'img4_chip_cpro': 2}, {'img4_chip_chip': True}, {'img4_chip_ecid': '123456'}):
            self.rsd.inventory = [inventory()]
            with patch.dict(self.rsd.chip, bad), self.assertRaises(CryptexdError):
                await self.install()
        self.connect.assert_not_called()
        self.assertIsNone(self.rsd.install)

    async def test_invalid_nonce_length_or_type_cannot_be_signed(self):
        good = self.rsd.nonce
        for bad in (good[:-1], good + b'0', good[:-4] + (49).to_bytes(4, 'little'), 'x' * 56):
            self.rsd.nonce = bad
            self.rsd.inventory = [inventory()]
            with self.assertRaises(CryptexdError):
                await self.install()
        self.connect.assert_not_called()

    async def test_reject_tss_errors_without_removing_stale_image(self):
        good = plistlib.dumps({'Cryptex1,Ticket': TICKET})
        duplicate = good.replace(b'</dict>', b'<key>Cryptex1,Ticket</key><data>YWJj</data></dict>')
        for status, reply in [(302, SUCCESS + good), (200, b'STATUS=7' + SUCCESS[8:] + good),
                              (200, SUCCESS.replace(b'SUCCESS', b'FAILED') + good), (200, SUCCESS + duplicate),
                              (200, SUCCESS + plistlib.dumps({'Error': 'rejected', 'Cryptex1,Ticket': TICKET})),
                              (200, SUCCESS + b'bad plist'), (200, SUCCESS + plistlib.dumps({'ApImg4Ticket': TICKET})),
                              (200, SUCCESS + plistlib.dumps({'Cryptex1,Ticket': b''})),
                              (200, SUCCESS + plistlib.dumps({'Cryptex1,Ticket': 'invalid'}))]:
            self.rsd.inventory = [inventory('old')]
            self.status, self.reply = status, reply
            self.connect.reset_mock()
            with self.subTest(status=status, size=len(reply)), self.assertRaises(TSSError):
                await self.install()
            self.connect.assert_awaited_once()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)
        self.assertFalse(self.events)

    async def test_invalid_im4m_stops_before_uninstall_or_file_announcement(self):
        swapped = ticket_fields()
        swapped['gtcd'], swapped['gtgv'] = swapped['gtgv'], swapped['gtcd']
        for value in (b'x', TICKET[:-1], TICKET + b'x', im4m(), cryptex_ticket(swapped),
                      cryptex_ticket(ticket_fields(ecid=8)), cryptex_ticket(ticket_fields(nonce=NONCE[::-1])),
                      cryptex_ticket(ticket_fields(info=b'other')), cryptex_ticket(certificate=b'not a certificate')):
            self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
            self.reply = SUCCESS + plistlib.dumps({'Cryptex1,Ticket': value})
            with self.subTest(size=len(value)), self.assertRaises(TSSError):
                await self.install()
            self.assertEqual(self.rsd.routines[-1], 'get-nonce')
            self.assertNotIn('uninstall', self.rsd.routines)
            self.assertIsNone(self.rsd.install)
            self.rsd.transfer.assert_not_called()
            self.assertFalse(self.events)

    async def test_unverified_ticket_from_signer_cannot_start_a_cold_upload(self):
        with patch.object(cryptex, '_sign', return_value=b'x'), self.assertRaises(TSSError):
            await self.route()
        self.assertIsNone(self.rsd.install)
        self.rsd.transfer.assert_not_called()

    async def test_nonce_changed_during_signing_stops_before_either_write(self):
        async def sign(request):
            self.rsd.nonce = self.rsd.nonce.replace(NONCE, NONCE[::-1])
            return TICKET

        for old in ('old', None):
            self.rsd.inventory = [inventory(old), inventory(old), inventory(), inventory('1.0')]
            self.rsd.nonce = b'ab' + NONCE + b'cd' + (48).to_bytes(4, 'little')
            with patch.object(cryptex, '_sign', sign), self.assertRaisesRegex(CryptexdError, 'nonce changed'):
                await self.install()
            self.assertNotIn('uninstall', self.rsd.routines)
            self.assertIsNone(self.rsd.install)
            self.rsd.transfer.assert_not_called()

    async def test_nonce_change_cannot_reuse_the_old_ticket_after_cleanup(self):
        self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
        self.rsd.replacement_nonce = self.rsd.nonce.replace(NONCE, NONCE[::-1])
        with self.assertRaises(TSSError):
            await self.install()
        self.assertEqual(self.connect.await_count, 2)
        self.assertEqual(self.rsd.routines.count('uninstall'), 1)
        self.assertIsNone(self.rsd.install)
        self.rsd.transfer.assert_not_called()
        self.assertFalse(self.events)

    def test_im4m_boundaries_and_certificate_envelope(self):
        from asn1crypto import parser
        tags = cryptex._ticket_request(self.manifest['BuildIdentities'][-1], 7654, 123456, True, NONCE)
        ddi_ticket.check_cryptex_ticket(TICKET, tags)
        # A sequence of DER certificates can also carry the certificate directly.
        content = parser.parse(TICKET)[4]
        octets = parser.emit(0, 1, 16, parser.emit(0, 0, 4, CERTIFICATE))
        self.assertTrue(content.endswith(octets))
        direct = parser.emit(0, 1, 16, content[:-len(octets)] + parser.emit(0, 1, 16, CERTIFICATE))
        ddi_ticket.check_cryptex_ticket(direct, tags)
        for end in range(len(TICKET)):
            with self.subTest(end=end), self.assertRaises(ddi_ticket.TicketError):
                ddi_ticket.check_cryptex_ticket(TICKET[:end], tags)
        for value in (None, bytearray(TICKET), TICKET * 2, bytes((1 << 20) + 1),
                      TICKET.replace(b'IM4M', b'IM4P'), TICKET.replace(b'ginf', b'gtcd'),
                      cryptex_ticket(signature=b''), cryptex_ticket(certificate=None),
                      cryptex_ticket(certificate=CERTIFICATE[:-1])):
            with self.assertRaises(ddi_ticket.TicketError):
                ddi_ticket.check_cryptex_ticket(value, tags)

    def test_required_ticket_bindings_and_conflicts(self):
        tags = cryptex._ticket_request(self.manifest['BuildIdentities'][-1], 7654, 123456, True, NONCE)
        base = ticket_fields()
        complete = {**base['MANP'], 'ECID': 123456, 'CHIP': 0xff10, 'CPRO': True}
        for device in (complete, {'ECID': 123456, 'BNCH': NONCE}):
            ddi_ticket.check_cryptex_ticket(cryptex_ticket({**base, 'MANP': device}), tags)
        bad = [{key: value for key, value in base.items() if key != omit} for omit in base]
        for key in ('ginf', 'gtcd', 'gtgv'):
            bad.extend([{**base, key: {'DGST': bytes(48)}}, {**base, key: {'DGST': b'x'}},
                        {**base, key: list(base[key].items()) * 2}])
        bad.extend([{**base, 'MANP': {'BNCH': NONCE}}, {**base, 'MANP': {'ECID': 123456}},
                    {**base, 'MANP': list(complete.items()) * 2}, {**base, 'gdmg': base['ginf']},
                    list(base.items()) * 2])
        for key, value in [('UDID', b'x' * 16), ('BNCH', b'x' * 48), ('CHIP', 1), ('CPRO', False),
                           ('ECID', 0), ('ECID', b'123456')]:
            bad.append({**base, 'MANP': {**complete, key: value}})
        for index, fields in enumerate(bad):
            with self.subTest(index=index), self.assertRaises(ddi_ticket.TicketError):
                ddi_ticket.check_cryptex_ticket(cryptex_ticket(fields), tags)

    async def test_reject_oversized_signing_response(self):
        self.rsd.inventory = [inventory('old')]
        with patch.object(ddi_ticket, '_MAX_RESPONSE', len(self.reply) - 1), self.assertRaises(TSSError):
            await self.install()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_signing_failure_or_cancellation_never_retries_or_removes_a_ddi(self):
        for error, expected in [(ssl.SSLCertVerificationError('private'), TSSError),
                                (TimeoutError('private'), TimeoutError),
                                (asyncio.CancelledError(), asyncio.CancelledError)]:
            self.rsd.inventory = [inventory('old')]
            self.connect.reset_mock()
            self.connect.side_effect = error
            with self.subTest(expected=expected), self.assertRaises(expected) as caught:
                await self.install()
            self.assertNotIn('private', str(caught.exception))
            self.connect.assert_awaited_once()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_cancel_during_ticket_read_closes_tls_and_keeps_the_ddi(self):
        self.rsd.inventory = [inventory('old')]
        reader = asyncio.StreamReader()
        writer = MagicMock(spec_set=asyncio.StreamWriter)
        sent = asyncio.Event()
        writer.drain.side_effect = sent.set
        self.connect.side_effect = None
        self.connect.return_value = reader, writer
        task = asyncio.create_task(self.install())
        try:
            await asyncio.wait_for(sent.wait(), 5)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.connect.assert_awaited_once()
        writer.close.assert_called_once_with()
        writer.wait_closed.assert_awaited_once_with()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    def test_reject_empty_or_oversized_file_before_reading(self):
        candidate = self.root / 'Image.dmg'
        self.assertEqual(cryptex._read(candidate, 10), b'fake-image')
        with self.assertRaises(CryptexdError):
            cryptex._read(candidate, 9)
        candidate.write_bytes(b'')
        with self.assertRaises(CryptexdError):
            cryptex._read(candidate, 10)

    def test_matching_digest_does_not_allow_symlinks(self):
        candidate = self.root / 'Image.dmg'
        source = candidate.rename(self.root / 'renamed')
        try:
            candidate.symlink_to(source)
        except OSError as error:
            self.skipTest(f'Symlinks unavailable: {error}')
        with self.assertRaises(CryptexdError):
            cryptex._load_restore(self.root)

    async def test_reverify_manifest_and_every_payload_after_cache_handoff(self):
        for path in self.root.iterdir():
            original = path.read_bytes()
            path.write_bytes(bytes([original[0] ^ 1]) + original[1:])
            self.rsd.inventory = [inventory()]
            with self.subTest(file=path.name), self.assertRaises(CryptexdError):
                await self.install()
            path.write_bytes(original)
        self.connect.assert_not_called()
        self.assertIsNone(self.rsd.install)

    def test_reject_path_redirection_personalization_change_and_duplicate_identity(self):
        identity = self.manifest['BuildIdentities'][-1]
        info = identity['Manifest']['Cryptex1,GenericTrustCache']['Info']
        for change in ({'Path': '../alternate'}, {'Personalize': False}):
            with patch.dict(info, change):
                self.pin_manifest()
                with self.assertRaises(CryptexdError):
                    cryptex._load_restore(self.root)
        self.manifest['BuildIdentities'].append(identity)
        self.pin_manifest()
        with self.assertRaises(CryptexdError):
            cryptex._load_restore(self.root)

    async def test_disconnect_or_cancel_stops_at_first_unsent_file(self):
        for error, position in [(ConnectionResetError(), 1), (asyncio.CancelledError(), 3), (TimeoutError(), 5)]:
            self.rsd.inventory = [inventory(), inventory()]
            self.rsd.install = None
            self.rsd.transfer.reset_mock()
            self.rsd.transfer.side_effect = [None] * (position - 1) + [error]
            self.events.clear()
            with self.assertRaises(type(error)):
                await self.install()
            self.assertEqual(self.rsd.transfer.await_count, position)
            self.assertEqual(len(self.events), position)
            self.assertLess(*self.events[-1])
        self.rsd.receive.assert_not_called()

    async def test_no_completion_on_rejection_or_missing_ack(self):
        for response in ({'cferr': {'cferr_code': 5}}, {'error': 1}, {'error': False}, {'progress': 100},
                         {'error': 0, 'argv': {'progress': 100}}, None):
            self.rsd.install = None
            self.rsd.receive.return_value = response
            self.rsd.inventory = [inventory(), inventory()]
            self.events.clear()
            with self.assertRaises(CryptexdError):
                await self.install()
            self.assertEqual(len(self.events), 5)
            self.assertLess(*self.events[-1])

    async def test_success_ack_without_ddi_in_inventory_is_incomplete(self):
        self.rsd.inventory = [inventory(), inventory(), inventory('1.0', 'unrelated')]
        with self.assertRaises(CryptexdError):
            await self.install()
        self.assertEqual(self.rsd.routines[-1], 'copy-installed')
        self.assertLess(*self.events[-1])

    async def test_success_ack_with_another_ddi_version_never_completes_or_retries(self):
        for version in ('0.9', '9.9', '1.0.0', '2.0'):
            self.rsd.inventory = [inventory(), inventory(), inventory(version)]
            self.rsd.install = None
            self.rsd.transfer.reset_mock()
            self.events.clear()
            with self.subTest(version=version):
                with self.assertRaises(CryptexdError):
                    await self.install()
                self.assertEqual(self.rsd.routines[-1], 'copy-installed')
                self.assertEqual(self.rsd.transfer.await_count, 5)
                self.assertNotIn('uninstall', self.rsd.routines)
                self.assertEqual(len(self.events), 5)
                self.assertLess(*self.events[-1])

    async def test_confirm_only_the_version_of_the_uploaded_info_plist(self):
        info = plistlib.dumps({'CFBundleIdentifier': DDI, 'CFBundleVersion': '3.4.5', 'Version': '6.7'})
        self.pin_info(info)
        self.rsd.inventory = [inventory(), inventory(), inventory('3.4.5')]
        self.assertEqual(await self.install(), (DDI, '3.4.5'))
        self.assertEqual(self.rsd.install['cryptex1-properties']['Cryptex1,Version'], '1.0')
        self.assertEqual(self.rsd.transfer.await_args_list[3].args, (4, info))
        self.assertEqual(self.events[-1][0], self.events[-1][1])

    async def test_personalization_or_package_version_cannot_substitute_for_bundle_version(self):
        self.pin_info(plistlib.dumps({'CFBundleIdentifier': DDI, 'CFBundleVersion': '3.4.5', 'Version': '6.7'}))
        for version in ('1.0', '6.7'):
            self.rsd.inventory = [inventory(), inventory(), inventory(version)]
            self.rsd.install = None
            self.events.clear()
            with self.subTest(version=version):
                with self.assertRaises(CryptexdError):
                    await self.install()
                self.assertLess(*self.events[-1])

    async def test_matching_version_from_a_changed_peer_never_completes(self):
        service = cryptex.CryptexdService(self.rsd)
        read_installed = service._installed

        async def changed():
            record = await read_installed()
            if self.rsd.install is not None:
                self.rsd.peer_info['Properties']['UniqueChipID'] += 1
            return record

        with patch.object(service, '_installed', changed), self.assertRaisesRegex(CryptexdError, 'identity changed'):
            await service.auto_install_ddi(self.root, progress=lambda count, total: self.events.append((count, total)))
        self.assertLess(*self.events[-1])

    async def test_unconfirmed_info_identity_cannot_sign_remove_or_upload(self):
        duplicate = plistlib.dumps(plistlib.loads(INFO)).replace(
            b'</dict>', b'<key>CFBundleVersion</key><string>1.0</string></dict>')
        bad = [b'info', duplicate, plistlib.dumps([]), plistlib.dumps({'CFBundleVersion': '1.0'}),
               plistlib.dumps({'CFBundleIdentifier': DDI, 'Version': '1.0'}),
               plistlib.dumps({'CFBundleIdentifier': 'other', 'CFBundleVersion': '1.0'})]
        for value in (1, '', '   ', ' 1.0', '1.0\n'):
            bad.append(plistlib.dumps({'CFBundleIdentifier': DDI, 'CFBundleVersion': value}))
        for index, data in enumerate(bad):
            self.pin_info(data)
            self.rsd.inventory = [inventory('old'), inventory('old'), inventory(), inventory('1.0')]
            with self.subTest(case=index), self.assertRaises(CryptexdError):
                await self.install()
        self.connect.assert_not_called()
        self.assertNotIn('uninstall', self.rsd.routines)
        self.assertIsNone(self.rsd.install)

    async def test_cancel_while_waiting_for_ack_closes_channel_without_retry(self):
        waiting = asyncio.Event()

        async def blocked():
            waiting.set()
            await asyncio.Future()

        self.rsd.receive.side_effect = blocked
        task = asyncio.create_task(self.install())
        try:
            await asyncio.wait_for(waiting.wait(), 5)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.assertEqual(self.rsd.transfer.await_count, 5)
        self.assertLess(*self.events[-1])
        self.assertEqual(len(self.rsd.inventory), 1)


if __name__ == '__main__':
    unittest.main()
