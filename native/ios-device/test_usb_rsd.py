# SPDX-License-Identifier: MIT
import asyncio
from contextlib import ExitStack, nullcontext
import json
import struct
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

import usb_rsd


def reply(**changes):
    params = {'address': 'fd00::2', 'mtu': 16000, 'netmask': 'ffff:ffff:ffff:ffff::'}
    values = {'type': 'serverHandshakeResponse', 'serverAddress': 'fd00::1',
              'serverRSDPort': 2222, 'clientParameters': params}
    body = json.dumps({**values, **changes}).encode()
    return b'CDTunnel' + len(body).to_bytes(2) + body


def stream(data):
    connection = AsyncMock()
    connection.reader = asyncio.StreamReader()
    connection.reader.feed_data(data)
    connection.reader.feed_eof()
    return connection


def acknowledge(packet, next_sequence, *, handshake=False):
    """In-memory TCP peer. Advertise a full-size segment despite a narrower USB path."""
    remote, local = packet[8:24], packet[24:40]
    source, destination = struct.unpack_from('!HH', packet, 40)
    options = struct.pack('!BBH', 2, 4, 15940) if handshake else b''
    segment = bytearray(struct.pack(
        '!HHIIBBHHH', destination, source, 100 if handshake else 101,
        next_sequence, 0x60 if handshake else 0x50, 0x12 if handshake else 0x10, 65535, 0, 0
    ) + options)
    pseudo = local + remote + struct.pack('!II', len(segment), 6)
    total = sum(word for word, in struct.iter_unpack('!H', pseudo + segment))
    while total >> 16:
        total = (total & 65535) + (total >> 16)
    struct.pack_into('!H', segment, 16, 65535 - total)
    return struct.pack('!IHBB', 6 << 28, len(segment), 6, 64) + local + remote + segment


