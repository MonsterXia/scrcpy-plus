"""USB iOS workspace operations. Each helper process serves one NDJSON request."""
import asyncio
import errno
import hashlib
import json
import logging
import os
import plistlib
import posixpath
import re
import signal
import sys
import threading
import uuid
from contextlib import asynccontextmanager, contextmanager, redirect_stdout
from pathlib import Path

from usb_services import MAX_SERVICE, AfcFiles, DeviceServiceError, InstallationProxy, media_files, paired_service, pid_list

LIMIT = 4096
BUNDLE = re.compile(r'[A-Za-z0-9][A-Za-z0-9.-]{0,254}')
FIELDS = {
    'apps': (), 'processes': (), 'logs': (), 'webPages': (),
    'cleanupStaging': (), 'install': ('path',), 'uninstall': ('bundleId',), 'launch': ('bundleId',),
    'terminate': ('pid', 'bundleId'), 'webDom': ('targetId',), 'files': ('path',),
}
APP_FIELDS = ['ApplicationType', 'CFBundleIdentifier', 'CFBundleDisplayName', 'CFBundleName',
              'CFBundleShortVersionString', 'CFBundleVersion', 'UIFileSharingEnabled']
ERRORS = {'protocol', 'app-unavailable', 'process-changed', 'file-access', 'result-limit',
          'install-failed', 'uninstall-failed', 'launch-failed', 'developer-services', 'developer-usb-version', 'busy',
          'web-unavailable', 'web-busy', 'web-stale', 'web-timeout'}


def valid_text(value, limit):
    return isinstance(value, str) and 0 < len(value) <= limit and not re.search(r'[\x00-\x1f\x7f]', value)


def valid_name(value):
    return valid_text(value, 255) and value not in ('.', '..') and '/' not in value and '\\' not in value


def validate_request(request):
    if not isinstance(request, dict):
        raise ValueError('protocol')
    op = request.get('op')
    if not isinstance(op, str) or op not in FIELDS:
        raise ValueError('protocol')
    fields = set(FIELDS[op])
    if op == 'files' and 'bundleId' in request:
        fields.add('bundleId')
    if set(request) != {'op', 'udid'} | fields:
        raise ValueError('protocol')
    if not isinstance(request['udid'], str) or not re.fullmatch(r'[a-fA-F0-9-]{8,64}', request['udid']):
        raise ValueError('protocol')
    if 'bundleId' in fields and not (isinstance(request['bundleId'], str) and BUNDLE.fullmatch(request['bundleId'])):
        raise ValueError('protocol')
    if op == 'terminate' and not (type(request['pid']) is int and 1 < request['pid'] <= 2**31 - 1):
        raise ValueError('protocol')
    if op == 'webDom' and not valid_text(request['targetId'], 256):
        raise ValueError('protocol')
    if op in ('files', 'install') and not valid_text(request['path'], 4096):
        raise ValueError('protocol')
    if op == 'files':
        path = request['path']
        if path != '/' and (not path.startswith('/') or not all(valid_name(part) for part in path[1:].split('/'))):
            raise ValueError('protocol')
    if op == 'install':
        path = Path(request['path'])
        if not path.is_absolute() or path.suffix.lower() != '.ipa' or not path.is_file():
            raise ValueError('install-failed')


def bounded(values):
    if len(values) > LIMIT:
        raise ValueError('result-limit')
    return values


async def installed_apps(proxy, bundle=None):
    query = {'ApplicationType': 'Any', 'ReturnAttributes': APP_FIELDS}
    if bundle is not None:
        query['BundleIDs'] = [bundle]
    apps = await proxy.lookup(query)
    if not isinstance(apps, dict):
        raise ValueError('app-unavailable')
    return bounded(apps)


def shares_documents(info):
    # Some built-in apps advertise UIFileSharingEnabled even though
    # House Arrest cannot resolve them for VendDocuments.
    return info.get('ApplicationType') == 'User' and info.get('UIFileSharingEnabled') is True


def app_row(bundle, info):
    def field(*keys):
        return next((info[k][:512] for k in keys if isinstance(info.get(k), str) and info[k]), '')
    return {'bundleId': bundle, 'name': field('CFBundleDisplayName', 'CFBundleName') or bundle,
            'version': field('CFBundleShortVersionString', 'CFBundleVersion'),
            'user': info.get('ApplicationType') == 'User',
            'fileSharing': shares_documents(info)}


