"""Bounded RemoteXPC values and complete messages, independent of the transport."""
import struct
from dataclasses import dataclass
from enum import IntFlag
from uuid import UUID


MAX_FRAME_SIZE = 16 << 20
MAX_DEPTH = 32
MAX_VALUES = 65536
_HEADER = struct.Struct('<IIQQ')
HEADER_SIZE = _HEADER.size
_MAGIC = 0x29b00b92
_PREAMBLE = struct.pack('<II', 0x42133742, 5)
_MIN_PAYLOAD = len(_PREAMBLE) + 12  # An empty dictionary has a tag, size and count.

_NULL, _BOOL, _INT, _UINT, _DOUBLE = 0x1000, 0x2000, 0x3000, 0x4000, 0x5000
_DATE, _DATA, _STRING, _UUID = 0x7000, 0x8000, 0x9000, 0xa000
_ARRAY, _DICT, _TRANSFER = 0xe000, 0xf000, 0x1a000


class XpcFlags(IntFlag):
    ALWAYS_SET = 0x1
    PING = 0x2
    DATA_PRESENT = 0x100
    WANTING_REPLY = 0x10000
    REPLY = 0x20000
    FILE_TX_STREAM_REQUEST = 0x100000
    FILE_TX_STREAM_RESPONSE = 0x200000
    INIT_HANDSHAKE = 0x400000


@dataclass(frozen=True)
class XpcFrame:
    flags: int
    message_id: int
    payload: dict | None


def _integer(value, low=0, high=2**64):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value < high:
        raise ValueError('Invalid XPC integer')
    return int(value)


class XpcInt64Type(int):
    def __new__(cls, value):
        return int.__new__(cls, _integer(value, -2**63, 2**63))


class XpcUInt64Type(int):
    def __new__(cls, value):
        return int.__new__(cls, _integer(value))


@dataclass(frozen=True)
class XpcDate:
    """Signed nanoseconds since the Unix epoch, with no timezone or rounding."""
    nanoseconds: int


@dataclass(init=False)
class FileTransferType:
    """Only a descriptor. The file bytes travel separately."""
    transfer_id: int
    metadata: dict

    def __init__(self, transfer_size: int, transfer_id: int = 0):
        self.transfer_id = _integer(transfer_id)
        self.metadata = {'s': XpcUInt64Type(transfer_size)}

    @property
    def transfer_size(self) -> int:
        return _transfer_size(self.metadata)


def _transfer_size(metadata):
    if not isinstance(metadata, dict) or type(metadata.get('s')) not in (XpcInt64Type, XpcUInt64Type):
        raise ValueError('Invalid XPC transfer metadata')
    return _integer(metadata['s'])


