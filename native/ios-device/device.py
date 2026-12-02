"""Private stdio device helper for WDA provisioning and USB workspace services."""
import asyncio
import json
import logging
import re
import sys
from datetime import timezone

from usb_services import (
    DeviceServiceError, InstallationProxy, has_mounted_personalized_image, installed_profile_data, paired_device,
)

PREFIX = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.'

def validate_request(r):
    if not isinstance(r, dict) or r.get('op') not in ('inspect', 'start', 'recover', 'restart'):
        raise ValueError('protocol')
    if not isinstance(r.get('udid'), str) or not re.fullmatch(r'[a-fA-F0-9-]{8,64}', r['udid']):
        raise ValueError('protocol')
    bid = r.get('bundleId')
    if bid is not None and (not isinstance(bid, str) or not re.fullmatch(re.escape(PREFIX)+r'[A-Z0-9]{10}', bid)):
        raise ValueError('protocol')
    if r['op'] == 'restart':
        for field, pattern in [('runnerId', r'[a-zA-Z0-9-]{8,100}'), ('sessionId', r'[a-zA-Z0-9-]{1,100}')]:
            if not isinstance(r.get(field), str) or not re.fullmatch(pattern, r[field]):
                raise ValueError('protocol')
    if r['op'] in ('start','recover','restart') and not bid:
        raise ValueError('protocol')

def select_runner(apps, expected):
    return expected if expected and expected in apps else None

def profile_expiry(profiles, bid, udid):
    dates = []
    for p in profiles:
        aid = p.get('Entitlements', {}).get('application-identifier', '')
        if aid.partition('.')[2] != bid or udid not in p.get('ProvisionedDevices', []):
            continue
        dt = p.get('ExpirationDate')
        if dt is not None:
            dates.append(int(dt.replace(tzinfo=timezone.utc).timestamp()*1000))
    return max(dates) if dates else None

def emit(value):
    print(json.dumps(value, separators=(',', ':')), flush=True)

async def wda_status(udid):
    from usb_services import UsbPortRefused, device_port, usb_id
    waiting_for_first_byte = False
    async def read():
        nonlocal waiting_for_first_byte
        async with device_port(await usb_id(udid), 8100) as (reader, writer):
            waiting_for_first_byte = True
            writer.write(b'GET /status HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n')
            await writer.drain()
            data = b''
            while len(data) < 1024*1024:
                part = await reader.read(min(65536, 1024*1024 - len(data)))
                if not part: break
                waiting_for_first_byte = False
                data += part
                if b'\r\n\r\n' in data:
                    header, body = data.split(b'\r\n\r\n',1)
                    lengths = [int(x.split(b':',1)[1]) for x in header.split(b'\r\n') if x.lower().startswith(b'content-length:')]
                    if lengths and len(body) >= lengths[0]: break
            if not data: raise EOFError('empty response')
            header, body = data.split(b'\r\n\r\n',1)
            if header.split(b'\r\n', 1)[0].split(b' ')[:2] != [b'HTTP/1.1', b'200']:
                raise ValueError('status')
            if lengths and (len(lengths) != 1 or len(body) != lengths[0]):
                raise ValueError('status')
            if not body: raise EOFError('empty status')
            result = json.loads(body)
            value = result.get('value', {})
            return {'ready': value.get('ready') is True and value.get('scrcpyPlusProtocolVersion') == 1,
                    **{k:v for k,v in [('runnerId', value.get('scrcpyPlusRunnerId')), ('sessionId', result.get('sessionId'))] if isinstance(v,str)},
                    'busy': bool(result.get('sessionId')), 'runnerBundleId':value.get('scrcpyPlusBundleId'), 'reachable': True, 'availability': 'available'}
    try: return await asyncio.wait_for(read(), 5)
    except Exception as e:
        return {'ready':False, 'busy':False, 'reachable':False, 'availability':'absent' if isinstance(e, UsbPortRefused) else 'unknown',
                'unresponsive': waiting_for_first_byte and isinstance(e, (TimeoutError, EOFError, ConnectionResetError, BrokenPipeError))}

async def ensure_developer_image(lockdown):
    from pymobiledevice3.services.mobile_image_mounter import auto_mount
    from pymobiledevice3.exceptions import AlreadyMountedError
    try:
        await auto_mount(lockdown)
    except AlreadyMountedError:
        # Keep the existing image: replacing it interrupts its active services.
        pass

