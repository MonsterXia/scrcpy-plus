"""Synthetic USB mux, pinned TLS and developer service handoff."""
import asyncio
import plistlib
import socket
import ssl
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import AsyncMock, Mock, call, patch

import device
import usb_services as usb
import workspace
from developer_lockdown import developer_device
from dtx_connection import DvtProvider
from test_usb_services import identity


UDID = 'aabbccdd'
PROXY = 'com.apple.internal.devicecompute.CoreDeviceProxy'
INSTRUMENTS = 'com.apple.instruments.remoteserver.DVTSecureSocketProxy'
LEGACY = 'com.apple.instruments.remoteserver'
INSTALLATION = 'com.apple.mobile.installation_proxy'
BLOCK_OLD_TLS = {'pymobiledevice3.lockdown': None, 'pymobiledevice3.service_connection': None}


class DeveloperLockdownTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.control = AsyncMock()
        self.session = usb.LockdownSession(17, self.control, {})
        self.pair = self.enterContext(patch('developer_lockdown.paired_device'))
        self.pair.return_value.__aenter__.return_value = self.session
        self.port = self.enterContext(patch('usb_services.device_port'))

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_version_is_read_from_the_selected_session_without_guessing(self):
        for version in ['12', '13.7', '14', '16.7.1', '17', '17.3', '17.4.0', '26.4.2', '27.2']:
            self.control.request.return_value = {'Request': 'GetValue', 'Value': version}
            async with developer_device(UDID) as provider:
                self.assertEqual((provider.product_version, provider.udid), (version, UDID))
                self.assertFalse(hasattr(provider, 'start_lockdown_service_without_checkin'))
            self.control.request.assert_awaited_with(
                {'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'})
            self.pair.assert_called_with(UDID)
        self.port.assert_not_called()

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_requires_explicit_tls_and_never_reopens_on_failure(self):
        self.session.tls = AsyncMock()
        for attrs in [{}, {'EnableServiceSSL': False}, {'EnableServiceSSL': 1}, {'EnableServiceSSL': 'true'},
                      {'EnableServiceSSL': True, 'Service': INSTRUMENTS}]:
            self.control.request.side_effect = [
                {'Request': 'GetValue', 'Value': '13.7'},
                {'Request': 'StartService', 'Port': 12004, **attrs}]
            with self.subTest(attrs=attrs):
                async with developer_device(UDID) as provider:
                    with self.assertRaisesRegex(usb.DeviceServiceError, 'device-error'):
                        async with DvtProvider(provider):
                            self.fail('unverified DTX service')
                    with self.assertRaises(ConnectionError):
                        await provider.start_lockdown_service(LEGACY)
        self.port.assert_not_called()

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_handshake_is_scoped_to_the_service_and_version(self):
        self.control.request.return_value = {'Request': 'GetValue', 'Value': '14'}
        async with developer_device(UDID) as provider:
            with self.assertRaises(usb.DeviceServiceError):
                await provider.start_lockdown_service(LEGACY)
        self.port.assert_not_called()

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_authenticated_stream_is_released_by_its_owner(self):
        self.control.request.side_effect = [
            {'Request': 'GetValue', 'Value': '13.7'},
            {'Request': 'StartService', 'Port': 12004, 'EnableServiceSSL': True}]
        self.session.tls = AsyncMock()
        pair = (object(), object())
        self.port.return_value.__aenter__.return_value = pair
        async with developer_device(UDID) as provider:
            stream = await provider.start_lockdown_service(LEGACY)
            self.assertEqual((stream.reader, stream.writer), pair)
            self.port.return_value.__aexit__.assert_not_awaited()
        with self.assertRaises(ConnectionError):
            await provider.start_lockdown_service(LEGACY)
        await stream.close()
        self.port.return_value.__aexit__.assert_awaited_once()
        self.session.tls.authenticate_instruments.assert_awaited_once_with(*pair)

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_truncated_oversize_stalled_and_non_tls_handshakes_never_send_dtx(self):
        client, key = identity('host')
        self.session.tls = usb.PairedTLS({'DeviceCertificate': identity('device')[0],
                                          'HostCertificate': client, 'HostPrivateKey': key})
        for data, error in [(b'\x16\x03\x03', ConnectionError),
                            (b'\x16\x03\x03\x00\x08short', ConnectionError),
                            (b'\x16\x03\x03\x48\x01', usb.DeviceServiceError),
                            (b'\x16\x03\x03\x00\x00', usb.DeviceServiceError),
                            (b'\x15\x03\x03\x00\x02\x02\x28', usb.DeviceServiceError),
                            (b'DTX!!', usb.DeviceServiceError),
                            (None, asyncio.CancelledError)]:
            with self.subTest(data=data):
                self.control.request.side_effect = [
                    {'Request': 'GetValue', 'Value': '13.7'},
                    {'Request': 'StartService', 'Service': LEGACY, 'Port': 12004, 'EnableServiceSSL': True}]
                self.port.reset_mock()
                reader = asyncio.StreamReader()
                sent = asyncio.Event()
                writer = Mock(drain=AsyncMock(side_effect=sent.set))
                self.port.return_value.__aenter__.return_value = (reader, writer)
                if data is not None:
                    reader.feed_data(data)
                    reader.feed_eof()
                async with asyncio.timeout(2), developer_device(UDID) as provider:
                    opening = asyncio.create_task(provider.start_lockdown_service(LEGACY))
                    await sent.wait()
                    if data is None:
                        opening.cancel()
                    with self.assertRaises(error):
                        await opening
                    with self.assertRaises(ConnectionError):
                        await provider.start_lockdown_service(LEGACY)
                writer.write.assert_called_once()
                self.assertEqual(writer.write.call_args.args[0][0], 22)  # ClientHello only
                self.port.assert_called_once_with(17, 12004)
                self.port.return_value.__aexit__.assert_awaited_once()

    async def test_modern_failure_never_reopens_via_legacy_lockdown(self):
        with patch('pymobiledevice3.lockdown.create_using_usbmux') as legacy:
            for replies in [[{'Request': 'GetValue', 'Value': 'bad'}], [{'Error': 'PasswordProtected'}],
                            [{'Request': 'GetValue', 'Value': '14.0'}, {'Error': 'InvalidService'}]]:
                self.control.request.side_effect = replies
                with self.assertRaises((usb.DeviceServiceError, usb.DeveloperServiceUnavailable)):
                    async with developer_device(UDID) as provider:
                        await provider.start_lockdown_service(INSTRUMENTS)
            legacy.assert_not_called()

    async def test_malformed_version_never_selects_a_transport(self):
        for value in [None, 26, True, {}, '', '0', '026', '17.-1', '17.', '17..4', '26.4 beta', '２６', '1' * 5000]:
            self.control.request.return_value = {'Request': 'GetValue', 'Value': value}
            with self.subTest(value=value), self.assertRaisesRegex(usb.DeviceServiceError, 'device-error'):
                async with developer_device(UDID):
                    self.fail('invalid product version accepted')
        self.port.assert_not_called()

    async def test_unsupported_17_versions_keep_read_only_pid_fallback(self):
        for version in ['17', '17.0.1', '17.3.1']:
            self.control.request.return_value = {'Request': 'GetValue', 'Value': version}
            with self.subTest(version=version), patch('workspace.pid_list', return_value={
                    '42': {'ProcessName': 'Reader'}}) as fallback:
                async with developer_device(UDID) as provider:
                    rows = [row async for row in workspace.process_rows(provider, UDID)]
                    self.assertEqual(rows, [{'name': 'Reader', 'pid': 42}])
                    fallback.assert_awaited_once_with(UDID)
                    with self.assertRaisesRegex(ValueError, 'developer-usb-version'):
                        async with workspace.developer_provider(provider):
                            self.fail('unsupported USB version accepted')
        self.port.assert_not_called()

    async def test_workspace_runs_processes_and_launch_over_the_paired_route(self):
        from hyperframe.frame import DataFrame, SettingsFrame
        from test_dtx_connection import Peer, capabilities
        from test_rsd_session import catalog
        from test_usb_rsd import reply
        from xpc_values import encode_frame

        bundle = 'org.example.reader'
        row = {'pid': 42, 'name': 'Reader', 'bundleIdentifier': bundle}
        apps = plistlib.dumps({'LookupResult': {bundle: {'ApplicationType': 'User'}}})
        legacy = ['pymobiledevice3.lockdown', 'pymobiledevice3.service_connection',
                  'pymobiledevice3.remote.remote_service_discovery', 'pymobiledevice3.remote.remotexpc',
                  'pymobiledevice3.remote.xpc_message']
        for op in ('processes', 'launch'):
            with (self.subTest(op=op), patch.dict('sys.modules', dict.fromkeys(legacy)),
                  patch('usb_rsd.Network') as network,
                  patch('workspace.pid_list', side_effect=AssertionError('unexpected fallback'))):
                table = catalog()
                table['Properties']['UniqueDeviceID'] = UDID
                reader = asyncio.StreamReader()
                reader.feed_data(SettingsFrame().serialize())
                reader.feed_data(DataFrame(1, data=encode_frame(table)).serialize())
                discovery = Mock(spec=asyncio.StreamWriter)
                services = []

                async def request(packet):
                    if packet['Request'] == 'GetValue':
                        return {'Request': 'GetValue', 'Value': '27.2.1'}
                    services.append(packet['Service'])
                    return {'Request': 'StartService', 'Port': {PROXY: 12345, INSTALLATION: 12346}[packet['Service']]}

                @asynccontextmanager
                async def port(device_id, number):
                    self.assertEqual(device_id, 17)
                    reader = asyncio.StreamReader()
                    reader.feed_data(reply() if number == 12345 else usb.LENGTH.pack(len(apps)) + apps)
                    writer = Mock(drain=AsyncMock())
                    writer.is_closing.return_value = False
                    yield reader, writer

                self.control.request.side_effect = request
                self.port.side_effect = port
                peer = Peer()
                peer.reader.feed_data(capabilities())
                dial = AsyncMock(side_effect=[(reader, discovery), (peer.reader, peer.writer)])
                network.return_value.__aenter__.return_value.dial = dial
                rows = []
                command = {'op': op, 'udid': UDID}
                if op == 'launch':
                    command['bundleId'] = bundle
                async with asyncio.timeout(3):
                    task = asyncio.create_task(workspace.operate(command, rows.append))
                    try:
                        await peer.next_packet()  # DTX capabilities
                        await peer.next_packet()  # Open the requested channel
                        peer.reply(2, 0)
                        await peer.next_packet()
                        peer.reply(3, 1, [row] if op == 'processes' else 42)
                        await task
                    finally:
                        task.cancel()
                        await asyncio.gather(task, return_exceptions=True)
                self.assertEqual(rows, [{'pid': 42, 'name': 'Reader', 'bundleId': bundle}] if op == 'processes' else [])
                self.assertEqual(services, [PROXY, INSTALLATION] if op == 'processes' else [INSTALLATION, PROXY])
                network.assert_called_once()
                self.assertEqual(dial.await_args_list, [call('fd00::1', 2222), call('fd00::1', 50011)])
                control = b''.join(entry.args[0] for entry in discovery.write.call_args_list)
                self.assertEqual(control.count(b'Handshake'), 1)
                for writer in (discovery, peer.writer):
                    writer.close.assert_called_once()
                    writer.wait_closed.assert_awaited_once()
                self.assertTrue(peer.sent.empty())

    async def test_lock_and_trust_failures_survive_version_and_service_queries(self):
        for code, expected in [('PasswordProtected', 'device-locked'), ('DeviceHasPasscodeSet', 'device-locked'),
                               ('DeviceLocked', 'device-locked'), ('InvalidHostID', 'trust-computer'),
                               ('InvalidPairRecord', 'trust-computer'), ('UserDeniedPairing', 'trust-computer'),
                               ('Unknown', 'device-error')]:
            for start in (False, True):
                self.control.request.side_effect = ([{'Request': 'GetValue', 'Value': '16.7'}] if start else []) + [{'Error': code}]
                with self.subTest(code=code, start=start), self.assertRaises(usb.DeviceServiceError) as failure:
                    async with developer_device(UDID) as provider:
                        await provider.start_lockdown_service(INSTRUMENTS)
                self.assertEqual(device.error_code(failure.exception), expected)
                self.assertEqual(workspace.error_code(failure.exception, 'launch'), expected)
        self.port.assert_not_called()

    async def test_missing_service_allows_only_the_read_fallback(self):
        for code in ['InvalidService', 'DeveloperModeIsNotEnabled', 'NotMounted', 'ServiceLimit', 'ServiceProhibited']:
            self.control.request.side_effect = [{'Request': 'GetValue', 'Value': '17.4'}, {'Error': code}]
            async with developer_device(UDID) as provider:
                with self.assertRaises(OSError) as failure:
                    await provider.start_lockdown_service(PROXY)
                for op in ['launch', 'terminate']:
                    self.assertEqual(workspace.error_code(failure.exception, op), 'developer-services')
                self.assertEqual(device.error_code(failure.exception), 'device-error')
        self.port.assert_not_called()

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_service_limits_allow_pid_lookup_but_never_a_write(self):
        for version, service in [('13.7', LEGACY), ('16.7', INSTRUMENTS)]:
            with self.subTest(version=version):
                await self.assert_read_only_fallback(version, service)

    async def assert_read_only_fallback(self, version, service):
        for code in ('ServiceLimit', 'ServiceProhibited'):
            with self.subTest(code=code), patch('workspace.pid_list', return_value={
                    '42': {'ProcessName': 'Reader'}}) as fallback:
                for op in ('processes', 'launch', 'terminate'):
                    self.control.request.side_effect = [
                        {'Request': 'GetValue', 'Value': version},
                        {'Request': 'StartService', 'Service': service, 'Error': code, 'Result': 'Failure'}]
                    async with developer_device(UDID) as provider:
                        if op == 'processes':
                            rows = [row async for row in workspace.process_rows(provider, UDID)]
                            self.assertEqual(rows, [{'name': 'Reader', 'pid': 42}])
                        else:
                            with self.assertRaisesRegex(usb.DeveloperServiceUnavailable, 'developer-services'):
                                await workspace.control_app(provider, {'op': op, 'bundleId': 'com.example.Reader',
                                                                       'pid': 42})
                    self.control.request.assert_awaited_with(
                        {'Label': 'scrcpy-plus', 'Request': 'StartService', 'Service': service})
                fallback.assert_awaited_once_with(UDID)
        self.port.assert_not_called()

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_contradictory_replies_cannot_dispatch_a_launch(self):
        await self.assert_replies_rejected('16.7', {'Port': 12002})

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_contradictory_replies_never_start_tls_or_dispatch_a_launch(self):
        self.session.tls = AsyncMock()
        await self.assert_replies_rejected('13.7', {'Port': 12004, 'EnableServiceSSL': True, 'Service': LEGACY})
        self.session.tls.authenticate_instruments.assert_not_awaited()

    async def assert_replies_rejected(self, product_version, endpoint):
        version = {'Request': 'GetValue', 'Result': 'Success', 'Value': product_version}
        service = {'Request': 'StartService', **endpoint}
        for replies in [
            [dict(version, Result='Failure')], [dict(version, Request='StartService')], [{'Value': product_version}],
            [version, dict(service, Result='Failure')], [version, dict(service, Result=False)],
            [version, dict(service, Request='GetValue')], [version, endpoint],
            [version, dict(service, Service=INSTALLATION)],
        ]:
            self.control.request.side_effect = replies
            with self.subTest(replies=replies), patch('workspace.ProcessChannel.open') as opened:
                with self.assertRaisesRegex(usb.DeviceServiceError, 'device-error'):
                    async with developer_device(UDID) as provider:
                        await workspace.control_app(provider, {'op': 'launch', 'bundleId': 'com.example.Reader'})
                opened.assert_not_called()
                self.port.assert_not_called()
                self.assertEqual(self.control.request.await_count, len(replies))
                self.control.reset_mock()

    async def test_non_developer_services_keep_their_original_error(self):
        self.control.request.return_value = {'Error': 'InvalidService'}
        with self.assertRaisesRegex(usb.DeviceServiceError, 'device-error'):
            async with self.session.service(INSTALLATION):
                self.fail('invalid service opened')

    async def test_unusable_port_or_eof_does_not_dispatch_or_retry(self):
        for reply in [{}, {'Request': 'StartService', 'Port': True}, {'Request': 'StartService', 'Port': 0}, {'Request': 'StartService', 'Port': 65536}, {'Request': 'StartService', 'Port': '60000'},
                      {'Request': 'StartService', 'Port': 12000, 'EnableServiceSSL': ''}, {'Request': 'StartService', 'Port': 12000, 'Error': False},
                      asyncio.IncompleteReadError(b'partial', 20), TimeoutError()]:
            self.control.request.side_effect = [{'Request': 'GetValue', 'Value': '26.4'}, reply]
            async with developer_device(UDID) as provider:
                if isinstance(reply, TimeoutError):
                    error, workspace_code, runner_code = TimeoutError, 'timeout', 'timeout'
                elif isinstance(reply, EOFError):
                    error, workspace_code, runner_code = ConnectionError, 'disconnected', 'device-unavailable'
                else:
                    error, workspace_code, runner_code = usb.DeviceServiceError, 'device-error', 'device-error'
                with self.subTest(reply=reply), self.assertRaises(error) as failure:
                    await provider.start_lockdown_service(PROXY)
                self.assertEqual(workspace.error_code(failure.exception, 'launch'), workspace_code)
                self.assertEqual(device.error_code(failure.exception), runner_code)
                with self.assertRaises(ConnectionError):
                    await provider.start_lockdown_service(PROXY)
                self.assertEqual(self.control.request.await_count, 2)
                self.control.reset_mock()
        self.port.assert_not_called()

    async def test_cancelled_start_leaves_no_reusable_session(self):
        started = asyncio.Event()

        async def request(packet):
            if packet['Request'] == 'GetValue':
                return {'Request': 'GetValue', 'Value': '26.4'}
            started.set()
            await asyncio.Future()

        self.control.request.side_effect = request
        async with developer_device(UDID) as provider:
            first = asyncio.create_task(provider.start_lockdown_service(PROXY))
            await asyncio.wait_for(started.wait(), 1)
            second = asyncio.create_task(provider.start_lockdown_service(INSTALLATION))
            await asyncio.sleep(0)
            first.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await first
            with self.assertRaises(ConnectionError):
                await asyncio.wait_for(second, 1)
        self.assertEqual(self.control.request.await_count, 2)
        self.pair.return_value.__aexit__.assert_awaited_once()
        self.port.assert_not_called()

    async def test_device_exit_releases_unclaimed_service_after_cancellation(self):
        self.control.request.side_effect = [{'Request': 'GetValue', 'Value': '16.7'}, {'Request': 'StartService', 'Port': 12002}]
        self.port.return_value.__aenter__.return_value = (object(), object())
        with self.assertRaises(asyncio.CancelledError):
            async with developer_device(UDID) as provider:
                stream = await provider.start_lockdown_service(INSTRUMENTS)
                raise asyncio.CancelledError
        await stream.close()
        self.port.return_value.__aexit__.assert_awaited_once()
        self.pair.return_value.__aexit__.assert_awaited_once()

    async def test_service_tls_failure_closes_port_without_delivering_stream(self):
        self.control.request.side_effect = [{'Request': 'GetValue', 'Value': '16.7'}, {'Request': 'StartService', 'Port': 12345, 'EnableServiceSSL': True}]
        self.port.return_value.__aenter__.return_value = (object(), object())
        self.session.enable_tls = AsyncMock(side_effect=usb.DeviceServiceError('trust-computer'))
        with self.assertRaisesRegex(usb.DeviceServiceError, 'trust-computer'):
            async with developer_device(UDID) as provider:
                await provider.start_lockdown_developer_service(INSTRUMENTS)
        self.port.return_value.__aexit__.assert_awaited_once()
        self.pair.return_value.__aexit__.assert_awaited_once()