STAGING_NAME = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(ipa|pending-install)')


def staging_directory(udid):
    root = Path(os.environ.get('SCRCPY_PLUS_IOS_STAGING_ROOT', ''))
    if not root.is_absolute():
        raise ValueError('protocol')
    return root / hashlib.sha256(udid.lower().encode('ascii')).hexdigest()


@contextmanager
def lock_staging(directory):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Keep this inode even when no uploads remain. Unlinking a locked file
    # would let a second helper acquire a different lock on the same device.
    with (directory / '.lock').open('a+b') as lock:
        lock.seek(0)
        try:
            if sys.platform == 'win32':
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            if error.errno in (errno.EACCES, errno.EAGAIN):
                raise ValueError('busy') from error
            raise
        try:
            yield
        finally:
            if sys.platform == 'win32':
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            # Closing the file releases flock on Unix; process exit releases both locks.


def record_upload(directory):
    marker = directory / f'{uuid.uuid4()}.ipa'
    with marker.open('xb') as stream:
        os.fsync(stream.fileno())
    sync_directory(directory)
    return marker


def sync_directory(directory):
    if sys.platform != 'win32':
        fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


# Previous versions journaled uploads in this directory; keep cleanup compatible.
STAGING_ROOT = '/PublicStaging/pymobiledevice3'


async def remove_upload(afc, marker):
    try:
        await afc.remove(f'{STAGING_ROOT}/{marker.name}')
    except FileNotFoundError:
        pass
    marker.unlink()


async def reconcile_upload(afc, marker):
    if marker.suffix == '.ipa':
        await remove_upload(afc, marker)
        return
    # Installation Proxy cannot query the original transaction after reconnect.
    # Only absence proves this pending stage needs no cleanup on the phone.
    try:
        await afc.stat(f'{STAGING_ROOT}/{marker.stem}.ipa')
    except FileNotFoundError:
        marker.unlink()


async def cleanup_staging(udid, directory):
    with lock_staging(directory):
        markers = [entry for entry in directory.iterdir()
                   if STAGING_NAME.fullmatch(entry.name) and not entry.is_symlink() and entry.is_file()]
        if markers:
            async with media_files(udid) as afc:
                last_error = None
                for marker in markers:
                    try:
                        await reconcile_upload(afc, marker)
                    except DeviceServiceError as error:
                        # A single busy or inaccessible path must not strand later uploads.
                        last_error = error
                if last_error is not None:
                    raise last_error


async def install_ipa(udid, proxy, path, directory, on_install_dispatch=None):
    try:
        source = path.open('rb')
    except OSError as error:
        raise ValueError('install-failed') from error
    with source, lock_staging(directory):
        async with media_files(udid) as afc:
            await afc.makedirs(STAGING_ROOT)
            marker = record_upload(directory)
            remote = f'{STAGING_ROOT}/{marker.name}'
            try:
                handle = await afc.open_upload(remote)
                try:
                    while chunk := source.read(1024 * 1024):
                        await afc.write_upload(handle, chunk)
                finally:
                    if afc.synchronized:
                        async with asyncio.timeout(2):
                            await afc.close_upload(handle)
                marker = marker.rename(marker.with_suffix('.pending-install'))
                sync_directory(directory)
                if on_install_dispatch:
                    on_install_dispatch()
                try:
                    await proxy.install(remote)
                except DeviceServiceError as error:
                    if str(error) != 'install-failed':
                        raise DeviceServiceError('install-outcome-unknown') from error
                    marker = marker.rename(marker.with_suffix('.ipa'))
                    raise
                except (Exception, asyncio.CancelledError) as error:
                    raise DeviceServiceError('install-outcome-unknown') from error
                else:
                    marker = marker.rename(marker.with_suffix('.ipa'))
            finally:
                # Keep the durable marker on disconnect, cancellation or a lost reply.
                # Cleanup failures must not turn a confirmed installation into a retry.
                try:
                    if afc.synchronized and marker.suffix == '.ipa':
                        async with asyncio.timeout(2):
                            await remove_upload(afc, marker)
                except Exception:
                    pass


