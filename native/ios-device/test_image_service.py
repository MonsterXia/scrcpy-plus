"""In-memory image service, synthetic IM4M and an offline TSS transport."""
import asyncio
import hashlib
import plistlib
import struct
import subprocess
import sys
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from asn1 import Classes, Encoder, Numbers

import ddi_images
import ddi_ticket
import image_service as images
from rsd_session import _ServiceStream
import usb_services as usb


SERVICE = 'com.apple.mobile.mobile_image_mounter'
COMPLETE = {'Status': 'Complete'}
EMPTY = {**COMPLETE, 'ImageSignature': []}
IDS = {'BoardId': 14, 'ChipID': 0x8140, 'UniqueChipID': 12345678, 'SecurityDomain': 1,
       'Ap,SikaFuse': 1, 'CertificateProductionStatus': True}
DATA = bytes(range(256)) * 2051
TRUST = b'synthetic trust cache'
IMAGE_HASH = hashlib.sha384(DATA).digest()
TRUST_HASH = hashlib.sha384(TRUST).digest()
LEGACY_PINS = tuple(hashlib.sha1(b'blob %d\0' % len(body) + body).hexdigest()
                    for body in (DATA, b'detached'))


def build():
    rules = [{'Conditions': {condition: True, 'ApRequiresImage4': True}, 'Actions': {key: True}}
             for condition, key in [('ApCurrentProductionMode', 'EPRO'), ('ApRawSecurityMode', 'ESEC')]]
    return {'BuildIdentities': [
        {'ApBoardID': '0x0E', 'ApChipID': '0x8100', 'Manifest': {'PersonalizedDMG': {}}},
        {'ApBoardID': '0x0E', 'ApChipID': '0x8140', 'ApSecurityDomain': '0x01', 'Manifest': {
            'PersonalizedDMG': {'Digest': IMAGE_HASH, 'Trusted': True, 'Name': 'DeveloperDiskImage'},
            'LoadableTrustCache': {'Digest': TRUST_HASH, 'Trusted': True, 'Info': {'RestoreRequestRules': rules}},
        }},
        {'Cryptex1,ChipID': '0xFF10', 'Manifest': {'Cryptex1,SystemOS': {}}},
    ]}


def ticket(image=IMAGE_HASH, trust=TRUST_HASH, ecid=12345678, board=14, chip=0x8140, *,
           body=None, signature=b'synthetic-signature', certificate=b'fixture'):
    # A DER manifest with test payloads and no real signature or certificate.
    enc = Encoder()
    enc.start()

    def fields(values):
        entries = values.items() if isinstance(values, dict) else values
        for key, value in entries:
            enc.enter(int.from_bytes(key.encode(), 'big'), Classes.Private)
            enc.enter(Numbers.Sequence)
            enc.write(key, Numbers.IA5String)
            if isinstance(value, (dict, list)):
                enc.enter(Numbers.Set)
                fields(value)
                enc.leave()
            else:
                enc.write(value)
            enc.leave()
            enc.leave()

    enc.enter(Numbers.Sequence)
    enc.write('IM4M', Numbers.IA5String)
    enc.write(0)
    enc.enter(Numbers.Set)
    if body is None:
        body = {'MANB': {'MANP': {'ECID': ecid, 'BORD': board, 'CHIP': chip},
                         'pddi': {'DGST': image}, 'ltrs': {'DGST': trust}}}
    fields(body)
    enc.leave()
    enc.write(signature)
    enc.enter(Numbers.Sequence)
    if isinstance(certificate, tuple):
        enc.enter(Numbers.Sequence)
        for part in certificate:
            enc.write(part)
        enc.leave()
    elif certificate is not None:
        enc.write(certificate)
    enc.leave()
    enc.leave()
    return enc.output()


