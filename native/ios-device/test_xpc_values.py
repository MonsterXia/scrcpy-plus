"""Offline RemoteXPC fixtures. No device, service or third-party codec required."""
import plistlib
import struct
import unittest
from uuid import UUID

from xpc_values import (
    MAX_DEPTH, MAX_FRAME_SIZE, MAX_VALUES, FileTransferType, XpcDate, XpcFlags,
    XpcInt64Type, XpcUInt64Type, decode_frame, decode_value, encode_frame,
    encode_value, frame_size,
)


# Fixed bytes from synthetic messages, independent of the encoder under test.
REQUEST = bytes.fromhex("""
    920bb029 01010100 80000000 00000000 10325476 98badcfe 42371342 05000000
    00f00000 70000000 02000000 63000000 00e00000 28000000 03000000 00300000
    02000000 00000000 00400000 75020000 00000000 00400000 03000000 00000000
    6b000000 00f00000 2c000000 02000000 6d000000 00800000 03000000 00ff7a00
    c3a90000 00900000 09000000 e6b58bf0 9fa49621 00000000
""")
IMAGE = bytes.fromhex("""
    920bb029 01010000 40000000 00000000 08000000 00000000 42371342 05000000
    00f00000 30000000 01000000 696d6700 00a00100 07000000 01000000 00f00000
    14000000 01000000 73000000 00400000 0c000000 02000000
""")


def replace_word(raw, offset, value):
    changed = bytearray(raw)
    struct.pack_into('<I', changed, offset, value)
    return changed


