# SPDX-License-Identifier: MIT
"""Live os_trace_relay requests and workspace rows for Scrcpy Plus."""
import struct
from datetime import datetime

from usb_services import MAX_SERVICE

_HEADER_SIZE = 129
_LEVELS = {0: 'NOTICE', 1: 'INFO', 2: 'DEBUG', 3: 'USER_ACTION', 16: 'ERROR', 17: 'FAULT'}


def start_activity_request() -> dict:
    return {
        'Request': 'StartActivity',
        'Pid': -1,
        'MessageFilter': 0xffff,
        'StreamFlags': 0x04 | 0x20 | 0x100,  # payload, debug and info, without history
    }


def _text(raw, start, end, limit):
    # Four bytes per code point suffice even when a field spans most of the frame.
    return raw[start:min(end, start + 4 * limit)].decode('utf-8', errors='replace')[:limit]


def decode_log_record(raw: bytes) -> dict:
    """Decode one body after its marker and length. Reject malformed records with ValueError."""
    if not isinstance(raw, (bytes, bytearray)) or not _HEADER_SIZE < len(raw) <= MAX_SERVICE:
        raise ValueError('Invalid log record size')

    header_size, pid = struct.unpack_from('<II', raw, 5)
    path_size, = struct.unpack_from('<H', raw, 37)
    seconds, micros, level = struct.unpack_from('<QIxB', raw, 55)
    # Byte lengths of the sender image, message, subsystem and category, including NULs.
    image_size, message_size, subsystem_size, category_size = struct.unpack_from('<HI4xH2xH', raw, 107)
    sizes = (image_size, message_size, subsystem_size, category_size if subsystem_size else 0)
    path_limit = len(raw) - sum(sizes)
    if header_size not in (0, _HEADER_SIZE) or path_limit <= _HEADER_SIZE:
        raise ValueError('Invalid log record header')

    # Leave room for every declared field so its NUL cannot stand in for a missing path terminator.
    path_end = raw.find(b'\0', _HEADER_SIZE, path_limit)
    if path_end < 0 or path_size not in (0, path_end + 1 - _HEADER_SIZE):
        raise ValueError('Invalid log process path')
    cursor = path_end + 1
    for size in sizes:
        cursor += size
        if size and raw[cursor - 1] != 0:
            raise ValueError('Unterminated log field')

    try:
        local = datetime.fromtimestamp(seconds).replace(microsecond=micros)
    except (ValueError, OverflowError, OSError):
        raise ValueError('Invalid log timestamp') from None

    basename = max(_HEADER_SIZE, raw.rfind(b'/', _HEADER_SIZE, path_end) + 1)
    message_start = path_end + 1 + image_size
    return {
        'timestamp': local.isoformat(timespec='milliseconds'),
        'process': _text(raw, basename, path_end, 512),
        'pid': pid,
        'level': _LEVELS.get(level, str(level)),
        'message': _text(raw, message_start, message_start + message_size - 1, 4096) if message_size else '',
    }
