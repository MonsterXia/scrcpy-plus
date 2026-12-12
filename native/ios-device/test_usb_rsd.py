# SPDX-License-Identifier: MIT
import asyncio
import json
import struct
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
        usb = AsyncMock()
        conn = stream(reply())
        usb.start_lockdown_service.return_value.__aenter__.return_value = conn
        usb.udid = 'target'
        with patch('usb_rsd.Network') as network, patch('usb_rsd.RemoteServiceDiscoveryService') as make:
            rsd = make.return_value = AsyncMock(udid='other')
            with self.assertRaises(ConnectionError):
                async with usb_rsd.usb_rsd(usb):
                    self.fail('wrong target')
            usb.start_lockdown_service.assert_awaited_once_with('com.apple.internal.devicecompute.CoreDeviceProxy')
            rsd.close.assert_awaited_once()
            network.return_value.__aexit__.assert_awaited_once()
            usb.start_lockdown_service.return_value.__aexit__.assert_awaited_once()

    async def test_runner_selects_only_paired_usb_and_closes_on_cancel(self):
        with patch('usb_rsd.developer_device') as create, patch('usb_rsd.usb_rsd') as connect:
            create.return_value.__aenter__.return_value.product_version = '27.2.1'
            with self.assertRaises(asyncio.CancelledError):
                async with usb_rsd.runner_rsd('target'):
                    raise asyncio.CancelledError
            create.assert_called_once_with('target')
            connect.assert_called_once_with(create.return_value.__aenter__.return_value, mount_over_rsd=False)
            connect.return_value.__aexit__.assert_awaited_once()
            create.return_value.__aexit__.assert_awaited_once()

    async def test_pre_17_runner_uses_selected_lockdown_directly(self):
        with patch('usb_rsd.developer_device') as create, patch('usb_rsd.usb_rsd') as connect:
            lockdown = create.return_value.__aenter__.return_value
            lockdown.product_version = '16.7'
            async with usb_rsd.runner_rsd('target') as selected:
                self.assertIs(selected, lockdown)
            connect.assert_not_called()
            create.return_value.__aexit__.assert_awaited_once()

    async def test_only_mounting_uses_legacy_discovery_and_both_verify_identity(self):
        for mount, target in [(False, 'target'), (True, 'target'), (True, 'other')]:
            with (self.subTest(mount=mount, target=target), patch('usb_rsd.developer_device') as create,
                  patch('usb_rsd.Network') as network, patch('usb_rsd.RemoteServiceDiscoveryService') as current,
                  patch('pymobiledevice3.remote.remote_service_discovery.RemoteServiceDiscoveryService') as legacy):
                usb = create.return_value.__aenter__.return_value
                usb.product_version = '27.2.1'
                usb.udid = 'target'
                proxy = usb.start_lockdown_service.return_value
                proxy.__aenter__.return_value = stream(reply())
                selected, unused = (legacy, current) if mount else (current, legacy)
                rsd = selected.return_value = AsyncMock(udid=target)
                if target == 'target':
                    async with usb_rsd.runner_rsd('target', mount_over_rsd=mount) as session:
                        self.assertIs(session, rsd)
                else:
                    with self.assertRaises(ConnectionError):
                        async with usb_rsd.runner_rsd('target', mount_over_rsd=mount):
                            self.fail('wrong target')
                selected.assert_called_once_with(('fd00::1', 2222),
                                                 open_connection=network.return_value.__aenter__.return_value.dial)
                unused.assert_not_called()
                rsd.connect.assert_awaited_once()
                rsd.close.assert_awaited_once()
                usb.start_lockdown_service.assert_awaited_once()
                network.return_value.__aexit__.assert_awaited_once()
                proxy.__aexit__.assert_awaited_once()
                create.return_value.__aexit__.assert_awaited_once()

    async def test_cold_mount_and_runner_launch_share_one_legacy_session(self):
        import device
        absent = dict(availability='absent', ready=False, busy=False)
        ready = dict(availability='available', ready=True, busy=False, runnerBundleId='runner')
        for failure in [None, ConnectionResetError()]:
            with (self.subTest(failure=failure), patch('usb_rsd.developer_device') as create,
                  patch('usb_rsd.Network') as network, patch('usb_rsd.RemoteServiceDiscoveryService') as current,
                  patch('pymobiledevice3.remote.remote_service_discovery.RemoteServiceDiscoveryService') as legacy,
                  patch('device.ensure_developer_image', side_effect=failure) as mount,
                  patch('device.wda_status', side_effect=[absent, ready]),
                  patch('dtx_connection.DvtProvider') as instruments,
                  patch('device.ProcessChannel.open', return_value=AsyncMock()) as process,
                  patch('device.emit')):
                usb = create.return_value.__aenter__.return_value
                usb.product_version, usb.udid = '27.2.1', 'target'
                usb.start_lockdown_service.return_value.__aenter__.return_value = stream(reply())
                rsd = legacy.return_value = AsyncMock(udid='target', product_version='27.2.1')
                if failure:
                    with self.assertRaises(ConnectionResetError):
                        await device.start_runner('target', 'runner', mount_over_rsd=True)
                    instruments.assert_not_called()
                    process.assert_not_awaited()
                else:
                    status = await device.start_runner('target', 'runner', mount_over_rsd=True)
                    self.assertEqual(status, ready)
                    instruments.assert_called_once_with(rsd)
                    process.return_value.launch.assert_awaited_once()
                mount.assert_awaited_once_with(rsd)
                create.assert_called_once_with('target')
                network.assert_called_once()
                legacy.assert_called_once()
                current.assert_not_called()
                rsd.close.assert_awaited_once()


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
