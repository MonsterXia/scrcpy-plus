"""Raw USB service streams over a synthetic RSD catalog. No host or device dial."""
import asyncio
import plistlib
import runpy
import sys
import unittest
from unittest.mock import AsyncMock, Mock, call, patch

import dtx_wire
import rsd_session
from dtx_connection import DvtProvider
from usb_services import MAX_SERVICE, PlistService


DTX = 'com.apple.instruments.dtservicehub'
SHIM = 'com.apple.mobile.mobile_image_mounter.shim.remote'


def frame(value):
    body = plistlib.dumps(value, fmt=plistlib.FMT_BINARY)
    return len(body).to_bytes(4, 'big') + body


class RawStreamTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.control = AsyncMock()
        self.control.receive_response.return_value = {
            'Properties': {'UniqueDeviceID': 'synthetic-peer', 'OSVersion': '27.2.1'},
            'Services': {DTX: {'Port': '50011'},
                         SHIM: {'Port': '50012', 'Properties': {'UsesRemoteXPC': False}}},
        }
        self.enterContext(patch.object(rsd_session, 'RemoteXPCConnection', return_value=self.control))
        self.dial = AsyncMock()
        self.rsd = await self.enterAsyncContext(rsd_session.RemoteServiceDiscoveryService(
            ('fd00::7', 2222), open_connection=self.dial))

    def offer(self):
        reader = asyncio.StreamReader()
        writer = Mock(spec=asyncio.StreamWriter)
        writer.is_closing.return_value = False
        self.dial.return_value = reader, writer
        return reader, writer

    async def test_raw_stream_module_imports_without_legacy_service_connection(self):
        with patch.dict(sys.modules, {'pymobiledevice3.service_connection': None}):
            runpy.run_path(rsd_session.__file__)

    async def test_original_stream_no_implicit_checkin_and_independent_lifetime(self):
        reader, writer = self.offer()
        self.control.receive_response.return_value['Services'][DTX]['Port'] = '123'
        stream = await self.rsd.start_lockdown_service_without_checkin(DTX)
        self.dial.assert_awaited_once_with('fd00::7', 50011)
        self.assertIs(stream.reader, reader)
        self.assertIs(stream.writer, writer)
        writer.write.assert_not_called()
        await stream.sendall(b'header')
        await stream.sendall(memoryview(b'payload'))
        self.assertEqual(writer.write.call_args_list, [call(b'header'), call(b'payload')])
        self.assertEqual(writer.drain.await_count, 2)
        await self.rsd.close()
        writer.close.assert_not_called()
        await stream.close()
        await stream.close()
        writer.close.assert_called_once()
        writer.wait_closed.assert_awaited_once()
        with self.assertRaises(ConnectionError):
            await stream.sendall(b'late')
        self.assertEqual(writer.write.call_count, 2)

    async def test_instruments_handshake_is_first_and_owns_only_its_writer(self):
        reader, writer = self.offer()
        method = '_notifyOfPublishedCapabilities:'
        reader.feed_data(dtx_wire.request(9, 0, method, ({},), expects_reply=False))
        async with asyncio.timeout(2), DvtProvider(self.rsd) as provider:
            self.assertIs(provider.dtx.reader, reader)
            self.assertIs(provider.dtx.writer, writer)
            writer.write.assert_called_once()
            packet = writer.write.call_args.args[0]
            self.assertEqual(dtx_wire.unpack(packet[32:])[1], method)
        writer.close.assert_called_once()
        writer.wait_closed.assert_awaited_once()
        self.control.close.assert_not_awaited()

    async def test_ddi_checkin_then_cryptex_queries_on_one_stream(self):
        reader, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(SHIM)
        self.dial.assert_awaited_once_with('fd00::7', 50012)
        self.assertFalse(hasattr(self.rsd, 'start_lockdown_service'))
        writer.write.assert_not_called()
        checkin = {'Request': 'RSDCheckin', 'Label': 'scrcpy-plus', 'ProtocolVersion': '2'}
        greeting = [{'Request': 'RSDCheckin'}, {'Request': 'StartService'}]
        queries = [{'Command': 'LookupImage', 'ImageType': 'Personalized'}, {'Command': 'CopyDevices'},
                   {'Command': 'QueryDeveloperModeStatus'}]
        answers = [{'ImageSignature': []}, {'EntryList': []}, {'DeveloperModeStatus': True}]
        reader.feed_data(b''.join(frame(reply) for reply in greeting + answers))
        channel = PlistService((stream.reader, stream.writer))
        await channel.send(checkin)
        for expected in greeting:
            self.assertEqual(await channel.receive(), expected)
        for query, expected in zip(queries, answers):
            self.assertEqual(await stream.send_recv_plist(query), expected)
        await stream.close()
        self.assertEqual(writer.write.call_count, 4)
        for sent, expected in zip(writer.write.call_args_list, [checkin, *queries]):
            packet = sent.args[0]
            self.assertEqual(int.from_bytes(packet[:4], 'big'), len(packet) - 4)
            self.assertEqual(plistlib.loads(packet[4:]), expected)
        writer.close.assert_called_once()
        self.control.close.assert_not_awaited()

    async def test_bad_inputs_do_not_write_and_closing_writer_rejects_new_work(self):
        _, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(SHIM)
        for invalid in (None, 'hello', 4, [1]):
            with self.assertRaises(TypeError):
                await stream.sendall(invalid)
            with self.assertRaises(TypeError):
                await stream.send_recv_plist(invalid)
        with patch.object(rsd_session, 'MAX_SERVICE', 256), self.assertRaises(ValueError):
            await stream.send_recv_plist({'blob': bytes(256)})
        writer.is_closing.return_value = True
        with self.assertRaises(ConnectionError):
            await stream.sendall(b'x')
        with self.assertRaises(ConnectionError):
            await stream.send_recv_plist({})
        writer.write.assert_not_called()
        await stream.close()

    async def test_invalid_or_partial_plist_ends_only_that_stream(self):
        for raw, error in [(bytes(4), ValueError), ((MAX_SERVICE + 1).to_bytes(4, 'big'), ValueError),
                           (frame([]), ValueError), (frame({})[:2], EOFError), (frame({})[:-1], EOFError)]:
            with self.subTest(size=len(raw)):
                reader, writer = self.offer()
                reader.feed_data(raw)
                reader.feed_eof()
                stream = await self.rsd.start_lockdown_service_without_checkin(SHIM)
                with self.assertRaises(error):
                    await stream.send_recv_plist({'Command': 'CopyDevices'})
                with self.assertRaises(ConnectionError):
                    await stream.send_recv_plist({'Command': 'CopyDevices'})
                await stream.close()
                writer.write.assert_called_once()
                writer.close.assert_called_once()
                writer.wait_closed.assert_awaited_once()
        self.control.close.assert_not_awaited()

    async def test_cancelled_query_cannot_give_a_late_reply_to_the_next_query(self):
        reader, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(SHIM)
        started = asyncio.Event()
        writer.write.side_effect = lambda _: started.set()
        first = asyncio.create_task(stream.send_recv_plist({'Command': 'LookupImage'}))
        await asyncio.wait_for(started.wait(), 1)
        second = asyncio.create_task(stream.send_recv_plist({'Command': 'CopyDevices'}))
        await asyncio.sleep(0)
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        reader.feed_data(frame({'ImageSignature': []}))
        with self.assertRaises(ConnectionError):
            await asyncio.wait_for(second, 1)
        writer.write.assert_called_once()
        writer.close.assert_called_once()
        self.control.close.assert_not_awaited()

    async def test_failed_drain_and_failed_cleanup_preserve_first_error(self):
        _, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(DTX)
        writer.drain.side_effect = failure = BrokenPipeError('lost write')
        writer.wait_closed.side_effect = RuntimeError('secondary cleanup')
        with self.assertRaises(BrokenPipeError) as error:
            await stream.sendall(b'one')
        self.assertIs(error.exception, failure)
        await stream.close()
        writer.write.assert_called_once()
        writer.close.assert_called_once()
        writer.wait_closed.assert_awaited_once()

    async def test_late_dial_closes_and_waits_for_the_discarded_writer(self):
        reader, writer = self.offer()

        async def late(*args, **kwargs):
            await self.rsd.close()
            return reader, writer

        self.dial.side_effect = late
        with self.assertRaises(ConnectionError):
            await self.rsd.start_lockdown_service_without_checkin(DTX)
        writer.close.assert_called_once()
        writer.wait_closed.assert_awaited_once()

    async def test_dial_timeout_cancels_the_selected_attempt_without_retry(self):
        cancelled = asyncio.Event()

        async def stalled(*args):
            try:
                await asyncio.Future()
            finally:
                cancelled.set()

        self.dial.side_effect = stalled
        deadline = asyncio.timeout(0)
        with patch.object(asyncio, 'timeout', return_value=deadline) as timeout, self.assertRaises(TimeoutError):
            await self.rsd.start_lockdown_service_without_checkin(DTX)
        timeout.assert_called_once_with(1)
        self.assertTrue(cancelled.is_set())
        self.dial.assert_awaited_once_with('fd00::7', 50011)
        self.control.close.assert_not_awaited()

    async def test_late_connect_or_reset_cannot_override_cancellation_or_timeout(self):
        for expired in (False, True):
            for reset in (False, True):
                with self.subTest(expired=expired, reset=reset):
                    reader, writer = self.offer()
                    started = asyncio.Event()

                    async def late(*args):
                        started.set()
                        try:
                            await asyncio.Future()
                        except asyncio.CancelledError:
                            if reset:
                                raise ConnectionResetError('late disconnect') from None
                            return reader, writer

                    async def open_stream():
                        async with asyncio.timeout(0 if expired else None):
                            return await self.rsd.start_lockdown_service_without_checkin(DTX)

                    self.dial.reset_mock()
                    self.dial.side_effect = late
                    task = asyncio.create_task(open_stream())
                    await asyncio.wait_for(started.wait(), 1)
                    if not expired:
                        task.cancel()
                    with self.assertRaises(TimeoutError if expired else asyncio.CancelledError):
                        await task
                    self.dial.assert_awaited_once_with('fd00::7', 50011)
                    writer.write.assert_not_called()
                    if not reset:
                        writer.close.assert_called_once()
                        writer.wait_closed.assert_awaited_once()
                    self.control.close.assert_not_awaited()

    async def test_stalled_close_aborts_only_this_transport(self):
        _, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(SHIM)
        writer.wait_closed.side_effect = TimeoutError()
        await stream.close()
        await stream.close()
        writer.close.assert_called_once()
        writer.transport.abort.assert_called_once()
        self.control.close.assert_not_awaited()

    async def test_cancelling_a_pending_close_releases_the_writer_and_propagates(self):
        _, writer = self.offer()
        stream = await self.rsd.start_lockdown_service_without_checkin(DTX)
        started = asyncio.Event()

        async def wait():
            started.set()
            await asyncio.Future()

        writer.wait_closed.side_effect = wait
        task = asyncio.create_task(stream.close())
        await asyncio.wait_for(started.wait(), 1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        await stream.close()
        writer.close.assert_called_once()
        writer.transport.abort.assert_called_once()
        self.control.close.assert_not_awaited()
