"""The NSKeyedArchiver values used by Instruments process requests and replies."""
import plistlib
import struct
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from io import BytesIO
from plistlib import UID

from usb_services import MAX_SERVICE

_MAX_OBJECTS = 262144
_MAX_DEPTH = 48


@dataclass
class NSError:
    domain: str
    code: int
    user_info: dict


def archive(value):
    """Build a binary keyed archive without registering classes globally."""
    objects = ['$null']
    classes = {}
    remaining = MAX_SERVICE

    def add(item, depth):
        nonlocal remaining
        remaining -= len(item) + 1 if isinstance(item, (str, bytes)) else 1
        if remaining < 0 or depth > _MAX_DEPTH or len(objects) >= _MAX_OBJECTS:
            raise ValueError('DTX argument too complex')
        if item is None:
            return UID(0)
        ref = UID(len(objects))
        if type(item) in (str, bytes, int, float, bool):
            objects.append(item)
        elif isinstance(item, (dict, list)):
            if len(item) > _MAX_OBJECTS:
                raise ValueError('DTX collection too large')
            fields = {}
            objects.append(fields)
            name = 'NSDictionary' if isinstance(item, dict) else 'NSArray'
            if name not in classes:
                classes[name] = UID(len(objects))
                objects.append({'$classname': name, '$classes': [name, 'NSObject']})
            fields['$class'] = classes[name]
            if isinstance(item, dict):
                fields['NS.keys'] = [add(k, depth + 1) for k in item]
                item = item.values()
            fields['NS.objects'] = [add(v, depth + 1) for v in item]
        else:
            raise ValueError('Unsupported DTX argument')
        return ref

    root = add(value, 0)
    return plistlib.dumps({'$archiver': 'NSKeyedArchiver', '$version': 100000,
                           '$top': {'root': root}, '$objects': objects}, fmt=plistlib.FMT_BINARY)


class _ArchiveInput(BytesIO):
    """Repeated or overlapping offsets must not multiply the input size."""

    def __init__(self, data):
        super().__init__(data)
        self.remaining = 2 * len(data)

    def read(self, size=-1):
        if size < 0 or size > self.remaining:
            raise ValueError('Invalid DTX archive length')
        self.remaining -= size
        return super().read(size)


def unarchive(data, *, sysmon=False):
    """Decode only data classes. Never instantiate a class named by the peer."""
    if not 40 <= len(data) <= MAX_SERVICE or not data.startswith(b'bplist00'):
        raise ValueError('Invalid DTX archive')
    # Bound the offset table before plistlib allocates its object cache.
    width, refs, count, top, table = struct.unpack_from('>BBQQQ', data, len(data) - 26)
    if (not 1 <= width <= 8 or not 1 <= refs <= 8 or not top < count <= _MAX_OBJECTS
            or table < 8 or table + width * count != len(data) - 32):
        raise ValueError('Invalid DTX archive table')
    try:
        document = plistlib.load(_ArchiveInput(data), fmt=plistlib.FMT_BINARY)
        if document['$archiver'] != 'NSKeyedArchiver' or document['$version'] != 100000:
            raise ValueError('Invalid DTX archiver')
        objects = document['$objects']
        if not isinstance(objects, list) or not 0 < len(objects) <= _MAX_OBJECTS or objects[0] != '$null':
            raise ValueError('Invalid DTX objects')
        return _resolve(objects, document['$top']['root'], sysmon)
    except (KeyError, TypeError, IndexError, AttributeError, RecursionError, OverflowError,
            struct.error, plistlib.InvalidFileException) as error:
        raise ValueError('Invalid DTX archive') from error


def _resolve(objects, root, sysmon=False):
    decoded = {0: None}
    visiting = set()
    budget = _MAX_OBJECTS

    def read(ref, pid_table=False):
        nonlocal budget
        budget -= 1
        if budget < 0 or len(visiting) >= _MAX_DEPTH or not isinstance(ref, UID) or ref.data in visiting:
            raise ValueError('Invalid DTX object reference')
        if ref.data not in decoded:
            visiting.add(ref.data)
            item = objects[ref.data]
            if isinstance(item, dict):
                item = decode_object(objects[item['$class'].data]['$classname'], item, pid_table)
            elif type(item) not in (str, bytes, int, float, bool):
                raise ValueError('Invalid DTX value')
            decoded[ref.data] = item
            visiting.remove(ref.data)
        return decoded[ref.data]

    def decode_object(name, item, pid_table):
        if name in ('NSArray', 'NSMutableArray', 'NSSet', 'NSMutableSet'):
            if not isinstance(item['NS.objects'], list):
                raise ValueError('Invalid DTX collection')
            return [read(v) for v in item['NS.objects']]
        if name in ('NSDictionary', 'NSMutableDictionary'):
            keys, values = item['NS.keys'], item['NS.objects']
            if not isinstance(keys, list) or not isinstance(values, list):
                raise ValueError('Invalid DTX dictionary')
            result = {}
            for key, value in zip(keys, values, strict=True):
                key = read(key)
                pid = pid_table and type(key) is int and 0 <= key <= 2**31 - 1
                if (not isinstance(key, str) and not pid) or key in result:
                    raise ValueError('Invalid DTX dictionary key')
                result[key] = read(value, sysmon and key == 'Processes')
            return result
        if name == 'NSError':
            return NSError(read(item['NSDomain']), item['NSCode'], read(item.get('NSUserInfo', UID(0))) or {})
        if name == 'NSDate':
            return datetime(2001, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=item['NS.time'])
        if name == 'NSNull':
            return None
        if name in ('NSString', 'NSMutableString') and isinstance(item['NS.string'], str):
            return item['NS.string']
        if name in ('NSData', 'NSMutableData') and isinstance(item['NS.data'], bytes):
            return item['NS.data']
        if name == 'NSUUID' and isinstance(item['NS.uuidbytes'], bytes):
            return item['NS.uuidbytes']
        if name == 'NSURL':
            relative = read(item['NS.relative'])
            if isinstance(relative, str):
                return relative
        raise ValueError('Unsupported DTX object')

    return read(root)