class UsbRsdTests(unittest.IsolatedAsyncioTestCase):
    async def test_exact_handshake_leaves_first_packet_untouched(self):
        conn = stream(reply() + b'first')
        link = await usb_rsd.handshake(conn)
        self.assertEqual((link.host, link.peer, link.port, link.mtu), ('fd00::2', 'fd00::1', 2222, 16000))
        packet, = conn.sendall.await_args.args
        self.assertEqual(packet[:8], b'CDTunnel')
        self.assertEqual(int.from_bytes(packet[8:10], 'big'), len(packet) - 10)
        self.assertEqual(json.loads(packet[10:]), {'type': 'clientHandshakeRequest', 'mtu': 16000})
        self.assertEqual(await conn.reader.read(), b'first')

    async def test_malformed_or_unbound_offer_cannot_start_a_route(self):
        for data in [b'NotATunn\0\0', b'CDTunnel\xff\xff', b'CDTunnel\0\x01x', reply(type='other'),
                     reply(clientParameters=None), reply(serverAddress='::1'), reply(serverAddress='fd00::2'),
                     reply(serverAddress='fd01::1'), reply(serverRSDPort=True), reply(serverRSDPort=65536),
                     *(reply(clientParameters={'address': 'fd00::2', 'netmask': 'ffff:ffff:ffff:ffff::',
                                              'mtu': n}) for n in (True, 1200, 16001))]:
            with self.subTest(data=data[:25]), self.assertRaises(ConnectionError):
                await usb_rsd.handshake(stream(data))

    async def test_partial_handshake_is_a_disconnect(self):
        for data in (reply()[:8], reply()[:-1]):
            with self.assertRaises(ConnectionError):
                await usb_rsd.handshake(stream(data))

    async def test_rsd_identity_mismatch_never_yields_or_leaves_services_running(self):
        usb = AsyncMock(udid='target', product_version='27.2.1')
        conn = stream(reply())
        usb.start_lockdown_service.return_value.__aenter__.return_value = conn
        with patch('usb_rsd.Network') as network, patch('usb_rsd.RemoteServiceDiscoveryService') as make:
            rsd = make.return_value = AsyncMock(udid='other', product_version='27.2.1')
            with self.assertRaises(ConnectionError):
                async with usb_rsd.usb_rsd(usb):
                    self.fail('wrong target')
            usb.start_lockdown_service.assert_awaited_once_with('com.apple.internal.devicecompute.CoreDeviceProxy')
            rsd.close.assert_awaited_once()
            network.return_value.__aexit__.assert_awaited_once()
            usb.start_lockdown_service.return_value.__aexit__.assert_awaited_once()

    async def test_matching_system_versions_allow_omitted_trailing_zeros(self):
        for paired, remote in [('17', '17.0.0'), ('26.4.0', '26.4'), ('27.2', '27.2.0'), ('27.2.1', '27.2.1')]:
            with (self.subTest(paired=paired, remote=remote), patch('usb_rsd.Network'),
                  patch('usb_rsd.RemoteServiceDiscoveryService') as discovery):
                usb = AsyncMock(udid='target', product_version=paired)
                usb.start_lockdown_service.return_value.__aenter__.return_value = stream(reply())
                rsd = discovery.return_value = AsyncMock(udid='target', product_version=remote)
                async with usb_rsd.usb_rsd(usb) as selected:
                    self.assertIs(selected, rsd)
                    self.assertEqual(selected.product_version, remote)
                rsd.close.assert_awaited_once()

    async def test_unverified_system_version_blocks_image_preparation_and_runner(self):
        import device

        absent = dict(availability='absent', ready=False, busy=False, installed=True, developerMode=True)
        cases = [('27.2.1', '26.4'), ('26.4', '27.2.1'), ('27.2.1', '27.2'), ('26.4', '26.5'),
                 ('26.4', '026.4'), ('27.2.1', '27.2.1.1'), ('27.2', '27..2'), ('27.2', '27.2 beta'),
                 ('27.2', None), ('17.4', ''), ('26.4', 26), (None, '27.2'), ('', '17.4')]
        for paired, remote in cases:
            for mounted in (False, True):
                with (self.subTest(paired=paired, remote=remote, mounted=mounted),
                      patch('usb_rsd.developer_device') as create, patch('usb_rsd.Network') as network,
                      patch('usb_rsd.RemoteServiceDiscoveryService') as discovery,
                      patch('device.inspect', return_value=absent),
                      patch('device.has_mounted_personalized_image', return_value=mounted),
                      patch('ddi_mount.ensure_developer_image') as mount, patch('device.emit') as emit,
                      patch('device.wda_status', side_effect=AssertionError('unexpected launch')) as status):
                    usb = create.return_value.__aenter__.return_value = AsyncMock(udid='target', product_version=paired)
                    proxy = usb.start_lockdown_service.return_value
                    proxy.__aenter__.return_value = stream(reply())
                    rsd = discovery.return_value = AsyncMock(udid='target', product_version=remote)
                    with self.assertRaises(ConnectionError):
                        await device.operate(dict(op='start', udid='target', bundleId='runner'))
                    mount.assert_not_awaited()
                    status.assert_not_awaited()
                    emit.assert_called_once_with({'event': 'phase', 'phase': 'mounting'})
                    if paired:
                        rsd.close.assert_awaited_once()
                        network.return_value.__aexit__.assert_awaited_once()
                        proxy.__aexit__.assert_awaited_once()
                    else:
                        usb.start_lockdown_service.assert_not_called()
                    create.return_value.__aexit__.assert_awaited_once()

    async def test_runner_selects_only_paired_usb_and_closes_on_cancel(self):
        with patch('usb_rsd.developer_device') as create, patch('usb_rsd._usb_tunnel') as connect:
            create.return_value.__aenter__.return_value.product_version = '27.2.1'
            connect.return_value.__aenter__.return_value = Mock(return_value=nullcontext(Mock()))
            with self.assertRaises(asyncio.CancelledError):
                async with usb_rsd.runner_rsd('target'):
                    raise asyncio.CancelledError
            create.assert_called_once_with('target')
            connect.assert_called_once_with(create.return_value.__aenter__.return_value)
            connect.return_value.__aexit__.assert_awaited_once()
            create.return_value.__aexit__.assert_awaited_once()

    async def test_cold_and_warm_runner_reuse_the_selected_lockdown(self):
        for version in ('16.7', '17.0', '26.4'):
            for prepare in (False, True):
                with (self.subTest(version=version, prepare=prepare), patch('usb_rsd.developer_device') as create,
                      patch('usb_rsd._usb_tunnel') as connect, patch('ddi_mount.ensure_developer_image') as mount):
                    lockdown = create.return_value.__aenter__.return_value
                    lockdown.product_version = version
                    rsd = Mock(services={'com.apple.instruments.dtservicehub': 50011,
                                         'com.apple.coredevice.appservice': 50010})
                    discover = connect.return_value.__aenter__.return_value = Mock(return_value=nullcontext(rsd))
                    async with usb_rsd.runner_rsd('target', prepare_image=prepare) as selected:
                        if version == '16.7':
                            self.assertIs(selected, lockdown)
                            connect.assert_not_called()
                        else:
                            connect.assert_called_once_with(lockdown)
                            discover.assert_called_once_with()
                            self.assertIs(selected, rsd)
                        if prepare:
                            mount.assert_awaited_once_with(lockdown, rsd=None if version == '16.7' else selected)
                        else:
                            mount.assert_not_awaited()
                        create.return_value.__aexit__.assert_not_awaited()
                    create.assert_called_once_with('target')
                    create.return_value.__aexit__.assert_awaited_once()

    async def test_cold_mount_and_runner_launch_share_one_local_session(self):
        import device
        import image_service

        absent = dict(availability='absent', ready=False, busy=False, installed=True, developerMode=True)
        ready = dict(availability='available', ready=True, busy=False, runnerBundleId='runner')
        blocked = ['pymobiledevice3.lockdown', 'pymobiledevice3.service_connection', 'pymobiledevice3.remote',
                   'pymobiledevice3.remote.remote_service_discovery', 'pymobiledevice3.services.mobile_image_mounter',
                   'pymobiledevice3.services.cryptexd', 'developer_disk_image', 'ioregistry']
        for target, failure in [('target', None), ('other', ConnectionError), ('target', ConnectionResetError),
                                ('target', asyncio.CancelledError)]:
            with (self.subTest(target=target, failure=failure), patch.dict('sys.modules', dict.fromkeys(blocked)),
                  patch('developer_lockdown.paired_device') as pair, patch('usb_rsd.Network') as network,
                  patch('usb_rsd.RemoteServiceDiscoveryService') as discovery,
                  patch('image_service.PersonalizedImageMounter') as mount,
                  patch('device.inspect', return_value=absent),
                  patch('device.has_mounted_personalized_image', return_value=False),
                  patch('device.wda_status', side_effect=[absent, ready]) as status,
                  patch('dtx_connection.DvtProvider') as instruments,
                  patch('device.ProcessChannel.open', return_value=AsyncMock()) as process,
                  patch('device.emit') as emit):
                session = pair.return_value.__aenter__.return_value
                session.lockdown.request.return_value = {'Request': 'GetValue', 'Value': '27.2.1'}
                proxy = AsyncMock()
                session.service = Mock(return_value=proxy)
                service = proxy.__aenter__.return_value = stream(reply())
                service.writer = Mock(drain=AsyncMock(), is_closing=Mock(return_value=False))
                rsd = discovery.return_value = Mock(udid=target, product_version='27.2.1',
                                                    services={'com.apple.instruments.dtservicehub': 50011},
                                                    connect=AsyncMock(), close=AsyncMock())
                check = mount.return_value.__aenter__.return_value.raise_if_cannot_mount
                check.side_effect = failure or image_service.AlreadyMountedError()
                request = dict(op='start', udid='target', bundleId='runner')
                if failure:
                    with self.assertRaises(failure):
                        await device.operate(request)
                    instruments.assert_not_called()
                    process.assert_not_awaited()
                    status.assert_not_awaited()
                    emit.assert_called_once_with({'event': 'phase', 'phase': 'mounting'})
                else:
                    self.assertTrue((await device.operate(request))['ready'])
                    instruments.assert_called_once_with(rsd)
                    process.return_value.launch.assert_awaited_once()
                    self.assertEqual([event.args[0]['phase'] for event in emit.call_args_list], ['mounting', 'starting'])
                if target == 'target':
                    mount.assert_called_once_with(lockdown=rsd, rsd=None)
                    check.assert_awaited_once()
                else:
                    mount.assert_not_called()
                pair.assert_called_once_with('target')
                session.service.assert_called_once_with('com.apple.internal.devicecompute.CoreDeviceProxy', developer=True)
                network.assert_called_once()
                discovery.assert_called_once_with(('fd00::1', 2222),
                                                  open_connection=network.return_value.__aenter__.return_value.dial)
                rsd.connect.assert_awaited_once()
                rsd.close.assert_awaited_once()
                network.return_value.__aexit__.assert_awaited_once()
                proxy.__aexit__.assert_awaited_once()
                pair.return_value.__aexit__.assert_awaited_once()