class XpcFrameTests(unittest.TestCase):
    def test_request_bytes_and_integer_types(self):
        value = {'c': [XpcInt64Type(2), XpcUInt64Type(629), XpcUInt64Type(3)],
                 'k': {'m': b'\0\xffz', 'é': '测🤖!'}}
        message_id = 0xfedcba9876543210
        self.assertEqual(encode_frame(value, message_id, wanting_reply=True), REQUEST)
        frame = decode_frame(REQUEST)
        self.assertEqual(frame.message_id, message_id)
        self.assertEqual(frame.flags, XpcFlags.ALWAYS_SET | XpcFlags.DATA_PRESENT | XpcFlags.WANTING_REPLY)
        self.assertEqual(frame.payload, value)
        self.assertEqual(list(map(type, frame.payload['c'])), [XpcInt64Type, XpcUInt64Type, XpcUInt64Type])
        self.assertEqual(encode_value(value), REQUEST[32:])
        self.assertEqual(decode_value(REQUEST[32:]), value)

    def test_control_and_empty_dictionary_are_distinct(self):
        control = bytes.fromhex('920bb029 01004000 00000000 00000000 01000000 00000000')
        self.assertEqual(encode_frame(None, 1, flags=XpcFlags.ALWAYS_SET | XpcFlags.INIT_HANDSHAKE), control)
        self.assertIsNone(decode_frame(control).payload)
        empty = bytes.fromhex('920bb029 01000000 14000000 00000000 00000000 00000000 '
                              '42371342 05000000 00f00000 04000000 00000000')
        self.assertEqual(encode_frame({}), empty)
        self.assertEqual(decode_frame(empty).payload, {})
        for flags in [0x201, XpcFlags.FILE_TX_STREAM_REQUEST, XpcFlags.FILE_TX_STREAM_RESPONSE, 0x80000001]:
            self.assertEqual(decode_frame(encode_frame(None, flags=flags)).flags, flags)

    def test_measure_fragmented_and_coalesced_frames(self):
        for size in range(24):
            self.assertIsNone(frame_size(REQUEST[:size]))
        self.assertEqual(frame_size(REQUEST[:24]), len(REQUEST))
        buffer = bytearray(REQUEST + IMAGE)
        for wire in [REQUEST, IMAGE]:
            size = frame_size(buffer)
            self.assertEqual(size, len(wire))
            self.assertEqual(decode_frame(buffer[:size]), decode_frame(wire))
            del buffer[:size]
        self.assertFalse(buffer)
        with self.assertRaises(ValueError):
            decode_frame(REQUEST + IMAGE)

    def test_device_catalog_preserves_identity_ports_and_features(self):
        catalog = {
            'MessageType': 'Handshake', 'UUID': UUID('01234567-89ab-cdef-0123-456789abcdef'),
            'Properties': {'UniqueDeviceID': '00000000-1111111111111111', 'OSVersion': '27.2.1',
                           'UniqueChipID': XpcUInt64Type(2**64 - 1), 'BootSessionUUID': 'synthetic'},
            'Services': {
                'com.apple.coredevice.appservice': {
                    'Port': '50010', 'Properties': {'UsesRemoteXPC': True, 'Features': [
                        'com.apple.coredevice.feature.launchapplication']}},
                'com.apple.instruments.dtservicehub': {'Port': XpcUInt64Type(50011)},
                'com.apple.mobile.lockdown.remote.trusted': {'Port': '50012',
                                                              'Properties': {'UsesRemoteXPC': False}},
            },
        }
        decoded = decode_frame(encode_frame(catalog)).payload
        self.assertEqual(decoded, catalog)
        self.assertIs(type(decoded['Services']['com.apple.instruments.dtservicehub']['Port']), XpcUInt64Type)
        self.assertIs(type(decoded['Properties']['UniqueChipID']), XpcUInt64Type)
        self.assertIs(type(decoded['UUID']), UUID)

    def test_launch_and_denial_preserve_nested_values(self):
        request = {
            'CoreDevice.CoreDeviceDDIProtocolVersion': XpcInt64Type(2),
            'CoreDevice.coreDeviceVersion': {'components': [XpcUInt64Type(629), XpcUInt64Type(3)],
                                             'originalComponentsCount': XpcInt64Type(2), 'stringValue': '629.3'},
            'CoreDevice.action': {},
            'CoreDevice.input': {
                'applicationSpecifier': {'bundleIdentifier': {'_0': 'org.example.reader'}},
                'options': {'platformSpecificOptions': plistlib.dumps({}), 'arguments': [],
                            'environmentVariables': {'USE_PORT': '8100'}, 'terminateExisting': True},
                'standardIOIdentifiers': {},
            },
        }
        decoded = decode_frame(encode_frame(request, wanting_reply=True)).payload
        self.assertEqual(decoded, request)
        self.assertIs(type(decoded['CoreDevice.CoreDeviceDDIProtocolVersion']), XpcInt64Type)
        self.assertIs(type(decoded['CoreDevice.coreDeviceVersion']['originalComponentsCount']), XpcInt64Type)
        error = {'code': XpcInt64Type(10002), 'userInfo': {'NSUnderlyingError': {
            'userInfo': {'BSErrorCodeDescription': 'Security'}}}}
        reply = {'CoreDevice.error': error, 'CoreDevice.output': None}
        frame = decode_frame(encode_frame(reply, flags=XpcFlags.REPLY | XpcFlags.DATA_PRESENT | 1))
        self.assertEqual(frame.flags, 0x20101)
        self.assertEqual(frame.payload, reply)
        self.assertIs(type(frame.payload['CoreDevice.error']['code']), XpcInt64Type)

    def test_transfer_size_and_id_are_independent_uint64_fields(self):
        expected = FileTransferType(2**33 + 12, transfer_id=2**32 + 7)
        self.assertEqual(encode_frame({'img': expected}, 8), IMAGE)
        frame = decode_frame(IMAGE)
        self.assertEqual(frame.message_id, 8)
        transfer = frame.payload['img']
        self.assertIsInstance(transfer, FileTransferType)
        self.assertEqual(transfer.transfer_id, 2**32 + 7)
        self.assertEqual(transfer.transfer_size, 2**33 + 12)
        self.assertEqual(encode_frame(frame.payload, frame.message_id), IMAGE)

    def test_transfer_retains_extra_metadata_and_size_tag(self):
        raw = bytes.fromhex('00a00100 ffffffff ffffffff') + encode_value({'name': 'dd', 's': XpcInt64Type(0)})
        transfer = decode_value(raw)
        self.assertEqual(transfer.transfer_id, 2**64 - 1)
        self.assertEqual(transfer.metadata['name'], 'dd')
        self.assertIs(type(transfer.metadata['s']), XpcInt64Type)
        self.assertEqual(encode_value(transfer), raw)

    def test_invalid_envelope_and_oversize_are_rejected_from_header(self):
        for offset, value in [(0, 0), (8, 4), (8, 21), (8, MAX_FRAME_SIZE), (12, 1)]:
            with self.subTest(offset=offset, value=value), self.assertRaises(ValueError):
                frame_size(replace_word(REQUEST[:24], offset, value))
        for offset, value in [(8, 0), (8, 124), (8, 132), (24, 0), (28, 6), (32, 0xe000)]:
            with self.subTest(offset=offset, value=value), self.assertRaises(ValueError):
                decode_frame(replace_word(REQUEST, offset, value))
        with self.assertRaises(ValueError):
            decode_frame(replace_word(encode_frame({}), 32, 0xe000))

    def test_every_truncated_prefix_is_rejected(self):
        for wire in [REQUEST, IMAGE]:
            for size in range(len(wire)):
                with self.subTest(size=size), self.assertRaises(ValueError):
                    decode_frame(wire[:size])
            value = wire[32:]
            for size in range(len(value)):
                with self.subTest(size=size), self.assertRaises(ValueError):
                    decode_value(value[:size])

    def test_frame_size_limit_includes_header_and_padding(self):
        blob = b'x' * (MAX_FRAME_SIZE - 56)
        wire = encode_frame({'b': blob})
        self.assertEqual(len(wire), MAX_FRAME_SIZE)
        self.assertEqual(decode_frame(wire).payload['b'], blob)
        with self.assertRaises(ValueError):
            encode_frame({'b': blob + b'x'})


