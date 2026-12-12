"""Offline DDI routing, raw shim check-in and Runner ownership tests."""
import asyncio
import hashlib
import plistlib
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import asynccontextmanager, nullcontext
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from packaging.version import InvalidVersion

import cryptex_service
import ddi_images
import image_service
from ddi_mount import DeveloperDiskImageNotFoundError, RSDRequiredError, ensure_developer_image
from usb_services import DeviceFeatureNotSupportedError, InvalidServiceError, PlistService
from xpc_transport import RemoteXPCConnection


def provider(version, *, tunnel=False):
    target = SimpleNamespace(product_version=version, udid='offline-target', start_lockdown_service=AsyncMock())
    if tunnel:
        target.start_remote_service = MagicMock()
        target.require_feature = MagicMock()
        target.close = AsyncMock()
    return target


class MountTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        def replace(obj, name, **kwargs):
            return self.enterContext(patch.object(obj, name, **kwargs))

        self.legacy_files = (Path('original.dmg'), Path('original.signature'))
        self.personal_files = (Path('ddi.dmg'), Path('build.plist'), Path('trust'))
        self.restore = Path('synthetic/Restore')
        self.legacy_fetch = replace(ddi_images, 'fetch_developer_ddi', return_value=self.legacy_files)
        self.personal_fetch = replace(ddi_images, 'fetch_personalized_ddi', return_value=self.personal_files)
        self.cryptex_fetch = replace(ddi_images, 'fetch_cryptex_ddi', return_value=self.restore)
        self.legacy = replace(image_service, 'DeveloperDiskImageMounter')
        self.personal = replace(image_service, 'PersonalizedImageMounter')
        self.legacy_service = self.legacy.return_value.__aenter__.return_value
        self.personal_service = self.personal.return_value.__aenter__.return_value
        self.cryptex = replace(cryptex_service, 'CryptexdService')
        self.check_download = self.cryptex.return_value.check_download = AsyncMock()
        self.install = self.cryptex.return_value.auto_install_ddi = AsyncMock()

    def assert_no_install(self):
        self.legacy_service.mount.assert_not_called()
        self.personal_service.mount.assert_not_called()
        self.install.assert_not_called()
        self.legacy_service.umount.assert_not_called()
        self.personal_service.umount.assert_not_called()
        self.cryptex.return_value.uninstall_ddi.assert_not_called()

    def assert_no_fetch(self):
        self.legacy_fetch.assert_not_called()
        self.personal_fetch.assert_not_called()
        self.cryptex_fetch.assert_not_called()

    async def test_legacy_uses_exact_minor_and_pair(self):
        device = provider('16.4.1')
        await ensure_developer_image(device)
        self.legacy.assert_called_once_with(lockdown=device)
        self.legacy_service.raise_if_cannot_mount.assert_awaited_once_with()
        self.legacy_fetch.assert_called_once_with('16.4')
        self.legacy_service.mount.assert_awaited_once_with(*self.legacy_files)
        self.legacy.return_value.__aexit__.assert_awaited_once()
        self.personal.assert_not_called()
        self.cryptex.assert_not_called()

    async def test_unsupported_minor_is_not_replaced_by_a_nearby_release(self):
        with self.assertRaises(DeveloperDiskImageNotFoundError):
            await ensure_developer_image(provider('16.9.1'))
        self.assert_no_fetch()
        self.assert_no_install()
        self.legacy.return_value.__aexit__.assert_awaited_once()

    async def test_malformed_version_fails_before_io(self):
        with self.assertRaises(InvalidVersion):
            await ensure_developer_image(provider('invalid'))
        self.assert_no_fetch()
        self.assert_no_install()
        self.legacy.assert_not_called()
        self.personal.assert_not_called()

    async def test_already_mounted_before_lookup_works_even_without_local_files(self):
        self.legacy_service.raise_if_cannot_mount.side_effect = image_service.AlreadyMountedError()
        self.personal_service.raise_if_cannot_mount.side_effect = image_service.AlreadyMountedError()
        for device in (provider('16.9'), provider('17.2'), provider('27.2', tunnel=True)):
            await ensure_developer_image(device)
        self.assert_no_fetch()
        self.assert_no_install()
        self.assertEqual(self.personal.return_value.__aexit__.await_count, 2)

    async def test_personalized_for_17_through_26_even_on_a_tunnel(self):
        for device in (provider('17.0'), provider('26.4', tunnel=True), provider('27.0b1')):
            with self.subTest(version=device.product_version):
                await ensure_developer_image(device)
                self.personal.assert_called_with(lockdown=device, rsd=None)
                self.personal_service.mount.assert_awaited_with(*self.personal_files)
        self.assertEqual(self.personal_service.mount.await_count, 3)
        self.assertEqual(self.personal_fetch.call_count, 3)
        self.legacy.assert_not_called()
        self.cryptex.assert_not_called()

    async def test_ios27_defers_all_work_to_callers_rsd(self):
        usb = provider('27.2.1')
        with self.assertRaises(RSDRequiredError) as caught:
            await ensure_developer_image(usb)
        self.assertEqual(caught.exception.identifier, usb.udid)
        self.assertEqual(caught.exception.product_version, usb.product_version)
        self.assert_no_fetch()
        self.assert_no_install()
        self.personal.assert_not_called()
        self.legacy.assert_not_called()

        rsd = provider(usb.product_version, tunnel=True)
        await ensure_developer_image(rsd)
        rsd.require_feature.assert_called_once_with('com.apple.security.cryptexd.remote', 'CryptexInstall')
        self.personal.assert_called_once_with(lockdown=rsd, rsd=None)
        self.personal_service.raise_if_cannot_mount.assert_awaited_once()
        self.personal_service.mount.assert_not_called()
        self.personal.return_value.__aexit__.assert_awaited_once()
        self.cryptex_fetch.assert_called_once_with()
        self.cryptex.assert_called_once_with(rsd)
        self.check_download.assert_awaited_once_with()
        self.install.assert_awaited_once_with(restore_dir=self.restore)
        rsd.close.assert_not_called()

    async def test_runner_mount_and_launch_share_one_tunnel(self):
        import device

        usb = provider('27.2.1')
        rsd = provider(usb.product_version, tunnel=True)
        status = dict(availability='absent', ready=False, busy=False, installed=True, developerMode=True)
        ready = dict(ready=True, runnerBundleId='test.runner', busy=False)
        request = dict(op='start', udid=usb.udid, bundleId='test.runner')
        connection = AsyncMock()
        connection.__aenter__.return_value = usb
        with (patch.object(device, 'emit'),
              patch.object(device, 'inspect', return_value=status),
              patch.object(device, 'has_mounted_personalized_image', return_value=False),
              patch.object(device, 'wda_status', side_effect=[status, ready]),
              patch('usb_rsd.developer_device', return_value=connection) as connect,
              patch('usb_rsd._usb_tunnel') as tunnel,
              patch('dtx_connection.DvtProvider') as dvt,
              patch.object(device.ProcessChannel, 'open') as channel):
            rsd.services = {'com.apple.instruments.dtservicehub': 50011}
            tunnel.return_value.__aenter__.return_value = MagicMock(return_value=nullcontext(rsd))
            result = await device.operate(request)
        self.assertTrue(result['ready'])
        connection.__aexit__.assert_awaited_once()
        connect.assert_called_once_with(usb.udid)
        tunnel.assert_called_once_with(usb)
        self.cryptex.assert_called_once_with(rsd)
        self.install.assert_awaited_once_with(restore_dir=self.restore)
        dvt.assert_called_once_with(rsd)
        channel.return_value.launch.assert_awaited_once()
        tunnel.return_value.__aexit__.assert_awaited_once()

    async def test_only_backend_capability_decision_uses_personalized_on_newer_rsd(self):
        rsd = provider('27.0', tunnel=True)
        for error in (InvalidServiceError(), DeviceFeatureNotSupportedError()):
            rsd.require_feature.side_effect = error
            await ensure_developer_image(rsd)
        self.assertEqual(self.personal_service.mount.await_count, 2)
        self.personal_service.mount.assert_awaited_with(*self.personal_files)
        self.cryptex_fetch.assert_not_called()
        self.install.assert_not_called()

    async def test_unexpected_capability_error_does_not_fall_back(self):
        rsd = provider('27.0', tunnel=True)
        rsd.require_feature.side_effect = ConnectionResetError()
        with self.assertRaises(ConnectionResetError):
            await ensure_developer_image(rsd)
        self.assert_no_fetch()
        self.assert_no_install()

    async def test_disabled_developer_mode_stops_before_download(self):
        for error in (ValueError('developer-mode'), cryptex_service.DeveloperModeIsNotEnabledError()):
            self.personal_service.raise_if_cannot_mount.side_effect = error
            with self.assertRaises(type(error)) as caught:
                await ensure_developer_image(provider('27.1', tunnel=True))
            self.assertIs(caught.exception, error)
        self.assert_no_fetch()
        self.assert_no_install()

    async def test_already_mounted_during_transfer_is_success_without_replacement(self):
        self.legacy_service.mount.side_effect = image_service.AlreadyMountedError()
        self.personal_service.mount.side_effect = image_service.AlreadyMountedError()
        self.install.side_effect = image_service.AlreadyMountedError()
        for device in (provider('16.4'), provider('25.0'), provider('28.0', tunnel=True)):
            await ensure_developer_image(device)
        self.legacy_service.mount.assert_awaited_once()
        self.personal_service.mount.assert_awaited_once()
        self.install.assert_awaited_once()
        self.legacy_service.umount.assert_not_called()
        self.personal_service.umount.assert_not_called()
        self.cryptex.return_value.uninstall_ddi.assert_not_called()

    async def test_failed_fetch_propagates_and_never_mounts_another_image(self):
        for device, fetch, error in (
            (provider('16.4'), self.legacy_fetch, OSError('offline')),
            (provider('17.0'), self.personal_fetch, ddi_images.DdiError('bad digest')),
            (provider('27.0', tunnel=True), self.cryptex_fetch, TimeoutError()),
        ):
            with self.subTest(version=device.product_version):
                fetch.side_effect = error
                with self.assertRaises(type(error)) as caught:
                    await ensure_developer_image(device)
                self.assertIs(caught.exception, error)
                fetch.assert_called_once()
        self.assert_no_install()

    async def test_daemon_failure_does_not_switch_image_or_replace_tunnel(self):
        rsd = provider('27.0', tunnel=True)
        self.install.side_effect = InvalidServiceError('lost')
        with self.assertRaises(InvalidServiceError):
            await ensure_developer_image(rsd)
        self.personal_fetch.assert_not_called()
        self.personal_service.mount.assert_not_called()
        self.install.assert_awaited_once()
        rsd.close.assert_not_called()

    async def test_personalized_mount_failure_keeps_original_error(self):
        error = RuntimeError('unavailable')
        self.personal_service.mount.side_effect = error
        with self.assertRaises(RuntimeError) as caught:
            await ensure_developer_image(provider('18.0'))
        self.assertIs(caught.exception, error)
        self.personal.return_value.__aexit__.assert_awaited_once()
        self.legacy.assert_not_called()
        self.cryptex.assert_not_called()

    async def test_cancel_while_cache_worker_is_running_does_not_dispatch_mount(self):
        entered = asyncio.Event()
        release = threading.Event()
        loop = asyncio.get_running_loop()

        def blocked():
            loop.call_soon_threadsafe(entered.set)
            if not release.wait(timeout=5):
                raise TimeoutError('worker not released')
            return self.personal_files

        self.personal_fetch.side_effect = blocked
        task = asyncio.create_task(ensure_developer_image(provider('17.3')))
        try:
            await asyncio.wait_for(entered.wait(), 2)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        finally:
            release.set()
        self.assert_no_install()
        self.personal.return_value.__aexit__.assert_awaited_once()

    async def test_cancel_during_cryptex_install_propagates(self):
        self.install.side_effect = asyncio.CancelledError()
        with self.assertRaises(asyncio.CancelledError):
            await ensure_developer_image(provider('27.0', tunnel=True))
        self.install.assert_awaited_once()
        self.personal_fetch.assert_not_called()


