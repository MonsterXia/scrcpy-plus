"""Offline RSD catalog, routing and lifetime checks. No device required."""
import asyncio
import plistlib
import socket
import unittest
from contextlib import AsyncExitStack
from unittest.mock import AsyncMock, Mock, call, patch

from hyperframe.frame import DataFrame, SettingsFrame

from core_launch import app_launcher
from rsd_session import RemoteServiceDiscoveryService, _ServiceStream
from usb_services import DeviceFeatureNotSupportedError, InvalidServiceError
from xpc_values import XpcInt64Type, XpcUInt64Type, encode_frame

ADDRESS = ('fd00::1', 2222)
UDID = '00000000-1111111111111111'
APP = 'com.apple.coredevice.appservice'
LAUNCH = 'com.apple.coredevice.feature.launchapplication'
DTX = 'com.apple.instruments.dtservicehub'


def catalog():
    return {
        'Properties': {'UniqueDeviceID': UDID, 'OSVersion': '27.2.1', 'ProductType': 'iPhone00,0'},
        'Services': {
            APP: {'Port': '50010', 'Properties': {'UsesRemoteXPC': True, 'Features': [LAUNCH]}},
            DTX: {'Port': '50011', 'Properties': {'Features': ['com.apple.dt.profile']}},
            'com.apple.mobile.lockdown.remote.trusted': {'Port': '50012', 'Properties': {'UsesRemoteXPC': False}},
        },
    }


class StreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_raw_receipt_is_checked_before_the_next_event_loop_turn(self):
        for queued, native in [(7, 0), (0, 7)]:
            with self.subTest(queued=queued, native=native):
                reader = asyncio.StreamReader()
                writer = Mock(spec=asyncio.StreamWriter)
                writer.is_closing.return_value = False
                writer.transport.get_write_buffer_size.return_value = queued
                writer.get_extra_info.side_effect = lambda name, default=None: (
                    native if name == 'usb_pending_bytes' else default)
                stream = _ServiceStream(reader, writer)
                events = []
                writer.transport.abort.side_effect = lambda: events.append('abort')
                writer.close.side_effect = lambda: events.append('close')

                def later():
                    events.append('next turn')
                    writer.transport.get_write_buffer_size.return_value = 0
                    writer.get_extra_info.side_effect = None
                    writer.get_extra_info.return_value = 0

                def drain():
                    body = plistlib.dumps({'Status': 'Complete'})
                    reader.feed_data(len(body).to_bytes(4, 'big') + body)
                    asyncio.get_running_loop().call_soon(later)

                writer.drain.side_effect = drain
                with self.assertRaisesRegex(ConnectionError, 'acknowledgement'):
                    await stream.send_recv_plist({'Command': 'MountImage'})
                await asyncio.sleep(0)
                self.assertEqual(events, ['abort', 'close', 'next turn'])
                writer.get_extra_info.assert_called_with('usb_pending_bytes', 0)
                with self.assertRaises(ConnectionError):
                    await stream.sendall(b'never replay')
                writer.write.assert_called_once()

    async def test_raw_stream_accepts_zero_or_unspecified_counters_and_reuses_one_writer(self):
        reader = asyncio.StreamReader()
        writer = Mock(spec=asyncio.StreamWriter)
        writer.is_closing.return_value = False
        stream = _ServiceStream(reader, writer)
        for value in (Mock(), None, 0):
            writer.get_extra_info.side_effect = lambda name, default=None: (
                value if name == 'usb_pending_bytes' else default)
            writer.transport.get_write_buffer_size.return_value = value
            body = plistlib.dumps({'ImagePresent': False})
            reader.feed_data(len(body).to_bytes(4, 'big') + body)
            reply = await stream.send_recv_plist({'Command': 'LookupImage'})
            self.assertEqual(reply, {'ImagePresent': False})
        await stream.close()
        writer.transport.abort.assert_not_called()
        writer.close.assert_called_once()
        self.assertEqual(writer.write.call_count, 3)

    async def test_real_xpc_discovery_coredevice_and_raw_dtx_share_only_the_selected_dialer(self):
        async with asyncio.timeout(5), AsyncExitStack() as resources:
            sockets = {}
            for port in [2222, 50010, 50011]:
                local, peer = socket.socketpair()
                resources.callback(local.close)
                reader, writer = await asyncio.open_connection(sock=peer)
                resources.push_async_callback(writer.wait_closed)
                resources.callback(writer.close)
                sockets[port] = local, reader, writer

            routes = []

            async def dial(host, port, **kwargs):
                routes.append((host, port))
                return await asyncio.open_connection(sock=sockets[port][0], **kwargs)

            def offer(port, message):
                writer = sockets[port][2]
                writer.write(SettingsFrame().serialize())
                writer.write(DataFrame(stream_id=1, data=encode_frame(message)).serialize())

            table = catalog()
            table['Properties']['OSVersion'] = '26.4'
            offer(2222, table)
            async with RemoteServiceDiscoveryService(ADDRESS, open_connection=dial) as rsd:
                self.assertEqual((rsd.udid, rsd.product_version), (UDID, '26.4'))
                self.assertIsNone(rsd.ecid)
                self.assertEqual(rsd.peer_info['Services'], table['Services'])
                self.assertEqual(rsd.services[DTX], 50011)
                self.assertEqual(routes, [ADDRESS])  # No second, implicit lockdown connection.
                offer(50010, {'CoreDevice.output': {}})
                async with app_launcher(rsd) as launch:
                    await launch('org.example.reader')
                request = await sockets[50010][1].read()
                self.assertEqual(request.count(LAUNCH.encode()), 1)
                self.assertIn(b'org.example.reader', request)
                self.assertNotIn(b'Handshake', request)

                stream = await rsd.start_lockdown_service_without_checkin(DTX)
                try:
                    await stream.sendall(b'first-dtx-frame')
                    sockets[50011][2].write(b'ack')
                    self.assertEqual(await stream.reader.readexactly(3), b'ack')
                finally:
                    await stream.close()
                self.assertEqual(await sockets[50011][1].read(), b'first-dtx-frame')
            self.assertEqual(routes, [ADDRESS, ('fd00::1', 50010), ('fd00::1', 50011)])
            control = await sockets[2222][1].read()
            self.assertTrue(control.startswith(b'PRI * HTTP/2.0'))
            self.assertEqual(control.count(b'Handshake'), 1)

    async def test_partial_or_cancelled_discovery_releases_the_underlying_socket(self):
        partial = DataFrame(stream_id=1, data=encode_frame(catalog())[:-1]).serialize()
        for case in ('http2', 'xpc', 'cancel'):
            async with asyncio.timeout(3):
                local, peer = socket.socketpair()
                incoming, outgoing = await asyncio.open_connection(sock=peer)

                async def dial(*args, **kwargs):
                    return await asyncio.open_connection(sock=local, **kwargs)

                rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=dial)
                try:
                    task = asyncio.create_task(rsd.connect())
                    outgoing.write(SettingsFrame().serialize())
                    outgoing.write(partial[:18] if case == 'http2' else partial)
                    await incoming.readuntil(b'Handshake')
                    if case == 'cancel':
                        task.cancel()
                    else:
                        outgoing.write_eof()
                    with self.assertRaises(asyncio.CancelledError if case == 'cancel' else ConnectionError, msg=case):
                        await task
                    self.assertIsNone(rsd.peer_info)
                    await incoming.read()
                    self.assertTrue(incoming.at_eof())
                finally:
                    await rsd.close()
                    outgoing.close()
                    await outgoing.wait_closed()

    async def test_raw_stream_that_finishes_dialing_after_close_is_discarded(self):
        ready, finish = asyncio.Event(), asyncio.Event()
        writer = Mock()

        async def dial(*args, **kwargs):
            ready.set()
            await finish.wait()
            return asyncio.StreamReader(), writer

        with patch('rsd_session.RemoteXPCConnection', return_value=AsyncMock()) as factory:
            factory.return_value.receive_response.return_value = catalog()
            rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=dial)
            await rsd.connect()
            opening = asyncio.create_task(rsd.start_lockdown_service_without_checkin(DTX))
            await asyncio.wait_for(ready.wait(), 1)
            await rsd.close()
            finish.set()
            with self.assertRaises(ConnectionError):
                await opening
            writer.close.assert_called_once()


class SessionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.control = AsyncMock()
        self.reply = self.control.receive_response.return_value = catalog()
        self.factory = self.enterContext(patch('rsd_session.RemoteXPCConnection', return_value=self.control))
        self.dial = AsyncMock(side_effect=AssertionError('Unexpected network access'))
        self.rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=self.dial)
        self.addAsyncCleanup(self.rsd.close)

    async def test_handshake_order_and_frozen_catalog(self):
        self.assertIsNone(self.rsd.ecid)
        self.reply['Properties']['UniqueChipID'] = XpcUInt64Type(2**64 - 1)
        self.reply['Services'][DTX]['Port'] = XpcUInt64Type(1234)
        await self.rsd.connect()
        self.assertEqual(self.control.mock_calls, [call.connect(), call.send_device_handshake(None),
                                                  call.receive_response()])
        self.assertEqual(self.factory.call_args.args, (ADDRESS,))
        self.assertIs(type(self.rsd.get_service_port(DTX)), int)
        self.assertEqual(self.rsd.get_service_port(DTX), 1234)
        self.assertEqual(self.rsd.get_service_features(APP), frozenset([LAUNCH]))
        self.reply['Properties']['UniqueDeviceID'] = 'other'
        self.reply['Properties']['UniqueChipID'] = 1
        self.reply['Services'][APP]['Port'] = '123'
        self.reply['Services'][APP]['Properties']['Features'].clear()
        self.rsd.services.clear()
        self.assertEqual(self.rsd.udid, UDID)
        self.assertIs(type(self.rsd.ecid), int)
        self.assertEqual(self.rsd.ecid, 2**64 - 1)
        with self.assertRaises(AttributeError):
            self.rsd.ecid = 1
        self.assertEqual(self.rsd.get_service_features(APP), frozenset([LAUNCH]))
        self.rsd.start_remote_service(APP)
        self.assertEqual(self.factory.call_args.args, (('fd00::1', 50010),))

    async def test_missing_ecid_stays_absent_even_if_the_public_catalog_changes(self):
        self.reply['Properties']['ChipID'] = XpcUInt64Type(7654)
        await self.rsd.connect()
        self.rsd.peer_info['Properties']['UniqueChipID'] = 42
        self.assertIsNone(self.rsd.ecid)
        self.assertEqual(self.rsd.get_service_port(DTX), 50011)
        self.dial.assert_not_awaited()

    async def test_invalid_advertised_ecid_never_publishes_a_partial_identity(self):
        for value in (None, True, False, 0, -1, 2**64, 1.0, '123', '0x7b', b'123'):
            with self.subTest(ecid=value):
                control = self.factory.return_value = AsyncMock()
                reply = control.receive_response.return_value = catalog()
                reply['Properties']['UniqueChipID'] = value
                rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=self.dial)
                with self.assertRaises(ConnectionError):
                    await rsd.connect()
                self.assertIsNone(rsd.ecid)
                self.assertIsNone(rsd.udid)
                self.assertIsNone(rsd.product_version)
                self.assertIsNone(rsd.peer_info)
                self.assertEqual(rsd.services, {})
                control.close.assert_awaited_once()
        self.dial.assert_not_awaited()

    async def test_unknown_service_feature_and_wrong_transport_never_dial(self):
        await self.rsd.connect()
        self.rsd.require_feature(APP, LAUNCH)
        with self.assertRaises(DeviceFeatureNotSupportedError):
            self.rsd.require_feature(APP, 'unsupported')
        with self.assertRaises(InvalidServiceError):
            self.rsd.require_feature('absent', LAUNCH)
        with self.assertRaises(InvalidServiceError):
            self.rsd.start_remote_service('absent')
        with self.assertRaises(InvalidServiceError):
            self.rsd.start_remote_service('com.apple.mobile.lockdown.remote.trusted')
        with self.assertRaises(InvalidServiceError):
            await self.rsd.start_lockdown_service_without_checkin(APP)
        self.dial.assert_not_awaited()
        self.factory.assert_called_once()

    async def test_absent_or_empty_feature_advertisement_leaves_decision_to_the_service(self):
        del self.reply['Services'][APP]['Properties']['Features']
        self.reply['Services'][DTX]['Properties']['Features'] = []
        await self.rsd.connect()
        for name in (APP, DTX):
            self.assertFalse(self.rsd.get_service_features(name))
            self.rsd.require_feature(name, LAUNCH)

    async def test_dial_cannot_switch_peers_ports_or_outlive_discovery(self):
        await self.rsd.connect()
        self.rsd.start_remote_service(APP)
        route = self.factory.call_args.kwargs['open_connection']
        for host, port in [('fd00::2', 50010), ('fd00::1', 50011), ('fd00::1', 50010.0)]:
            with self.assertRaises(ConnectionError):
                await route(host, port)
        await self.rsd.close()
        with self.assertRaises(ConnectionError):
            await route('fd00::1', 50010)
        self.dial.assert_not_awaited()

    async def test_same_virtual_address_on_two_usb_routes_keeps_identities_and_dialers_separate(self):
        self.dial.side_effect = None
        self.dial.return_value = (Mock(), Mock())
        self.reply['Properties']['UniqueChipID'] = XpcInt64Type(1)
        await self.rsd.connect()
        self.rsd.start_remote_service(APP)
        first_route = self.factory.call_args.kwargs['open_connection']
        other_control = self.factory.return_value = AsyncMock()
        reply = other_control.receive_response.return_value = catalog()
        reply['Properties']['UniqueDeviceID'] = '00000000-2222222222222222'
        reply['Properties']['UniqueChipID'] = 2
        other_dial = AsyncMock(return_value=(Mock(), Mock()))
        async with RemoteServiceDiscoveryService(ADDRESS, open_connection=other_dial) as other:
            self.assertNotEqual(other.udid, self.rsd.udid)
            self.assertEqual((self.rsd.ecid, other.ecid), (1, 2))
            other.start_remote_service(APP)
            other_route = self.factory.call_args.kwargs['open_connection']
            await first_route('fd00::1', 50010)
            other_dial.assert_not_awaited()
            await self.rsd.close()
            self.assertIsNone(self.rsd.ecid)
            self.assertEqual(other.ecid, 2)
            await other_route('fd00::1', 50010)
            self.assertEqual(other.get_service_port(APP), 50010)
        self.assertIsNone(other.ecid)
        self.dial.assert_awaited_once_with('fd00::1', 50010)
        other_dial.assert_awaited_once_with('fd00::1', 50010)

    async def test_session_cannot_be_reused_or_open_services_out_of_order(self):
        with self.assertRaises(ConnectionError):
            self.rsd.start_remote_service(APP)
        await self.rsd.connect()
        with self.assertRaises(ConnectionError):
            await self.rsd.connect()
        await self.rsd.close()
        await self.rsd.close()
        self.assertEqual(self.rsd.services, {})
        self.assertIsNone(self.rsd.udid)
        self.assertIsNone(self.rsd.peer_info)
        self.control.close.assert_awaited_once()
        with self.assertRaises(ConnectionError):
            await self.rsd.start_lockdown_service_without_checkin(DTX)
        with self.assertRaises(ConnectionError):
            await self.rsd.connect()

    async def test_connect_failure_cancellation_and_close_failure_preserve_the_original(self):
        for method in ('connect', 'send_device_handshake', 'receive_response'):
            for error in (ConnectionResetError(), asyncio.CancelledError()):
                control = self.factory.return_value = AsyncMock()
                getattr(control, method).side_effect = error
                control.close.side_effect = RuntimeError('secondary error')
                rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=self.dial)
                with self.assertRaises(type(error)) as raised:
                    await rsd.connect()
                if not isinstance(error, asyncio.CancelledError):
                    self.assertIs(raised.exception, error)
                await rsd.close()
                control.close.assert_awaited_once()
                self.assertIsNone(rsd.peer_info)

    async def test_close_during_discovery_cancels_pending_read(self):
        ready = asyncio.Event()

        async def receive():
            ready.set()
            await asyncio.Future()

        self.control.receive_response.side_effect = receive
        task = asyncio.create_task(self.rsd.connect())
        await asyncio.wait_for(ready.wait(), 1)
        await self.rsd.close()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.control.close.assert_awaited_once()
        self.assertIsNone(self.rsd.udid)

    async def test_invalid_service_tables_never_publish_identity(self):
        cases = [None, [], {}, {'Properties': {}, 'Services': {}},
                 {**catalog(), 'Services': []},
                 {'Properties': {**catalog()['Properties'], 'UniqueChipID': 42}, 'Services': {'x': None}},
                 {**catalog(), 'Services': dict.fromkeys(range(4097))}]
        for field, value in [('OSVersion', '26bad'), ('OSVersion', None), ('UniqueDeviceID', ''),
                             ('UniqueDeviceID', 'one\ntwo'), ('UniqueDeviceID', True)]:
            response = catalog()
            response['Properties'][field] = value
            cases.append(response)
        for port in [True, None, -1, 0, 65536, 2.0, ' 42', '+1', '1_2', '1' * 1000, '１２']:
            cases.append({**catalog(), 'Services': {APP: {'Port': port}}})
        for props in [None, {'UsesRemoteXPC': 1}, {'Features': 'bad'}, {'Features': [False]},
                      {'Features': ['x'] * 4097}]:
            cases.append({**catalog(), 'Services': {APP: {'Port': '1', 'Properties': props}}})
        for index, reply in enumerate(cases):
            with self.subTest(case=index):
                control = self.factory.return_value = AsyncMock()
                control.receive_response.return_value = reply
                rsd = RemoteServiceDiscoveryService(ADDRESS, open_connection=self.dial)
                with self.assertRaises(ConnectionError):
                    await rsd.connect()
                self.assertIsNone(rsd.udid)
                self.assertIsNone(rsd.ecid)
                self.assertEqual(rsd.services, {})
                control.close.assert_awaited_once()

    async def test_no_default_route_and_invalid_control_endpoint(self):
        for address, dial in [(ADDRESS, None), (('localhost', 1), self.dial), (('::', 1), self.dial),
                              (('fd00::1', True), self.dial), (('fd00::1', 65536), self.dial)]:
            with self.assertRaises((ConnectionError, ValueError)):
                RemoteServiceDiscoveryService(address, open_connection=dial)
        self.dial.assert_not_awaited()