async def inspect(r):
    expected = r.get('bundleId')
    expires = None
    async with paired_device(r['udid']) as session:
        bid = None
        if expected:
            async with session.service('com.apple.mobile.installation_proxy') as service:
                apps = await InstallationProxy(service).lookup({
                    'ApplicationType': 'User', 'BundleIDs': [expected], 'ReturnAttributes': ['CFBundleIdentifier']})
                if not isinstance(apps, dict):
                    raise DeviceServiceError('device-error')
                bid = select_runner(apps, expected)
            if bid:
                profiles = [profile async for profile in installed_profile_data(session)]
                expires = profile_expiry(profiles, bid, r['udid'])
        async with session.service('com.apple.mobile.mobile_image_mounter') as service:
            reply = await service.request({'Command': 'QueryDeveloperModeStatus'})
            mode = reply.get('DeveloperModeStatus')
            if type(mode) is not bool:
                raise DeviceServiceError('device-error')
    status = await wda_status(r['udid'])
    if status['ready'] and status.get('runnerBundleId') != expected:
        status = {**status, 'ready': False, 'availability': 'unknown'}
    return {**status, 'installed': bool(bid), 'expiresAt': expires, 'developerMode': mode}


def restart_needed(status, bid, expected):
    if not status.get('ready') or status.get('runnerBundleId') != bid:
        raise ValueError('runner-mismatch')
    if not status.get('busy'):
        return False
    if (status.get('runnerId'), status.get('sessionId')) != expected:
        raise ValueError('session-changed')
    return True

async def operate(r):
    result = await inspect(r)
    if r['op'] == 'inspect':
        return result
    recovering = r['op'] == 'recover'
    if result['availability'] == 'unknown' and not (recovering and result.get('unresponsive')):
        raise ValueError('status-unknown')
    expected = (r['runnerId'], r['sessionId']) if r['op'] == 'restart' else None
    if expected:
        if not restart_needed(result, r['bundleId'], expected):
            return result
    elif result['busy']:
        raise ValueError('busy')
    elif result['ready']:
        return result
    if not result['installed']:
        raise ValueError('not-installed')
    if not result['developerMode']:
        raise ValueError('developer-mode')

    emit({'event':'phase','phase':'mounting'})
    mount_over_rsd = False
    try:
        async with asyncio.timeout(5):
            mounted = await has_mounted_personalized_image(r['udid'])
    except (TimeoutError, EOFError, ConnectionResetError, BrokenPipeError):
        # An inconclusive read can still be resolved by the existing mount backend.
        mounted = False
    if not mounted:
        from pymobiledevice3.exceptions import RSDRequiredError
        from pymobiledevice3.lockdown import create_using_usbmux
        async with await create_using_usbmux(serial=r['udid'], connection_type='USB', autopair=False) as lockdown:
            try:
                await ensure_developer_image(lockdown)
            except RSDRequiredError:
                # Newer devices install the DDI through the same tunnel used to launch the Runner.
                mount_over_rsd = True
    return {**result, **await start_runner(r['udid'], r['bundleId'], recovering, mount_over_rsd=mount_over_rsd, expected=expected)}

