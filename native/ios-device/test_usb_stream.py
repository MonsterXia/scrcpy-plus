"""No host networking. Exercise the bridge through actual ctypes callbacks."""
import asyncio
from collections import deque
import ctypes as c
import os
from ipaddress import IPv6Address
from pathlib import Path
import plistlib
import struct
import sys
import tempfile
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import usb_stream


HOST, PEER = 'fd00::2', 'fd00::1'
LOCAL, REMOTE = IPv6Address(HOST).packed, IPv6Address(PEER).packed
LINK = dict(host=HOST, peer=PEER, port=62000, mtu=16000)
CONTEXT = 0x123456789


def packet(payload=b'ack', source=REMOTE, target=LOCAL):
    return struct.pack('!IHBB16s16s', 6 << 28, len(payload), 6, 64, source, target) + payload


class LoaderTests(unittest.TestCase):
    def test_abi_check_rejects_wrong_version_and_incomplete_exports(self):
        with patch.object(usb_stream, '_library') as library:
            library.return_value.ios_usb_abi_version.return_value = 2
            with self.assertRaisesRegex(ConnectionError, 'Incompatible'):
                usb_stream.load_api()
            library.return_value.ios_usb_abi_version.return_value = 1
            del library.return_value.ios_usb_finish
            with self.assertRaises(AttributeError):
                usb_stream.load_api()

    def test_frozen_library_is_only_loaded_from_the_onedir_root(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'CDLL') as loader:
            root = Path(directory).resolve() / '_internal'
            root.mkdir()
            nested = root / 'nested'
            nested.mkdir()
            self.enterContext(patch.object(usb_stream, '__file__', str(nested / 'usb_stream.py')))
            self.enterContext(patch.object(sys, 'frozen', True, create=True))
            self.enterContext(patch.object(sys, '_MEIPASS', str(root), create=True))
            for platform, name in [('win32', 'ios_usb_stream.dll'), ('darwin', 'libios_usb_stream.dylib')]:
                with patch.object(sys, 'platform', platform):
                    (nested / name).touch()
                    (root.parent / name).touch()
                    with self.assertRaises(FileNotFoundError):
                        usb_stream._library()
                    loader.assert_not_called()
                    (root / name).touch()
                    usb_stream._library()
                    loader.assert_called_once_with(str(root / name))
                    loader.reset_mock()

    def test_relative_bundle_location_never_reaches_loader(self):
        with patch.object(sys, 'frozen', True, create=True), patch.object(c, 'CDLL') as loader:
            with patch.object(sys, '_MEIPASS', '_internal', create=True), self.assertRaises(FileNotFoundError):
                usb_stream._library()
            loader.assert_not_called()


async def until(condition):
    async with asyncio.timeout(2):
        while not condition():
            await asyncio.sleep(0)


