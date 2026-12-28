"""Process operations on the current device's Instruments connection."""
import asyncio
from datetime import datetime, timezone


def launch_rejection(info):
    # CoreDevice supplies dictionaries. DTX archives nested NSError objects.
    for _ in range(8):
        if not isinstance(info, dict):
            break
        reason = info.get('BSErrorCodeDescription')
        details = [value.lower() for value in (info.get('NSLocalizedFailureReason'),
                                               info.get('NSLocalizedDescription')) if isinstance(value, str)]
        if reason == 'Security' or any('not been explicitly trusted' in value for value in details):
            return 'developer-trust'
        if reason == 'Locked' or any('device is locked' in value or 'device locked' in value for value in details):
            return 'device-locked'
        inner = info.get('NSUnderlyingError')
        info = inner.get('userInfo', inner) if isinstance(inner, dict) else getattr(inner, 'user_info', None)
    return None


async def running_processes(connection):
    channel = await connection.open_channel('com.apple.instruments.server.services.deviceinfo')
    processes = await channel.invoke('runningProcesses')
    if not isinstance(processes, list):
        raise ValueError('Invalid process list')
    return processes


def process_lifetime(process, device_id):
    """Do not join across a USB reattachment or a reused PID, even in the same app."""
    date = process.get('startDate')
    if (type(device_id) is not int or not 0 < device_id <= 0xffffffff or
            not isinstance(date, datetime) or date.tzinfo is None):
        return None
    delta = date - datetime(1970, 1, 1, tzinfo=timezone.utc)
    micros = (delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds
    return f'{device_id}:{micros}' if micros > 0 else None


_ATTRS = ['pid', 'memResidentSize']
_SAMPLE_TIMEOUT = 6


def resident_bytes(payload, pid):
    """Decode only the requested process columns. See docs/maintenance/ios-performance.md."""
    for row in payload if isinstance(payload, list) else [payload]:
        if not isinstance(row, dict):
            continue
        if row.get('ProcessesAttributes', _ATTRS) != _ATTRS:
            raise ValueError('metric-unavailable')
        if 'Processes' not in row:
            continue
        table = row['Processes']
        if not isinstance(table, dict) or (pid in table and str(pid) in table):
            raise ValueError('metric-unavailable')
        if pid not in table and str(pid) not in table:
            raise ValueError('process-changed')
        values = table.get(pid, table.get(str(pid)))
        if (not isinstance(values, list) or len(values) != len(_ATTRS) or
                type(values[0]) is not int or values[0] != pid or
                type(values[1]) is not int or not 0 <= values[1] < 2**53):
            raise ValueError('metric-unavailable')
        return values[1]
    return None  # Startup acknowledgement or a system-only push.


async def sample_memory(connection, request, device_id):
    info = await connection.open_channel('com.apple.instruments.server.services.deviceinfo')
    pid = request['pid']

    async def verify():
        rows = await info.invoke('runningProcesses')
        if not isinstance(rows, list) or len(rows) > 4096:
            raise ValueError('process-changed')
        matches = [p for p in rows if isinstance(p, dict) and p.get('pid') == pid]
        if (len(matches) != 1 or type(matches[0]['pid']) is not int or
                matches[0].get('bundleIdentifier') != request['bundleId'] or
                process_lifetime(matches[0], device_id) != request['started']):
            raise ValueError('process-changed')

    supported = await info.invoke('sysmonProcessAttributes')
    if not isinstance(supported, list) or not all(attr in supported for attr in _ATTRS):
        raise ValueError('metric-unavailable')
    await verify()
    tap = await connection.open_channel('com.apple.instruments.server.services.sysmontap')
    # One bounded observation, no persistent helper or system metrics.
    config = {'ur': 1000, 'sampleInterval': 1_000_000_000, 'bm': 0, 'procAttrs': _ATTRS, 'sysAttrs': []}
    async with asyncio.timeout(_SAMPLE_TIMEOUT):
        rss = await tap.sample_once(config, lambda payload: resident_bytes(payload, pid))
    await verify()
    return {'rssBytes': rss}


class ProcessChannel:
    def __init__(self, channel):
        self.channel = channel

    @classmethod
    async def open(cls, connection):
        return cls(await connection.open_channel('com.apple.instruments.server.services.processcontrol'))

    async def launch(self, bundle, *, kill_existing=False, environment=None, background=False):
        options = {'StartSuspendedKey': False, 'KillExisting': kill_existing}
        if background:
            options['ActivateSuspended'] = True
        pid = await self.channel.invoke(
            'launchSuspendedProcessWithDevicePath:bundleIdentifier:environment:arguments:options:',
            '', bundle, environment or {}, [], options)
        if type(pid) is not int or not 1 < pid <= 2**31 - 1:
            raise ValueError('launch-failed')

    async def terminate(self, bundle, expected_pid):
        pid = await self.channel.invoke('processIdentifierForBundleIdentifier:', bundle)
        if type(pid) is not int or not 1 < pid <= 2**31 - 1 or pid != expected_pid:
            raise ValueError('process-changed')
        await self.channel.invoke('sendSignal:toPid:', 9, pid)