async def start_runner(udid, bid, recovering=False, *, mount_over_rsd=False, expected=None):
    from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
    async with UserspaceRsdTunnel(serial=udid,autopair=False,remotepairing_fallback=False) as rsd:
        if mount_over_rsd:
            await ensure_developer_image(rsd)
        emit({'event':'phase','phase':'starting'})
        status = await wda_status(udid)
        for attempt in range(3 if recovering else 1):
            if expected:
                if not restart_needed(status, bid, expected): return status
                break
            if (status.get('reachable') or status['ready']) and status.get('runnerBundleId') != bid: raise ValueError('runner-mismatch')
            if status['busy']: raise ValueError('busy')
            if status['ready']: return status
            if status['availability'] != 'absent' and not (recovering and status.get('unresponsive')):
                raise ValueError('status-unknown')
            if recovering and attempt < 2:
                await asyncio.sleep(1)
                status = await wda_status(udid)
        environment = {'USE_IP':'127.0.0.1','USE_PORT':'8100'}
        if rsd.product_version.split('.')[0] == '26':
            from pymobiledevice3.exceptions import CoreDeviceError
            from pymobiledevice3.remote.core_device.app_service import AppServiceService
            async with AppServiceService(rsd) as service:
                try:
                    if expected:
                        latest = await wda_status(udid)
                        if not restart_needed(latest, bid, expected): return latest
                    await service.launch_application(bid, kill_existing=recovering or bool(expected), environment=environment)
                except CoreDeviceError as error:
                    reason = core_launch_error(error)
                    if reason: raise ValueError(reason) from error
                    raise
        else:
            from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
            from pymobiledevice3.services.dvt.instruments.process_control import ProcessControl
            async with DvtProvider(rsd) as dvt, ProcessControl(dvt) as process:
                if expected:
                    latest = await wda_status(udid)
                    if not restart_needed(latest, bid, expected): return latest
                await process.launch(bid, kill_existing=recovering or bool(expected), environment=environment, extra_options={'ActivateSuspended':True})
        deadline = asyncio.get_running_loop().time() + 90
        while asyncio.get_running_loop().time() < deadline:
            status = await wda_status(udid)
            if (status.get('reachable') or status['ready']) and status.get('runnerBundleId') != bid: raise ValueError('runner-mismatch')
            if expected and status.get('runnerId') == expected[0]:
                await asyncio.sleep(.5)
                continue
            if status.get('busy'): raise ValueError('busy')
            if status['ready'] and (not expected or status.get('runnerId')):
                return {**status, 'restarted': True} if expected else status
            await asyncio.sleep(.5)
        raise ValueError('start-timeout')

def core_launch_error(error):
    if error.code != 10002: return None
    info = error.user_info
    for _ in range(8):
        if not isinstance(info, dict): break
        reason = info.get('BSErrorCodeDescription')
        detail = str(info.get('NSLocalizedFailureReason', '')).lower()
        if reason == 'Security' or 'not been explicitly trusted' in detail: return 'developer-trust'
        if reason == 'Locked' or 'device is locked' in detail: return 'device-locked'
        inner = info.get('NSUnderlyingError')
        if not isinstance(inner, dict): break
        info = inner.get('userInfo', inner)
    return 'launch-failed'

def error_code(e):
    if isinstance(e, DeviceServiceError):
        return {'disconnected': 'device-unavailable', 'app-unavailable': 'device-error'}.get(str(e), str(e))
    if isinstance(e, (EOFError, ConnectionError)):
        return 'device-unavailable'
    if isinstance(e, ValueError) and str(e) in ('protocol','session-changed','runner-mismatch','status-unknown','busy','not-installed','developer-mode','start-timeout','developer-trust','device-locked','launch-failed'): return str(e)
    cause = getattr(e, 'error', None)
    for _ in range(8):
        info = getattr(cause, 'user_info', None)
        if not isinstance(info, dict): break
        if getattr(cause, 'domain', None) == 'FBSOpenApplicationErrorDomain' and info.get('BSErrorCodeDescription') == 'Security':
            return 'developer-trust'
        cause = info.get('NSUnderlyingError')
    text = str(e).lower()
    if 'security' in text or 'not been explicitly trusted' in text: return 'developer-trust'
    if 'locked' in text: return 'device-locked'
    if 'notpaired' in type(e).__name__.lower() or 'pair' in text: return 'trust-computer'
    if isinstance(e, TimeoutError): return 'timeout'
    return 'device-error'

def main():
    logging.disable(logging.CRITICAL)
    try:
        raw = sys.stdin.buffer.readline(65537)
        if len(raw)>65536: raise ValueError('protocol')
        r=json.loads(raw); validate_request(r)
        result=asyncio.run(asyncio.wait_for(operate(r),240))
        emit({'result':result})
    except Exception as e:
        emit({'error':error_code(e), 'category':type(e).__name__, **({'module':e.name} if isinstance(e, ModuleNotFoundError) else {})})
        sys.exit(1)

if __name__ == '__main__':
    if sys.argv[1:] in (['--workspace'], ['--workspace', '--cancel-on-eof']):
        from workspace import main as workspace_main
        workspace_main(cancel_on_eof='--cancel-on-eof' in sys.argv[2:])
    else:
        main()
