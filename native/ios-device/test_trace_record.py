# SPDX-License-Identifier: MIT
"""Synthetic os_trace_relay payloads. No device or third-party packages required."""
import struct
import unittest
from datetime import datetime

from trace_record import decode_log_record, start_activity_request


def record(*, path=b'/usr/bin/example', image=b'/lib/sender', message=b'hello',
           subsystem=None, category=None, pid=41, seconds=1, micros=123999, level=0):
    """Build one relay body without the stream marker or outer length."""
    fields = [value + b'\0' if value is not None else b''
              for value in (path, image, message, subsystem, category)]
    header = bytearray(129)
    struct.pack_into('<I', header, 5, len(header))
    struct.pack_into('<I', header, 9, pid)
    struct.pack_into('<H', header, 37, len(fields[0]))
    struct.pack_into('<Q', header, 55, seconds)
    struct.pack_into('<I', header, 63, micros)
    header[68] = level
    for offset, fmt, field in zip((107, 109, 117, 121), ('<H', '<I', '<H', '<H'), fields[1:]):
        struct.pack_into(fmt, header, offset, len(field))
    return bytes(header) + b''.join(fields)


class TraceRecordTests(unittest.TestCase):
    def test_subscription_is_live_and_independent_per_call(self):
        expected = {'Request': 'StartActivity', 'Pid': -1, 'MessageFilter': 65535, 'StreamFlags': 292}
        first = start_activity_request()
        self.assertEqual(first, expected)
        first.clear()
        self.assertEqual(start_activity_request(), expected)

    def test_workspace_row_uses_process_path_and_local_milliseconds(self):
        raw = record(path='/Apps/示例.app/示例'.encode(), image=b'/not/the/process',
                     pid=0x12345678, level=16, seconds=1700000000,
                     message='一行\nsecond line  '.encode(), subsystem=b'app', category=b'view')
        self.assertEqual(decode_log_record(raw), {
            'timestamp': datetime.fromtimestamp(1700000000).isoformat(timespec='seconds') + '.123',
            'process': '示例', 'pid': 0x12345678, 'level': 'ERROR', 'message': '一行\nsecond line  ',
        })

    def test_level_names_and_numeric_fallback(self):
        names = {0: 'NOTICE', 1: 'INFO', 2: 'DEBUG', 3: 'USER_ACTION', 16: 'ERROR', 17: 'FAULT'}
        for level in range(256):
            with self.subTest(level=level):
                self.assertEqual(decode_log_record(record(level=level))['level'], names.get(level, str(level)))

    def test_epoch_and_last_microsecond_do_not_round_or_convert_twice(self):
        for seconds, micros, fraction in [(0, 0, '.000'), (1, 999, '.000'), (1, 999999, '.999')]:
            local = datetime.fromtimestamp(seconds).isoformat(timespec='seconds')
            row = decode_log_record(record(seconds=seconds, micros=micros, pid=0))
            self.assertEqual(row['timestamp'], local + fraction)
            self.assertEqual(row['pid'], 0)

    def test_text_is_bounded_by_characters_after_taking_the_basename(self):
        path = '/' + 'a' * 1024 + '/' + '📱' * 513
        row = decode_log_record(record(path=path.encode(), message=('📝' * 4097).encode()))
        self.assertEqual(row['process'], '📱' * 512)
        self.assertEqual(row['message'], '📝' * 4096)

    def test_text_replacement_and_empty_fields(self):
        row = decode_log_record(record(path=b'a/b\xff', message=b'\xffx\0y', image=None))
        self.assertEqual((row['process'], row['message']), ('b�', '�x\0y'))
        row = decode_log_record(record(path=b'kernel', image=b'', message=b''))
        self.assertEqual((row['process'], row['message']), ('kernel', ''))
        row = decode_log_record(record(path=b'/trailing/', message=None, subsystem=b'library', category=b'event'))
        self.assertEqual((row['process'], row['message']), ('', ''))

    def test_filename_can_be_delimited_by_nul_alone(self):
        raw = bytearray(record())
        raw[5:9] = bytes(4)
        raw[37:39] = bytes(2)
        self.assertEqual(decode_log_record(bytes(raw))['message'], 'hello')
        raw[raw.index(0, 129)] = ord('!')
        with self.assertRaises(ValueError):
            decode_log_record(bytes(raw))

    def test_every_truncated_prefix_is_rejected(self):
        raw = record(subsystem=b'app', category=b'topic')
        for size in range(len(raw)):
            with self.subTest(size=size), self.assertRaises(ValueError):
                decode_log_record(raw[:size])

    def test_bad_lengths_are_rejected(self):
        for offset, width in [(5, 4), (37, 2), (107, 2), (109, 4), (117, 2), (121, 2)]:
            raw = bytearray(record(subsystem=b'app', category=b'topic'))
            raw[offset:offset + width] = b'\xff' * width
            with self.subTest(offset=offset), self.assertRaises(ValueError):
                decode_log_record(bytes(raw))

    def test_optional_labels_use_16_bit_lengths_and_may_be_absent_without_a_subsystem(self):
        for subsystem, category in [(None, None), (b'app', b'topic')]:
            raw = bytearray(record(subsystem=subsystem, category=category))
            struct.pack_into('<H', raw, 119, 0x4321)
            struct.pack_into('<H', raw, 123, 0x1234)
            if subsystem is None:
                struct.pack_into('<H', raw, 121, 12)
            self.assertEqual(decode_log_record(raw)['message'], 'hello')

    def test_invalid_time_is_rejected(self):
        with self.assertRaises(ValueError):
            decode_log_record(record(seconds=2**64 - 1))
        with self.assertRaises(ValueError):
            decode_log_record(record(micros=1000000))

    def test_missing_string_terminators_are_rejected(self):
        raw = record(subsystem=b'app', category=b'topic')
        for index in range(129, len(raw)):
            if raw[index] == 0:
                with self.subTest(index=index), self.assertRaises(ValueError):
                    decode_log_record(raw[:index] + b'!' + raw[index + 1:])

    def test_service_size_limit(self):
        room = (16 << 20) - len(record(message=b''))
        raw = record(message=b'x' * room)
        self.assertEqual(decode_log_record(raw)['message'], 'x' * 4096)
        with self.assertRaises(ValueError):
            decode_log_record(record(message=b'x' * (room + 1)))


if __name__ == '__main__':
    unittest.main()