class TicketTests(unittest.TestCase):
    digests = {'PersonalizedDMG': IMAGE_HASH, 'LoadableTrustCache': TRUST_HASH}

    def check(self, value, ecid=12345678, board=14, chip=0x8140):
        images._check_ticket(value, self.digests, ecid, board, chip)

    def test_device_and_payload_fields_are_named_and_order_independent(self):
        ecid = (1 << 64) - 1
        body = {'MANB': {'ltrs': {'DGST': TRUST_HASH, 'ESEC': True},
                         'MANP': {'CHIP': 0x8140, 'CPRO': True, 'BORD': 14, 'ECID': ecid},
                         'meta': {'EPRO': True},
                         'rdsk': {'EPRO': True, 'DGST': IMAGE_HASH}}}
        self.check(ticket(body=body, certificate=(b'opaque', 1)), ecid)
        self.check(ticket(body=body), ecid, None, None)
        self.check(ticket(body={'MANB': {**body['MANB'], 'MANP': {'ECID': ecid}}}), ecid, None, None)

    def test_device_or_digest_mismatch(self):
        for args in ({'board': 0}, {'chip': 1}, {'ecid': 42}, {'image': TRUST_HASH}, {'trust': IMAGE_HASH},
                     {'image': TRUST_HASH, 'trust': IMAGE_HASH}, {'image': IMAGE_HASH[:-1]}, {'trust': TRUST_HASH + b'x'}):
            with self.subTest(fields=list(args)), self.assertRaises(images.ImageServiceError):
                self.check(ticket(**args))

    def test_duplicate_or_missing_fields_and_wrong_nesting(self):
        device = {'ECID': 12345678, 'CHIP': 0x8140, 'BORD': 14}
        payload = {'DGST': IMAGE_HASH}
        parts = {'MANP': device, 'pddi': payload, 'ltrs': {'DGST': TRUST_HASH}}
        bodies = [
            [('MANB', parts), ('MANB', parts)],
            {'MANB': [('MANP', device), *parts.items()]},
            {'MANB': [('pddi', {'DGST': TRUST_HASH}), *parts.items()]},
            {'MANB': {**parts, 'MANP': [('ECID', 1), *device.items()]}},
            {'MANB': {**parts, 'pddi': [('DGST', TRUST_HASH), ('DGST', IMAGE_HASH)]}},
            {'MANB': {**parts, 'ltrs': [('DGST', TRUST_HASH), ('DGST', TRUST_HASH)]}},
            {'MANB': {**parts, 'MANP': {'ECID': 12345678}}},
            {'MANB': {**parts, 'pddi': {'HASH': IMAGE_HASH}}},
            {'MANB': {**parts, 'ltrs': {'DGST': {'DGST': TRUST_HASH}}}},
            {'MANB': {**parts, 'MANP': {**device, 'DGST': IMAGE_HASH}, 'pddi': {'DGST': TRUST_HASH}}},
            {'MANB': {**parts, 'MANP': {**device, 'ECID': b'12345678'}}},
            *[{'MANB': {k: v for k, v in parts.items() if k != omit}} for omit in parts],
        ]
        for index, body in enumerate(bodies):
            with self.subTest(index=index), self.assertRaises(images.ImageServiceError):
                self.check(ticket(body=body))

    def test_wrong_tag_class_name_and_empty_signature_or_certificates(self):
        valid = ticket()
        for index, value in enumerate([
                valid.replace(b'IM4M', b'IM4P'), valid.replace(b'\x16\x04IM4M', b'\x04\x04IM4M'),
                valid.replace(b'\xff', b'\xbf', 1), valid.replace(b'pddi', b'rdsk'),
                valid.replace(b'DGST\x04', b'DGST\x16', 1), ticket(signature=b''), ticket(signature=42),
                ticket(certificate=None), ticket(certificate=b''), ticket(certificate=()), ticket(certificate=1)]):
            with self.subTest(index=index), self.assertRaises(images.ImageServiceError):
                self.check(value)

    def test_lengths_truncation_trailing_data_and_noncanonical_integers(self):
        valid = ticket()
        self.assertEqual(valid[:2], b'\x30\x82')
        for end in range(len(valid)):
            with self.subTest(end=end), self.assertRaises(images.ImageServiceError):
                self.check(valid[:end])
        for index, value in enumerate([
                None, bytearray(valid), valid + b'\0', valid + valid, b'\x30' * ((1 << 20) + 1),
                b'\x30\x83\0' + valid[2:], b'\x30\x80' + valid[4:] + b'\0\0',
                valid.replace(b'DGST\x04\x30', b'DGST\x04\x31', 1),
                valid.replace(b'DGST\x04\x30', b'DGST\x04\x2f', 1),
                valid.replace(b'\xff', b'\xff' * 6, 1), ticket(ecid=-1), ticket(ecid=1 << 64)]):
            with self.subTest(index=index), self.assertRaises(images.ImageServiceError):
                self.check(value)
        padded = ticket(ecid=128).replace(b'ECID\x02\x02\x00\x80', b'ECID\x02\x02\x00\x01')
        with self.assertRaises(images.ImageServiceError):
            self.check(padded, ecid=1)

    def test_ticket_size_and_field_count_limits(self):
        # Keep the same three-octet long length for the signature and root.
        overhead = len(ticket(signature=bytes(65536))) - 65536
        self.check(ticket(signature=bytes((1 << 20) - overhead)))
        with self.assertRaises(images.ImageServiceError):
            self.check(ticket(signature=bytes((1 << 20) - overhead + 1)))
        device = {'ECID': 12345678, 'CHIP': 0x8140, 'BORD': 14}
        device.update({f'X{i:03}': True for i in range(125)})
        body = {'MANB': {'MANP': device, 'pddi': {'DGST': IMAGE_HASH}, 'ltrs': {'DGST': TRUST_HASH}}}
        self.check(ticket(body=body))
        device['X125'] = True
        with self.assertRaises(images.ImageServiceError):
            self.check(ticket(body=body))

    def test_no_image_or_compression_package_imported(self):
        code = """
import sys
blocked = ('pyimg4', 'pylzss', 'lzss')
def audit(event, args):
    if event == 'import' and args[0].startswith(blocked):
        raise AssertionError(args[0])
    if event in ('socket.connect', 'socket.getaddrinfo'):
        raise AssertionError(event)
sys.addaudithook(audit)
from test_image_service import TicketTests, ticket
TicketTests().check(ticket())
assert not any(name.startswith(blocked) for name in sys.modules)
"""
        subprocess.run([sys.executable, '-B', '-c', code], cwd=Path(__file__).parent, timeout=15, check=True)


class Channel:
    """Decode framed plists and exactly ImageSize unframed bytes on one stream."""

    def __init__(self, server):
        self.server = server
        self.reader = asyncio.StreamReader()
        self.writer = self
        self.pending = 0
        self.closed = False

    def is_closing(self):
        return self.closed or len(self.server.blocks) == self.server.disconnect_after

    def write(self, data):
        if self.closed:
            raise AssertionError('used closed service')
        if self.pending:
            self.pending -= len(data)
            if self.pending < 0:
                raise AssertionError('too much image data')
            self.server.blocks.append(data)
            if self.pending:
                return
            command = 'body'
        else:
            if struct.unpack('>I', data[:4])[0] != len(data) - 4:
                raise AssertionError('invalid plist framing')
            request = plistlib.loads(data[4:])
            if request.get('Request') == 'RSDCheckin':
                self.server.checkins.append(request)
                for frame in self.server.shim_replies:
                    self.respond(frame)
                return
            command = request['Command']
            self.server.requests.append(request)
            if command == 'ReceiveBytes':
                self.pending = request['ImageSize']
        response = self.server.replies[command]
        if isinstance(response, list):
            response = response.pop(0)
        self.respond(response)

    def respond(self, response):
        if isinstance(response, BaseException):
            raise response
        if response is None:
            self.reader.feed_data(b'\0\0\0\x20incomplete')
            self.reader.feed_eof()
            return
        payload = plistlib.dumps(response, fmt=plistlib.FMT_BINARY)
        self.reader.feed_data(struct.pack('>I', len(payload)) + payload)

    async def drain(self):
        await asyncio.sleep(0)

    async def close(self):
        if self.closed:
            raise AssertionError('closed twice')
        self.closed = True


class Server:
    def __init__(self, version='17.0'):
        self.product_version = version
        self.requests = []
        self.blocks = []
        self.opened = []
        self.channels = []
        self.disconnect_after = None
        self.checkins = []
        self.shim_replies = [{'Request': 'RSDCheckin'}, {'Request': 'StartService'}]
        self.replies = {
            'LookupImage': EMPTY, 'CopyDevices': {'EntryList': []},
            'QueryDeveloperModeStatus': {'DeveloperModeStatus': True},
            'QueryPersonalizationManifest': {'ImageSignature': ticket()},
            'QueryPersonalizationIdentifiers': {'PersonalizationIdentifiers': IDS},
            'QueryNonce': {'PersonalizationNonce': b'z' * 32},
            'ReceiveBytes': {'Status': 'ReceiveBytesAck'}, 'body': COMPLETE, 'MountImage': COMPLETE,
        }

    async def start_lockdown_service(self, name):
        if self.channels and not self.channels[-1].closed:
            raise AssertionError('previous service was not released')
        self.opened.append(name)
        self.channels.append(Channel(self))
        return self.channels[-1]

    @property
    def commands(self):
        return [r['Command'] for r in self.requests]


