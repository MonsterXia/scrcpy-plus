"""Exercise the public Instruments API over in-memory byte streams."""
import asyncio
import socket
import struct
import unittest
from base64 import b64decode
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import device
from dtx_archive import archive, unarchive
from dtx_connection import DTXError, DvtProvider, RemoteError
from instruments import ProcessChannel, resident_bytes, running_processes, sample_memory

# Generated locally using Foundation.NSKeyedArchiver, not the codec under test.
PROCESSES = b64decode(
    'YnBsaXN0MDDUAQIDBAUGBwpYJHZlcnNpb25ZJGFyY2hpdmVyVCR0b3BYJG9iamVjdHMSAAGGoF8QD05TS2V5ZWRBcmNo'
    'aXZlctEICVRyb290gAGvEBALDBIhIiMkJSYnKCwyMzQ3VSRudWxs0g0ODxFaTlMub2JqZWN0c1YkY2xhc3OhEIACgA/T'
    'Ew0OFBogV05TLmtleXOlFRYXGBmAA4AEgAWABoAHpRscHR4fgAiACYAKgAyADYAOU3BpZF8QEGJ1bmRsZUlkZW50aWZp'
    'ZXJZc3RhcnREYXRlVG5hbWVdaXNBcHBsaWNhdGlvbhAqXxAUY29tLmV4YW1wbGUuY2FsZW5kYXLSKQ4qK1dOUy50aW1l'
    'I0HFghRAAAAAgAvSLS4vMFokY2xhc3NuYW1lWCRjbGFzc2VzVk5TRGF0ZaIvMVhOU09iamVjdGJl5VOGCdItLjU2XE5T'
    'RGljdGlvbmFyeaI1MdItLjg5V05TQXJyYXmiODEACAARABoAJAApADIANwBJAEwAUQBTAGYAbABxAHwAgwCFAIcAiQCQ'
    'AJgAngCgAKIApACmAKgArgCwALIAtAC2ALgAugC+ANEA2wDgAO4A8AEHAQwBFAEdAR8BJAEvATgBPwFCAUsBUAFRAVYB'
    'YwFmAWsBcwAAAAAAAAIBAAAAAAAAADoAAAAAAAAAAAAAAAAAAAF2'
)
DENIED = b64decode(
    'YnBsaXN0MDDUAQIDBAUGBwpYJHZlcnNpb25ZJGFyY2hpdmVyVCR0b3BYJG9iamVjdHMSAAGGoF8QD05TS2V5ZWRBcmNo'
    'aXZlctEICVRyb290gAGsCwwVFh4fJCUrLC0zVSRudWxs1A0ODxAREhMUVk5TQ29kZVpOU1VzZXJJbmZvWE5TRG9tYWlu'
    'ViRjbGFzcxAWgAOAAoALXkRWVEVycm9yRG9tYWlu0xcYEBkbHVdOUy5rZXlzWk5TLm9iamVjdHOhGoAEoRyABYAKXxAR'
    'TlNVbmRlcmx5aW5nRXJyb3LUDQ4PECAhIhQQA4AHgAaAC18QHUZCU09wZW5BcHBsaWNhdGlvbkVycm9yRG9tYWlu0xcY'
    'ECYoHaEngAihKYAJgApfEBZCU0Vycm9yQ29kZURlc2NyaXB0aW9uWFNlY3VyaXR50i4vMDFaJGNsYXNzbmFtZVgkY2xh'
    'c3Nlc1xOU0RpY3Rpb25hcnmiMDJYTlNPYmplY3TSLi80NVdOU0Vycm9yojQyAAgAEQAaACQAKQAyADcASQBMAFEAUwBg'
    'AGYAbwB2AIEAigCRAJMAlQCXAJkAqACvALcAwgDEAMYAyADKAMwA4ADpAOsA7QDvAPEBEQEYARoBHAEeASABIgE7AUQB'
    'SQFUAV0BagFtAXYBewGDAAAAAAAAAgEAAAAAAAAANgAAAAAAAAAAAAAAAAAAAYY='
)
HELLO = '_notifyOfPublishedCapabilities:'
OPEN = '_requestChannelWithCode:identifier:'
DEVICE_INFO = 'com.apple.instruments.server.services.deviceinfo'
PROCESS_CONTROL = 'com.apple.instruments.server.services.processcontrol'
LAUNCH = 'launchSuspendedProcessWithDevicePath:bundleIdentifier:environment:arguments:options:'