SHIM = 'com.apple.mobile.mobile_image_mounter.shim.remote'
CRYPTEX = 'com.apple.security.cryptexd.remote'
GREETING = [{'Request': 'RSDCheckin'}, {'Request': 'StartService'}]
MOUNTED = {'ImageSignature': [b'offline-signature']}
AVAILABLE = [{'ImageSignature': []}, {'EntryList': []}, {'DeveloperModeStatus': True}]


def frame(message):
    data = plistlib.dumps(message, fmt=plistlib.FMT_BINARY)
    return len(data).to_bytes(4, 'big') + data


class ShimStream:
    def __init__(self, replies, *, eof=True):
        self.reader = asyncio.StreamReader()
        self.writer = self
        self.started = asyncio.Event()
        self.sent = []
        self.close = AsyncMock()
        for reply in replies:
            self.reader.feed_data(frame(reply))
        if eof:
            self.reader.feed_eof()

    def write(self, packet):
        if int.from_bytes(packet[:4], 'big') != len(packet) - 4:
            raise AssertionError('bad plist frame')
        self.sent.append(plistlib.loads(packet[4:]))
        self.started.set()

    async def drain(self):
        await asyncio.sleep(0)


def raw_route(*streams):
    rsd = provider('27.2.1', tunnel=True)
    del rsd.start_lockdown_service
    rsd.start_lockdown_service_without_checkin = AsyncMock(side_effect=streams)
    rsd.peer_info = {'Properties': {
        'OSVersion': rsd.product_version, 'UniqueDeviceID': rsd.udid, 'UniqueChipID': 1234,
    }}
    return rsd


class ShimTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        # Stop before any download or personalization, including on an unexpected retry.
        self.fetch = self.enterContext(patch.object(ddi_images, 'fetch_cryptex_ddi',
                                                   side_effect=AssertionError('unexpected fetch')))
        self.enterContext(patch.object(ddi_images, 'fetch_personalized_ddi',
                                       side_effect=AssertionError('unexpected fallback')))
        self.enterContext(patch.object(cryptex_service, '_sign', side_effect=AssertionError('unexpected TSS')))

    async def test_mounted_shim_receives_one_checkin_and_one_lookup(self):
        stream = ShimStream([*GREETING, MOUNTED])
        rsd = raw_route(stream)
        rsd.require_feature.side_effect = AssertionError('mounted DDI needs no installation capabilities')
        await ensure_developer_image(rsd)
        rsd.start_lockdown_service_without_checkin.assert_awaited_once_with(SHIM)
        self.assertEqual(stream.sent, [
            {'Request': 'RSDCheckin', 'ProtocolVersion': '2', 'Label': 'scrcpy-plus'},
            {'Command': 'LookupImage', 'ImageType': 'Personalized'},
        ])
        self.assertFalse(hasattr(rsd, 'start_lockdown_service'))
        stream.close.assert_awaited_once()
        rsd.start_remote_service.assert_not_called()
        rsd.close.assert_not_called()

    async def test_cryptex_recheck_on_same_route_catches_mount_during_download(self):
        first = ShimStream([*GREETING, *AVAILABLE])
        second = ShimStream([*GREETING, MOUNTED])
        rsd = raw_route(first, second)
        probe = AsyncMock(spec=RemoteXPCConnection)
        remote = AsyncMock(spec=RemoteXPCConnection)
        rsd.start_remote_service.side_effect = [probe, remote]
        remote.send_receive_request.return_value = {'error': 0, 'argv': {'remote-cryptex-array': []}}
        self.fetch.side_effect = None
        self.fetch.return_value = Path('synthetic/Restore')
        await ensure_developer_image(rsd)
        self.fetch.assert_called_once()
        self.assertEqual([call.args for call in rsd.start_remote_service.call_args_list], [(CRYPTEX,), (CRYPTEX,)])
        probe.connect.assert_not_called()
        probe.close.assert_awaited_once()
        self.assertEqual(remote.send_receive_request.await_args.args[0]['routine'], 'copy-installed')
        remote.send_request.assert_not_called()
        remote.close.assert_awaited_once()
        for stream in (first, second):
            self.assertEqual(stream.sent[0]['Request'], 'RSDCheckin')
            self.assertEqual(stream.sent[1]['Command'], 'LookupImage')
            stream.close.assert_awaited_once()
        rsd.close.assert_not_called()

    async def test_changed_rsd_identity_during_download_prevents_install(self):
        stream = ShimStream([*GREETING, *AVAILABLE])
        rsd = raw_route(stream)
        probe = rsd.start_remote_service.return_value = AsyncMock(spec=RemoteXPCConnection)

        def changed():
            rsd.peer_info['Properties']['UniqueChipID'] += 1
            return Path('synthetic/Restore')

        self.fetch.side_effect = changed
        with self.assertRaisesRegex(cryptex_service.CryptexdError, 'identity changed'):
            await ensure_developer_image(rsd)
        stream.close.assert_awaited_once()
        rsd.start_remote_service.assert_called_once_with(CRYPTEX)
        probe.connect.assert_not_called()
        probe.close.assert_awaited_once()
        rsd.close.assert_not_called()

    async def test_inconsistent_or_invalid_rsd_identity_never_fetches_either_ddi(self):
        for ecid in (True, False, 0, -1, 2**64, 1234.0, '1234', None, 999):
            for cryptex in (True, False):
                rsd = raw_route()
                rsd.ecid = ecid
                if not cryptex:
                    rsd.require_feature.side_effect = InvalidServiceError('missing', rsd.udid, '27.2.1')
                with self.subTest(ecid=ecid, cryptex=cryptex), self.assertRaises(image_service.ImageServiceError):
                    await ensure_developer_image(rsd)
                rsd.start_remote_service.assert_not_called()
                rsd.start_lockdown_service_without_checkin.assert_not_awaited()
        self.fetch.assert_not_called()

    async def test_invalid_identity_and_legacy_developer_mode_stop_before_fetch(self):
        from test_image_service import Server
        with patch.object(ddi_images, 'fetch_developer_ddi', side_effect=AssertionError('unexpected fetch')):
            server = Server('16.4')
            server.replies['QueryDeveloperModeStatus'] = {'DeveloperModeStatus': False}
            with self.assertRaisesRegex(ValueError, 'developer-mode'):
                await ensure_developer_image(server)
        for ecid in (True, 0, -1, 1 << 64, '12345678'):
            server = Server()
            server.ecid = ecid
            with self.subTest(ecid=ecid), self.assertRaises(image_service.ImageServiceError):
                await ensure_developer_image(server)

    async def test_changed_personalized_identity_during_fetch_stops_before_file_access(self):
        def changed():
            rsd.peer_info['Properties']['UniqueChipID'] = rsd.ecid = 1235
            return Path('missing.dmg'), Path('missing.plist'), Path('missing.trustcache')

        for after_fetch in (AVAILABLE, [MOUNTED]):
            stream = ShimStream([*GREETING, *AVAILABLE, *after_fetch])
            rsd = raw_route(stream)
            rsd.ecid = 1234
            rsd.require_feature.side_effect = InvalidServiceError('missing', rsd.udid, '27.2.1')
            with (self.subTest(after_fetch=after_fetch),
                  patch.object(ddi_images, 'fetch_personalized_ddi', side_effect=changed),
                  self.assertRaisesRegex(image_service.ImageServiceError, 'identity changed')):
                await ensure_developer_image(rsd)
            stream.close.assert_awaited_once()
            self.assertNotIn('QueryPersonalizationManifest', [query.get('Command') for query in stream.sent])
            rsd.start_remote_service.assert_not_called()
        self.fetch.assert_not_called()

    async def test_incompatible_xpc_or_changed_catalog_rejected_before_fetch(self):
        for change in ({'UniqueDeviceID': 'other'}, {'OSVersion': '26.4'}, {'ChipID': True},
                       {'UniqueChipID': 0}, {'UniqueChipID': '1234'}):
            rsd = raw_route()
            rsd.peer_info['Properties'].update(change)
            with self.subTest(change=change), self.assertRaises(image_service.ImageServiceError):
                await ensure_developer_image(rsd)
            rsd.start_lockdown_service_without_checkin.assert_not_awaited()
            rsd.start_remote_service.assert_not_called()
        rsd = raw_route(ShimStream([*GREETING, *AVAILABLE]))
        probe = rsd.start_remote_service.return_value = AsyncMock()
        with self.assertRaisesRegex(cryptex_service.CryptexdError, 'file transfer'):
            await ensure_developer_image(rsd)
        probe.close.assert_awaited_once()
        probe.connect.assert_not_called()
        self.fetch.assert_not_called()

    async def test_rsd_cryptex_transport_and_features_checked_before_fetch_or_business_dial(self):
        from rsd_session import RemoteServiceDiscoveryService
        for remote, features, error in [
                (False, ['CryptexInstall', 'ReadIdentifiers'], InvalidServiceError),
                (True, ['CryptexInstall'], DeviceFeatureNotSupportedError)]:
            control = AsyncMock()
            control.receive_response.return_value = {
                'Properties': raw_route().peer_info['Properties'],
                'Services': {
                    SHIM: {'Port': '50012', 'Properties': {'UsesRemoteXPC': False}},
                    CRYPTEX: {'Port': '50013', 'Properties': {'UsesRemoteXPC': remote, 'Features': features}},
                },
            }
            reader = asyncio.StreamReader()
            reader.feed_data(b''.join(frame(m) for m in [*GREETING, *AVAILABLE]))
            writer = MagicMock(spec_set=asyncio.StreamWriter)
            dial = AsyncMock(return_value=(reader, writer))
            with patch('rsd_session.RemoteXPCConnection', return_value=control):
                rsd = RemoteServiceDiscoveryService(('fd00::1', 2222), open_connection=dial)
            async with rsd:
                with self.subTest(remote=remote), self.assertRaises(error):
                    await ensure_developer_image(rsd)
                dial.assert_awaited_once_with('fd00::1', 50012)
                writer.close.assert_called_once()
                writer.wait_closed.assert_awaited_once()
                control.close.assert_not_called()
            control.close.assert_awaited_once()
        self.fetch.assert_not_called()

    async def test_wrong_handshake_or_eof_closes_stream_before_image_commands(self):
        for replies in [[], GREETING[:1], GREETING[::-1], [GREETING[0], {'Request': 'Other'}],
                        [GREETING[0], {'Request': 'StartService', 'Status': 'Failure'}]]:
            with self.subTest(replies=replies):
                stream = ShimStream(replies)
                rsd = raw_route(stream)
                with self.assertRaises((image_service.ImageServiceError, EOFError)):
                    await ensure_developer_image(rsd)
                self.assertEqual(len(stream.sent), 1)
                stream.close.assert_awaited_once()
                rsd.close.assert_not_called()

    async def test_failed_or_mismatched_shim_never_reaches_lookup(self):
        for index, greeting in enumerate(GREETING):
            for change in ({'Result': 'Failure'}, {'Result': False}, {'Result': 0}, {'Result': 'Pending'},
                           {'Service': SHIM.removesuffix('.shim.remote')}, {'Service': ''}, {'Service': False}):
                with self.subTest(request=greeting['Request'], change=change):
                    replies = [*GREETING, MOUNTED]
                    replies[index] = {**greeting, **change}
                    stream = ShimStream(replies)
                    rsd = raw_route(stream)
                    with self.assertRaises(image_service.ImageServiceError):
                        await ensure_developer_image(rsd)
                    self.assertEqual([packet.get('Request') for packet in stream.sent], ['RSDCheckin'])
                    stream.close.assert_awaited_once()
                    rsd.start_remote_service.assert_not_called()
                    rsd.close.assert_not_called()
        self.fetch.assert_not_called()

    async def test_checkin_preserves_locked_device_error(self):
        from usb_services import DeviceServiceError
        stream = ShimStream([{'Request': 'RSDCheckin', 'Error': 'PasswordProtected'}])
        with self.assertRaisesRegex(DeviceServiceError, 'device-locked'):
            await ensure_developer_image(raw_route(stream))
        stream.close.assert_awaited_once()

    async def test_cancel_during_second_reply_releases_only_the_shim(self):
        stream = ShimStream(GREETING[:1], eof=False)
        rsd = raw_route(stream)
        task = asyncio.create_task(ensure_developer_image(rsd))
        await asyncio.wait_for(stream.started.wait(), 1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        stream.close.assert_awaited_once()
        rsd.close.assert_not_called()

    async def test_rsd_catalog_routes_shim_over_the_selected_usb_dialer(self):
        from rsd_session import RemoteServiceDiscoveryService
        host = 'fd00::1'
        local, peer = socket.socketpair()
        self.addCleanup(local.close)
        incoming, outgoing = await asyncio.open_connection(sock=peer)
        self.addAsyncCleanup(outgoing.wait_closed)
        self.addCleanup(outgoing.close)
        control = AsyncMock()
        control.receive_response.return_value = {
            'Properties': {'UniqueDeviceID': 'offline-target', 'OSVersion': '27.2.1', 'UniqueChipID': 1234},
            'Services': {
                SHIM: {'Port': '50012', 'Properties': {'UsesRemoteXPC': False}},
                CRYPTEX: {'Port': '50013', 'Properties': {'UsesRemoteXPC': True, 'Features': ['CryptexInstall']}},
            },
        }

        async def dial(address, port, **kwargs):
            self.assertEqual((address, port), (host, 50012))
            return await asyncio.open_connection(sock=local, **kwargs)

        with patch('rsd_session.RemoteXPCConnection', return_value=control):
            async with asyncio.timeout(3), RemoteServiceDiscoveryService((host, 2222), open_connection=dial) as rsd:
                outgoing.write(b''.join(frame(m) for m in [*GREETING, MOUNTED]))
                await ensure_developer_image(rsd)
                self.assertEqual(rsd.udid, 'offline-target')
                control.close.assert_not_called()
                packets = PlistService((incoming, outgoing))
                self.assertEqual((await packets.receive())['Request'], 'RSDCheckin')
                self.assertEqual((await packets.receive())['Command'], 'LookupImage')
                self.assertEqual(await incoming.read(), b'')
        control.close.assert_awaited_once()


class IntegratedImageTests(unittest.IsolatedAsyncioTestCase):
    """Exercise path ordering, revalidation, service framing and the upload boundary together."""

    def setUp(self):
        self.cache = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch('socket.socket.connect', side_effect=AssertionError('network disabled')))
        for name in ('fetch_developer_ddi', 'fetch_personalized_ddi', 'fetch_cryptex_ddi'):
            self.enterContext(patch.object(ddi_images, name, partial(getattr(ddi_images, name), cache_dir=self.cache)))

    def supply(self, variant, files):
        from test_ddi_images import Response
        pins = {name: (hashlib.sha256 if name == 'BuildManifest.plist' else hashlib.sha384)(data).hexdigest()
                for name, data in files.items()}
        self.enterContext(patch.dict(ddi_images._PINS, {variant: pins}))
        self.enterContext(patch.object(ddi_images, '_open', side_effect=lambda url, _: Response(files[url.split('/')[-1]])))
        return pins['BuildManifest.plist']

    async def start_over_usb(self, server):
        import device
        from usb_services import LockdownSession

        control = AsyncMock()
        service = 'com.apple.mobile.mobile_image_mounter'

        async def request(packet):
            if packet['Request'] == 'GetValue':
                self.assertEqual(packet['Key'], 'ProductVersion')
                return {'Request': 'GetValue', 'Value': server.product_version}
            self.assertEqual((packet['Request'], packet['Service']), ('StartService', service))
            return {'Request': 'StartService', 'Port': 12345}

        @asynccontextmanager
        async def port(device_id, number):
            self.assertEqual((device_id, number), (17, 12345))
            channel = await server.start_lockdown_service(service)
            try:
                yield channel.reader, channel.writer
            finally:
                await channel.close()

        control.request.side_effect = request
        absent = dict(ready=False, busy=False, installed=True, developerMode=True, availability='absent')
        ready = dict(ready=True, busy=False, runnerBundleId='runner')

        def on_launch(*args, **kwargs):
            self.assertEqual(server.commands[-1], 'MountImage')
            self.assertTrue(all(channel.closed for channel in server.channels))
            pair.return_value.__aexit__.assert_not_awaited()

        with (patch('device.inspect', return_value=absent), patch('device.emit'),
              patch('device.has_mounted_personalized_image', return_value=False),
              patch('developer_lockdown.paired_device') as pair, patch('usb_services.device_port', port),
              patch('usb_rsd._usb_tunnel') as tunnel, patch('device.wda_status', side_effect=[absent, ready]),
              patch('dtx_connection.DvtProvider') as dvt, patch('device.ProcessChannel.open') as process):
            pair.return_value.__aenter__.return_value = LockdownSession(17, control, {})
            rsd = SimpleNamespace(udid='01234567', product_version=server.product_version,
                                  services={'com.apple.instruments.dtservicehub': 50011})
            tunnel.return_value.__aenter__.return_value = MagicMock(return_value=nullcontext(rsd))
            process.return_value.launch.side_effect = on_launch
            result = await device.operate(dict(op='start', udid='01234567', bundleId='runner'))
        self.assertTrue(result['ready'])
        pair.assert_called_once_with('01234567')
        pair.return_value.__aexit__.assert_awaited_once()
        if int(server.product_version.split('.')[0]) < 17:
            tunnel.assert_not_called()
            self.assertEqual(dvt.call_args.args[0].udid, '01234567')
        else:
            tunnel.assert_called_once()
            self.assertEqual(tunnel.call_args.args[0].udid, '01234567')
            dvt.assert_called_once_with(rsd)
        process.return_value.launch.assert_awaited_once()

    async def test_legacy_download_and_usb_upload_use_same_pair(self):
        from test_ddi_images import LEGACY, legacy_pins, serve
        from test_image_service import Server
        usb = Server('16.4.1')
        with (patch.dict(ddi_images._DEVELOPER_BLOBS, {'16.4': legacy_pins()}),
              patch.object(ddi_images, '_open', side_effect=serve)):
            await self.start_over_usb(usb)
        self.assertEqual(b''.join(usb.blocks), LEGACY['DeveloperDiskImage.dmg'])
        self.assertEqual(usb.requests[-1]['ImageSignature'], LEGACY['DeveloperDiskImage.dmg.signature'])
        self.assertTrue(all(s.closed for s in usb.channels))

    async def test_personalized_download_and_cold_usb_mount_with_offline_ticket(self):
        from test_image_service import DATA, TRUST, Server, build, ticket
        usb = Server('17.2')
        usb.replies['QueryPersonalizationManifest'] = {'Status': 'Complete'}
        digest = self.supply('Xcode_iOS_DDI_Personalized', {
            'Image.dmg': DATA, 'Image.dmg.trustcache': TRUST, 'BuildManifest.plist': plistlib.dumps(build()),
        })
        with (patch.object(image_service, '_MANIFEST_SHA256', digest),
              patch.object(image_service, '_request_ticket', return_value=ticket()) as sign):
            await self.start_over_usb(usb)
        sign.assert_awaited_once()
        self.assertEqual(len(usb.channels), 2)
        self.assertEqual(b''.join(usb.blocks), DATA)
        self.assertEqual(usb.requests[-1]['ImageTrustCache'], TRUST)
        self.assertEqual(usb.commands[-1], 'MountImage')
        self.assertTrue(all(s.closed for s in usb.channels))

    async def test_cryptex_download_through_confirmed_install_on_one_raw_route(self):
        from test_cryptex_service import Rsd, TICKET, make_restore
        source = self.cache / 'fixture'
        source.mkdir()
        manifest = make_restore(source)
        files = {p.name: p.read_bytes() for p in source.iterdir()}
        files['BuildManifest.plist'] = plistlib.dumps(manifest)
        digest = self.supply('Xcode_iOS_DDI_Cryptex', files)
        xpc = Rsd()
        streams = [ShimStream([*GREETING, *AVAILABLE]) for _ in range(3)]
        route = raw_route(*streams)
        route.udid, route.peer_info = xpc.udid, xpc.peer_info
        route.start_remote_service = xpc.start_remote_service
        with (patch.object(cryptex_service, '_MANIFEST_SHA256', digest),
              patch.object(cryptex_service, '_sign', return_value=TICKET) as sign):
            await ensure_developer_image(route)
        sign.assert_called_once()
        self.assertEqual([call.args[1] for call in xpc.transfer.await_args_list],
                         [b'fake-image', b'cache', TICKET, files['Image.dmg.cryptex_info'], b'hash-of-volume'])
        self.assertEqual(xpc.routines[-1], 'copy-installed')
        for stream in streams:
            self.assertEqual([packet.get('Request') for packet in stream.sent].count('RSDCheckin'), 1)
            stream.close.assert_awaited_once()
        route.close.assert_not_called()


class ImportTests(unittest.TestCase):
    def test_signing_services_and_downloads_pin_the_same_manifests(self):
        for variant, service in [('Xcode_iOS_DDI_Personalized', image_service),
                                 ('Xcode_iOS_DDI_Cryptex', cryptex_service)]:
            self.assertEqual(ddi_images._PINS[variant]['BuildManifest.plist'], service._MANIFEST_SHA256)

    def test_loading_both_ddi_services_excludes_legacy_backends(self):
        result = subprocess.run([sys.executable, '-B', '-c', """
import sys
import ddi_mount, ddi_ticket, image_service, cryptex_service
blocked = ('developer_disk_image', 'pymobiledevice3.services.mobile_image_mounter',
           'pymobiledevice3.services.cryptexd', 'pymobiledevice3.remote')
loaded = [m for m in sys.modules if m.startswith(blocked)]
if loaded:
    raise RuntimeError(loaded)
"""], cwd=Path(__file__).parent, capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == '__main__':
    unittest.main()
