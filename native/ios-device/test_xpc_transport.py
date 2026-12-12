"""Offline RemoteXPC framing and exchange tests using an injected byte stream."""
import asyncio
import socket
import struct
import unittest
from unittest.mock import AsyncMock, Mock
from uuid import UUID

from hyperframe.frame import (
    DataFrame, Frame, GoAwayFrame, HeadersFrame, PingFrame, RstStreamFrame, SettingsFrame, WindowUpdateFrame,
)

from xpc_transport import RemoteXPCConnection
from xpc_values import (
    MAX_FRAME_SIZE, FileTransferType, XpcFlags, XpcInt64Type, XpcUInt64Type, decode_frame, encode_frame,
)

ADDRESS = ('fd00::2', 50200)


def data(payload, stream=1, **options):
    return DataFrame(stream, data=encode_frame(payload, **options)).serialize()


def decode_frames(raw):
    frames = []
    while raw:
        frame, size = Frame.parse_frame_header(memoryview(raw[:9]))
        frame.parse_body(memoryview(raw[9:9 + size]))
        frames.append(frame)
        raw = raw[9 + size:]
    return frames


class TransportTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.input = asyncio.StreamReader()
        self.output = Mock(spec=asyncio.StreamWriter)
        self.raw = bytearray()
        self.output.write.side_effect = self.raw.extend
        self.output.get_extra_info.return_value = 0
        self.output.close.side_effect = self.input.feed_eof
        self.dial = AsyncMock(return_value=(self.input, self.output))
        self.client = RemoteXPCConnection(ADDRESS, open_connection=self.dial)
        self.addAsyncCleanup(self.client.close)

    async def connect(self, settings=None):
        self.input.feed_data(SettingsFrame(settings=settings).serialize())
        await self.client.connect()
        self.dial.assert_awaited_once_with(*ADDRESS)
        self.assertEqual(self.raw[:24], b'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n')
        frames = decode_frames(self.raw[24:])
        self.raw.clear()
        return frames

    def buffer_writes(self):
        # A short write can stay queued even after drain() returns.
        pending = bytearray()
        self.output.write.side_effect = pending.extend
        self.output.transport.get_write_buffer_size.side_effect = lambda: len(pending)
        self.output.transport.abort.side_effect = pending.clear

        def flush_on_close():
            self.raw.extend(pending)
            self.input.feed_eof()

        self.output.close.side_effect = flush_on_close
        return pending

    async def test_http2_startup_and_device_handshake(self):
        frames = await self.connect()
        self.assertEqual([(type(f), f.stream_id) for f in frames], [
            (SettingsFrame, 0), (WindowUpdateFrame, 0), (HeadersFrame, 1), (DataFrame, 1),
            (HeadersFrame, 3), (DataFrame, 1), (DataFrame, 3), (SettingsFrame, 0),
        ])
        self.assertEqual(frames[0].settings, {3: 100, 4: 16777216})
        self.assertEqual(frames[1].window_increment, 16711681)
        self.assertTrue(all('END_HEADERS' in frames[i].flags for i in [2, 4]))
        self.assertIn('ACK', frames[-1].flags)
        for index, expected in [(3, (1, 20, 0)), (5, (0x201, 0, 0)), (6, (0x400001, 0, 0))]:
            self.assertEqual(struct.unpack_from('<IIQQ', frames[index].data), (0x29b00b92, *expected))
        self.assertEqual(decode_frame(frames[3].data).payload, {})
        await self.client.send_device_handshake(UUID(int=42))
        frame, = decode_frames(self.raw)
        message = decode_frame(frame.data)
        self.assertEqual((frame.stream_id, message.flags, message.message_id), (1, 0x101, 1))
        self.assertEqual(message.payload, {
            'MessageType': 'Handshake', 'MessagingProtocolVersion': 7, 'UUID': UUID(int=42),
            'Properties': {'RemoteXPCVersionFlags': 72057594037927942, 'SensitivePropertiesVisible': True},
            'Services': {},
        })
        self.assertIs(type(message.payload['MessagingProtocolVersion']), XpcUInt64Type)
        self.assertIs(type(message.payload['Properties']['RemoteXPCVersionFlags']), XpcUInt64Type)

    async def test_split_headers_interleaving_and_coalesced_messages(self):
        await self.connect()
        first = encode_frame({'slot': 'one'})
        second = encode_frame({'slot': 'two'})
        third = encode_frame({'slot': 'three'})
        self.input.feed_data(data(None) + data({}, 3) + DataFrame(1, data=first[:13]).serialize())
        self.input.feed_data(DataFrame(3, data=second[:25]).serialize())
        self.input.feed_data(DataFrame(3, data=second[25:] + third).serialize())
        self.input.feed_data(DataFrame(1, data=first[13:]).serialize())
        self.input.feed_eof()
        self.assertEqual([await self.client.receive_response() for _ in range(3)],
                         [{'slot': 'two'}, {'slot': 'three'}, {'slot': 'one'}])

    async def test_requests_are_serialized_and_message_ids_are_odd(self):
        await self.connect()
        first = asyncio.create_task(self.client.send_receive_request({'launch': 'first'}))
        await asyncio.sleep(0)
        second = asyncio.create_task(self.client.send_receive_request({'launch': 'second'}))
        await asyncio.sleep(0)
        self.assertEqual(len(decode_frames(self.raw)), 1)
        self.input.feed_data(data({'success': True}, stream=3, message_id=900))
        self.assertEqual(await first, {'success': True})
        self.input.feed_data(data({'denied': True}))
        self.assertEqual(await second, {'denied': True})
        calls = [decode_frame(f.data) for f in decode_frames(self.raw)]
        self.assertEqual([(c.flags, c.message_id, c.payload['launch']) for c in calls],
                         [(0x10101, 1, 'first'), (0x10101, 3, 'second')])

    async def test_ping_settings_and_credit_updates_do_not_become_responses(self):
        await self.connect()
        self.input.feed_data(PingFrame(opaque_data=b'12345678').serialize())
        self.input.feed_data(PingFrame(flags=['ACK'], opaque_data=b'87654321').serialize())
        self.input.feed_data(SettingsFrame(flags=['ACK']).serialize() + SettingsFrame(settings={4: 64000}).serialize())
        self.input.feed_data(WindowUpdateFrame(1, window_increment=1).serialize())
        self.input.feed_data(data({'value': True}))
        self.assertEqual(await self.client.receive_response(), {'value': True})
        ping, settings = decode_frames(self.raw)
        self.assertEqual(ping.opaque_data, b'12345678')
        self.assertIsInstance(settings, SettingsFrame)
        self.assertTrue(all('ACK' in f.flags for f in (ping, settings)))

    async def test_send_waits_for_both_flow_windows_and_splits_data(self):
        await self.connect({4: 70})  # The two startup messages on stream 1 used 68 bytes.
        request = {'blob': bytes(70000)}
        sending = asyncio.create_task(self.client.send_request(request))
        await asyncio.sleep(0)
        self.assertEqual(len(decode_frames(self.raw)[0].data), 2)
        self.input.feed_data(WindowUpdateFrame(1, window_increment=80000).serialize())
        await asyncio.sleep(0)
        self.assertFalse(sending.done())
        self.input.feed_data(WindowUpdateFrame(0, window_increment=80000).serialize())
        await asyncio.wait_for(sending, 1)
        frames = decode_frames(self.raw)
        self.assertTrue(all(f.stream_id == 1 and len(f.data) <= 16384 for f in frames))
        self.assertEqual(decode_frame(b''.join(f.data for f in frames)).payload, request)

    async def test_receive_replenishes_connection_and_stream_credit(self):
        await self.connect()
        response = {'catalog': bytes(40000)}
        raw = encode_frame(response)
        for start in range(0, len(raw), 16384):
            self.input.feed_data(DataFrame(3, data=raw[start:start + 16384]).serialize())
        self.assertEqual(await self.client.receive_response(), response)
        frames = decode_frames(self.raw)
        self.assertEqual([(f.stream_id, f.window_increment) for f in frames], [(0, 32768), (3, 32768)])

    async def test_final_data_is_delivered_before_end_of_stream(self):
        await self.connect()
        self.input.feed_data(DataFrame(3, data=encode_frame({'done': True}), flags=['END_STREAM']).serialize())
        self.assertEqual(await self.client.receive_response(), {'done': True})
        with self.assertRaises(ConnectionError):
            await self.client.receive_response()
        self.output.close.assert_called_once()

    async def test_normal_close_waits_without_aborting(self):
        await self.connect()
        self.buffer_writes()
        await self.client.send_request({'one': True})
        await self.client.close()
        await self.client.close()
        self.assertEqual(decode_frame(decode_frames(self.raw)[0].data).payload, {'one': True})
        self.output.close.assert_called_once()
        self.output.wait_closed.assert_awaited_once()
        self.output.transport.abort.assert_not_called()

    async def test_close_timeout_aborts_once(self):
        await self.connect()
        self.output.wait_closed.side_effect = TimeoutError()
        await self.client.close()
        await self.client.close()
        self.output.close.assert_called_once()
        self.output.transport.abort.assert_called_once()

    async def test_cancelling_close_aborts_and_propagates(self):
        await self.connect()
        waiting = asyncio.Event()

        async def wait_closed():
            waiting.set()
            await asyncio.Event().wait()

        self.output.wait_closed.side_effect = wait_closed
        closing = asyncio.create_task(self.client.close())
        await asyncio.wait_for(waiting.wait(), 2)
        closing.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await closing
        await self.client.close()
        self.output.transport.abort.assert_called_once()

    async def test_cancelled_exchange_closes_and_does_not_send_queued_request(self):
        await self.connect()
        first = asyncio.create_task(self.client.send_receive_request({'write': True}))
        await asyncio.sleep(0)
        queued = asyncio.create_task(self.client.send_receive_request({'write': False}))
        await asyncio.sleep(0)
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        with self.assertRaises(ConnectionError):
            await queued
        self.assertEqual(len(decode_frames(self.raw)), 1)
        self.output.close.assert_called_once()
        self.output.wait_closed.assert_awaited_once()

    async def test_cancelled_call_does_not_flush_a_buffered_request(self):
        await self.connect()
        pending = self.buffer_writes()
        call = asyncio.create_task(self.client.send_receive_request({'launch': 'demo'}))
        await asyncio.sleep(0)
        self.assertTrue(pending)
        call.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await call
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_failed_context_aborts_between_exchanges(self):
        self.input.feed_data(SettingsFrame().serialize())
        with self.assertRaisesRegex(RuntimeError, 'interrupted'):
            async with self.client:
                self.raw.clear()
                self.buffer_writes()
                await self.client.send_request({'one': True})
                raise RuntimeError('interrupted')
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_loss_after_dispatch_never_replays_the_write(self):
        await self.connect()
        self.input.feed_data(data({'ok': True})[:-1])
        self.input.feed_eof()
        self.output.wait_closed.side_effect = RuntimeError('secondary cleanup failure')
        with self.assertRaises(ConnectionError):
            await self.client.send_receive_request({'launch': 'runner'})
        with self.assertRaises(ConnectionError):
            await self.client.connect()
        await self.client.close()
        self.assertEqual(len(decode_frames(self.raw)), 1)
        self.dial.assert_awaited_once()
        self.output.close.assert_called_once()

    async def test_file_descriptors_require_an_explicit_announcement(self):
        await self.connect()
        with self.assertRaises(ValueError):
            await self.client.send_request({'assets': [{'image': FileTransferType(1024, 3)}]})
        self.assertEqual(self.raw, b'')

    async def blocked_drain(self):
        await self.connect()
        await self.client.send_request({'argv': {'image': FileTransferType(3, 1)}}, wanting_reply=True)
        blocked = asyncio.Event()

        async def drain():
            if decode_frames(self.raw)[-1].data == b'abc':
                blocked.set()
                await asyncio.Event().wait()

        self.output.drain.side_effect = drain
        async with asyncio.timeout(2):
            task = asyncio.create_task(self.client.send_file_transfer(1, b'abc'))
            await blocked.wait()
        return task

    async def test_reset_interrupts_blocked_drain_even_with_available_credit(self):
        before = asyncio.all_tasks()
        task = await self.blocked_drain()
        self.input.feed_data(RstStreamFrame(5, error_code=5).serialize())
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.output.close.assert_called_once()
        self.assertFalse(asyncio.all_tasks() - before)

    async def test_cancel_during_file_drain_discards_queued_writes(self):
        before = asyncio.all_tasks()
        task = await self.blocked_drain()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.output.transport.abort.assert_called_once()
        self.output.close.assert_called_once()
        self.assertFalse(asyncio.all_tasks() - before)

    async def test_explicit_close_aborts_a_blocked_file_before_closing_writer(self):
        task = await self.blocked_drain()
        self.output.close.side_effect = self.output.transport.abort.assert_called_once
        await self.client.close()
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.output.transport.abort.assert_called_once()

    async def buffered_file(self):
        await self.connect()
        await self.client.send_request({'image': FileTransferType(3, 1)}, wanting_reply=True)
        self.raw.clear()
        pending = self.buffer_writes()
        await self.client.send_file_transfer(1, b'abc')
        self.assertIn('END_STREAM', decode_frames(pending)[-1].flags)
        return pending

    async def test_cancelled_receipt_discards_a_buffered_file(self):
        await self.buffered_file()
        receipt = asyncio.create_task(self.client.receive_response())
        await asyncio.sleep(0)
        receipt.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await receipt
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_bad_ack_discards_buffered_file_even_with_success(self):
        await self.buffered_file()
        self.input.feed_data(data(None, stream=5, flags=0x200001, message_id=2)
                             + data({'error': XpcInt64Type(0)}, stream=3))
        with self.assertRaisesRegex(ConnectionError, 'acknowledgement'):
            await self.client.receive_response()
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_success_while_end_stream_is_buffered_is_premature(self):
        pending = await self.buffered_file()
        del pending[:-1]
        self.input.feed_data(data({'error': XpcInt64Type(0)}, stream=3))
        with self.assertRaises(ConnectionError):
            await self.client.receive_response()
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_native_tail_is_aborted_before_the_caller_collects_an_early_reply(self):
        pending = await self.buffered_file()
        pending.clear()
        self.output.get_extra_info.return_value = 1042
        self.input.feed_data(data({'error': XpcInt64Type(0)}, stream=3))
        await asyncio.wait((self.client._file_reply,), timeout=1)
        self.output.transport.abort.assert_called_once()
        with self.assertRaisesRegex(ConnectionError, 'before all files were sent'):
            await self.client.receive_response()
        self.output.transport.abort.assert_called_once()
        self.assertFalse(self.raw)

    async def test_queued_ping_reply_after_file_does_not_require_a_file_ack(self):
        pending = await self.buffered_file()
        pending.clear()
        self.input.feed_data(PingFrame(opaque_data=b'12345678').serialize()
                             + data({'error': XpcInt64Type(0)}, stream=3))
        self.assertEqual(await self.client.receive_response(), {'error': 0})
        await self.client.close()
        ping, = decode_frames(self.raw)
        self.assertIn('ACK', ping.flags)
        self.output.transport.abort.assert_not_called()

    async def finishing_upload(self):
        pending = await self.buffered_file()
        pending.clear()  # The native send queue now owns the file.
        started, flushed = asyncio.Event(), asyncio.Event()

        async def finish():
            started.set()
            await flushed.wait()

        self.output.wait_closed.side_effect = finish
        self.input.feed_data(data({'error': XpcInt64Type(0)}, stream=3))
        receipt = asyncio.create_task(self.client.receive_response())
        await asyncio.wait_for(started.wait(), 1)
        self.assertFalse(receipt.done())
        return receipt, flushed

    async def test_upload_result_waits_for_underlying_stream_to_finish(self):
        receipt, flushed = await self.finishing_upload()
        flushed.set()
        self.assertEqual(await receipt, {'error': 0})
        await self.client.close()
        self.output.close.assert_called_once()
        self.output.transport.abort.assert_not_called()

    async def test_cancellation_while_finishing_upload_aborts_writer(self):
        receipt, _ = await self.finishing_upload()
        receipt.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await receipt
        await self.client.close()
        self.output.close.assert_called_once()
        self.output.transport.abort.assert_called_once()

    async def test_underlying_flush_failure_cannot_be_reported_as_success(self):
        pending = await self.buffered_file()
        pending.clear()
        self.output.wait_closed.side_effect = ConnectionError('native write failed')
        self.input.feed_data(data({'error': XpcInt64Type(0)}, stream=3))
        with self.assertRaisesRegex(ConnectionError, 'native write failed'):
            await self.client.receive_response()
        self.output.transport.abort.assert_called_once()

    async def test_invalid_file_declarations_never_reach_the_wire(self):
        for fields in [
            {'image': FileTransferType(0, 1)}, {'image': FileTransferType(1, 0)},
            {'image': FileTransferType((256 << 20) + 1, 1)}, {'im4m': FileTransferType((4 << 20) + 1, 2)},
            {'image': FileTransferType(1, 1), 'info': FileTransferType(1, 1)},
            {'assets': [FileTransferType(1, i) for i in range(1, 7)]},
            {'assets': [{'image': FileTransferType(200 << 20, i)} for i in (1, 2)]},
        ]:
            reader, writer = asyncio.StreamReader(), Mock(spec=asyncio.StreamWriter)
            reader.feed_data(SettingsFrame().serialize())
            client = RemoteXPCConnection(ADDRESS, open_connection=AsyncMock(return_value=(reader, writer)))
            await client.connect()
            writer.write.reset_mock()
            with self.assertRaises(ValueError):
                await client.send_request({'routine': 'install', 'argv': fields}, wanting_reply=True)
            writer.write.assert_not_called()
            writer.close.assert_called_once()

    async def test_invalid_settings_and_cancellation_during_connect_close_the_stream(self):
        for bad in [SettingsFrame(flags=['ACK']), SettingsFrame(settings={4: 2**31}),
                    SettingsFrame(settings={5: 123}), PingFrame(opaque_data=bytes(8)), None]:
            with self.subTest(frame=bad):
                reader, writer = asyncio.StreamReader(), Mock(spec=asyncio.StreamWriter)
                if bad is not None:
                    reader.feed_data(bad.serialize())
                client = RemoteXPCConnection(ADDRESS, open_connection=AsyncMock(return_value=(reader, writer)))
                pending = asyncio.create_task(client.connect())
                await asyncio.sleep(0)
                if bad is None:
                    pending.cancel()
                with self.assertRaises(asyncio.CancelledError if bad is None else ConnectionError):
                    await asyncio.wait_for(pending, 1)
                writer.close.assert_called_once()

    async def test_malformed_frames_control_errors_and_unsupported_transfers(self):
        huge = struct.pack('<IIQQ', 0x29b00b92, 1, MAX_FRAME_SIZE, 0)
        for invalid in [
            RstStreamFrame(1, error_code=1).serialize(), GoAwayFrame().serialize(),
            WindowUpdateFrame(0, window_increment=0x7fffffff).serialize(),
            DataFrame(1, data=bytes(24)).serialize(), DataFrame(3, data=huge).serialize(),
            DataFrame(1, data=bytes(16385)).serialize()[:9], data({'raw': 'file'}, 2),
            data(None, flags=XpcFlags.FILE_TX_STREAM_REQUEST), data(None, flags=XpcFlags.FILE_TX_STREAM_RESPONSE),
            DataFrame(1, data=encode_frame({'a': True}) * 65).serialize(),
        ]:
            with self.subTest(prefix=invalid[:9]):
                reader, writer = asyncio.StreamReader(), Mock(spec=asyncio.StreamWriter)
                reader.feed_data(SettingsFrame().serialize() + invalid)
                client = RemoteXPCConnection(ADDRESS, open_connection=AsyncMock(return_value=(reader, writer)))
                await client.connect()
                with self.assertRaises(ConnectionError):
                    await asyncio.wait_for(client.receive_response(), 1)
                writer.close.assert_called_once()

    async def test_close_during_dial_does_not_leave_a_late_stream_open(self):
        started, release = asyncio.Event(), asyncio.Event()

        async def dial(*args):
            started.set()
            await release.wait()
            return self.input, self.output

        self.dial.side_effect = dial
        task = asyncio.create_task(self.client.connect())
        await started.wait()
        await self.client.close()
        release.set()
        with self.assertRaises(ConnectionError):
            await task
        self.output.close.assert_called_once()
        self.assertEqual(self.raw, b'')