class UnsupportedUsbDeveloperVersion(ValueError):
    pass


@asynccontextmanager
async def developer_provider(lockdown):
    # Instruments is available directly on older iOS. On newer devices bind
    # the tunnel to the already selected USB connection, including on Wi-Fi-paired hosts.
    parts = lockdown.product_version.split('.')
    major = int(parts[0])
    if major == 17 and (len(parts) == 1 or int(parts[1]) < 4):
        raise UnsupportedUsbDeveloperVersion('developer-usb-version')
    if major < 17:
        yield lockdown
        return
    from pymobiledevice3.remote.tunnel_service import CoreDeviceTunnelProxy
    from pymobiledevice3.remote.userspace_tunnel import TunnelProvider, UserspaceRsdTunnel

    async def provider():
        return TunnelProvider(await CoreDeviceTunnelProxy.create(lockdown))

    async with UserspaceRsdTunnel(provider_factory=provider) as rsd:
        yield rsd


async def process_rows(lockdown, udid):
    from pymobiledevice3.exceptions import PyMobileDevice3Exception
    from pymobiledevice3.services.dvt.instruments.device_info import DeviceInfo
    from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
    from pymobiledevice3.services.installation_proxy import InstallationProxyService
    try:
        async with asyncio.timeout(10):
            async with developer_provider(lockdown) as provider, DvtProvider(provider) as dvt, DeviceInfo(dvt) as info:
                processes = bounded(await info.proclist())
            async with InstallationProxyService(lockdown) as proxy:
                apps = await installed_apps(proxy)
        users = {bid for bid, app in apps.items() if app.get('ApplicationType') == 'User'}
    except (PyMobileDevice3Exception, TimeoutError, OSError, UnsupportedUsbDeveloperVersion):
        # Without a developer service, os_trace still exposes PID/name. It
        # does not establish a process-to-bundle identity for termination.
        payload = bounded(await pid_list(udid))
        processes = [{'pid': int(pid), 'name': value.get('ProcessName')}
                     for pid, value in payload.items() if str(pid).isdecimal()]
        users = set()
    for item in processes:
        pid, name, bundle = item.get('pid'), item.get('name'), item.get('bundleIdentifier')
        if not isinstance(pid, int) or not isinstance(name, str):
            continue
        row = {'pid': pid, 'name': name[:512]}
        if pid > 1 and bundle in users:
            row['bundleId'] = bundle
        yield row


async def control_app(lockdown, request):
    from pymobiledevice3.remote.core_device.app_service import AppServiceService
    from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
    from pymobiledevice3.services.dvt.instruments.process_control import ProcessControl
    bundle = request['bundleId']
    async with developer_provider(lockdown) as provider:
        if request['op'] == 'launch' and lockdown.product_version.split('.')[0] == '26':
            async with AppServiceService(provider) as service:
                await service.launch_application(bundle, kill_existing=False)
            return
        async with DvtProvider(provider) as dvt, ProcessControl(dvt) as service:
            if request['op'] == 'launch':
                await service.launch(bundle, kill_existing=False)
            else:
                pid = await service.process_identifier_for_bundle_identifier(bundle)
                if pid != request['pid']:
                    raise ValueError('process-changed')
                await service.kill(pid)


async def log_rows(udid, on_ready=None):
    from pymobiledevice3.services.os_trace import (
        OS_TRACE_RELAY_MESSAGE_FILTER_ALL, OsActivityStreamFlag as Flags, parse_syslog_entry,
    )
    async with paired_service(udid, 'com.apple.os_trace_relay') as service:
        read = service.reader.readexactly
        await service.send({'Request': 'StartActivity', 'MessageFilter': OS_TRACE_RELAY_MESSAGE_FILTER_ALL,
                            'Pid': -1, 'StreamFlags': int(Flags.PAYLOAD | Flags.DEBUG | Flags.INFO)})
        width = int.from_bytes(await read(4), 'little')
        if not 1 <= width <= 8:
            raise ValueError('Invalid log acknowledgement length prefix')
        length = int.from_bytes(await read(width), 'little')
        if not 0 < length <= 1024 * 1024:
            raise ValueError('Invalid log acknowledgement size')
        response = plistlib.loads(await read(length))
        if response.get('Status') != 'RequestSuccessful':
            raise ValueError('Device refused the log subscription')
        if on_ready:
            on_ready()
        while True:
            if await read(1) != b'\x02':
                raise ValueError('Invalid log record marker')
            size = int.from_bytes(await read(4), 'little')
            if not 0 < size <= MAX_SERVICE:
                raise ValueError('Invalid log record size')
            line = parse_syslog_entry(await read(size))
            # os_trace already decodes the device timestamp to host-local datetime.
            # Converting it again can fail near the Unix epoch on Windows.
            yield {'timestamp': line.timestamp.isoformat(timespec='milliseconds'),
                   'process': posixpath.basename(line.filename)[:512], 'pid': line.pid,
                   'level': line.level.name or str(int(line.level)), 'message': line.message[:4096]}