class QueuedChannel(Channel):
    """Expose independent Python and native queues until a selected reply is consumed."""

    def __init__(self, server, early=None, queue=None):
        super().__init__(server)
        self.early, self.queue = early, queue
        self.events = []
        self.transport = Mock()
        self.transport.abort.side_effect = lambda: self.events.append('abort')
        self.transport.get_write_buffer_size.side_effect = lambda: self._pending('python')

    def _pending(self, queue):
        return 7 if self.queue == queue and self.command == self.early else 0

    def get_extra_info(self, name, default=None):
        return self._pending('native') if name == 'usb_pending_bytes' else default

    def write(self, data):
        if self.pending:
            self.command = 'body'
        else:
            request = plistlib.loads(data[4:])
            self.command = request.get('Command', request.get('Request'))
        super().write(data)

    async def close(self):
        self.events.append('close')
        await super().close()


class ImageTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.dmg, self.manifest, self.trust, self.sig = [root / name for name in ('dmg', 'plist', 'trust', 'sig')]
        self.dmg.write_bytes(DATA)
        self.manifest.write_bytes(plistlib.dumps(build()))
        digest = hashlib.sha256(self.manifest.read_bytes()).hexdigest()
        self.enterContext(patch.object(images, '_MANIFEST_SHA256', digest))
        self.trust.write_bytes(TRUST)
        self.sig.write_bytes(b'detached')
        self.enterContext(patch.dict(ddi_images._DEVELOPER_BLOBS,
                                     dict.fromkeys(('13.7', '16.4', '16.7'), LEGACY_PINS)))
        self.server = Server()
        self.tss = self.enterContext(patch.object(ddi_ticket, 'fetch_ticket', return_value=ticket()))

    def assert_no_upload(self, server):
        self.assertNotIn('ReceiveBytes', server.commands)
        self.assertNotIn('MountImage', server.commands)
        self.assertEqual(server.blocks, [])

    async def mount(self, server, legacy=False):
        mounter = images.DeveloperDiskImageMounter if legacy else images.PersonalizedImageMounter
        files = (self.dmg, self.sig) if legacy else (self.dmg, self.manifest, self.trust)
        try:
            async with mounter(lockdown=server) as service:
                await service.mount(*files)
        finally:
            self.assertTrue(all(c.closed for c in server.channels))

    async def test_cached_manifest_on_rsd_uses_same_provider_and_exact_bytes(self):
        server = self.server
        server.product_version = '26.4'
        server.ecid = IDS['UniqueChipID']
        server.start_remote_service = AsyncMock()
        await self.mount(server)
        self.assertEqual(server.opened, [SERVICE + '.shim.remote'])
        server.start_remote_service.assert_not_called()
        self.tss.assert_not_called()
        self.assertEqual(server.commands, [
            'LookupImage', 'CopyDevices', 'QueryDeveloperModeStatus', 'QueryPersonalizationManifest',
            'LookupImage', 'CopyDevices', 'ReceiveBytes', 'LookupImage', 'CopyDevices', 'MountImage'])
        self.assertEqual(server.requests[3], {
            'Command': 'QueryPersonalizationManifest', 'ImageType': 'DeveloperDiskImage',
            'PersonalizedImageType': 'DeveloperDiskImage', 'ImageSignature': IMAGE_HASH})
        common = {'ImageType': 'Personalized', 'ImageSignature': ticket()}
        self.assertEqual(server.requests[6], {'Command': 'ReceiveBytes', 'ImageSize': len(DATA), **common})
        self.assertEqual(server.requests[-1], {'Command': 'MountImage', 'ImageTrustCache': TRUST, **common})
        self.assertGreater(len(server.blocks), 1)
        self.assertEqual(b''.join(server.blocks), DATA)

    async def test_cold_ticket_reconnects_on_same_usb_and_submits_only_matched_components(self):
        server = self.server
        server.replies['QueryPersonalizationManifest'] = {
            'Error': 'InternalError', 'DetailedError': 'No cached manifest (personalization required).'}
        await self.mount(server)
        self.assertEqual(server.opened, [SERVICE, SERVICE])
        self.assertEqual(server.requests[6:8], [
            {'Command': 'QueryPersonalizationIdentifiers'},
            {'Command': 'QueryNonce', 'PersonalizedImageType': 'DeveloperDiskImage'}])
        self.tss.assert_awaited_once()
        tags = self.tss.call_args.args[0]
        component = {'Trusted': True, 'EPRO': True, 'ESEC': True}
        self.assertEqual({k: v for k, v in tags.items() if k not in ('@UUID', '@HostPlatformInfo', '@VersionInfo')}, {
            '@ApImg4Ticket': True, '@BBTicket': True, 'ApECID': 12345678, 'Ap,SikaFuse': 1,
            'ApBoardID': 14, 'ApChipID': 0x8140, 'ApNonce': b'z' * 32, 'ApSecurityDomain': 1,
            'SepNonce': bytes(20), 'ApProductionMode': True, 'ApSecurityMode': True, 'UID_MODE': False,
            'PersonalizedDMG': {**component, 'Name': 'DeveloperDiskImage', 'Digest': IMAGE_HASH},
            'LoadableTrustCache': {**component, 'Digest': TRUST_HASH},
        })
        self.assertEqual(server.requests[-1]['ImageSignature'], ticket())
        self.assertEqual(b''.join(server.blocks), DATA)

    def remote_server(self, *, ecid=IDS['UniqueChipID'], chip=IDS['ChipID']):
        server = Server('27.2')
        server.udid = 'synthetic-peer'
        server.start_remote_service = AsyncMock()
        server.peer_info = {'Properties': {
            'UniqueDeviceID': server.udid, 'OSVersion': server.product_version,
            'UniqueChipID': ecid, 'ChipID': chip,
        }}
        return server

    async def prepare_runner(self, server, properties):
        from contextlib import nullcontext
        from usb_rsd import runner_rsd

        server.udid = 'synthetic-peer'
        version = server.product_version + '.0'
        rsd = SimpleNamespace(udid=server.udid, product_version=version, ecid=properties.get('UniqueChipID'),
                              peer_info={'Properties': {'UniqueDeviceID': server.udid, 'OSVersion': version,
                                                        **properties}})
        with (patch('usb_rsd.developer_device') as pair, patch('usb_rsd._usb_tunnel') as tunnel,
              patch.object(ddi_images, 'fetch_personalized_ddi', return_value=(self.dmg, self.manifest, self.trust))):
            pair.return_value.__aenter__.return_value = server
            rsd.services = {'com.apple.instruments.dtservicehub': 123, 'com.apple.coredevice.appservice': 234}
            tunnel.return_value.__aenter__.return_value = lambda: nullcontext(rsd)
            try:
                async with runner_rsd(server.udid, prepare_image=True) as selected:
                    self.assertIs(selected, rsd)
            finally:
                tunnel.assert_called_once_with(server)
                tunnel.return_value.__aexit__.assert_awaited_once()
                pair.return_value.__aexit__.assert_awaited_once()
                self.assertTrue(all(c.closed for c in server.channels))

    async def test_runner_rejects_rsd_conflicts_with_usb_even_for_cached_tickets(self):
        for properties in ({'UniqueChipID': 42}, {'ChipID': 0x8100}):
            for cached in (True, False):
                with self.subTest(properties=properties, cached=cached):
                    server = Server('26.4')
                    if not cached:
                        server.replies['QueryPersonalizationManifest'] = COMPLETE
                    with self.assertRaises(images.ImageServiceError):
                        await self.prepare_runner(server, properties)
                    self.assertEqual(server.commands[-1], 'QueryPersonalizationIdentifiers')
                    self.assertNotIn('QueryNonce', server.commands)
                    self.tss.assert_not_called()
                    self.assert_no_upload(server)

    async def test_runner_checks_usb_even_when_cached_ticket_matches_rsd(self):
        server = Server('17.0')
        server.ecid = 42
        server.replies['QueryPersonalizationManifest'] = {'ImageSignature': ticket(ecid=42)}
        with self.assertRaisesRegex(images.ImageServiceError, 'inconsistent device identity'):
            await self.prepare_runner(server, {'UniqueChipID': 42})
        self.assertEqual(server.commands[-1], 'QueryPersonalizationIdentifiers')
        self.tss.assert_not_called()
        self.assert_no_upload(server)

    async def test_runner_cannot_take_missing_ecid_from_ticket(self):
        server = Server('26.4')
        ids = {key: value for key, value in IDS.items() if key != 'UniqueChipID'}
        server.replies['QueryPersonalizationIdentifiers'] = {'PersonalizationIdentifiers': ids}
        with self.assertRaises(images.ImageServiceError):
            await self.prepare_runner(server, {})
        self.tss.assert_not_called()
        self.assert_no_upload(server)

    async def test_runner_combines_optional_rsd_fields_with_usb_identifiers(self):
        identity = {key: IDS[key] for key in ('UniqueChipID', 'ChipID')}
        without_ecid = {key: value for key, value in IDS.items() if key != 'UniqueChipID'}
        for properties, ids in (({}, IDS), ({'ChipID': IDS['ChipID']}, IDS),
                                ({'UniqueChipID': IDS['UniqueChipID']}, without_ecid), (identity, IDS)):
            for cached in (True, False):
                with self.subTest(properties=properties, cached=cached):
                    server = Server('17.0')
                    server.replies['QueryPersonalizationIdentifiers'] = {'PersonalizationIdentifiers': ids}
                    if not cached:
                        server.replies['QueryPersonalizationManifest'] = COMPLETE
                    self.tss.reset_mock()
                    await self.prepare_runner(server, properties)
                    self.assertEqual(server.opened, [SERVICE] if cached else [SERVICE, SERVICE])
                    self.assertEqual(server.commands.count('QueryPersonalizationIdentifiers'), 1)
                    self.assertEqual(self.tss.await_count, 0 if cached else 1)
                    self.assertEqual(server.commands[-1], 'MountImage')
                    self.assertEqual(b''.join(server.blocks), DATA)

    async def test_runner_keeps_mounted_image_without_personalization(self):
        server = Server('26.4')
        server.replies['LookupImage'] = {'ImagePresent': True}
        await self.prepare_runner(server, {'UniqueChipID': IDS['UniqueChipID']})
        self.assertEqual(server.commands, ['LookupImage'])
        self.tss.assert_not_called()
        self.assert_no_upload(server)

    async def test_usb_mount_rechecks_rsd_chip_after_signing(self):
        server = Server('26.4')
        rsd = self.remote_server()
        server.udid = rsd.udid
        rsd.peer_info['Properties']['OSVersion'] = rsd.product_version = server.product_version
        server.replies['QueryPersonalizationManifest'] = COMPLETE

        def sign(tags):
            rsd.peer_info['Properties']['ChipID'] += 1
            return ticket()

        self.tss.side_effect = sign
        async with images.PersonalizedImageMounter(server, rsd=rsd) as service:
            with self.assertRaisesRegex(images.ImageServiceError, 'RSD identity changed'):
                await service.mount(self.dmg, self.manifest, self.trust)
        self.tss.assert_awaited_once()
        self.assert_no_upload(server)

    async def test_catalog_identity_binds_cached_ticket_even_without_provider_ecid(self):
        for change in ({'ecid': 222}, {'chip': 33}):
            server = self.remote_server(**change)
            with self.subTest(change=change), self.assertRaises(images.ImageServiceError):
                await self.mount(server)
            self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_catalog_ecid_can_supply_missing_query_field_but_not_override_conflicts(self):
        for available in (True, False):
            server = self.remote_server()
            server.ecid = IDS['UniqueChipID']
            if not available:
                server.replies['QueryPersonalizationManifest'] = COMPLETE
            ids = {k: v for k, v in IDS.items() if k != 'UniqueChipID'}
            server.replies['QueryPersonalizationIdentifiers'] = {'PersonalizationIdentifiers': ids}
            await self.mount(server)
            self.assertEqual(server.commands[-1], 'MountImage')
        self.tss.assert_awaited_once()
        self.assertEqual(self.tss.await_args.args[0]['ApECID'], IDS['UniqueChipID'])
        self.tss.reset_mock()
        for change in ({'ecid': 23}, {'chip': 999}):
            server = self.remote_server(**change)
            server.ecid = server.peer_info['Properties']['UniqueChipID']
            server.replies['QueryPersonalizationManifest'] = COMPLETE
            with self.subTest(change=change), self.assertRaises(images.ImageServiceError):
                await self.mount(server)
            self.assertNotIn('QueryNonce', server.commands)
            self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_identity_changes_during_signing_stop_before_upload(self):
        server = self.remote_server()
        server.ecid = IDS['UniqueChipID']
        server.replies['QueryPersonalizationManifest'] = COMPLETE

        def sign(tags):
            server.peer_info['Properties']['UniqueChipID'] = server.ecid = 1234
            return ticket()

        self.tss.side_effect = sign
        with self.assertRaises(images.ImageServiceError):
            await self.mount(server)
        self.assert_no_upload(server)

    def raw_route(self, stream):
        return SimpleNamespace(product_version='27.2', udid='paired', ecid=IDS['UniqueChipID'],
                               start_remote_service=AsyncMock(), close=AsyncMock(),
                               start_lockdown_service_without_checkin=AsyncMock(return_value=stream))

    async def test_raw_rsd_never_accepts_early_command_upload_or_mount_replies(self):
        for queue in ('python', 'native'):
            for command in ('RSDCheckin', 'LookupImage', 'QueryPersonalizationManifest',
                            'ReceiveBytes', 'body', 'MountImage'):
                with self.subTest(queue=queue, command=command):
                    stream = QueuedChannel(Server(), command, queue)
                    route = self.raw_route(stream)
                    with self.assertRaisesRegex(ConnectionError, 'acknowledgement'):
                        async with images.PersonalizedImageMounter(route) as service:
                            await service.mount(self.dmg, self.manifest, self.trust)
                    self.assertEqual(stream.events, ['abort', 'close'])
                    self.assertEqual(stream.command, command)
                    self.assertEqual(stream.server.commands.count('MountImage'), int(command == 'MountImage'))
                    self.assertEqual(bool(stream.server.blocks), command in ('body', 'MountImage'))
                    route.start_lockdown_service_without_checkin.assert_awaited_once()
                    route.close.assert_not_called()
        self.tss.assert_not_called()

    async def test_raw_rsd_cancelled_upload_aborts_before_cleanup_without_replay(self):
        stream = QueuedChannel(self.server)
        route = self.raw_route(stream)
        waiting = asyncio.Event()

        async def drain():
            if stream.command == 'body':
                waiting.set()
                await asyncio.Future()

        async def close():
            stream.events.append('close')
            raise TimeoutError('secondary cleanup error')

        async def upload():
            async with images.PersonalizedImageMounter(route) as service:
                await service._upload_and_mount(DATA, ticket(), ImageTrustCache=TRUST)

        stream.drain, stream.close = drain, close
        task = asyncio.create_task(upload())
        try:
            await asyncio.wait_for(waiting.wait(), 2)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self.assertTrue(task.cancelled())
        self.assertEqual(stream.events, ['abort', 'close'])
        self.assertEqual(len(self.server.blocks), 1)
        self.assertEqual(self.server.commands.count('ReceiveBytes'), 1)
        self.assertNotIn('MountImage', self.server.commands)
        route.close.assert_not_called()

    async def test_raw_mount_close_timeout_cannot_report_success(self):
        channel = Channel(self.server)
        writer = Mock(spec=asyncio.StreamWriter)
        writer.is_closing.return_value = False
        writer.write.side_effect = channel.write
        writer.wait_closed.side_effect = TimeoutError('missing final ACK')
        route = self.raw_route(_ServiceStream(channel.reader, writer))
        with self.assertRaisesRegex(TimeoutError, 'missing final ACK'):
            async with images.PersonalizedImageMounter(route) as service:
                await service._upload_and_mount(DATA, ticket(), ImageTrustCache=TRUST)
        writer.transport.abort.assert_called_once()
        writer.close.assert_called_once()
        self.assertEqual(self.server.commands.count('MountImage'), 1)
        route.close.assert_not_called()

    async def test_direct_usb_channel_does_not_require_rsd_ack_counters(self):
        stream = QueuedChannel(self.server, 'MountImage', 'python')
        device = SimpleNamespace(product_version='16.4', start_lockdown_service=AsyncMock(return_value=stream))
        async with images.DeveloperDiskImageMounter(device) as service:
            await service._upload_and_mount(DATA, b'detached')
        self.assertEqual(stream.events, ['close'])
        stream.transport.get_write_buffer_size.assert_not_called()
        self.assertEqual(self.server.commands[-1], 'MountImage')

    async def test_raw_rsd_checks_in_before_each_lookup_and_closes_only_service(self):
        server = self.server
        server.replies['QueryPersonalizationManifest'] = COMPLETE
        route = SimpleNamespace(product_version='26.0', start_remote_service=AsyncMock(), close=AsyncMock(),
                                start_lockdown_service_without_checkin=server.start_lockdown_service)
        async with images.PersonalizedImageMounter(route) as mounter:
            await mounter.mount(self.dmg, self.manifest, self.trust)
        self.assertEqual(server.checkins, [{'Request': 'RSDCheckin', 'ProtocolVersion': '2', 'Label': 'scrcpy-plus'}] * 2)
        self.assertEqual(server.opened, [SERVICE + '.shim.remote'] * 2)
        self.assertTrue(all(channel.closed for channel in server.channels))
        self.assertEqual(server.commands[-1], 'MountImage')
        route.start_remote_service.assert_not_called()
        route.close.assert_not_called()

    async def test_dual_rsd_prefers_raw_and_hands_off_only_after_both_replies(self):
        self.server.shim_replies = [
            {'Request': request, 'Result': 'Success', 'Service': SERVICE + '.shim.remote'}
            for request in ('RSDCheckin', 'StartService')]
        route = SimpleNamespace(start_remote_service=AsyncMock(), close=AsyncMock(),
                                start_lockdown_service=AsyncMock(),
                                start_lockdown_service_without_checkin=self.server.start_lockdown_service)
        stream = await images.open_image_stream(route)
        try:
            route.start_lockdown_service.assert_not_called()
            self.assertEqual(self.server.opened, [SERVICE + '.shim.remote'])
            self.assertEqual(len(self.server.checkins), 1)
            self.assertFalse(stream.closed)
            # A pending StartService greeting would be returned instead of the lookup.
            service = usb.PlistService((stream.reader, stream.writer))
            self.assertEqual(await service.request({'Command': 'LookupImage'}), EMPTY)
        finally:
            await stream.close()
        route.close.assert_not_called()

    async def test_dual_rsd_cancel_waiting_for_start_service_closes_only_owned_stream(self):
        self.server.shim_replies = [{'Request': 'RSDCheckin'}]
        stream = QueuedChannel(self.server)
        stream.close = AsyncMock(wraps=stream.close)
        waiting = asyncio.Event()
        read = stream.reader.readexactly

        async def read_frame(size):
            if stream.reader.readexactly.await_count == 3:  # second frame's length
                waiting.set()
            return await read(size)

        stream.reader.readexactly = AsyncMock(side_effect=read_frame)
        route = SimpleNamespace(start_remote_service=AsyncMock(), close=AsyncMock(),
                                start_lockdown_service=AsyncMock(),
                                start_lockdown_service_without_checkin=AsyncMock(return_value=stream))
        task = asyncio.create_task(images.open_image_stream(route))
        try:
            await asyncio.wait_for(waiting.wait(), 2)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self.assertTrue(task.cancelled())
        self.assertTrue(stream.closed)
        self.assertEqual(stream.events, ['abort', 'close'])
        stream.close.assert_awaited_once()
        self.assertEqual(self.server.commands, [])
        route.start_lockdown_service.assert_not_called()
        route.close.assert_not_called()

    async def test_dual_rsd_dial_and_handshake_failures_never_reopen_the_service(self):
        route = SimpleNamespace(start_remote_service=AsyncMock(), close=AsyncMock(),
                                start_lockdown_service=AsyncMock(),
                                start_lockdown_service_without_checkin=AsyncMock(side_effect=ConnectionResetError()))
        with self.assertRaises(ConnectionResetError):
            await images.open_image_stream(route)
        self.server.shim_replies = [{'Request': 'RSDCheckin'}, {'Request': 'Other'}]
        route.start_lockdown_service_without_checkin = self.server.start_lockdown_service
        with self.assertRaises(images.ImageServiceError):
            await images.open_image_stream(route)
        self.assertEqual(self.server.commands, [])
        self.assertTrue(self.server.channels[0].closed)
        route.start_lockdown_service.assert_not_called()
        route.close.assert_not_called()

    async def test_raw_shim_error_eof_or_cancellation_never_starts_lookup(self):
        for frames, error in [
                ([{'Request': 'Wrong'}], images.ImageServiceError),
                ([{'Request': 'RSDCheckin', 'Result': 'Failure'}, None], images.ImageServiceError),
                ([{'Request': 'RSDCheckin', 'Service': 'other'}, None], images.ImageServiceError),
                ([{'Request': 'RSDCheckin'}, {}], images.ImageServiceError),
                ([{'Request': 'RSDCheckin'}, {'Error': 'PasswordProtected'}], usb.DeviceServiceError),
                ([{'Request': 'RSDCheckin'}, None], asyncio.IncompleteReadError),
                ([asyncio.CancelledError()], asyncio.CancelledError)]:
            server = Server()
            server.shim_replies = frames
            route = SimpleNamespace(product_version='17.5', start_remote_service=AsyncMock(),
                                    start_lockdown_service_without_checkin=server.start_lockdown_service)
            with self.assertRaises(error):
                async with images.PersonalizedImageMounter(route):
                    self.fail('accepted a malformed shim handshake')
            self.assertEqual(server.commands, [])
            self.assertTrue(server.channels[0].closed)

    async def test_paired_usb_cancel_aborts_before_the_port_context_closes(self):
        lockdown = AsyncMock()
        lockdown.request.return_value = {'Value': '13.7'}
        session = usb.LockdownSession(7, lockdown, {})
        events = []
        waiting = asyncio.Event()

        @asynccontextmanager
        async def service(name):
            stream = await self.server.start_lockdown_service(name)
            stream.transport = SimpleNamespace(abort=lambda: events.append('abort'))

            async def blocked():
                waiting.set()
                await asyncio.Future()

            stream.drain = blocked
            try:
                yield usb.PlistService((stream.reader, stream.writer))
            finally:
                events.append('close')
                await stream.close()

        session.service = service

        async def lookup():
            async with images.DeveloperDiskImageMounter(session) as mounter:
                await mounter.is_image_mounted('Developer')

        async with asyncio.timeout(2):
            task = asyncio.create_task(lookup())
            await waiting.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.assertEqual(events, ['abort', 'close'])

    async def test_paired_usb_session_and_pre_14_developer(self):
        server = self.server
        lockdown = AsyncMock()
        lockdown.request.return_value = {'Value': '13.7'}
        session = usb.LockdownSession(7, lockdown, {})

        @asynccontextmanager
        async def service(name):
            stream = await server.start_lockdown_service(name)
            try:
                yield usb.PlistService((stream.reader, stream.writer))
            finally:
                await stream.close()

        session.service = service
        server.replies['LookupImage'] = {'ImagePresent': False}
        async with images.DeveloperDiskImageMounter(session) as mounter:
            self.assertFalse(await mounter.is_image_mounted('Developer'))
            await mounter.mount(self.dmg, self.sig)
        lockdown.request.assert_awaited_once_with({'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'})
        self.assertEqual(server.opened, [SERVICE])
        self.assertTrue(server.channels[0].closed)
        self.assertNotIn('CopyDevices', server.commands)
        self.assertNotIn('QueryDeveloperModeStatus', server.commands)
        self.assertEqual(b''.join(server.blocks), DATA)
        self.assertEqual(server.requests[-1], {'Command': 'MountImage', 'ImageType': 'Developer',
                                               'ImageSignature': b'detached'})
        self.tss.assert_not_called()

    async def test_legacy_16_checks_mode_and_has_no_personalization(self):
        server = Server('16.7.1')
        await self.mount(server, legacy=True)
        self.assertEqual(server.requests[0], {'Command': 'LookupImage', 'ImageType': 'Developer'})
        self.assertEqual(server.commands[2], 'QueryDeveloperModeStatus')
        self.assertEqual(server.requests[5], {'Command': 'ReceiveBytes', 'ImageType': 'Developer',
                                              'ImageSignature': b'detached', 'ImageSize': len(DATA)})
        self.tss.assert_not_called()

    async def test_legacy_rejects_changed_image_or_signature_and_wrong_release_before_upload(self):
        for change in ('image', 'signature', 'release'):
            with self.subTest(change=change):
                server = Server('16.5' if change == 'release' else '16.4.1')
                self.dmg.write_bytes(DATA[:-1] + b'!' if change == 'image' else DATA)
                self.sig.write_bytes(b'detache!' if change == 'signature' else b'detached')
                with self.assertRaises(images.ImageServiceError):
                    await self.mount(server, legacy=True)
                self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_legacy_upload_uses_the_checked_snapshot_even_if_files_change_after_read(self):
        server = Server('16.4.1')
        read = images._read

        def replace_after_read(path, limit):
            data = read(path, limit)
            path.write_bytes(b'replacement')
            return data

        with patch.object(images, '_read', side_effect=replace_after_read):
            await self.mount(server, legacy=True)
        self.assertEqual(b''.join(server.blocks), DATA)
        self.assertEqual(server.requests[-1]['ImageSignature'], b'detached')
        self.assertEqual(server.commands.count('MountImage'), 1)

    async def test_wrong_service_version_stops_before_connect(self):
        for version, legacy in [('17.0', True), ('16.7', False), ('0', True)]:
            server = Server(version)
            with self.assertRaises(images.ImageServiceError):
                await self.mount(server, legacy=legacy)
            self.assertEqual(server.opened, [])

    async def test_empty_file_does_not_dispatch_receive(self):
        for path in (self.dmg, self.sig, self.trust):
            data = path.read_bytes()
            path.write_bytes(b'')
            server = Server('16.5' if path == self.sig else '17.2')
            with self.assertRaises(images.ImageServiceError):
                await self.mount(server, legacy=path == self.sig)
            self.assert_no_upload(server)
            path.write_bytes(data)

    async def test_already_mounted_precedes_file_reads_and_developer_mode(self):
        self.dmg.unlink()
        for kind in ('Developer', 'Personalized'):
            for reply in ({'ImagePresent': True}, {'ImageSignature': b'other'},
                          {'ImageSignature': [b'a', b'b']}, EMPTY, COMPLETE):
                with self.subTest(kind=kind, reply=reply):
                    server = Server('16.4' if kind == 'Developer' else '17.2')
                    server.replies['LookupImage'] = reply
                    server.replies['CopyDevices'] = {'EntryList': [{'DiskImageType': kind}]}
                    with self.assertRaises(images.AlreadyMountedError):
                        await self.mount(server, legacy=kind == 'Developer')
                    self.assertNotIn('QueryDeveloperModeStatus', server.commands)
                    self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_already_mounted_cannot_hide_a_changed_identity(self):
        for change_at in ('LookupImage', 'CopyDevices', 'MountImage'):
            with self.subTest(change_at=change_at):
                server = self.remote_server()
                server.ecid = IDS['UniqueChipID']
                if change_at == 'LookupImage':
                    server.replies[change_at] = {'ImagePresent': True}
                elif change_at == 'CopyDevices':
                    server.replies[change_at] = {'EntryList': [{'DiskImageType': 'Personalized'}]}
                else:
                    server.replies[change_at] = {'DetailedError': 'Developer image is already mounted'}
                async with images.PersonalizedImageMounter(server) as service:
                    request = service.service.request

                    async def respond(packet):
                        reply = await request(packet)
                        if packet['Command'] == change_at:
                            server.peer_info['Properties']['UniqueChipID'] = server.ecid = 9876
                        return reply

                    with (patch.object(service.service, 'request', side_effect=respond),
                          self.assertRaisesRegex(images.ImageServiceError, 'identity changed')):
                        await service.mount(self.dmg, self.manifest, self.trust)
                if change_at != 'MountImage':
                    self.assert_no_upload(server)
                else:
                    self.assertEqual(server.commands.count('MountImage'), 1)

    async def test_copy_devices_checks_the_whole_inventory_in_either_order(self):
        for kind in ('Personalized', 'Developer'):
            mounted = {'DiskImageType': kind, 'IsMounted': True}
            other = 'Developer' if kind == 'Personalized' else 'Personalized'
            for extra in ({'DiskImageType': other}, {'DiskImageType': kind, 'IsMounted': False},
                          {}, {'DiskImageType': 'Other'}):
                for entries in ([extra, mounted], [mounted, extra]):
                    with self.subTest(kind=kind, entries=entries):
                        server = Server('16.4' if kind == 'Developer' else '27.2')
                        server.replies['CopyDevices'] = {'EntryList': entries}
                        with self.assertRaises(images.ImageServiceError) as error:
                            await self.mount(server, legacy=kind == 'Developer')
                        reused = isinstance(error.exception, images.AlreadyMountedError)
                        self.assertEqual(reused, extra.get('DiskImageType') == 'Other')
                        self.assert_no_upload(server)
                        self.assertNotIn('QueryDeveloperModeStatus', server.commands)

    async def test_inconclusive_lookup_cannot_authorize_writes(self):
        for command, bad in [
                ('LookupImage', [{}, {'Error': ''}, {**EMPTY, 'ImageType': 'Developer'},
                                 {**EMPTY, 'ImagePresent': 0}, {**EMPTY, 'Status': 'Busy'},
                                 {'ImageSignature': b'x', 'ImagePresent': False}, {'ImageSignature': [b'']}]),
                ('CopyDevices', [{}, {'EntryList': {}}, {'EntryList': [{}]},
                                 {'EntryList': [{'DiskImageType': 'Personalized', 'IsMounted': False}]},
                                 {'EntryList': [{'DiskImageType': 'Developer'}]}]),
                ('QueryDeveloperModeStatus', [{}, {'DeveloperModeStatus': 1}])]:
            for reply in bad:
                with self.subTest(command=command, reply=reply):
                    server = Server()
                    server.replies[command] = reply
                    with self.assertRaises(images.ImageServiceError):
                        await self.mount(server)
                    self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_disabled_or_locked_stops_before_ticket(self):
        for reply, error, code in [({'DeveloperModeStatus': False}, ValueError, 'developer-mode'),
                                    ({'Error': 'PasswordProtected'}, usb.DeviceServiceError, 'device-locked')]:
            server = Server()
            server.replies['QueryDeveloperModeStatus'] = reply
            with self.assertRaisesRegex(error, code):
                await self.mount(server)
            self.assert_no_upload(server)
            self.assertNotIn('QueryPersonalizationManifest', server.commands)

    async def test_signature_race_before_and_after_upload(self):
        mounted = {'ImageSignature': [b'other']}
        for legacy in (False, True):
            for checks in (1, 2):
                server = Server('16.4' if legacy else '26.1')
                server.replies['LookupImage'] = [EMPTY] * checks + [mounted]
                with self.assertRaises(images.AlreadyMountedError):
                    await self.mount(server, legacy=legacy)
                self.assertEqual(bool(server.blocks), checks == 2)
                self.assertNotIn('MountImage', server.commands)

    async def test_race_on_manifest_miss_stops_before_tss(self):
        server = self.server
        server.replies['QueryPersonalizationManifest'] = COMPLETE
        server.replies['CopyDevices'] = [{'EntryList': []}, {'EntryList': [{'DiskImageType': 'Personalized'}]}]
        with self.assertRaises(images.AlreadyMountedError):
            await self.mount(server)
        self.tss.assert_not_called()
        self.assert_no_upload(server)

    async def test_corrupt_cached_ticket_does_not_trigger_signing_or_upload(self):
        for response in ({}, {'Error': 'InternalError'}, {'ImageSignature': b''}, {'ImageSignature': 'bad'},
                         {'ImageSignature': b'garbage'}, {'ImageSignature': ticket() + ticket()},
                         {'ImageSignature': ticket(image=TRUST_HASH)},
                         {'ImageSignature': ticket(image=TRUST_HASH, trust=IMAGE_HASH)},
                         {'ImageSignature': ticket(trust=IMAGE_HASH)}, {'ImageSignature': ticket(ecid=42)}):
            server = Server()
            server.replies['QueryPersonalizationManifest'] = response
            with self.assertRaises((images.ImageServiceError, usb.DeviceServiceError)):
                await self.mount(server)
            self.assertEqual(len(server.opened), 1)
            self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_wrong_board_chip_or_digest_never_reaches_tss(self):
        for change in ('board', 'chip', 'duplicate', 'domain', 'digest', 'rules'):
            with self.subTest(change=change):
                data = build()
                identity = data['BuildIdentities'][1]
                if change == 'duplicate':
                    data['BuildIdentities'].append(identity)
                elif change == 'digest':
                    identity['Manifest']['LoadableTrustCache']['Digest'] = IMAGE_HASH
                elif change == 'rules':
                    identity['Manifest']['LoadableTrustCache']['Info']['RestoreRequestRules'] = []
                else:
                    identity[{'board': 'ApBoardID', 'chip': 'ApChipID', 'domain': 'ApSecurityDomain'}[change]] = '0xFF'
                raw = plistlib.dumps(data)
                self.manifest.write_bytes(raw)
                server = Server()
                server.replies['QueryPersonalizationManifest'] = COMPLETE
                with (patch.object(images, '_MANIFEST_SHA256', hashlib.sha256(raw).hexdigest()),
                      self.assertRaises(images.ImageServiceError)):
                    await self.mount(server)
                self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_manifest_replaced_after_fetch_stops_before_nonce(self):
        self.manifest.write_bytes(plistlib.dumps({**build(), 'Unexpected': 1}))
        self.server.replies['QueryPersonalizationManifest'] = COMPLETE
        with self.assertRaisesRegex(images.ImageServiceError, 'manifest changed'):
            await self.mount(self.server)
        self.assertNotIn('QueryNonce', self.server.commands)
        self.tss.assert_not_called()
        self.assert_no_upload(self.server)

    async def test_invalid_identifiers_or_nonce_cannot_personalize(self):
        for command, responses in [
                ('QueryPersonalizationIdentifiers', [{}, {'PersonalizationIdentifiers': {**IDS, 'ChipID': True}},
                                                      {'PersonalizationIdentifiers': {**IDS, 'UniqueChipID': 11}}]),
                ('QueryNonce', [{}, {'PersonalizationNonce': b''}, {'PersonalizationNonce': 'text'}])]:
            for response in responses:
                server = Server()
                server.ecid = IDS['UniqueChipID']
                server.replies['QueryPersonalizationManifest'] = COMPLETE
                server.replies[command] = response
                with self.assertRaises(images.ImageServiceError):
                    await self.mount(server)
                self.assert_no_upload(server)
        self.tss.assert_not_called()

    async def test_tss_error_cancellation_and_wrong_tickets_preserve_empty_device(self):
        for result in (TimeoutError(), asyncio.CancelledError(), b'', ticket()[:-1],
                       ticket(board=0), ticket(chip=1), ticket(ecid=1)):
            server = Server()
            server.replies['QueryPersonalizationManifest'] = COMPLETE
            if isinstance(result, BaseException):
                self.tss.side_effect = result
                error = type(result)
            else:
                self.tss.side_effect = None
                self.tss.return_value = result
                error = images.ImageServiceError
            with self.assertRaises(error):
                await self.mount(server)
            self.assert_no_upload(server)

    async def test_upload_requires_both_acknowledgements(self):
        for command in ('ReceiveBytes', 'body'):
            for response in (None, {}, {'Status': 'Wrong'}, {**COMPLETE, 'Error': 'Rejected'}, asyncio.CancelledError()):
                server = Server()
                server.replies[command] = response
                with self.assertRaises((images.ImageServiceError, usb.DeviceServiceError,
                                        asyncio.IncompleteReadError, asyncio.CancelledError)):
                    await self.mount(server)
                self.assertEqual(bool(server.blocks), command == 'body')
                self.assertEqual(server.commands.count('ReceiveBytes'), 1)
                self.assertNotIn('MountImage', server.commands)

    async def test_disconnect_during_body_does_not_mount_or_retry(self):
        self.server.disconnect_after = 1
        with self.assertRaises(ConnectionError):
            await self.mount(self.server)
        self.assertEqual(len(self.server.blocks), 1)
        self.assertEqual(self.server.commands.count('ReceiveBytes'), 1)
        self.assertNotIn('MountImage', self.server.commands)

    async def test_mount_failure_is_not_retried_or_replaced(self):
        for reply, error in [
                ({'DetailedError': 'Developer image is already mounted'}, images.AlreadyMountedError),
                ({'DetailedError': 'Developer mode is not enabled'}, ValueError),
                ({**COMPLETE, 'Error': 'MountFailed'}, usb.DeviceServiceError),
                ({'Status': 'Pending'}, images.ImageServiceError), ({}, images.ImageServiceError),
                (None, asyncio.IncompleteReadError)]:
            server = Server()
            server.replies['MountImage'] = reply
            with self.assertRaises(error):
                await self.mount(server)
            self.assertEqual(server.commands.count('MountImage'), 1)
            self.assertEqual(server.commands[-1], 'MountImage')
            self.assertEqual(server.opened, [SERVICE])


if __name__ == '__main__':
    unittest.main()