class _Writer:
    def __init__(self):
        self.raw = bytearray()
        self.remaining = MAX_VALUES

    def put(self, data):
        if len(data) > MAX_FRAME_SIZE - len(self.raw):
            raise ValueError('Oversized XPC message')
        self.raw.extend(data)

    def text(self, value, *, key=False):
        if not isinstance(value, str) or len(value) >= MAX_FRAME_SIZE - len(self.raw) or '\0' in value:
            raise ValueError('Invalid XPC text')
        if not key:
            self.put(struct.pack('<II', _STRING, 0))
        start = len(self.raw)
        # Check the encoded byte budget incrementally, even for large non-ASCII input.
        try:
            for pos in range(0, len(value), 65536):
                self.put(value[pos:pos + 65536].encode('utf-8'))
        except UnicodeEncodeError:
            raise ValueError('Invalid XPC text') from None
        size = len(self.raw) - start + 1
        self.put(bytes(1 + (-size % 4)))  # NUL terminator, then alignment padding
        if not key:
            struct.pack_into('<I', self.raw, start - 4, size)

    def value(self, item, depth=0):
        if depth > MAX_DEPTH or not self.remaining:
            raise ValueError('Too many or deeply nested XPC values')
        self.remaining -= 1
        if item is None:
            self.put(struct.pack('<I', _NULL))
        elif isinstance(item, bool):
            self.put(struct.pack('<II', _BOOL, item))
        elif isinstance(item, XpcInt64Type):
            self.put(struct.pack('<Iq', _INT, item))
        elif isinstance(item, XpcUInt64Type):
            self.put(struct.pack('<IQ', _UINT, item))
        elif isinstance(item, float):
            self.put(struct.pack('<Id', _DOUBLE, item))
        elif isinstance(item, XpcDate):
            self.put(struct.pack('<Iq', _DATE, _integer(item.nanoseconds, -2**63, 2**63)))
        elif isinstance(item, UUID):
            self.put(struct.pack('<I', _UUID))
            self.put(item.bytes)
        elif isinstance(item, str):
            self.text(item)
        elif isinstance(item, (bytes, bytearray)):
            if len(item) > MAX_FRAME_SIZE:
                raise ValueError('Oversized XPC field')
            self.put(struct.pack('<II', _DATA, len(item)))
            self.put(item)
            self.put(bytes(-len(item) % 4))
        elif isinstance(item, FileTransferType):
            _transfer_size(item.metadata)
            self.put(struct.pack('<IQ', _TRANSFER, _integer(item.transfer_id)))
            self.value(item.metadata, depth + 1)
        elif isinstance(item, (dict, list)):
            if len(item) > self.remaining:
                raise ValueError('Too many XPC values')
            start = len(self.raw)
            mapping = isinstance(item, dict)
            self.put(struct.pack('<III', _DICT if mapping else _ARRAY, 0, len(item)))
            if mapping:
                for key, child in item.items():
                    self.text(key, key=True)
                    self.value(child, depth + 1)
            else:
                for child in item:
                    self.value(child, depth + 1)
            # Each container's byte count includes its own element count.
            struct.pack_into('<I', self.raw, start + 4, len(self.raw) - start - 8)
        else:
            raise TypeError('Unsupported XPC value or untyped integer')


class _Reader:
    def __init__(self, raw, offset=0):
        self.raw = raw
        self.offset = offset
        self.remaining = MAX_VALUES

    def take(self, size, end):
        start = self.offset
        if size > end - start:
            raise ValueError('Truncated XPC field')
        self.offset += size
        return self.raw[start:self.offset]

    def word(self, end):
        return int.from_bytes(self.take(4, end), 'little')

    def aligned(self, size, end):
        data = self.take(size, end)
        if any(self.take(-size % 4, end)):
            raise ValueError('Invalid XPC padding')
        return data

    def text(self, size, end):
        data = self.aligned(size, end)
        if not data or data[-1] or data.find(b'\0') != size - 1:
            raise ValueError('Invalid XPC terminator')
        try:
            return data[:-1].decode('utf-8')
        except UnicodeDecodeError:
            raise ValueError('Invalid XPC text') from None

    def container(self, mapping, depth, end):
        size = self.word(end)
        stop = self.offset + size
        if size < 4 or size % 4 or stop > end:
            raise ValueError('Invalid XPC container size')
        count = self.word(stop)
        # Each child needs at least its tag and, for a dictionary, one padded key.
        if count > self.remaining or count * (8 if mapping else 4) > size - 4:
            raise ValueError('Invalid XPC element count')
        if mapping:
            result = {}
            for _ in range(count):
                nul = self.raw.find(b'\0', self.offset, stop)
                if nul < 0:
                    raise ValueError('Unterminated XPC key')
                key = self.text(nul + 1 - self.offset, stop)
                if key in result:
                    raise ValueError('Duplicate XPC key')
                result[key] = self.value(depth + 1, stop)
        else:
            result = [self.value(depth + 1, stop) for _ in range(count)]
        if self.offset != stop:
            raise ValueError('Trailing bytes in XPC container')
        return result

    def value(self, depth, end):
        if depth > MAX_DEPTH or not self.remaining:
            raise ValueError('Too many or deeply nested XPC values')
        self.remaining -= 1
        tag = self.word(end)
        if tag == _NULL:
            return None
        if tag == _BOOL:
            value = self.word(end)
            if value > 1:
                raise ValueError('Invalid XPC boolean')
            return bool(value)
        if tag == _INT:
            return XpcInt64Type(int.from_bytes(self.take(8, end), 'little', signed=True))
        if tag == _UINT:
            return XpcUInt64Type(int.from_bytes(self.take(8, end), 'little'))
        if tag == _DOUBLE:
            return struct.unpack('<d', self.take(8, end))[0]
        if tag == _DATE:
            return XpcDate(int.from_bytes(self.take(8, end), 'little', signed=True))
        if tag == _UUID:
            return UUID(bytes=bytes(self.take(16, end)))
        if tag == _DATA:
            return bytes(self.aligned(self.word(end), end))
        if tag == _STRING:
            return self.text(self.word(end), end)
        if tag in (_DICT, _ARRAY):
            return self.container(tag == _DICT, depth, end)
        if tag == _TRANSFER:
            transfer_id = int.from_bytes(self.take(8, end), 'little')
            metadata = self.value(depth + 1, end)
            transfer = FileTransferType(_transfer_size(metadata), transfer_id)
            transfer.metadata = metadata
            return transfer
        raise ValueError('Unsupported XPC type')

    def read(self):
        item = self.value(0, len(self.raw))
        if self.offset != len(self.raw):
            raise ValueError('Trailing bytes after XPC value')
        return item