def payload(kind, value=b'', aux=b''):
    return struct.pack('<IIQ', kind, len(aux), len(aux) + len(value)) + aux + value


def frame(seq, channel, body, *, conversation=1, flags=0, index=0, count=1, total=None):
    return struct.pack('<IIHHIIIiI', 0x1f3d5b79, 32, index, count, total or len(body),
                       seq, conversation, channel, flags) + body


def capabilities():
    data = archive({DEVICE_INFO: 1, PROCESS_CONTROL: 1})
    aux = struct.pack('<QQIII', 0x1f0, len(data) + 12, 10, 2, len(data)) + data
    return frame(91, 0, payload(2, archive(HELLO), aux), conversation=0)


class Peer:
    def __init__(self, version='27.2.1'):
        self.sent = asyncio.Queue()
        self.reader = asyncio.StreamReader()
        self.writer = SimpleNamespace(write=self.sent.put_nowait, drain=AsyncMock(), close=Mock(), wait_closed=AsyncMock())
        self.provider = SimpleNamespace(
            product_version=version,
            start_lockdown_service=AsyncMock(return_value=self),
            close=AsyncMock(),
        )
        if int(version.split('.')[0]) >= 17:
            self.provider.start_lockdown_service_without_checkin = AsyncMock(return_value=self)

    async def next_packet(self):
        return await asyncio.wait_for(self.sent.get(), 30)

    def reply(self, seq, channel, value=None):
        body = payload(0) if value is None else payload(3, archive(value))
        self.reader.feed_data(frame(seq, channel, body))


