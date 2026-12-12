"""Bounds and malformed DTX inputs, with no provider or installed packages."""
import asyncio
import plistlib
import struct
import unittest

from dtx_archive import archive, unarchive
from dtx_wire import messages, request, unpack
from usb_services import MAX_SERVICE


def header(size, *, index=0, count=1, width=32, seq=3, channel=1, magic=0x1f3d5b79):
    return struct.pack('<IIHHIIIiI', magic, width, index, count, size, seq, 1, channel, 0)


class FragmentTests(unittest.IsolatedAsyncioTestCase):
    async def rejected(self, data):
        reader = asyncio.StreamReader()
        reader.feed_data(data)
        reader.feed_eof()
        with self.assertRaises(ValueError):
            await anext(messages(reader))

    async def test_header_limits_before_reading_the_body(self):
        for data in (header(16, magic=0), header(16, width=31), header(16, width=257),
                     header(15), header(MAX_SERVICE + 1), header(16, index=1),
                     header(16, count=0), header(8192, count=4097), header(16, count=20)):
            with self.subTest(data=data):
                await self.rejected(data)

    async def test_mismatched_duplicate_overlong_and_short_fragments(self):
        first = header(16, count=3)
        middle = header(8, index=1, count=3) + bytes(8)
        for data in (middle, first + first, first + middle + middle,
                     first + header(8, index=1, count=2), first + header(8, index=1, count=3, channel=2),
                     first + header(8, index=1, count=3, seq=4), first + header(17, index=1, count=3),
                     first + middle + header(7, index=2, count=3) + bytes(7)):
            with self.subTest(data=data):
                await self.rejected(data)

    async def test_aggregate_size_and_inflight_count(self):
        await self.rejected(header(MAX_SERVICE, count=2) + header(16, count=2, seq=4))
        await self.rejected(b''.join(header(16, count=2, seq=i) for i in range(9)))

    async def test_header_extension_survives_partial_reads(self):
        reader = asyncio.StreamReader()
        data = header(16, width=36) + b'extr' + bytes(16)
        task = asyncio.create_task(anext(messages(reader)))
        for byte in data:
            reader.feed_data(bytes([byte]))
            await asyncio.sleep(0)
        self.assertEqual(await task, (3, 1, 1, 0, bytes(16)))


class ArchiveTests(unittest.TestCase):
    def test_payload_flags_are_separate_from_size(self):
        pid = archive(456)
        self.assertEqual(unpack(struct.pack('<IIII', 3, 0, len(pid), 1) + pid), (3, 456, []))
        with self.assertRaises(ValueError):
            unpack(struct.pack('<IIII', 3, 0, len(pid) - 1, 1) + pid)

    def test_oversized_or_inconsistent_payload_and_compression(self):
        for body in (struct.pack('<IIQ', 3, 1, 0), struct.pack('<IIQ', 3, 0, 2**64 - 1),
                     struct.pack('<IIQ', 0, 0, 1) + bytes(1), struct.pack('<IIQ', 0x0707, 0, 0)):
            with self.subTest(body=body), self.assertRaises(ValueError):
                unpack(body)

    def test_bad_argument_key_type_and_size(self):
        selector = archive('_notifyOfPublishedCapabilities:')
        for aux in (bytes(1), bytes(16), struct.pack('<QQ', 0x1f0, 32),
                    struct.pack('<QQIII', 0x1f0, 12, 3, 3, 1),
                    struct.pack('<QQIII', 0x1f0, 12, 10, 99, 1),
                    struct.pack('<QQIII', 0x1f0, 12, 10, 2, 0xffffffff),
                    struct.pack('<QQ', 0x1f0, 396) + struct.pack('<III', 10, 3, 1) * 33):
            with self.subTest(aux=aux), self.assertRaises(ValueError):
                unpack(struct.pack('<IIQ', 2, len(aux), len(aux) + len(selector)) + aux + selector)

    def test_archive_table_and_root_are_checked(self):
        valid = archive('value')
        for data in (valid[:-1], valid[:8], valid[:-24] + b'\xff' * 8 + valid[-16:],
                     plistlib.dumps({'root': True}, fmt=plistlib.FMT_BINARY), b'<plist/>'):
            with self.subTest(data=data), self.assertRaises(ValueError):
                unarchive(data)

    def test_repeated_plist_offsets_cannot_expand_one_large_string_many_times(self):
        data = bytearray(archive(['x' * 4096, 'a', 'b', 'c', 'd']))
        width, _, count, _, table = struct.unpack_from('>BBQQQ', data, len(data) - 26)
        entries = range(table, table + count * width, width)
        offsets = {i: int.from_bytes(data[i:i + width], 'big') for i in entries}
        source = next(i for i, offset in offsets.items() if data[offset:offset + 2] == bytes([0x5f, 0x11]))
        for i, offset in offsets.items():
            if data[offset] == 0x51:
                data[i:i + width] = data[source:source + width]
        with self.assertRaises(ValueError):
            unarchive(bytes(data))

    def test_archive_rejects_cycles_bad_references_and_unknown_classes(self):
        for mode in ('loop', 'outside', 'unknown', 'deep'):
            doc = plistlib.loads(archive([1]))
            root = doc['$objects'][1]
            if mode == 'loop':
                root['NS.objects'] = [plistlib.UID(1)]
            elif mode == 'outside':
                root['NS.objects'] = [plistlib.UID(0xffffffff)]
            elif mode == 'unknown':
                doc['$objects'][root['$class'].data]['$classname'] = 'Unsupported'
            else:
                for _ in range(64):
                    new = dict(root)
                    root['NS.objects'] = [plistlib.UID(len(doc['$objects']))]
                    doc['$objects'].append(new)
                    root = new
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                unarchive(plistlib.dumps(doc, fmt=plistlib.FMT_BINARY))

    def test_request_limits(self):
        recursive = []
        recursive.append(recursive)
        for args in ((recursive,), (1,) * 33, ('x' * 65536,)):
            with self.assertRaises(ValueError):
                request(1, 1, 'test', args)