class XpcValueTests(unittest.TestCase):
    def test_scalar_layout_and_limits(self):
        cases = [
            (None, '00100000'), (False, '00200000 00000000'), (True, '00200000 01000000'),
            (XpcInt64Type(-2**63), '00300000 00000000 00000080'),
            (XpcInt64Type(2**63 - 1), '00300000 ffffffff ffffff7f'),
            (XpcUInt64Type(2**64 - 1), '00400000 ffffffff ffffffff'),
            (-0.5, '00500000 00000000 0000e0bf'), (XpcDate(-1), '00700000 ffffffff ffffffff'),
            (b'', '00800000 00000000'), ('', '00900000 01000000 00000000'),
            (UUID('01234567-89ab-cdef-0123-456789abcdef'), '00a00000 01234567 89abcdef 01234567 89abcdef'),
            ([], '00e00000 04000000 00000000'), ({}, '00f00000 04000000 00000000'),
        ]
        for value, hex_bytes in cases:
            with self.subTest(value=value):
                raw = bytes.fromhex(hex_bytes)
                self.assertEqual(encode_value(value), raw)
                self.assertEqual(decode_value(raw), value)
                self.assertIs(type(decode_value(raw)), type(value))

    def test_all_alignment_offsets(self):
        for length in range(9):
            value = [{'k' * length: ['a' * length, bytes(length), '汉' * length]}, True]
            raw = encode_value(value)
            self.assertEqual(len(raw) % 4, 0)
            self.assertEqual(decode_value(raw), value)

    def test_multibyte_text_length_is_measured_in_bytes(self):
        text = '文' * 65536 + '📱'
        self.assertEqual(decode_value(encode_value({text: text})), {text: text})
        with self.assertRaises(ValueError):
            encode_value('📱' * (MAX_FRAME_SIZE // 4))

    def test_encoding_rejects_ambiguous_or_invalid_inputs(self):
        for item in [1, {1: True}, {'a\0b': 0.25}, 'a\0b', '\ud800', object()]:
            with self.subTest(kind=type(item)), self.assertRaises((TypeError, ValueError)):
                encode_value(item)
        for create, value in [(XpcInt64Type, -2**63 - 1), (XpcInt64Type, 2**63),
                              (XpcUInt64Type, -1), (XpcUInt64Type, 2**64), (XpcInt64Type, True),
                              (XpcUInt64Type, 2.5), (FileTransferType, -1), (FileTransferType, 2**64)]:
            with self.subTest(value=value), self.assertRaises((TypeError, ValueError)):
                encode_value(create(value))
        for options in [{'message_id': -1}, {'message_id': 2**64}, {'flags': 2**32}, {'message_id': True}]:
            with self.subTest(options=options), self.assertRaises((TypeError, ValueError)):
                encode_frame({}, **options)
        with self.assertRaises(TypeError):
            encode_frame([])
        with self.assertRaises(ValueError):
            encode_value(XpcDate(2**63))

    def test_bad_sizes_counts_tags_and_nested_overruns(self):
        # The first array cannot borrow a following key or leave bytes in its own window.
        for offset, value in [(36, 108), (36, 113), (40, 0), (40, 0xffffffff),
                              (52, 0), (52, 3), (52, 36), (52, 44), (52, 0xffffffff),
                              (56, 2), (56, 4), (60, 0xdeadbeef), (120, 0xffffffff), (136, 0xffffffff)]:
            with self.subTest(offset=offset, value=value), self.assertRaises(ValueError):
                decode_frame(replace_word(REQUEST, offset, value))
        for raw in ['00200000 02000000', '00100000 00000000', '00000100',
                    '00f00000 14000000 02000000 61000000 00100000 61000000 00100000',
                    '00f00000 0c000000 01000000 61616161 61616161']:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                decode_value(bytes.fromhex(raw))

    def test_malformed_utf8_terminators_and_padding(self):
        for raw in ['00900000 00000000', '00900000 02000000 61610000',
                    '00900000 04000000 61006200', '00900000 02000000 ff000000',
                    '00900000 02000000 610000ff', '00800000 01000000 01010000',
                    '00f00000 0c000000 01000000 ff000000 00100000',
                    '00f00000 0c000000 01000000 61000200 00100000']:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                decode_value(bytes.fromhex(raw))

    def test_invalid_transfer_metadata(self):
        for data in [None, {}, [], {'s': False}, {'s': XpcInt64Type(-1)}, {'s': '3'}, {'s': 1.5}]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                decode_value(IMAGE[48:60] + encode_value(data))
        with self.assertRaises(ValueError):
            FileTransferType(1, transfer_id=-1)
        transfer = FileTransferType(0)
        transfer.metadata.clear()
        with self.assertRaises(ValueError):
            encode_value(transfer)

    def test_both_directions_bound_recursion_including_transfers(self):
        value, wire = None, bytes.fromhex('00100000')
        for _ in range(MAX_DEPTH):
            value = [value]
            wire = struct.pack('<III', 0xe000, 4 + len(wire), 1) + wire
        self.assertEqual(encode_value(value), wire)
        self.assertEqual(decode_value(wire), value)
        with self.assertRaises(ValueError):
            encode_value([value])
        with self.assertRaises(ValueError):
            decode_value(struct.pack('<III', 0xe000, 4 + len(wire), 1) + wire)
        with self.assertRaises(ValueError):
            decode_value(IMAGE[48:60] * (MAX_DEPTH + 1) + IMAGE[60:])
        cycle = []
        cycle.append(cycle)
        with self.assertRaises(ValueError):
            encode_value(cycle)

    def test_whole_value_budget_applies_across_siblings(self):
        half = [None] * (MAX_VALUES // 2)
        child = encode_value(half)
        with self.assertRaises(ValueError):
            encode_value([half, half])
        with self.assertRaises(ValueError):
            decode_value(struct.pack('<III', 0xe000, 4 + 2 * len(child), 2) + child + child)


if __name__ == '__main__':
    unittest.main()