class InstrumentsTests(unittest.IsolatedAsyncioTestCase):
    async def request(self, peer, seq, channel, method, *args, notify=False):
        packet = await peer.next_packet()
        header = struct.unpack_from('<IIHHIIIiI', packet)
        self.assertEqual(header, (0x1f3d5b79, 32, 0, 1, len(packet) - 32, seq, 0, channel, method != HELLO and not notify))
        kind, aux, length = struct.unpack_from('<IIQ', packet, 32)
        self.assertEqual((kind, length), (2, len(packet) - 48))
        self.assertEqual(unarchive(packet[48 + aux:]), method)
        if not args:
            self.assertEqual(aux, 0)
            return
        self.assertEqual(struct.unpack_from('<QQ', packet, 48), (0x1f0, aux - 16))
        cursor = 64
        for i, expected in enumerate(args):
            key, tag, number = struct.unpack_from('<III', packet, cursor)
            cursor += 12
            if method == OPEN and i == 0:
                self.assertEqual((key, tag, number), (10, 3, expected))
            else:
                self.assertEqual((key, tag), (10, 2))
                self.assertEqual(unarchive(packet[cursor:cursor + number]), expected)
                cursor += number
        self.assertEqual(cursor, 48 + aux)

    async def connect(self, peer):
        peer.reader.feed_data(capabilities())
        session = await self.enterAsyncContext(DvtProvider(peer.provider))
        await self.request(peer, 1, 0, HELLO, {
            'com.apple.private.DTXConnection': 1,
            'com.apple.private.DTXBlockCompression': 0,
            'com.apple.instruments.client.processcontrol.capability.terminationCallback': 1,
        })
        return session.dtx

    async def open_control(self, peer):
        connection = await self.connect(peer)
        task = asyncio.create_task(ProcessChannel.open(connection))
        await self.request(peer, 2, 0, OPEN, 1, PROCESS_CONTROL)
        peer.reply(2, 0)
        return await task

    async def begin_sample(self, peer):
        connection = await self.connect(peer)
        task = asyncio.create_task(sample_memory(connection, {
            'pid': 42, 'bundleId': 'com.example.calendar', 'started': '17:1700000000000000',
        }, 17))
        await self.request(peer, 2, 0, OPEN, 1, DEVICE_INFO)
        peer.reply(2, 0)
        await self.request(peer, 3, 1, 'sysmonProcessAttributes')
        peer.reply(3, 1, ['memResidentSize', 'name', 'pid'])
        await self.request(peer, 4, 1, 'runningProcesses')
        peer.reader.feed_data(frame(4, 1, payload(3, PROCESSES)))
        await self.request(peer, 5, 0, OPEN, 2, 'com.apple.instruments.server.services.sysmontap')
        peer.reply(5, 0)
        await self.request(peer, 6, 2, 'setConfig:', {
            'ur': 1000, 'sampleInterval': 1_000_000_000, 'bm': 0,
            'procAttrs': ['pid', 'memResidentSize'], 'sysAttrs': [],
        }, notify=True)
        await self.request(peer, 7, 2, 'start', notify=True)
        return task

    async def test_sysmon_matches_push_channel_and_rechecks_identity_after_stop(self):
        for kind in (1, 3):
            peer = Peer()
            task = await self.begin_sample(peer)
            # Only notifications on -2 belong to this tap. A system row cannot supply RSS.
            other = [{'Processes': {'42': [42, 11]}}]
            peer.reader.feed_data(frame(10, -1, payload(3, archive(other)), conversation=0))
            peer.reader.feed_data(frame(11, -2, payload(3, archive([])), conversation=0))
            rows = [{'SystemCPUUsage': {}}, {'ProcessesAttributes': ['pid', 'memResidentSize'],
                                            'Processes': {0: [0, None], 42: [42, 1900544]}}]
            data = archive(rows)
            with self.assertRaisesRegex(ValueError, 'dictionary key'):
                unarchive(data)
            peer.reader.feed_data(frame(12, -2, payload(kind, data), conversation=0, flags=1))
            self.assertEqual(await peer.next_packet(), frame(12, -2, payload(0)))
            await self.request(peer, 8, 2, 'stop', notify=True)
            await self.request(peer, 9, 1, 'runningProcesses')
            late = archive([{'Processes': {42: [42, 7]}}])
            peer.reader.feed_data(frame(13, -2, payload(3, late), conversation=0))
            peer.reader.feed_data(frame(9, 1, payload(3, PROCESSES)))
            self.assertEqual(await task, {'rssBytes': 1900544})
            self.assertTrue(peer.sent.empty())

    async def test_missing_push_times_out_and_stops_the_tap(self):
        peer = Peer()
        with patch('instruments._SAMPLE_TIMEOUT', .25):
            task = await self.begin_sample(peer)
            with self.assertRaises(TimeoutError):
                await task
        await self.request(peer, 8, 2, 'stop', notify=True)
        self.assertTrue(peer.sent.empty())

    async def test_cancel_sysmon_sends_stop_and_eof_wakes_the_reader(self):
        for cancel in (True, False):
            peer = Peer()
            task = await self.begin_sample(peer)
            if cancel:
                task.cancel()
                await self.request(peer, 8, 2, 'stop', notify=True)
            else:
                peer.reader.feed_eof()
            with self.assertRaises(asyncio.CancelledError if cancel else ConnectionError):
                await asyncio.wait_for(task, 2)
            self.assertTrue(peer.sent.empty())

    def test_sysmon_missing_or_mismatched_rows_never_yield_a_substitute_value(self):
        for row in [
            {'Processes': {41: [41, 1]}}, {'Processes': {42: [42, 1], '42': [42, 2]}},
            {'ProcessesAttributes': ['memResidentSize', 'pid'], 'Processes': {42: [42, 42]}},
            *({'Processes': {42: cells}} for cells in ([41, 1], [42], [42, 1, 2], [42, True], [42, None],
                                                        [42, -1], [42, 2**53], [42, '1'], [42, 0.5])),
        ]:
            with self.subTest(row=row), self.assertRaises(ValueError):
                resident_bytes(row, 42)
        self.assertEqual(resident_bytes({'Processes': {'42': [42, 0]}}, 42), 0)
        for invalid in ({42: []}, {'Processes': {-1: []}}, {'Processes': {True: []}}):
            with self.assertRaises(ValueError):
                unarchive(archive(invalid), sysmon=True)

    async def test_lockdown_and_rsd_service_selection_and_ownership(self):
        for version in ('13.7', '14.0', '16.6', '17.4', '27.2'):
            with self.subTest(version=version):
                peer = Peer(version)
                peer.reader.feed_data(capabilities())
                async with DvtProvider(peer.provider):
                    if version in ('14.0', '16.6'):
                        peer.provider.start_lockdown_service.assert_awaited_once_with(
                            'com.apple.instruments.remoteserver.DVTSecureSocketProxy')
                    elif version == '13.7':
                        peer.provider.start_lockdown_service.assert_awaited_once_with(
                            'com.apple.instruments.remoteserver')
                    else:
                        peer.provider.start_lockdown_service_without_checkin.assert_awaited_once_with(
                            'com.apple.instruments.dtservicehub')
                        peer.provider.start_lockdown_service.assert_not_awaited()
                peer.writer.close.assert_called_once()
                peer.writer.wait_closed.assert_awaited_once()
                peer.provider.close.assert_not_awaited()

    async def test_legacy_authentication_failure_stops_before_capabilities(self):
        peer = Peer('13.7')
        peer.provider.start_lockdown_service.side_effect = ConnectionError('unavailable')
        with patch.dict('sys.modules', {'pymobiledevice3.service_connection': None}):
            with self.assertRaises(ConnectionError):
                async with DvtProvider(peer.provider):
                    self.fail('unexpected connection')
        peer.provider.start_lockdown_service.assert_awaited_once_with('com.apple.instruments.remoteserver')
        self.assertTrue(peer.sent.empty())

    async def test_running_processes_fragmented_with_callback_and_second_channel(self):
        peer = Peer()
        connection = await self.connect(peer)
        rows = asyncio.create_task(running_processes(connection))
        await self.request(peer, 2, 0, OPEN, 1, DEVICE_INFO)
        peer.reply(2, 0)
        await self.request(peer, 3, 1, 'runningProcesses')
        body = payload(3, PROCESSES)
        peer.reader.feed_data(frame(3, 1, b'', count=3, total=len(body)))
        peer.reader.feed_data(frame(3, 1, body[9:], index=2, count=3))
        other = asyncio.create_task(ProcessChannel.open(connection))
        await self.request(peer, 4, 0, OPEN, 2, PROCESS_CONTROL)
        peer.reply(4, 0)
        control = await other
        peer.reader.feed_data(frame(7, -2, payload(2, archive('processDidExit:')), conversation=0, flags=1))
        self.assertEqual(await peer.next_packet(), frame(7, -2, payload(0)))
        self.assertFalse(rows.done())
        peer.reader.feed_data(frame(3, 1, body[:9], index=1, count=3))
        row, = await rows
        self.assertEqual((row['name'], row['pid'], row['bundleIdentifier']), ('日历', 42, 'com.example.calendar'))
        self.assertEqual(row['startDate'].timestamp(), 1700000000)
        self.assertIs(row['isApplication'], True)
        self.assertIs(control.channel.connection, connection)

    async def test_large_reply_over_streams_and_clean_socket_eof(self):
        local, remote = socket.socketpair()
        reader, writer = await asyncio.open_connection(sock=local)
        incoming, outgoing = await asyncio.open_connection(sock=remote)
        self.addCleanup(writer.close)
        self.addCleanup(outgoing.close)
        provider = SimpleNamespace(start_lockdown_service_without_checkin=AsyncMock(
            return_value=SimpleNamespace(reader=reader, writer=writer)))

        async def read_call():
            header = await incoming.readexactly(32)
            size, seq = struct.unpack_from('<II', header, 12)
            data = await incoming.readexactly(size)
            aux, = struct.unpack_from('<I', data, 4)
            return seq, unarchive(data[16 + aux:])

        async def client():
            async with DvtProvider(provider) as session:
                return await running_processes(session.dtx)

        rows = [{'name': 'example-' + str(i), 'pid': i, 'bundleIdentifier': 'com.example.app'} for i in range(1500)]
        body = payload(3, archive(rows))
        self.assertGreater(len(body), 128 << 10)
        parts = [body[i:i + 16384] for i in range(0, len(body), 16384)]
        count = len(parts) + 1
        async with asyncio.timeout(30):
            task = asyncio.create_task(client())
            self.assertEqual(await read_call(), (1, HELLO))
            outgoing.write(capabilities())
            self.assertEqual(await read_call(), (2, OPEN))
            outgoing.write(frame(2, 0, payload(0)))
            self.assertEqual(await read_call(), (3, 'runningProcesses'))
            outgoing.write(frame(3, 1, b'', count=count, total=len(body)))
            for i, part in enumerate(parts, 1):
                outgoing.write(frame(3, 1, part, count=count, index=i))
                await outgoing.drain()
            self.assertEqual(await task, rows)
            self.assertEqual(await incoming.read(1), b'')
            outgoing.close()
            await outgoing.wait_closed()

    async def test_ordinary_and_runner_launch_and_live_pid_signal(self):
        peer = Peer()
        control = await self.open_control(peer)
        task = asyncio.create_task(control.launch('calendar'))
        await self.request(peer, 3, 1, LAUNCH, '', 'calendar', {}, [], {'StartSuspendedKey': False, 'KillExisting': False})
        peer.reply(3, 1, 42)
        await task
        env = {'USE_IP': '127.0.0.1', 'USE_PORT': '8100'}
        task = asyncio.create_task(control.launch('runner', kill_existing=True, environment=env, background=True))
        await self.request(peer, 4, 1, LAUNCH, '', 'runner', env, [],
                           {'StartSuspendedKey': False, 'KillExisting': True, 'ActivateSuspended': True})
        peer.reply(4, 1, 50)
        await task
        task = asyncio.create_task(control.terminate('calendar', 42))
        await self.request(peer, 5, 1, 'processIdentifierForBundleIdentifier:', 'calendar')
        peer.reply(5, 1, 42)
        await self.request(peer, 6, 1, 'sendSignal:toPid:', 9, 42)
        peer.reply(6, 1)
        await task

    async def test_pid_change_never_sends_signal(self):
        peer = Peer()
        control = await self.open_control(peer)
        task = asyncio.create_task(control.terminate('calendar', 42))
        await self.request(peer, 3, 1, 'processIdentifierForBundleIdentifier:', 'calendar')
        peer.reply(3, 1, 43)
        with self.assertRaisesRegex(ValueError, 'process-changed'):
            await task
        self.assertTrue(peer.sent.empty())

    async def test_runner_receives_nested_foundation_error(self):
        peer = Peer()
        control = await self.open_control(peer)
        task = asyncio.create_task(control.launch('runner'))
        await peer.next_packet()
        peer.reader.feed_data(frame(3, 1, payload(4, DENIED)))
        with self.assertRaises(RemoteError) as raised:
            await task
        self.assertEqual(raised.exception.error.code, 22)
        self.assertEqual(device.error_code(raised.exception), 'developer-trust')

    async def test_rejected_open_does_not_return_a_channel(self):
        peer = Peer()
        connection = await self.connect(peer)
        task = asyncio.create_task(connection.open_channel(DEVICE_INFO))
        await peer.next_packet()
        peer.reader.feed_data(frame(2, 0, payload(4)))
        with self.assertRaises(RemoteError):
            await task

    async def test_handshake_cancel_and_partial_eof_close_the_service(self):
        for cancel in (True, False):
            peer = Peer()
            task = asyncio.create_task(DvtProvider(peer.provider).__aenter__())
            await peer.next_packet()
            peer.reader.feed_data(capabilities()[:-1])
            if cancel:
                task.cancel()
            else:
                peer.reader.feed_eof()
            with self.assertRaises(asyncio.CancelledError if cancel else ConnectionError):
                await task
            peer.writer.close.assert_called_once()
            peer.writer.wait_closed.assert_awaited_once()
            peer.provider.close.assert_not_awaited()

    async def test_rejected_and_malformed_handshakes_close_without_opening_channels(self):
        for response in (frame(1, 0, payload(4, DENIED)),
                         frame(1, 0, payload(2, archive(HELLO)), conversation=0)):
            peer = Peer()
            peer.reader.feed_data(response)
            with self.assertRaises(DTXError):
                async with asyncio.timeout(30), DvtProvider(peer.provider):
                    self.fail('Handshake failure must not expose a session')
            self.assertEqual(peer.sent.qsize(), 1)
            peer.writer.close.assert_called_once()

    async def test_cancelled_invocation_late_reply_cannot_satisfy_next_request(self):
        peer = Peer()
        channel = (await self.open_control(peer)).channel
        first = asyncio.create_task(channel.invoke('first'))
        await peer.next_packet()
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        second = asyncio.create_task(channel.invoke('second'))
        await self.request(peer, 4, 1, 'second')
        peer.reply(3, 1, 'old')
        peer.reply(4, 1, 'new')
        self.assertEqual(await second, 'new')

    async def test_eof_fails_all_waiters_and_blocks_further_writes(self):
        peer = Peer()
        channel = (await self.open_control(peer)).channel
        calls = [asyncio.create_task(channel.invoke(name)) for name in ('a', 'b')]
        await peer.next_packet()
        await peer.next_packet()
        peer.reader.feed_data(frame(3, 1, payload(0))[:-2])
        peer.reader.feed_eof()
        for call in calls:
            with self.assertRaises(ConnectionError):
                await call
        with self.assertRaises(ConnectionError):
            await channel.invoke('c')
        peer.writer.close.assert_called_once()
        self.assertTrue(peer.sent.empty())

    async def test_close_while_awaiting_reply(self):
        peer = Peer()
        peer.reader.feed_data(capabilities())
        async with DvtProvider(peer.provider) as dvt:
            await peer.next_packet()
            task = asyncio.create_task(dvt.dtx.open_channel(DEVICE_INFO))
            await peer.next_packet()
        with self.assertRaises(ConnectionError):
            await task
        self.assertTrue(dvt.dtx.receiver.done())
        peer.writer.close.assert_called_once()

    async def test_failed_write_ends_other_calls(self):
        peer = Peer()
        channel = (await self.open_control(peer)).channel
        call = asyncio.create_task(channel.invoke('first'))
        await peer.next_packet()
        peer.writer.drain.side_effect = BrokenPipeError()
        with self.assertRaises(BrokenPipeError):
            await channel.invoke('second')
        with self.assertRaises(BrokenPipeError):
            await call
        peer.writer.close.assert_called_once()

    async def test_wrong_channel_and_peer_cancellation_are_not_successes(self):
        for packet in (frame(3, 2, payload(0)),
                       frame(70, 0, payload(2, archive('_channelCanceled:'),
                                           struct.pack('<QQIII', 0x1f0, 12, 10, 3, 1)), conversation=0)):
            peer = Peer()
            channel = (await self.open_control(peer)).channel
            call = asyncio.create_task(channel.invoke('test'))
            await peer.next_packet()
            peer.reader.feed_data(packet)
            with self.assertRaises(DTXError):
                await call
            peer.writer.close.assert_called_once()