class RunnerCatalogTests(unittest.IsolatedAsyncioTestCase):
    """Only the synthetic peer's directory changes when the DDI is installed."""

    def setup_route(self, version, *, published=False, update=None, stack=None):
        from ddi_mount import ensure_developer_image
        from hyperframe.frame import DataFrame, SettingsFrame
        from test_rsd_session import APP, DTX, UDID, catalog
        from xpc_values import XpcUInt64Type, encode_frame

        endpoint = APP if version == '26.4' else DTX
        table = catalog()
        table['Properties'].update(OSVersion=version, UniqueChipID=XpcUInt64Type(123), ChipID=XpcUInt64Type(456))
        entry = table['Services'][endpoint]
        if not published:
            del table['Services'][endpoint]
        self.ports, self.writers = [], []

        async def dial(host, port):
            self.assertEqual(host, 'fd00::1')
            if port == 2222 and self.writers:
                self.writers[0].close.assert_called_once()
                self.writers[0].wait_closed.assert_awaited_once()
            self.ports.append(port)
            reader = asyncio.StreamReader()
            writer = Mock(spec=asyncio.StreamWriter)
            writer.is_closing.return_value = False
            self.writers.append(writer)
            if port in (2222, 50010):
                payload = table if port == 2222 else {'CoreDevice.output': {}}
                reader.feed_data(SettingsFrame().serialize() + DataFrame(1, data=encode_frame(payload)).serialize())
            return reader, writer

        async def mount(provider, *, rsd=None):
            if provider is usb:
                self.assertEqual(rsd.udid, UDID)
                self.assertEqual(rsd.product_version, version)
            else:
                self.assertIsNone(rsd)
            if version == '27.2.1' and provider is usb:
                # Let the real router signal that this release requires RSD.
                return await ensure_developer_image(usb)
            self.assertEqual(provider is usb, version != '27.2.1')
            self.assertEqual(self.ports, [2222])
            if update:
                update(table)
            else:
                table['Services'][endpoint] = entry

        usb = SimpleNamespace(udid=UDID, product_version=version, start_lockdown_service=AsyncMock())
        usb.start_lockdown_service.return_value.__aenter__.return_value = stream(reply())
        if stack is None:
            stack = self.enterContext(ExitStack())
        pair = stack.enter_context(patch('usb_rsd.developer_device'))
        pair.return_value.__aenter__.return_value = usb
        network = stack.enter_context(patch('usb_rsd.Network'))
        network.return_value.__aenter__.return_value.dial = dial
        self.mount = stack.enter_context(patch('ddi_mount.ensure_developer_image', side_effect=mount))

        def check_cleanup():
            pair.assert_called_once_with(UDID)
            usb.start_lockdown_service.assert_awaited_once_with('com.apple.internal.devicecompute.CoreDeviceProxy')
            network.assert_called_once()
            network.return_value.__aexit__.assert_awaited_once()
            usb.start_lockdown_service.return_value.__aexit__.assert_awaited_once()
            pair.return_value.__aexit__.assert_awaited_once()
            for writer in self.writers:
                writer.close.assert_called_once()
                writer.wait_closed.assert_awaited_once()

        stack.callback(check_cleanup)
        return UDID

    async def test_dtx_published_by_mount_is_opened_on_the_original_tunnel(self):
        from dtx_connection import _instruments_service

        udid = self.setup_route('17.4')
        async with usb_rsd.runner_rsd(udid, prepare_image=True) as rsd:
            connection = await _instruments_service(rsd)
            await connection.close()
        self.mount.assert_awaited_once()
        self.assertEqual(self.ports, [2222, 2222, 50011])

    async def test_coredevice_published_by_mount_launches_once_after_rediscovery(self):
        import device
        from core_launch import FEATURE

        udid = self.setup_route('26.4')
        statuses = [dict(availability='absent', busy=False, ready=False),
                    dict(ready=True, busy=False, runnerBundleId='runner')]
        with patch('device.wda_status', side_effect=statuses), patch('device.emit'):
            result = await device.start_runner(udid, 'runner', prepare_image=True)
        self.assertTrue(result['ready'])
        self.mount.assert_awaited_once()
        self.assertEqual(self.ports, [2222, 2222, 50010])
        sent = b''.join(call.args[0] for call in self.writers[-1].write.call_args_list)
        self.assertEqual(sent.count(FEATURE.encode()), 1)

    async def test_rsd_install_is_not_repeated_on_the_new_directory(self):
        from test_rsd_session import DTX

        udid = self.setup_route('27.2.1')
        async with usb_rsd.runner_rsd(udid, prepare_image=True) as rsd:
            self.assertEqual(self.mount.await_count, 2)  # USB routing, then one RSD install.
            first = self.mount.await_args_list[1].args[0]
            self.assertIsNone(first.peer_info)
            self.assertIsNot(first, rsd)
            self.assertEqual(rsd.get_service_port(DTX), 50011)
        self.assertEqual(self.ports, [2222, 2222])

    async def test_advertised_endpoint_keeps_the_original_catalog(self):
        udid = self.setup_route('26.4', published=True)
        async with usb_rsd.runner_rsd(udid, prepare_image=True):
            self.writers[0].close.assert_not_called()
        self.mount.assert_awaited_once()
        self.assertEqual(self.ports, [2222])

    async def test_fast_path_does_not_refresh_or_prepare_an_image(self):
        udid = self.setup_route('26.4')
        async with usb_rsd.runner_rsd(udid):
            self.writers[0].close.assert_not_called()
        self.mount.assert_not_awaited()
        self.assertEqual(self.ports, [2222])

    async def test_missing_endpoint_after_one_refresh_never_retries_the_mount(self):
        import device
        from rsd_session import InvalidServiceError

        udid = self.setup_route('17.4', update=lambda table: None)
        with (patch('device.wda_status') as probe, patch('device.emit') as emit,
              self.assertRaises(InvalidServiceError)):
            await device.start_runner(udid, 'runner', prepare_image=True)
        emit.assert_not_called()
        probe.assert_not_awaited()
        self.mount.assert_awaited_once()
        self.assertEqual(self.ports, [2222, 2222])

    async def test_changed_identity_on_rediscovery_prevents_launch(self):
        import device
        from test_rsd_session import DTX, catalog
        from xpc_values import XpcUInt64Type

        for field, value in [('UniqueDeviceID', 'other'), ('OSVersion', '26.4'), ('ChipID', XpcUInt64Type(457)),
                             ('UniqueChipID', XpcUInt64Type(124)), ('UniqueChipID', None)]:
            def update(table):
                table['Services'][DTX] = catalog()['Services'][DTX]
                if value is None:
                    del table['Properties'][field]
                else:
                    table['Properties'][field] = value

            with (self.subTest(field=field, value=value), ExitStack() as stack,
                  patch('device.wda_status') as probe, patch('device.emit') as emit):
                udid = self.setup_route('17.4', update=update, stack=stack)
                with self.assertRaises(ConnectionError):
                    await device.start_runner(udid, 'runner', prepare_image=True)
                emit.assert_not_called()
                probe.assert_not_awaited()
                self.mount.assert_awaited_once()
                self.assertEqual(self.ports, [2222, 2222])

    async def test_cancel_while_reopening_directory_does_not_repeat_image_preparation(self):
        udid = self.setup_route('17.4')
        original = usb_rsd.RemoteServiceDiscoveryService.connect

        async def connect(rsd):
            if self.ports:
                raise asyncio.CancelledError
            await original(rsd)

        with (patch.object(usb_rsd.RemoteServiceDiscoveryService, 'connect', connect),
              self.assertRaises(asyncio.CancelledError)):
            async with usb_rsd.runner_rsd(udid, prepare_image=True):
                self.fail('cancelled refresh yielded a session')
        self.mount.assert_awaited_once()
        self.assertEqual(self.ports, [2222])