async def directory_rows(afc, root, path):
    directory = root
    # AFC GET_FILE_INFO reports a symlink itself. Check every component before READ_DIR.
    for part in path.split('/'):
        if not part:
            continue
        directory = posixpath.join(directory, part)
        if (await afc.stat(directory)).get('st_ifmt') != 'S_IFDIR':
            raise ValueError('file-access')
    for name in bounded(await afc.listdir(directory)):
        if not valid_name(name):
            continue
        try:
            info = await afc.stat(posixpath.join(directory, name))
        except FileNotFoundError:
            continue  # A file can disappear between READ_DIR and GET_FILE_INFO.
        kind = info.get('st_ifmt')
        if kind == 'S_IFREG':
            yield {'name': name, 'isDirectory': False, 'size': info['st_size']}
        elif kind == 'S_IFDIR':
            yield {'name': name, 'isDirectory': True}


async def list_files(request, emit_row):
    udid = request['udid']
    bundle = request.get('bundleId')
    if bundle:
        async with paired_service(udid, 'com.apple.mobile.installation_proxy') as connection:
            apps = await installed_apps(InstallationProxy(connection), bundle)
            if not shares_documents(apps.get(bundle, {})):
                raise ValueError('file-access')
    service_name = 'com.apple.mobile.house_arrest' if bundle else 'com.apple.afc'
    async with paired_service(udid, service_name) as stream:
        if bundle:
            result = await stream.request({'Command': 'VendDocuments', 'Identifier': bundle})
            if result.get('Status') != 'Complete' or 'Error' in result:
                raise ValueError('file-access')
        try:
            async for row in directory_rows(AfcFiles(stream), '/Documents' if bundle else '/', request['path']):
                emit_row(row)
        except FileNotFoundError as error:
            raise ValueError('file-access') from error


async def operate(request, emit_row, on_log_ready=None, on_install_dispatch=None):
    op = request['op']
    if op == 'cleanupStaging':
        return await cleanup_staging(request['udid'], staging_directory(request['udid']))
    if op == 'logs':
        async for row in log_rows(request['udid'], on_log_ready):
            emit_row(row)
        return
    if op == 'files':
        return await list_files(request, emit_row)
    if op in ('apps', 'uninstall', 'install'):
        async with paired_service(request['udid'], 'com.apple.mobile.installation_proxy') as service:
            proxy = InstallationProxy(service)
            if op == 'install':
                return await install_ipa(request['udid'], proxy, Path(request['path']),
                                         staging_directory(request['udid']), on_install_dispatch)
            bundle = request.get('bundleId')
            apps = await installed_apps(proxy, bundle)
            if op == 'apps':
                for bid, app in apps.items():
                    if BUNDLE.fullmatch(bid):
                        emit_row(app_row(bid, app))
            elif apps.get(bundle, {}).get('ApplicationType') == 'User':
                await proxy.uninstall(bundle)
            else:
                raise ValueError('app-unavailable')
        return
    from pymobiledevice3.lockdown import create_using_usbmux
    from pymobiledevice3.services.installation_proxy import InstallationProxyService
    async with await create_using_usbmux(serial=request['udid'], connection_type='USB', autopair=False) as lockdown:
        if op in ('webPages', 'webDom'):
            from web_inspection import inspect_web
            await inspect_web(lockdown, request, emit_row)
        elif op == 'processes':
            async for row in process_rows(lockdown, request['udid']):
                emit_row(row)
        else:
            bundle = request.get('bundleId')
            async with InstallationProxyService(lockdown) as proxy:
                apps = await installed_apps(proxy, bundle)
                app = apps.get(bundle)
                if not app or (op == 'terminate' and app.get('ApplicationType') != 'User'):
                    raise ValueError('app-unavailable')
            await control_app(lockdown, request)