def encode_value(value) -> bytes:
    """Encode a single tagged object, without any message headers."""
    writer = _Writer()
    writer.value(value)
    return bytes(writer.raw)


def decode_value(raw: bytes | bytearray):
    """Decode exactly one tagged object."""
    if not isinstance(raw, (bytes, bytearray)) or len(raw) > MAX_FRAME_SIZE or len(raw) % 4:
        raise ValueError('Invalid XPC value size')
    return _Reader(raw).read()


def encode_frame(payload: dict | None, message_id: int = 0, *, wanting_reply: bool = False,
                 flags: int | None = None) -> bytes:
    """Encode a dictionary or header-only control message. Explicit flags replace the defaults."""
    if payload is not None and not isinstance(payload, dict):
        raise TypeError('Expected an XPC dictionary')
    if flags is None:
        flags = XpcFlags.ALWAYS_SET
        if payload:
            flags |= XpcFlags.DATA_PRESENT
    flags = _integer(flags, 0, 2**32)
    if wanting_reply:
        flags |= XpcFlags.WANTING_REPLY
    message_id = _integer(message_id)
    writer = _Writer()
    writer.put(bytes(HEADER_SIZE))
    if payload is not None:
        writer.put(_PREAMBLE)
        writer.value(payload)
    _HEADER.pack_into(writer.raw, 0, _MAGIC, flags, len(writer.raw) - HEADER_SIZE, message_id)
    return bytes(writer.raw)


def frame_size(raw: bytes | bytearray) -> int | None:
    """Return the first message's total size as soon as its fixed header is available."""
    if not isinstance(raw, (bytes, bytearray)):
        raise TypeError('Expected XPC bytes')
    if len(raw) < HEADER_SIZE:
        return None
    magic, _, size, _ = _HEADER.unpack_from(raw)
    if magic != _MAGIC or size > MAX_FRAME_SIZE - HEADER_SIZE or size % 4 or 0 < size < _MIN_PAYLOAD:
        raise ValueError('Invalid XPC header')
    return HEADER_SIZE + size


def decode_frame(raw: bytes | bytearray) -> XpcFrame:
    """Decode one complete dictionary message or control header. Reject leftover bytes."""
    if frame_size(raw) != len(raw):
        raise ValueError('Incorrect XPC frame size')
    _, flags, size, message_id = _HEADER.unpack_from(raw)
    payload = None
    if size:
        start = HEADER_SIZE + len(_PREAMBLE)
        if raw[HEADER_SIZE:start] != _PREAMBLE:
            raise ValueError('Invalid XPC payload header')
        payload = _Reader(raw, start).read()
        if not isinstance(payload, dict):
            raise ValueError('Expected an XPC dictionary')
    return XpcFrame(flags, message_id, payload)
