"""RemoteXPC uploads through the native USB stream and an in-memory TCP peer."""
import asyncio
from types import SimpleNamespace
import unittest

from hyperframe.frame import DataFrame, PingFrame, SettingsFrame, WindowUpdateFrame

from test_usb_stream import LINK, PEER, MemoryPeer, until, use_native_library
from test_xpc_transport import data, decode_frames
from usb_stream import Network
from xpc_transport import RemoteXPCConnection
from xpc_values import HEADER_SIZE, FileTransferType, XpcInt64Type, decode_frame


PORT = LINK['port']
PREFIX = bytes(range(256)) * 64
SUCCESS = data({'error': XpcInt64Type(0)}, stream=3)


class NativeUploadTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        use_native_library(cls)

    async def asyncSetUp(self):
        self.peer = MemoryPeer()
        self.net = await self.enterAsyncContext(Network(self.peer, SimpleNamespace(**LINK)))

        async def dial(host, port):
            streams = await self.net.dial(host, port)
            # The last file has credit only for its preamble and first DATA block.
            settings = {SettingsFrame.INITIAL_WINDOW_SIZE: HEADER_SIZE + len(PREFIX)}
            self.peer.reply(port, SettingsFrame(settings=settings).serialize())
            return streams

        self.client = await self.enterAsyncContext(RemoteXPCConnection((PEER, PORT), open_connection=dial))
        self.writer = self.client.writer
        self.stream = self.peer.streams[PORT]

    async def start_last_block(self, create_task, tail):
        files = {'image': FileTransferType(5, 1), 'info': FileTransferType(len(PREFIX) + len(tail), 2)}
        await self.client.send_request({'routine': 'install', 'argv': files}, wanting_reply=True)
        await self.client.send_file_transfer(1, b'image')
        task = create_task(self.client.send_file_transfer(2, PREFIX + tail))
        await until(lambda: self.stream.received.endswith(PREFIX))
        self.before = bytes(self.stream.received)
        # One segment grants the remaining HTTP/2 credit and closes the TCP
        # window. drain() can return without the peer receiving the tail.
        self.peer.paused.add(PORT)
        self.peer.reply(PORT, WindowUpdateFrame(7, window_increment=len(tail)).serialize())
        return task

    async def queue_last_block(self, tail):
        async with asyncio.TaskGroup() as group:
            await self.start_last_block(group.create_task, tail)
        self.assertEqual(self.stream.received, self.before)

    def reopen(self):
        self.peer.paused.remove(PORT)
        self.peer.reply(PORT)

    async def assert_discarded(self, cancelled=None):
        # Reopen as soon as shutdown starts. Waiting for the close timeout
        # first would hide accidental flushing during graceful shutdown.
        await until(self.writer.is_closing)
        self.reopen()
        if cancelled is not None:
            with self.assertRaises(asyncio.CancelledError):
                await cancelled
        await self.assert_no_tail()

    async def assert_no_tail(self):
        # Complete a sibling exchange so the native stack processes the window
        # update and has an opportunity to emit any leftover packets.
        _, writer = await self.net.dial(PEER, PORT + 1)
        writer.close()
        await writer.wait_closed()
        self.assertEqual(len(self.stream.received), len(self.before))
        self.assertEqual(self.stream.received, self.before)
        self.assertFalse(self.stream.fin)
        self.assertFalse(self.net._streams)

    async def test_cancel_while_draining_last_block(self):
        async with asyncio.timeout(5), asyncio.TaskGroup() as group:
            self.writer.transport.set_write_buffer_limits(high=1024, low=0)
            upload = await self.start_last_block(group.create_task, b'x' * 16384)
            await until(lambda: 0 < self.writer.transport.get_write_buffer_size() < 16384)
            self.assertFalse(upload.done())
            upload.cancel()
            await self.assert_discarded(upload)

    async def test_cancel_discards_last_block_in_native_queue(self):
        async with asyncio.timeout(5):
            await self.queue_last_block(b'x' * 1024)
            await until(lambda: self.writer.transport.get_write_buffer_size() == 0)
            receipt = asyncio.create_task(self.client.receive_response())
            await asyncio.sleep(0)
            self.assertFalse(receipt.done())
            receipt.cancel()
            await self.assert_discarded(receipt)

    async def test_premature_success_with_buffered_end_stream_discards_tail(self):
        async with asyncio.timeout(5):
            await self.queue_last_block(b'x' * 16384)
            self.assertGreater(self.writer.transport.get_write_buffer_size(), 0)
            self.peer.reply(PORT, SUCCESS)
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await self.client.receive_response()
            await self.assert_discarded()

    async def test_premature_success_with_native_tail_aborts_before_close_timeout(self):
        async with asyncio.timeout(5):
            await self.queue_last_block(b'x' * 1024)
            await until(lambda: self.writer.transport.get_write_buffer_size() == 0)
            self.peer.reply(PORT, SUCCESS)
            # Reject the reply while the window is closed, before the two-second FIN timeout.
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await asyncio.wait_for(self.client.receive_response(), 1)
            await self.assert_discarded()

    async def queue_native_tail(self):
        tail = b'x' * 128
        await self.queue_last_block(tail)
        await until(lambda: self.writer.transport.get_write_buffer_size() == 0)
        # The native queue owns the tail and both HTTP/2 DATA headers.
        self.assertEqual(self.writer.get_extra_info('usb_pending_bytes'), len(tail) + 9 + 9)
        return tail

    async def check_premature_reply_on_reopen(self, *, separate):
        async with asyncio.timeout(5):
            await self.queue_native_tail()
            if separate:
                # Keep both segments in the same event-loop turn.
                self.peer.reply(PORT, SUCCESS)
                self.reopen()
            else:
                self.peer.paused.remove(PORT)
                self.peer.reply(PORT, SUCCESS)
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await asyncio.wait_for(self.client.receive_response(), 1)
            await self.assert_no_tail()

    async def test_premature_reply_reopening_window_does_not_flush_native_tail(self):
        await self.check_premature_reply_on_reopen(separate=False)

    async def test_premature_reply_then_immediate_window_update_does_not_flush_native_tail(self):
        await self.check_premature_reply_on_reopen(separate=True)

    async def test_ping_ack_drain_cannot_block_rejection_of_premature_reply(self):
        async with asyncio.timeout(5):
            # Pause drain on the third 16 KiB DATA frame and keep it paused
            # until the Python queue is empty. Only TCP should limit this write.
            self.writer.transport.set_write_buffer_limits(high=2 * (16384 + 9), low=0)
            tail = b'x' * (3 * 16384)
            upload = await self.start_last_block(asyncio.create_task, tail)
            self.peer.reply(PORT, WindowUpdateFrame(0, window_increment=len(tail)).serialize())
            await until(lambda: self.writer.get_extra_info('usb_pending_bytes') == 16384
                        and self.writer.transport.get_write_buffer_size() > 0)
            self.assertFalse(upload.done())
            self.peer.reply(PORT, PingFrame(opaque_data=b'pingtest').serialize() + SUCCESS)
            # A timeout must not cancel the sender and discard the evidence.
            done, _ = await asyncio.wait((upload,), timeout=1)
            self.reopen()
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await upload
            await self.assert_no_tail()
            self.assertIn(upload, done, 'Rejection waited for the TCP window to reopen')

    async def test_eof_reopening_window_discards_unconfirmed_tail(self):
        async with asyncio.timeout(5):
            await self.queue_native_tail()
            self.peer.paused.remove(PORT)
            self.peer.reply(PORT, flags=0x11)
            with self.assertRaises(ConnectionError):
                await self.client.receive_response()
            await self.assert_no_tail()

    async def send_fin_batch(self, size, *, header_first=False):
        # Start with a valid maximum-sized DATA payload. For a complete reply
        # send the nine-byte HTTP/2 header before the final receive batch.
        reply = {'error': XpcInt64Type(0), 'padding': b''}
        reply['padding'] = bytes(16384 + 9 - len(data(reply, stream=3)))
        frame = data(reply, stream=3)
        self.assertEqual(len(frame), 16384 + 9)
        start = 9 if header_first else 0

        # The preceding stream update reduced the advertised TCP window by 13.
        # Consume enough input for the stack to advertise a full 16 KiB again.
        credit = self.client._credit[0]
        updates = WindowUpdateFrame(0, window_increment=1).serialize() * 1000
        self.peer.reply(PORT, updates + frame[:start])
        await until(lambda: self.client._credit[0] == credit + 1000)
        if PORT in self.peer.paused:
            self.assertEqual(self.writer.get_extra_info('usb_pending_bytes'), 146)
            self.peer.paused.remove(PORT)

        # Both segments must be present in one poll, with FIN on the second.
        batch = frame[start:start + size]
        self.peer.reply(PORT, batch[:8192])
        self.peer.reply(PORT, batch[8192:], flags=0x11)
        return reply

    async def check_truncated_reply_with_fin(self, size):
        async with asyncio.timeout(5):
            await self.queue_native_tail()
            await self.send_fin_batch(size)
            with self.assertRaises(ConnectionError) as rejected:
                await self.client.receive_response()
            # A smaller TCP window could accidentally turn the full-ring test
            # into a passing short read. Check the actual payload delivered.
            partial = rejected.exception.__cause__
            self.assertIsInstance(partial, asyncio.IncompleteReadError)
            self.assertEqual((len(partial.partial), partial.expected), (size - 9, 16384))
            await self.assert_no_tail()

    async def test_truncated_reply_with_fin_one_byte_short_of_ring_discards_tail(self):
        await self.check_truncated_reply_with_fin(16383)

    async def test_truncated_reply_with_fin_filling_ring_discards_tail(self):
        await self.check_truncated_reply_with_fin(16384)

    async def test_complete_maximum_payload_with_fin_rejects_unconfirmed_tail(self):
        async with asyncio.timeout(5):
            await self.queue_native_tail()
            await self.send_fin_batch(16384, header_first=True)
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await self.client.receive_response()
            await self.assert_no_tail()

    async def test_complete_maximum_payload_with_fin_after_tail_acknowledgement(self):
        async with asyncio.timeout(5):
            tail = await self.queue_native_tail()
            self.reopen()
            await until(lambda: self.writer.get_extra_info('usb_pending_bytes') == 0)
            final = DataFrame(7, data=tail).serialize() + DataFrame(7, flags=['END_STREAM']).serialize()
            self.assertEqual(self.stream.received, self.before + final)
            reply = await self.send_fin_batch(16384, header_first=True)
            self.assertEqual(await self.client.receive_response(), reply)
            self.assertTrue(self.stream.fin)
            self.assertFalse(self.net._streams)

    async def test_complete_reply_wrapping_native_receive_ring_discards_tail(self):
        async with asyncio.timeout(5):
            await self.queue_native_tail()
            # SETTINGS (15) + stream credit (13) + 1,257 connection updates
            # (13 each) leave 15 bytes before the end of the 16 KiB RX ring.
            credit = self.client._credit[0]
            update = WindowUpdateFrame(0, window_increment=1).serialize()
            for start in range(0, 1257, 100):
                self.peer.reply(PORT, update * min(100, 1257 - start))
            await until(lambda: self.client._credit[0] == credit + 1257)
            self.assertEqual(self.writer.get_extra_info('usb_pending_bytes'), 146)

            # All 73 bytes arrive in the same TCP segment that opens the window.
            self.peer.paused.remove(PORT)
            self.peer.reply(PORT, SUCCESS)
            with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
                await asyncio.wait_for(self.client.receive_response(), 1)
            await self.assert_no_tail()

    async def test_split_reply_completed_only_after_tail_acknowledgement(self):
        async with asyncio.timeout(5):
            tail = await self.queue_native_tail()
            self.peer.paused.remove(PORT)
            self.peer.reply(PORT, SUCCESS[:15])
            # Unlike ring wrap, the peer withholds the rest of the reply until
            # it has actually received and acknowledged the file and END_STREAM.
            final = DataFrame(7, data=tail).serialize() + DataFrame(7, flags=['END_STREAM']).serialize()
            await until(lambda: self.stream.received.endswith(final)
                        and self.writer.get_extra_info('usb_pending_bytes') == 0)
            self.peer.reply(PORT, SUCCESS[15:])
            self.assertEqual(await self.client.receive_response(), {'error': 0})
            self.assertEqual(self.stream.received, self.before + final)
            self.assertTrue(self.stream.fin)
            self.assertFalse(self.net._streams)

    async def test_cancel_while_waiting_for_fin_after_acknowledged_upload(self):
        async with asyncio.timeout(5):
            tail = b'x' * 1024
            await self.queue_last_block(tail)
            ack = self.stream.ack
            self.reopen()
            final = DataFrame(7, data=tail).serialize() + DataFrame(7, flags=['END_STREAM']).serialize()
            await until(lambda: self.stream.received.endswith(final))
            self.assertEqual(self.stream.ack, (ack + len(final)) % 2**32)

            # MemoryPeer has acknowledged all DATA. Withhold only its FIN/ACK.
            reply = self.peer.reply

            def hold_fin(port, payload=b'', flags=0x10, **kwargs):
                if port != PORT or not flags & 1:
                    reply(port, payload, flags, **kwargs)

            self.peer.reply = hold_fin
            self.peer.reply(PORT, SUCCESS)
            receipt = asyncio.create_task(self.client.receive_response())
            await until(lambda: self.stream.fin or receipt.done())
            self.assertTrue(self.stream.fin)
            self.assertFalse(self.stream.sent_fin)
            self.assertFalse(receipt.done())
            receipt.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await receipt
            self.assertEqual(self.stream.received, self.before + final)
            self.assertFalse(self.net._streams)

    async def test_reopened_window_delivers_both_files_without_file_acknowledgements(self):
        async with asyncio.timeout(5):
            tail = b'z' * 1024
            await self.queue_last_block(tail)
            self.reopen()
            end = DataFrame(7, flags=['END_STREAM']).serialize()
            await until(lambda: self.stream.received.endswith(end))
            received = bytes(self.stream.received)
            frames = decode_frames(received[24:])  # Skip the HTTP/2 preface.
            for stream, number, expected in [(5, 1, b'image'), (7, 2, PREFIX + tail)]:
                preamble, *blocks, last = [f for f in frames if f.stream_id == stream and isinstance(f, DataFrame)]
                self.assertEqual(decode_frame(preamble.data).message_id, number)
                self.assertEqual(b''.join(f.data for f in blocks), expected)
                self.assertEqual(last.data, b'')
                self.assertIn('END_STREAM', last.flags)
            self.peer.reply(PORT, SUCCESS)
            self.assertEqual(await self.client.receive_response(), {'error': 0})
            await self.client.close()
            self.assertEqual(self.stream.received, received)
            self.assertTrue(self.stream.fin)
            self.assertFalse(self.net._streams)