def error_code(error, op):
    if isinstance(error, ValueError) and str(error) in ERRORS:
        return str(error)
    if isinstance(error, DeviceServiceError):
        return str(error)
    if op in ('apps', 'uninstall', 'files', 'install', 'cleanupStaging', 'logs'):
        if isinstance(error, TimeoutError):
            return 'timeout'
        if isinstance(error, (ConnectionError, EOFError, FileNotFoundError)):
            return 'disconnected'
        if op in ('install', 'uninstall') and isinstance(error, OSError):
            return op + '-failed'
        return 'device-error'
    from pymobiledevice3 import exceptions as e
    if isinstance(error, (e.PasswordRequiredError, e.DeviceHasPasscodeSetError)):
        return 'device-locked'
    if isinstance(error, (e.NotTrustedError, e.NotPairedError, e.PairingError)):
        return 'trust-computer'
    if isinstance(error, (e.DeviceNotFoundError, e.ConnectionFailedError, e.NoDeviceConnectedError,
                          e.ConnectionTerminatedError, ConnectionError, e.NotConnectedError)):
        return 'disconnected'
    if isinstance(error, TimeoutError):
        return 'timeout'
    if op in ('launch', 'terminate') and isinstance(error, (e.InvalidServiceError, e.DeveloperModeError,
                                                              e.DeveloperModeIsNotEnabledError, e.NotMountedError)):
        return 'developer-services'
    if op == 'launch':
        return 'launch-failed'
    return 'device-error'


def cancel_on_parent_close(loop, task, fd):
    # A blocking OS read also works on Windows anonymous pipes. The request is
    # the only line the parent writes. EOF means it cancelled or exited.
    try:
        os.read(fd, 1)
    except OSError:
        pass
    try:
        loop.call_soon_threadsafe(task.cancel)
    except RuntimeError:
        pass  # The operation already finished and the loop closed.


async def run(request, emit_row, cancel_fd=None, on_log_ready=None, on_install_dispatch=None):
    loop = asyncio.get_running_loop()
    if cancel_fd is not None:
        threading.Thread(target=cancel_on_parent_close, args=(loop, asyncio.current_task(), cancel_fd),
                         daemon=True).start()
    if sys.platform != 'win32':
        loop.add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)
    timeout = {'logs': None, 'install': 600, 'files': 120, 'webPages': 40, 'webDom': 40}.get(request['op'], 45)
    async with asyncio.timeout(timeout):
        await operate(request, emit_row, on_log_ready, on_install_dispatch)


def main(cancel_on_eof=False):
    logging.disable(logging.CRITICAL)
    out = sys.stdout

    def emit(event):
        print(json.dumps(event, separators=(',', ':')), file=out, flush=True)

    op = None
    try:
        raw = sys.stdin.buffer.readline(65537)
        if len(raw) > 65536:
            raise ValueError('protocol')
        try:
            request = json.loads(raw)
        except (ValueError, UnicodeError, RecursionError) as error:
            raise ValueError('protocol') from error
        validate_request(request)
        op = request['op']
        with redirect_stdout(sys.stderr):
            # Only a client that requested the extension receives a control
            # record. The request and normal GUI row protocol stay compatible.
            on_log_ready = (lambda: emit({'ready': True})) if os.environ.get('SCRCPY_PLUS_IOS_LOG_READY') == '1' else None
            if os.environ.get('SCRCPY_PLUS_IOS_INSTALL_DISPATCH') == '1':
                on_install_dispatch = lambda: emit({'installDispatched': True})
            else:
                on_install_dispatch = None
            asyncio.run(run(request, lambda row: emit({'row': row}), sys.stdin.fileno() if cancel_on_eof else None,
                            on_log_ready, on_install_dispatch))
        emit({'done': True})
    except asyncio.CancelledError:
        sys.exit(1)
    except Exception as error:
        emit({'error': error_code(error, op)})
        sys.exit(1)
