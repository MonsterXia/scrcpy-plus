"""Process operations on the current device's Instruments connection."""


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
