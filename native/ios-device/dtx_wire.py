"""Uncompressed DTX dispatches and bounded reassembly for Instruments."""
import struct
from dataclasses import dataclass, field

from dtx_archive import archive, unarchive
from usb_services import MAX_SERVICE

_MAGIC = 0x1F3D5B79
_HEADER = struct.Struct('<IIHHIIIiI')
_PAYLOAD = struct.Struct('<IIII')
_MAX_ARGUMENTS = 32
_MAX_REQUEST = 64 << 10
ACK, DATA, DISPATCH, OBJECT, ERROR, BARRIER = range(6)


def request(identifier, channel, method, args, *, expects_reply=True, channel_code=None):
    # A channel number is a primitive int32. Ordinary method arguments,
    # including PIDs and signal numbers, are archived objects.
    entries = bytearray()
    if channel_code is not None:
        entries.extend(struct.pack('<IIi', 10, 3, channel_code))
    if len(args) > _MAX_ARGUMENTS:
        raise ValueError('Too many DTX arguments')
    for arg in args:
        data = archive(arg)
        if len(entries) + len(data) > _MAX_REQUEST:
            raise ValueError('DTX arguments too large')
        entries.extend(struct.pack('<III', 10, 2, len(data)))
        entries.extend(data)
    aux = struct.pack('<QQ', 0x1f0, len(entries)) + entries if entries else b''
    payload = aux + archive(method)
    body = _PAYLOAD.pack(DISPATCH, len(aux), len(payload), 0) + payload
    if len(body) > _MAX_REQUEST:
        raise ValueError('DTX request too large')
    return _HEADER.pack(_MAGIC, _HEADER.size, 0, 1, len(body), identifier, 0, channel, expects_reply) + body


def acknowledgement(identifier, channel):
    return (_HEADER.pack(_MAGIC, _HEADER.size, 0, 1, _PAYLOAD.size, identifier, 1, channel, 0)
            + _PAYLOAD.pack(ACK, 0, 0, 0))


def _arguments(data):
    if not data:
        return []
    if len(data) < 16:
        raise ValueError('Truncated DTX auxiliary header')
    tag, length = struct.unpack_from('<QQ', data)
    if tag & 255 != 0xf0 or length != len(data) - 16:
        raise ValueError('Invalid DTX auxiliary header')
    args = []
    offset = 16
    while offset < len(data):
        if len(args) >= _MAX_ARGUMENTS or len(data) - offset < 12:
            raise ValueError('Invalid DTX argument list')
        key, kind, number = struct.unpack_from('<III', data, offset)
        offset += 12
        if key != 10:
            raise ValueError('Invalid DTX argument key')
        if kind == 3:
            args.append(number)
        elif kind == 2 and 0 < number <= len(data) - offset:
            args.append(unarchive(data[offset:offset + number]))
            offset += number
        else:
            raise ValueError('Invalid DTX argument')
    return args


def unpack(body, *, sysmon=False):
    kind, aux, total, _flags = _PAYLOAD.unpack_from(body)
    if aux > total or total != len(body) - _PAYLOAD.size or kind >> 24:
        raise ValueError('Invalid DTX payload header')
    kind &= 255
    end = _PAYLOAD.size + aux
    if kind == ACK and total:
        raise ValueError('Invalid DTX acknowledgement')
    if sysmon and kind in (DATA, OBJECT):
        return kind, unarchive(body[end:], sysmon=True) if end < len(body) else None, []
    if kind in (DATA, BARRIER):
        return kind, None, []
    if kind not in (ACK, DISPATCH, OBJECT, ERROR):
        raise ValueError('Unsupported DTX message')
    value = unarchive(body[end:]) if end < len(body) else None
    # Payloads of unrequested callbacks may have opaque primitive arguments.
    args = _arguments(body[_PAYLOAD.size:end]) if kind == DISPATCH and value in (
        '_notifyOfPublishedCapabilities:', '_channelCanceled:') else []
    return kind, value, args


@dataclass
class _Fragments:
    count: int
    size: int
    flags: int
    parts: dict = field(default_factory=dict)
    received: int = 0


async def messages(reader):
    """One stream can interleave replies with callbacks and other replies."""
    partial = {}
    reserved = 0
    read = reader.readexactly
    while True:
        header = _HEADER.unpack(await read(_HEADER.size))
        magic, width, index, count, size, identifier, conversation, channel, flags = header
        if (magic != _MAGIC or not _HEADER.size <= width <= 256 or not index < count <= 4096
                or not 0 < size <= MAX_SERVICE or conversation > 1):
            raise ValueError('Invalid DTX fragment header')
        if width > _HEADER.size:
            await read(width - _HEADER.size)
        key = identifier, conversation, channel
        if index == 0:
            if key in partial or size < _PAYLOAD.size or size + reserved > MAX_SERVICE:
                raise ValueError('Invalid DTX message size or duplicate header')
            if count > 1:
                # Fragment zero only declares the total. No body follows it.
                if len(partial) >= 8 or count - 1 > size:
                    raise ValueError('Too many DTX fragments')
                partial[key] = _Fragments(count, size, flags)
                reserved += size
                continue
            body = await read(size)
        else:
            group = partial.get(key)
            if (not group or count != group.count or flags != group.flags or index in group.parts
                    or size > group.size - group.received):
                raise ValueError('Mismatched DTX fragment')
            group.parts[index] = await read(size)
            group.received += size
            if len(group.parts) < count - 1:
                continue
            if group.received != group.size:
                raise ValueError('Truncated DTX message')
            body = b''.join(group.parts[i] for i in range(1, count))
            reserved -= group.size
            del partial[key], group
        yield identifier, conversation, channel, flags, body