class Library:
    """Only v1 symbols are visible to Network. Each stream has its own buffers."""

    def __init__(self):
        self.lib = SimpleNamespace()
        self.version = 1
        self.context = CONTEXT
        self.calls, self.bad_context, self.released = [], [], []
        self.created = self.freed = None
        self.times, self.frames, self.ports = [], [], []
        self.packets = deque()
        self.streams = {}
        self.initial_state = 2
        self.interval = 1000
        self.block_feed = 0
        self.feed_result = self.drain_result = None
        self.owner = threading.get_ident()
        self.tick = asyncio.Event()

        i, ctx, buf = c.c_int32, c.c_void_p, c.POINTER(c.c_uint8)

        def export(name, result, *params):
            def invoke(*args):
                self.calls.append(name)
                if threading.get_ident() != self.owner or (name not in ('abi_version', 'new')
                        and (args[0] != CONTEXT or self.freed is not None)):
                    self.bad_context.append(name)
                return getattr(self, name)(*args)
            setattr(self.lib, 'ios_usb_' + name, c.CFUNCTYPE(result, *params)(invoke))

        export('abi_version', c.c_uint32)
        export('new', ctx, buf, buf, c.c_uint16, c.c_uint64)
        export('free', None, ctx)
        export('open', i, ctx, c.c_uint16)
        export('poll', i, ctx, c.c_uint64)
        export('feed', i, ctx, buf, c.c_size_t)
        export('drain', i, ctx, buf, c.c_size_t)
        export('state', i, ctx, i)
        export('pending', i, ctx, i)
        export('write', i, ctx, i, buf, c.c_size_t)
        export('read', i, ctx, i, buf, c.c_size_t)
        export('finish', i, ctx, i)
        export('release', i, ctx, i)

    def abi_version(self):
        return self.version

    def new(self, host, peer, mtu, now):
        self.created = (c.string_at(host, 16), c.string_at(peer, 16), mtu)
        self.times.append(now)
        return self.context

    def free(self, ctx):
        self.freed = ctx

    def open(self, ctx, port):
        self.ports.append(port)
        number = len(self.ports)
        self.streams[number] = SimpleNamespace(state=self.initial_state, input=bytearray(), output=bytearray(),
                                               space=16384, read_result=None, write_result=None, fins=0)
        return number

    def poll(self, ctx, now):
        self.times.append(now)
        self.tick.set()
        return self.interval

    def feed(self, ctx, data, length):
        if self.feed_result is not None:
            return self.feed_result
        if self.block_feed:
            self.block_feed -= 1
            return 0
        self.frames.append(c.string_at(data, length))
        return length

    def drain(self, ctx, out, cap):
        if self.drain_result is not None:
            return self.drain_result
        if not self.packets:
            return 0
        data = self.packets.popleft()
        c.memmove(out, data, min(cap, len(data)))
        return len(data)

    def state(self, ctx, number):
        return self.streams[number].state

    def pending(self, ctx, number):
        return getattr(self.streams[number], 'pending', 0)

    def write(self, ctx, number, data, length):
        stream = self.streams[number]
        if stream.write_result is not None:
            return stream.write_result
        used = min(length, stream.space)
        stream.output.extend(c.string_at(data, used))
        return used

    def read(self, ctx, number, out, cap):
        stream = self.streams[number]
        if stream.read_result is not None:
            return stream.read_result
        size = min(len(stream.input), cap)
        c.memmove(out, bytes(stream.input[:size]), size)
        del stream.input[:size]
        return size

    def finish(self, ctx, number):
        self.streams[number].fins += 1
        return 0

    def release(self, ctx, number):
        self.released.append(number)
        return 0


class UsbStreamTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.lib = Library()
        self.service = SimpleNamespace(reader=asyncio.StreamReader(), sendall=AsyncMock())
        self.network = usb_stream.Network(self.service, SimpleNamespace(**LINK))
        self.enterContext(patch.object(usb_stream, '_library', return_value=self.lib.lib))

    async def asyncTearDown(self):
        self.assertFalse(self.network.tasks)
        self.assertFalse(self.lib.bad_context)
        if self.lib.created and self.lib.context:
            self.assertEqual(self.lib.freed, CONTEXT)
            self.assertEqual(self.lib.calls.count('free'), 1)
            self.assertCountEqual(self.lib.released, self.lib.streams.keys())
            self.assertEqual(self.lib.calls[-1], 'free')

    async def dial(self, port=62000, **options):
        return await asyncio.wait_for(self.network.dial(PEER, port, **options), 2)

    def notify(self):
        self.service.reader.feed_data(packet())

    async def close_stream(self, number, writer):
        writer.close()
        stream = self.lib.streams[number]
        await until(lambda: stream.fins == 1)
        stream.state = 4
        self.notify()
        await asyncio.wait_for(writer.wait_closed(), 1)

    async def test_version_null_context_and_bad_links_fail_before_io(self):
        for changes in ({'peer': HOST}, {'peer': 'fd01::1'}, {'peer': '::1'}, {'host': 'fd00::2%en0'},
                        {'peer': 'not-an-address'}, {'mtu': True}, {'mtu': 16001}, {'port': 0}):
            with self.subTest(changes=changes), self.assertRaises(ConnectionError):
                async with usb_stream.Network(self.service, SimpleNamespace(**{**LINK, **changes})):
                    self.fail()
        self.assertEqual(self.lib.calls, [])
        self.lib.version = 2
        with self.assertRaises(ConnectionError):
            await self.network.__aenter__()
        self.assertEqual(self.lib.calls, ['abi_version'])
        self.lib.version, self.lib.context = 1, None
        with self.assertRaises(ConnectionError):
            await self.network.__aenter__()
        self.assertNotIn('free', self.lib.calls)
        self.service.sendall.assert_not_awaited()

    async def test_dial_rejects_non_target_and_socket_overrides(self):
        with self.assertRaises(ConnectionError):
            await self.dial()
        async with self.network:
            for host, port in [(HOST, 1), ('localhost', 2), ('fd00::3', 3), (PEER, True),
                               (PEER, -1), (PEER, 0), (PEER, 65536), (PEER, '42')]:
                with self.assertRaises(ConnectionError):
                    await self.network.dial(host, port)
            for kwargs in [{'sock': object()}, {'local_addr': ('localhost', 1)}, {'limit': 0}, {'ssl': True}]:
                with self.assertRaises(ValueError):
                    await self.dial(**kwargs)
            self.assertFalse(self.lib.ports)
        with self.assertRaises(ConnectionError):
            await self.dial()

    async def test_pointer_width_monotonic_ticks_and_full_duplex_framing(self):
        outbound = packet(b'send', LOCAL, REMOTE)
        inbound = packet(bytes(15960))
        self.lib.interval, self.lib.block_feed = 2, 1
        self.lib.packets.extend([outbound, outbound])
        async with self.network:
            self.assertEqual(self.lib.created, (LOCAL, REMOTE, 16000))
            self.service.reader.feed_data(inbound[:41])
            await asyncio.wait_for(self.lib.tick.wait(), 1)
            self.assertFalse(self.lib.frames)
            self.service.reader.feed_data(inbound[41:] + packet(source=LOCAL) + packet(target=REMOTE) + packet())
            await until(lambda: len(self.lib.frames) == 2)
            self.assertEqual(self.lib.frames, [inbound, packet()])
            self.assertEqual(self.lib.calls.count('feed'), 3)
            self.assertEqual([call.args[0] for call in self.service.sendall.await_args_list], [outbound] * 2)
            self.assertEqual(self.lib.times, sorted(self.lib.times))

    async def test_reply_before_the_whole_request_is_queued_discards_this_stream(self):
        async with self.network:
            reader, writer = await self.dial()
            _, sibling = await self.dial(62001)
            writer.transport.expect_reply_after(200000)
            writer.write(b'x' * 32)
            self.lib.streams[1].input.extend(b'early response')
            self.notify()
            with self.assertRaisesRegex(ConnectionError, 'before write acknowledgement'):
                await asyncio.wait_for(reader.readexactly(1), 1)
            with self.assertRaises(ConnectionError):
                await writer.wait_closed()
            self.assertEqual(self.lib.released, [1])
            self.assertFalse(sibling.is_closing())
            sibling.transport.abort()

    async def test_sequential_writes_reject_unsolicited_input_and_eof_between_requests(self):
        async with self.network:
            for index, extra in enumerate((b'extra', b''), 1):
                reader, writer = await self.dial()
                stream = self.lib.streams[index]
                writer.transport.expect_reply_after(1)
                writer.write(b'q')
                stream.input.extend(b'ack' + extra)
                if not extra:
                    stream.state = 3
                self.notify()
                self.assertEqual(await asyncio.wait_for(reader.readexactly(3), 1), b'ack')
                with self.assertRaises(ConnectionError):
                    writer.transport.expect_reply_after(1024)
                self.assertEqual(stream.output, b'q')
                writer.transport.abort()

    async def test_reply_during_native_backpressure_never_reaches_the_reader(self):
        async with self.network:
            reader, writer = await self.dial()
            writer.transport.expect_reply_after(1)
            writer.write(b'x')
            stream = self.lib.streams[1]
            stream.pending = 1
            stream.input.extend(b'early response')
            self.notify()
            with self.assertRaisesRegex(ConnectionError, 'before write acknowledgement'):
                await asyncio.wait_for(reader.readexactly(1), 1)
            with self.assertRaises(ConnectionError):
                await writer.wait_closed()

    async def test_partial_writes_backpressure_and_half_close_then_reply(self):
        async with self.network:
            reader, writer = await self.dial()
            self.assertIsInstance(reader, asyncio.StreamReader)
            self.assertIsInstance(writer, asyncio.StreamWriter)
            stream = self.lib.streams[1]
            stream.space = 0
            writer.transport.set_write_buffer_limits(high=4, low=1)
            writer.write(b'hello')
            writer.write_eof()
            drain = asyncio.create_task(writer.drain())
            await until(lambda: 'write' in self.lib.calls)
            self.assertFalse(drain.done())
            self.assertFalse(stream.fins)
            stream.space = 2
            self.notify()
            await asyncio.wait_for(drain, 1)
            await until(lambda: stream.fins)
            self.assertEqual(stream.output, b'hello')
            stream.input.extend(b'reply')
            stream.state = 3
            self.notify()
            self.assertEqual(await asyncio.wait_for(reader.read(), 1), b'reply')
            self.assertEqual(stream.fins, 1)
            await self.close_stream(1, writer)

    async def test_bounded_paused_reader_still_flushes_before_peer_eof(self):
        async with self.network:
            reader, writer = await self.dial(limit=1024)
            stream = self.lib.streams[1]
            payload = bytes(range(256)) * 512
            stream.input.extend(payload)
            stream.state = 3
            self.notify()
            await until(lambda: not writer.transport.is_reading())
            self.assertEqual(len(stream.input), len(payload) - 16384)
            self.assertEqual(await asyncio.wait_for(reader.read(), 2), payload)
            writer.write(b'after peer FIN')
            await self.close_stream(1, writer)
            self.assertEqual(stream.output, b'after peer FIN')

    async def test_stream_failure_and_close_leave_other_stream_usable(self):
        async with self.network:
            reader, writer = await self.dial()
            other, active = await self.dial(65535)
            self.lib.streams[1].state = -1
            self.lib.streams[2].input.extend(b'live')
            self.notify()
            with self.assertRaises(ConnectionError):
                await asyncio.wait_for(reader.read(1), 1)
            with self.assertRaises(ConnectionError):
                await writer.wait_closed()
            self.assertEqual(await asyncio.wait_for(other.readexactly(4), 1), b'live')
            self.assertEqual(self.lib.released, [1])
            active.write(b'still open')
            await self.close_stream(2, active)
            self.assertEqual(self.lib.streams[2].output, b'still open')
            self.assertEqual(self.lib.ports, [62000, 65535])

    async def test_local_close_waits_for_poll_and_native_close(self):
        async with self.network:
            reader, writer = await self.dial()
            stream = self.lib.streams[1]
            writer.write(b'last')
            writer.close()
            await until(lambda: stream.fins == 1)
            await asyncio.sleep(0)
            self.assertEqual(stream.output, b'last')
            self.assertFalse(self.lib.released)
            stream.state = 4
            self.notify()
            await asyncio.wait_for(writer.wait_closed(), 1)
            self.assertEqual(self.lib.released, [1])
            self.assertTrue(reader.at_eof())

    async def test_close_timeout_fails_queued_and_unacknowledged_writes_only_on_that_stream(self):
        async with self.network:
            _, other = await self.dial()
            for number, space in [(2, 0), (3, 1024)]:
                _, writer = await self.dial()
                self.lib.streams[number].space = space
                writer.write(b'last')
                with patch.object(usb_stream, '_CLOSE_TIMEOUT', 0.05):
                    writer.close()
                with self.assertRaisesRegex(ConnectionError, 'timed out'):
                    await asyncio.wait_for(writer.wait_closed(), 1)
                self.assertEqual(self.lib.streams[number].fins, int(space > 0))
            self.assertEqual(self.lib.released, [2, 3])
            other.write(b'still open')
            await self.close_stream(1, other)
            self.assertEqual(self.lib.streams[1].output, b'still open')

    async def test_slow_stream_does_not_stall_another_or_reorder_bytes(self):
        async with self.network:
            _, slow = await self.dial()
            _, fast = await self.dial(65535)
            self.lib.streams[1].space = 0
            slow.write(bytes(70000))
            slow.write(b'tail')
            fast.write(b'first')
            await until(lambda: self.lib.streams[2].output == b'first')
            self.assertFalse(self.lib.streams[1].output)
            self.lib.streams[1].space = 5000
            self.notify()
            await asyncio.wait_for(slow.drain(), 1)
            await until(lambda: not slow.transport.get_write_buffer_size())
            self.assertEqual(self.lib.streams[1].output, bytes(70000) + b'tail')
            slow.transport.abort()
            fast.transport.abort()

    async def test_backpressure_is_bounded_and_drain_cancellation_is_local(self):
        async with self.network:
            _, writer = await self.dial()
            self.lib.streams[1].space = 0
            writer.write(bytes(256 << 10))
            with self.assertRaises(BufferError):
                writer.write(b'x')
            drain = asyncio.create_task(writer.drain())
            await asyncio.sleep(0)
            self.assertFalse(drain.done())
            drain.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await drain
            self.assertEqual(writer.transport.get_write_buffer_size(), 256 << 10)
            writer.transport.abort()
            await writer.wait_closed()
            self.assertFalse(self.network.closed.is_set())

    async def test_pending_connect_cancellation_reclaims_capacity(self):
        self.lib.initial_state = 1
        async with self.network:
            calls = [asyncio.create_task(self.network.dial(PEER, 10 + i)) for i in range(16)]
            await until(lambda: len(self.lib.ports) == 16)
            with self.assertRaises(ConnectionError):
                await self.dial()
            self.assertEqual(len(self.lib.ports), 16)
            for call in calls:
                call.cancel()
            results = await asyncio.gather(*calls, return_exceptions=True)
            self.assertTrue(all(isinstance(exc, asyncio.CancelledError) for exc in results))
            self.assertEqual(len(self.lib.released), 16)
            self.lib.initial_state = 2
            _, writer = await self.dial()
            await self.close_stream(17, writer)

    async def test_link_loss_fails_pending_connect_and_active_drain(self):
        async with self.network:
            _, writer = await self.dial()
            self.lib.streams[1].space = 0
            writer.write(bytes(70000))
            self.lib.initial_state = 1
            dial = asyncio.create_task(self.dial())
            drain = asyncio.create_task(writer.drain())
            await until(lambda: len(self.lib.ports) == 2)
            self.service.reader.feed_eof()
            with self.assertRaises(ConnectionError) as failure:
                await dial
            self.assertIsInstance(failure.exception.__cause__, asyncio.IncompleteReadError)
            with self.assertRaises(ConnectionError):
                await asyncio.wait_for(drain, 1)
            with self.assertRaises(ConnectionError):
                await writer.wait_closed()

    async def test_cancel_context_cleans_up_blocked_send_and_reader(self):
        started = asyncio.Event()

        async def send(packet):
            started.set()
            await asyncio.Event().wait()

        async def session():
            async with self.network:
                await asyncio.Event().wait()

        self.service.sendall.side_effect = send
        self.lib.packets.extend([packet(b'out', LOCAL, REMOTE)] * 3)
        before = asyncio.all_tasks()
        task = asyncio.create_task(session())
        await asyncio.wait_for(started.wait(), 1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual(len(self.lib.packets), 2)
        self.assertFalse(asyncio.all_tasks() - before)

    async def test_invalid_usb_or_abi_lengths_stop_without_sending(self):
        for field, value, received in [
            ('interval', -1, b''), ('interval', 1001, b''), ('drain_result', -1, b''),
            ('drain_result', 16001, b''), ('feed_result', 1, packet()), ('feed_result', -1, packet()),
            ('packets', deque([packet()]), b''), ('packets', deque([packet(b'out', LOCAL, REMOTE) + b'x']), b''),
            ('interval', 1, bytes(40)), ('interval', 1, packet(bytes(15961))[:40]),
        ]:
            with self.subTest(field=field, value=value):
                fake = Library()
                setattr(fake, field, value)
                service = SimpleNamespace(reader=asyncio.StreamReader(), sendall=AsyncMock())
                service.reader.feed_data(received)
                with patch.object(usb_stream, '_library', return_value=fake.lib):
                    async with usb_stream.Network(service, SimpleNamespace(**LINK)) as net:
                        await asyncio.wait_for(net.closed.wait(), 1)
                        self.assertIsInstance(net.failure, ConnectionError)
                self.assertEqual(fake.freed, CONTEXT)
                service.sendall.assert_not_awaited()

    async def test_pending_native_bytes_are_per_stream_and_require_a_live_context(self):
        async with self.network:
            _, writer = await self.dial()
            _, sibling = await self.dial(62001)
            self.lib.streams[1].pending = 1042
            self.assertEqual(writer.get_extra_info('usb_pending_bytes'), 1042)
            self.assertEqual(writer.transport.get_write_buffer_size(), 0)
            self.assertEqual(sibling.get_extra_info('usb_pending_bytes'), 0)
            self.lib.streams[1].pending = -1
            with self.assertRaises(ConnectionError):
                writer.get_extra_info('usb_pending_bytes')
            writer.transport.abort()
            sibling.transport.abort()
        with self.assertRaises(ConnectionError):
            writer.get_extra_info('usb_pending_bytes')

    async def test_invalid_stream_counts_are_never_copied(self):
        async with self.network:
            for number, field in enumerate(('read_result', 'write_result'), 1):
                reader, writer = await self.dial()
                setattr(self.lib.streams[number], field, 16385)
                writer.write(b'x')
                with self.assertRaises(ConnectionError):
                    await asyncio.wait_for(reader.read(), 1)
                with self.assertRaises(ConnectionError):
                    await writer.wait_closed()
                self.assertFalse(self.network.closed.is_set())


class MemoryPeer:
    """In-memory replies to the native stack's frames on this test link only."""

    def __init__(self):
        self.reader = asyncio.StreamReader()
        self.streams = {}
        self.paused = set()
        self.max_packet = 0

    def reply(self, port, payload=b'', flags=0x10, *, corrupt=False):
        stream = self.streams[port]
        window = 0 if port in self.paused else 65535
        segment = bytearray(struct.pack('!HHIIBBHHH', port, stream.local, stream.seq, stream.ack,
                                        0x50, flags, window, 0, 0) + payload)
        pseudo = REMOTE + LOCAL + struct.pack('!II', len(segment), 6)
        total = sum(word for word, in struct.iter_unpack('!H', pseudo + segment + bytes(len(segment) % 2)))
        while total >> 16:
            total = (total & 65535) + (total >> 16)
        struct.pack_into('!H', segment, 16, 65535 - total)
        if corrupt:
            segment[-1] ^= 1
        else:
            stream.seq += len(payload) + bool(flags & 3)
            stream.sent_fin |= bool(flags & 1)
        self.reader.feed_data(packet(segment))

    async def sendall(self, frame):
        self.max_packet = max(len(frame), self.max_packet)
        local, port, seq = struct.unpack_from('!HHI', frame, 40)
        flags = frame[53]
        payload = frame[40 + 4 * (frame[52] >> 4):]
        if flags & 2:
            self.streams[port] = SimpleNamespace(local=local, seq=1000, ack=(seq + 1) % 2**32,
                                                 received=bytearray(), sent_fin=False, fin=False)
            self.reply(port, flags=0x12)
        elif payload or flags & 1:
            stream = self.streams[port]
            if stream.ack == seq and port not in self.paused:
                stream.received.extend(payload)
                stream.fin = bool(flags & 1)
                stream.ack = (seq + len(payload) + stream.fin) % 2**32
            if stream.fin and not stream.sent_fin:
                self.reply(port, struct.pack('!H', port), flags=0x11)
            else:
                self.reply(port)


def use_native_library(cls):
    """Select an explicit test artifact without changing the frozen loader."""
    module = Path(usb_stream.__file__).resolve()
    target = Path(os.environ.get('CARGO_TARGET_DIR', module.parents[1] / 'ios-usb-stream' / 'target'))
    triple = {
        'darwin': 'aarch64-apple-darwin',
        'win32': 'x86_64-pc-windows-msvc',
        'linux': 'x86_64-unknown-linux-gnu',
    }[sys.platform]
    library = usb_stream._library_path()
    for folder in (target / triple / 'release', target / 'release', library.parent):
        if (folder / library.name).is_file():
            cls.enterClassContext(patch.object(usb_stream, '__file__', str(folder.resolve() / module.name)))
            return
    raise FileNotFoundError('Build native/ios-usb-stream with cargo build --locked --release --lib')


class NativeStreamTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        use_native_library(cls)

    async def asyncSetUp(self):
        self.peer = MemoryPeer()
        self.net = await self.enterAsyncContext(usb_stream.Network(self.peer, SimpleNamespace(**LINK)))

    async def test_image_upload_and_large_mount_plists_with_nonempty_write_queue(self):
        from image_service import PersonalizedImageMounter

        def frame(fields):
            body = plistlib.dumps(fields)
            return struct.pack('>I', len(body)) + body

        image = bytes(range(256)) * 2051
        complete = {'Status': 'Complete'}
        lookup = [
            (frame({'Command': 'LookupImage', 'ImageType': 'Personalized'}), {'ImageSignature': []}),
            (frame({'Command': 'CopyDevices'}), {'EntryList': []}),
        ]
        for port, signature, trust in [(62000, b'ticket', b'trust'),
                                       (62001, b't' * (1 << 20), b'c' * (4 << 20))]:
            with self.subTest(port=port):
                reader, writer = await self.net.dial(PEER, port)
                if port == 62001:
                    writer.transport.set_write_buffer_limits(high=252 << 10, low=240 << 10)
                fields = {'ImageType': 'Personalized', 'ImageSignature': signature}
                receive = frame({'Command': 'ReceiveBytes', 'ImageSize': len(image), **fields})
                mount = frame({'Command': 'MountImage', 'ImageTrustCache': trust, **fields})

                async def respond():
                    received = self.peer.streams[port].received
                    offset = 0
                    for expected, reply in [*lookup, (receive, {'Status': 'ReceiveBytesAck'}),
                                            (image, complete), *lookup, (mount, complete)]:
                        end = offset + len(expected)
                        while len(received) < end:
                            await asyncio.sleep(0)
                        self.assertEqual(len(received), end)
                        self.assertEqual(received[offset:end], expected)
                        offset = end
                        self.peer.reply(port, frame(reply))

                async def close():
                    writer.close()
                    await writer.wait_closed()

                stream = SimpleNamespace(reader=reader, writer=writer, close=close)
                device = SimpleNamespace(udid='paired-test', product_version='17.0',
                                         start_lockdown_service=AsyncMock(return_value=stream))
                async with asyncio.timeout(20), asyncio.TaskGroup() as group:
                    group.create_task(respond())
                    async with PersonalizedImageMounter(device) as mounter:
                        await mounter._upload_and_mount(image, signature, ImageTrustCache=trust)
                self.assertTrue(self.peer.streams[port].fin)

    async def test_large_plist_cancellation_and_disconnect_stop_the_blocked_write(self):
        from usb_services import PlistService

        for port in (62000, 62001):
            self.peer.paused.add(port)
            reader, writer = await self.net.dial(PEER, port)
            channel = PlistService((reader, writer))
            task = asyncio.create_task(channel.send({'Command': 'MountImage', 'ImageSignature': bytes(1 << 20)}))
            try:
                await until(lambda: task.done() or writer.transport.get_write_buffer_size() > 65536)
                self.assertFalse(task.done())
                if port == 62000:
                    task.cancel()
                    with self.assertRaises(asyncio.CancelledError):
                        await task
                else:
                    self.peer.reader.feed_eof()
                    with self.assertRaises(ConnectionError):
                        await asyncio.wait_for(task, 2)
                self.assertFalse(self.peer.streams[port].received)
            finally:
                writer.transport.abort()
                await asyncio.gather(task, return_exceptions=True)

    async def test_close_preserves_native_queue_across_zero_window(self):
        self.peer.paused.add(62000)
        async with asyncio.timeout(4):
            reader, writer = await self.net.dial(PEER, 62000)
            payload = bytes(range(256)) * 32
            writer.write(payload)
            writer.close()
            closed = asyncio.create_task(writer.wait_closed())
            await asyncio.sleep(0.7)  # Longer than the original unconditional 500 ms release.
            self.assertFalse(closed.done())
            self.assertFalse(self.peer.streams[62000].received)
            self.peer.paused.clear()
            self.peer.reply(62000)
            await closed
            self.assertEqual(self.peer.streams[62000].received, payload)
            self.assertTrue(self.peer.streams[62000].fin)
            self.assertEqual(await reader.read(), struct.pack('!H', 62000))

    async def test_long_backpressure_parallel_fin_reset_and_bad_checksum(self):
        self.peer.paused.add(62000)
        async with asyncio.timeout(8):
            ports = range(62000, 62016)
            streams = await asyncio.gather(*(self.net.dial(PEER, port) for port in ports))
            slow_reader, slow = streams[0]
            payload = bytes(range(256)) * 640
            slow.write(payload)
            blocked = asyncio.create_task(slow.drain())
            reset_reader, reset = streams[1]
            self.peer.reply(62001, flags=0x14)
            with self.assertRaises(ConnectionError):
                await reset_reader.read()
            with self.assertRaises(ConnectionError):
                await reset.wait_closed()
            for port, (reader, writer) in zip(ports[2:], streams[2:]):
                self.peer.reply(port, b'bad', corrupt=True)
                self.peer.reply(port, b'good', flags=0x11)
                self.assertEqual(await reader.read(), b'good')
                writer.write(struct.pack('!H', port) * 1100)
                writer.close()
            await asyncio.gather(*(writer.wait_closed() for _, writer in streams[2:]))
            for port in ports[2:]:
                self.assertEqual(self.peer.streams[port].received, struct.pack('!H', port) * 1100)
            await asyncio.sleep(1.1)
            self.assertFalse(blocked.done())
            self.peer.paused.clear()
            self.peer.reply(62000)
            await blocked
            slow.write_eof()
            self.assertEqual(await slow_reader.read(), struct.pack('!H', 62000))
            await slow.wait_closed()
            self.assertEqual(self.peer.streams[62000].received, payload)
            self.assertLessEqual(self.peer.max_packet, 1460)
            self.assertFalse(self.net._streams)

    async def test_truncated_usb_frame_disconnects_blocked_writer_and_reader(self):
        self.peer.paused.add(62000)
        async with asyncio.timeout(3):
            _, writer = await self.net.dial(PEER, 62000)
            reader, other = await self.net.dial(PEER, 62001)
            writer.write(bytes(100000))
            drain = asyncio.create_task(writer.drain())
            await asyncio.sleep(0)
            self.assertFalse(drain.done())
            self.peer.reader.feed_data(packet(b'broken')[:-1])
            self.peer.reader.feed_eof()
            with self.assertRaises(ConnectionError):
                await drain
            with self.assertRaises(ConnectionError):
                await reader.read(1)
            self.assertIsInstance(self.net.failure, asyncio.IncompleteReadError)
            self.assertTrue(writer.is_closing() and other.is_closing())
            self.assertFalse(self.net._streams)

    async def test_equal_addresses_and_stream_ids_on_two_links_do_not_share_state(self):
        other = MemoryPeer()
        async with asyncio.timeout(3), usb_stream.Network(other, SimpleNamespace(**LINK)) as second:
            (reader, writer), (lost, closed) = await asyncio.gather(
                self.net.dial(PEER, 62000), second.dial(PEER, 62000))
            self.assertEqual(writer.transport.id, closed.transport.id)
            self.peer.reply(62000, b'first')
            other.reply(62000, b'second')
            self.assertEqual(await reader.readexactly(5), b'first')
            self.assertEqual(await lost.readexactly(6), b'second')
            other.reader.feed_eof()
            with self.assertRaises(ConnectionError):
                await closed.wait_closed()
            writer.write(b'after disconnect')
            writer.close()
            await writer.wait_closed()
            self.assertEqual(self.peer.streams[62000].received, b'after disconnect')
            self.assertFalse(other.streams[62000].received)