class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.link = usb_rsd.Link('fd00::2', 'fd00::1', 1234, 16000)
        self.service = AsyncMock()
        self.service.reader = asyncio.StreamReader()
        self.net = usb_rsd.Network(self.service, self.link)

    async def test_upload_survives_silent_drop_of_large_packets(self):
        payload = bytes(range(256)) * 64 + b'123456789'
        received = bytearray()
        finished = asyncio.Event()
        expected = None

        async def peer(packet):
            nonlocal expected
            if packet[6] != 6 or len(packet) > 8192:
                return
            seq, = struct.unpack_from('!I', packet, 44)
            data = packet[40 + (packet[52] >> 4) * 4:]
            if packet[53] & 2:
                expected = (seq + 1) % 2**32
                self.service.reader.feed_data(acknowledge(packet, expected, handshake=True))
            elif data and seq == expected:
                received.extend(data)
                expected = (seq + len(data)) % 2**32
                self.service.reader.feed_data(acknowledge(packet, expected))
                if len(received) >= len(payload):
                    finished.set()

        self.service.sendall.side_effect = peer
        async with self.net:
            _, writer = await asyncio.wait_for(self.net.dial(self.link.peer, self.link.port), 3)
            try:
                writer.write(payload)
                await writer.drain()
                await asyncio.wait_for(finished.wait(), 3)
                self.assertEqual(received, payload)
            finally:
                writer.close()
                await writer.wait_closed()

    async def test_full_frames_survive_split_reads_and_datagram_boundaries(self):
        from contextlib import AsyncExitStack
        async with AsyncExitStack() as resources:
            interface, self.net.wire = usb_rsd.packet_pair(resources)
            loop = asyncio.get_running_loop()
            payload = bytes(15960)
            header = struct.pack('!IHBB16s16s', 6 << 28, len(payload), 6, 64, bytes(16), bytes(16))
            packet = header + payload
            self.service.reader.feed_data(packet[:41])
            receiver = asyncio.create_task(self.net._receive())
            await asyncio.sleep(0)
            self.service.reader.feed_data(packet[41:] + packet)
            self.service.reader.feed_eof()
            with self.assertRaises(EOFError):
                await asyncio.wait_for(receiver, 2)
            for _ in range(2):
                data = await asyncio.wait_for(loop.sock_recv(interface, 65536), 2)
                self.assertEqual(data, usb_rsd.LOCAL + usb_rsd.REMOTE + usb_rsd.IPV6 + packet)
            sent = asyncio.Event()
            self.service.sendall.side_effect = lambda data: sent.set()
            await loop.sock_sendall(interface, bytes(100))
            await loop.sock_sendall(interface, usb_rsd.REMOTE + usb_rsd.LOCAL + usb_rsd.IPV6 + packet)
            sender = asyncio.create_task(self.net._transmit())
            try:
                await asyncio.wait_for(sent.wait(), 2)
                self.service.sendall.assert_awaited_once_with(packet)
            finally:
                sender.cancel()
                await asyncio.gather(sender, return_exceptions=True)

    async def test_malformed_or_oversize_packet_fails_before_reading_body(self):
        for head in (bytes(40), b'\x60\0\0\0\xff\xff' + bytes(34)):
            self.service.reader.feed_data(head)
            with self.assertRaises(ConnectionError):
                await asyncio.wait_for(self.net._receive(), 1)

    async def test_tunnel_loss_aborts_pending_connect_and_releases_stack(self):
        async with self.net:
            for host, port in [('localhost', 1234), ('fd00::1', 0), ('fd00::1', 70000)]:
                with self.assertRaises(ConnectionError):
                    await self.net.dial(host, port)
            pending = asyncio.create_task(self.net.dial(self.link.peer, self.link.port))
            await asyncio.sleep(0)
            self.service.reader.feed_eof()
            with self.assertRaises(ConnectionError) as failure:
                await asyncio.wait_for(pending, 2)
            self.assertIsInstance(failure.exception.__cause__, asyncio.IncompleteReadError)
        self.assertFalse(usb_rsd.stack.stack_running)
        self.assertFalse(self.net.tasks)

    async def test_partial_writes_and_closing_active_streams(self):
        client = AsyncMock()
        client.close = Mock()
        client.shutdown = Mock()
        sent = bytearray()
        finished = asyncio.Event()
        def send(data):
            sent.extend(data[:2])
            return min(2, len(data))

        async def recv(size):
            await finished.wait()
            return b'ack' if client.recv.await_count == 1 else b''

        client.send.side_effect = send
        client.recv.side_effect = recv
        client.shutdown.side_effect = lambda how: finished.set()
        async with self.net:
            with patch('usb_rsd.tcp.socket', return_value=client):
                reader, writer = await self.net.dial(self.link.peer, self.link.port)
                try:
                    writer.write(b'hello')
                    await writer.drain()
                    writer.write_eof()
                    self.assertEqual(await asyncio.wait_for(reader.read(), 2), b'ack')
                finally:
                    writer.close()
                    await writer.wait_closed()
            self.assertEqual(sent, b'hello')
        client.shutdown.assert_called_once_with(usb_rsd.tcp.ShutdownHow.SHUT_WR)
        client.close.assert_called_once()