class UploadTests(unittest.IsolatedAsyncioTestCase):
    """The other socket acts as an HTTP/2 peer. No real files or devices."""

    async def asyncSetUp(self):
        local, remote = socket.socketpair()
        self.reader, self.writer = await asyncio.open_connection(sock=remote)
        self.addAsyncCleanup(self.writer.wait_closed)
        self.addCleanup(self.writer.close)
        streams = await asyncio.open_connection(sock=local)
        self.client = RemoteXPCConnection(ADDRESS, open_connection=AsyncMock(return_value=streams))
        self.addAsyncCleanup(self.client.close)
        self.writer.write(SettingsFrame(settings={4: 32768}).serialize())
        await self.client.connect()
        await self.reader.readexactly(24)
        for _ in range(8):
            await self.read_frame()

    async def read_frame(self):
        async with asyncio.timeout(3):
            header = await self.reader.readexactly(9)
            frame, size = Frame.parse_frame_header(memoryview(header))
            self.assertLessEqual(size, 16384)
            frame.parse_body(memoryview(await self.reader.readexactly(size)))
            return frame

    async def announce(self, files):
        args = {name: FileTransferType(len(blob), i) for i, (name, blob) in enumerate(files.items(), 1)}
        await self.client.send_request({'routine': 'install', 'argv': args}, wanting_reply=True)
        frame = await self.read_frame()
        self.assertEqual(frame.stream_id, 1)
        message = decode_frame(frame.data)
        self.assertTrue(message.flags & XpcFlags.WANTING_REPLY)
        self.assertEqual(message.payload['argv'], args)

    async def opening(self, number):
        stream = 3 + 2 * number
        headers = await self.read_frame()
        self.assertIsInstance(headers, HeadersFrame)
        self.assertIn('END_HEADERS', headers.flags)
        self.assertEqual(headers.stream_id, stream)
        frame = await self.read_frame()
        self.assertEqual(frame.stream_id, stream)
        self.assertEqual(frame.data, struct.pack('<IIQQ', 0x29b00b92, 0x100001, 0, number))

    def acknowledge(self, number, *, transfer_id=None):
        stream = 3 + 2 * number
        ack = struct.pack('<IIQQ', 0x29b00b92, 0x200001, 0, number if transfer_id is None else transfer_id)
        self.writer.write(HeadersFrame(stream, flags=['END_HEADERS']).serialize())
        self.writer.write(DataFrame(stream, data=ack[:6]).serialize())
        self.writer.write(DataFrame(stream, data=ack[6:], flags=['END_STREAM']).serialize())

    async def receive_files(self, files):
        for number, blob in enumerate(files.values(), 1):
            stream = 3 + 2 * number
            await self.opening(number)
            if number > 1:
                self.acknowledge(number - 1)  # The previous stream's reply can arrive late.
            offset = 0
            while True:
                frame = await self.read_frame()
                self.assertIsInstance(frame, DataFrame)
                self.assertEqual(frame.stream_id, stream)
                if 'END_STREAM' in frame.flags:
                    self.assertEqual(frame.data, b'')
                    break
                size = len(frame.data)
                self.assertGreater(size, 0)
                self.assertEqual(frame.data, blob[offset:offset + size])
                offset += size
                for target in (0, stream):
                    self.writer.write(WindowUpdateFrame(target, window_increment=size).serialize())
                await self.writer.drain()
            self.assertEqual(offset, len(blob))
        self.acknowledge(len(files))
        self.writer.write(data({'error': XpcInt64Type(0)}, stream=3))

    async def test_five_files_with_flow_control_and_delayed_acknowledgements(self):
        files = {'image': bytes(range(256)) * 4097, 'trustcache': b'cache', 'im4m': b'ticket',
                 'info': b'info', 'volumehash': b'volume-hash'}
        await self.announce(files)
        async with asyncio.timeout(8), asyncio.TaskGroup() as group:
            group.create_task(self.receive_files(files))
            for i, blob in enumerate(files.values(), 1):
                await self.client.send_file_transfer(i, blob)
            self.assertEqual(await self.client.receive_response(), {'error': 0})
        await self.client.close()
        self.assertEqual(await self.reader.read(), b'')

    async def test_unknown_id_or_length_cannot_open_a_stream(self):
        await self.announce({'image': b'abc'})
        with self.assertRaises(ValueError):
            await self.client.send_file_transfer(2, b'abc')
        self.assertEqual(await self.reader.read(), b'')

    async def test_truncated_content_cannot_open_a_stream(self):
        await self.announce({'image': b'abc'})
        with self.assertRaises(ValueError):
            await self.client.send_file_transfer(1, b'ab')
        self.assertEqual(await self.reader.read(), b'')

    async def test_missing_file_prevents_receipt(self):
        await self.announce({'image': b'abc', 'im4m': b'def'})
        await self.client.send_file_transfer(1, b'abc')
        with self.assertRaises(ValueError):
            await self.client.receive_response()
        await self.reader.read()
        self.assertTrue(self.reader.at_eof())

    async def test_install_error_delivered_without_per_file_ack(self):
        await self.announce({'image': b'abc'})
        await self.client.send_file_transfer(1, b'abc')
        await self.opening(1)
        self.assertEqual((await self.read_frame()).data, b'abc')
        self.assertIn('END_STREAM', (await self.read_frame()).flags)
        self.writer.write(data({'error': XpcInt64Type(17)}, stream=3))
        self.assertEqual(await asyncio.wait_for(self.client.receive_response(), 2), {'error': 17})

    async def test_repeated_id_is_never_replayed(self):
        await self.announce({'image': b'abc'})
        await self.client.send_file_transfer(1, b'abc')
        await self.opening(1)
        self.assertEqual((await self.read_frame()).data, b'abc')
        self.assertIn('END_STREAM', (await self.read_frame()).flags)
        with self.assertRaises(ValueError):
            await self.client.send_file_transfer(1, b'abc')
        self.assertEqual(await self.reader.read(), b'')

    async def blocked_upload(self):
        blob = bytes(100000)
        await self.announce({'image': blob})
        task = asyncio.create_task(self.client.send_file_transfer(1, blob))
        await self.opening(1)
        first, second = await self.read_frame(), await self.read_frame()
        self.assertEqual(len(first.data) + len(second.data), 32768 - 24)
        self.assertFalse(task.done())
        return task

    async def test_reset_while_waiting_for_credit_aborts_sender(self):
        task = await self.blocked_upload()
        self.writer.write(RstStreamFrame(5, error_code=5).serialize())
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.assertEqual(await self.reader.read(), b'')

    async def test_close_aborts_blocked_upload(self):
        before = asyncio.all_tasks()
        task = await self.blocked_upload()
        await self.client.close()
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.assertFalse(asyncio.all_tasks() - before)
        self.assertEqual(await self.reader.read(), b'')

    async def test_disconnect_while_waiting_for_credit_releases_both_tasks(self):
        before = asyncio.all_tasks()
        task = await self.blocked_upload()
        self.writer.close()
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.assertFalse(asyncio.all_tasks() - before)

    async def test_early_success_does_not_confirm_an_unfinished_upload(self):
        task = await self.blocked_upload()
        self.writer.write(data({'error': XpcInt64Type(0)}))
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(task, 2)
        self.assertEqual(await self.reader.read(), b'')

    async def test_cancel_while_waiting_for_credit_releases_both_tasks(self):
        before = asyncio.all_tasks()
        task = await self.blocked_upload()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual(await self.reader.read(), b'')
        self.assertFalse(asyncio.all_tasks() - before)

    async def test_invalid_ack_is_not_a_business_reply(self):
        await self.announce({'image': b'abc'})
        await self.client.send_file_transfer(1, b'abc')
        self.writer.write(DataFrame(5, data=b'truncated', flags=['END_STREAM']).serialize())
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(self.client.receive_response(), 2)

    async def test_mismatched_file_ack_rejects_following_success(self):
        await self.announce({'image': b'abc', 'info': b'def'})
        await self.client.send_file_transfer(1, b'abc')
        await self.client.send_file_transfer(2, b'def')
        self.acknowledge(1, transfer_id=2)
        self.acknowledge(2)
        self.writer.write(data({'error': XpcInt64Type(0)}, stream=3))
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(self.client.receive_response(), 2)
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(self.client.receive_response(), 2)

    async def test_ack_tracks_file_id_when_upload_order_differs(self):
        await self.announce({'image': b'abc', 'info': b'def'})
        await self.client.send_file_transfer(2, b'def')
        await self.client.send_file_transfer(1, b'abc')
        self.acknowledge(1, transfer_id=2)
        self.writer.write(DataFrame(7, flags=['END_STREAM']).serialize())
        self.writer.write(data({'error': XpcInt64Type(0)}, stream=3, message_id=900))
        self.assertEqual(await asyncio.wait_for(self.client.receive_response(), 2), {'error': 0})

    async def test_file_data_after_ack_end_fails_even_if_success_follows(self):
        await self.announce({'image': b'abc'})
        await self.client.send_file_transfer(1, b'abc')
        self.acknowledge(1)
        self.writer.write(DataFrame(5, data=b'x').serialize())
        self.writer.write(data({'error': XpcInt64Type(0)}, stream=3))
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(self.client.receive_response(), 2)

    async def test_cancel_waiting_for_final_response_closes_reader(self):
        before = asyncio.all_tasks()
        await self.announce({'image': b'abc'})
        await self.client.send_file_transfer(1, b'abc')
        self.acknowledge(1)
        task = asyncio.create_task(self.client.receive_response())
        await asyncio.sleep(0)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        await self.reader.read()
        self.assertTrue(self.reader.at_eof())
        self.assertFalse(asyncio.all_tasks() - before)