class PairedDeveloperTests(unittest.IsolatedAsyncioTestCase):
    def server_context(self, cert, key):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, 'fixture.pem')
            path.write_bytes(cert + key)
            context.load_cert_chain(path)
        context.load_verify_locations(cadata=self.record['HostCertificate'].decode())
        context.verify_mode = ssl.CERT_REQUIRED
        return context

    async def asyncSetUp(self):
        host_cert, host_key = identity('test host')
        cert, key = identity('test device')
        self.record = {'HostID': 'host', 'SystemBUID': 'system', 'DeviceCertificate': cert,
                       'HostCertificate': host_cert, 'HostPrivateKey': host_key}
        self.tls = self.server_context(cert, key)
        self.instruments_tls = self.server_context(cert, key)
        self.instruments_tls.maximum_version = ssl.TLSVersion.TLSv1_2
        self.version = '16.7.1'
        self.ports = {INSTALLATION: 12001, INSTRUMENTS: 12002, PROXY: 12003}
        self.corrupt_finished = False
        self.after_tls = asyncio.get_running_loop().create_future()
        self.services = []
        self.usb_ids = []
        self.failures = []
        self.server = await asyncio.start_server(self.handle, '127.0.0.1', 0)
        address = self.server.sockets[0].getsockname()

        @asynccontextmanager
        async def mux():
            reader, writer = await asyncio.open_connection(*address)
            try:
                yield reader, writer
            finally:
                writer.close()
                await writer.wait_closed()

        self.enterContext(patch.object(usb, 'mux_socket', mux))

    async def asyncTearDown(self):
        self.server.close()
        await self.server.wait_closed()
        if self.failures:
            raise self.failures[0]

    async def handle(self, reader, writer):
        try:
            size, _, _, tag = usb.MUX.unpack(await reader.readexactly(usb.MUX.size))
            query = plistlib.loads(await reader.readexactly(size - usb.MUX.size))
            op = query['MessageType']
            if op == 'ListDevices':
                response = {'DeviceList': [
                    {'DeviceID': i, 'Properties': {'ConnectionType': kind, 'SerialNumber': serial}}
                    for i, kind, serial in [(2, 'Network', UDID), (3, 'USB', 'other'), (4, 'USB', UDID)]]}
            elif op == 'ReadPairRecord':
                self.assertEqual(query['PairRecordID'], UDID)
                response = {'PairRecordData': plistlib.dumps(self.record)}
            else:
                self.assertEqual(op, 'Connect')
                self.usb_ids.append(query['DeviceID'])
                response = {'MessageType': 'Result', 'Number': 0}
            packet = plistlib.dumps(response)
            writer.write(usb.MUX.pack(usb.MUX.size + len(packet), 1, 8, tag) + packet)
            await writer.drain()
            if op != 'Connect':
                return
            port = socket.ntohs(query['PortNumber'])
            stream = usb.PlistService((reader, writer))
            if port == 62078:
                self.assertEqual(await stream.receive(), {
                    'Label': 'scrcpy-plus', 'Request': 'StartSession', 'HostID': 'host', 'SystemBUID': 'system'})
                await stream.send({'SessionID': 'session', 'EnableSessionSSL': True})
                await writer.start_tls(self.tls)
                self.assertEqual(await stream.receive(), {
                    'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'})
                await stream.send({'Request': 'GetValue', 'Result': 'Success', 'Value': self.version})
                for _ in self.ports:
                    request = await stream.receive()
                    self.assertEqual(request['Request'], 'StartService')
                    name = request['Service']
                    self.services.append(name)
                    await stream.send({'Request': 'StartService', 'Result': 'Success', 'Service': name,
                                       'Port': self.ports[name], 'EnableServiceSSL': name != PROXY})
                self.assertEqual(await reader.read(), b'')
            elif port == 12001:
                await writer.start_tls(self.tls)
                lookup = await stream.receive()
                self.assertEqual(lookup['ClientOptions']['BundleIDs'], ['org.example.reader'])
                await stream.send({'LookupResult': {'org.example.reader': {'ApplicationType': 'User'}}})
            elif port == 12002:
                await writer.start_tls(self.tls)
                self.assertEqual(await reader.readexactly(3), b'DTX')
                writer.write(b'ack')
            elif port == 12004:
                await self.legacy_peer(reader, writer)
            else:
                self.assertEqual(port, 12003)
                self.assertEqual(await reader.readexactly(8), b'CDTunnel')
                writer.write(b'raw')
        except Exception as error:
            self.failures.append(error)
        finally:
            writer.close()

    async def legacy_peer(self, reader, writer):
        from test_dtx_connection import capabilities

        incoming, outgoing = ssl.MemoryBIO(), ssl.MemoryBIO()
        tls = self.instruments_tls.wrap_bio(incoming, outgoing, server_side=True)
        while True:
            data = await reader.read(65536)
            if not data:
                self.after_tls.set_result(None)
                return
            incoming.write(data)
            try:
                tls.do_handshake()
            except ssl.SSLWantReadError:
                # Deliberately split the record header across writes.
                writer.write(outgoing.read(2))
                await asyncio.sleep(0)
                writer.write(outgoing.read())
            else:
                self.assertEqual(tls.getpeercert(binary_form=True),
                                 ssl.PEM_cert_to_DER_cert(self.record['HostCertificate'].decode()))
                # The device can publish capabilities in the same write as
                # its final handshake record, before the client says hello.
                final = bytearray(outgoing.read())
                if self.corrupt_finished:
                    final[-1] ^= 1
                writer.write(final + capabilities())
                self.after_tls.set_result(await reader.read())
                return

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_mutual_tls_hands_off_exactly_at_first_dtx_frame(self):
        import dtx_wire

        self.version = '13.7'
        self.ports = {LEGACY: 12004, INSTALLATION: 12001}
        async with asyncio.timeout(5), developer_device(UDID) as provider:
            async with DvtProvider(provider) as dvt:
                self.assertTrue(dvt.dtx.ready.done())
            hello = await self.after_tls
            self.assertEqual(hello[:4], bytes.fromhex('795b3d1f'))
            self.assertEqual(int.from_bytes(hello[12:16], 'little'), len(hello) - 32)
            self.assertEqual(dtx_wire.unpack(hello[32:])[1], '_notifyOfPublishedCapabilities:')
            apps = await workspace.process_apps(provider, 'org.example.reader')
            self.assertEqual(apps, {'org.example.reader': {'ApplicationType': 'User'}})
        self.assertEqual(self.services, [LEGACY, INSTALLATION])
        self.assertEqual(self.usb_ids, [4, 4, 4])

    async def assert_legacy_rejected(self, code, *, completed=True):
        self.version = '13.7'
        self.ports = {LEGACY: 12004}
        async with asyncio.timeout(5), developer_device(UDID) as provider:
            with self.assertRaisesRegex(usb.DeviceServiceError, code):
                async with DvtProvider(provider):
                    self.fail('premature DTX handoff')
            self.assertEqual(await self.after_tls, b'' if completed else None)
        self.assertEqual(self.services, [LEGACY])
        self.assertEqual(self.usb_ids, [4, 4])

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_wrong_service_certificate_rejects_before_any_dtx(self):
        self.instruments_tls = self.server_context(*identity('test device'))
        self.instruments_tls.maximum_version = ssl.TLSVersion.TLSv1_2
        await self.assert_legacy_rejected('trust-computer')

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_corrupt_finished_rejects_despite_valid_pin_and_coalesced_dtx(self):
        self.corrupt_finished = True
        await self.assert_legacy_rejected('device-error')

    @patch.dict('sys.modules', BLOCK_OLD_TLS)
    async def test_legacy_does_not_retry_with_weaker_tls_when_finished_is_not_the_boundary(self):
        self.instruments_tls.maximum_version = ssl.TLSVersion.TLSv1_3
        self.instruments_tls.minimum_version = ssl.TLSVersion.TLSv1_3
        await self.assert_legacy_rejected('device-error', completed=False)

    async def test_selected_usb_session_owns_tls_and_plain_service_streams(self):
        async with asyncio.timeout(5):
            async with developer_device(UDID) as provider:
                self.assertEqual((provider.udid, provider.product_version), (UDID, '16.7.1'))
                apps = await workspace.process_apps(provider, 'org.example.reader')
                self.assertEqual(apps, {'org.example.reader': {'ApplicationType': 'User'}})
                dtx = await provider.start_lockdown_service(INSTRUMENTS)
                dtx.writer.write(b'DTX')
                await dtx.writer.drain()
                self.assertEqual(await dtx.reader.readexactly(3), b'ack')
                async with await provider.start_lockdown_service(PROXY) as service:
                    await service.sendall(b'CDTunnel')
                    self.assertEqual(await service.reader.readexactly(3), b'raw')
                self.assertTrue(service.writer.is_closing())
                await service.close()
            self.assertTrue(dtx.writer.is_closing())
            with self.assertRaises(ConnectionError):
                await provider.start_lockdown_service(PROXY)
        self.assertEqual(self.services, [INSTALLATION, INSTRUMENTS, PROXY])
        self.assertEqual(self.usb_ids, [4, 4, 4, 4])


if __name__ == '__main__':
    unittest.main()
