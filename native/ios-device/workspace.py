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

from instruments import ProcessChannel, launch_rejection, process_lifetime, running_processes, sample_memory
from trace_record import decode_log_record, start_activity_request
from usb_services import (
    MAX_SERVICE, AfcFiles, DeveloperServiceUnavailable, DeviceServiceError, InstallationProxy, PlistService,
    media_files, paired_service, pid_list, usb_id,
)

LIMIT = 4096
BUNDLE = re.compile(r'[A-Za-z0-9][A-Za-z0-9.-]{0,254}')
FIELDS = {
    'apps': (), 'processes': (), 'logs': (), 'webPages': (),
    'performance': ('pid', 'bundleId', 'started'),
    'cleanupStaging': (), 'install': ('path',), 'uninstall': ('bundleId',), 'launch': ('bundleId',),
    'terminate': ('pid', 'bundleId'), 'webDom': ('targetId',), 'files': ('path',),
}
APP_FIELDS = ['ApplicationType', 'CFBundleIdentifier', 'CFBundleDisplayName', 'CFBundleName',
              'CFBundleShortVersionString', 'CFBundleVersion', 'UIFileSharingEnabled']
ERRORS = {'protocol', 'app-unavailable', 'process-changed', 'file-access', 'result-limit', 'metric-unavailable',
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
    if op == 'processes' and request.get('sampling') is True:
        fields.add('sampling')
    if op in ('apps', 'install') and 'expectedDeviceId' in request:
        expected = request['expectedDeviceId']
        if type(expected) is not int or not 0 < expected <= 0xffffffff:
            raise ValueError('protocol')
        fields.add('expectedDeviceId')
        if op == 'apps':
            fields.add('bundleId')
    if op == 'files' and 'bundleId' in request:
        fields.add('bundleId')
    if set(request) != {'op', 'udid'} | fields:
        raise ValueError('protocol')
    if not isinstance(request['udid'], str) or not re.fullmatch(r'[a-fA-F0-9-]{8,64}', request['udid']):
        raise ValueError('protocol')
    if 'bundleId' in fields and not (isinstance(request['bundleId'], str) and BUNDLE.fullmatch(request['bundleId'])):
        raise ValueError('protocol')
    if 'pid' in fields and not (type(request['pid']) is int and 1 < request['pid'] <= 2**31 - 1):
        raise ValueError('protocol')
    if op == 'performance' and (not isinstance(request['started'], str) or
            not re.fullmatch(r'[1-9][0-9]{0,9}:[1-9][0-9]{0,17}', request['started']) or
            int(request['started'].split(':')[0]) > 0xffffffff):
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


def app_row(bundle, info, *, pinned=False):
    def field(*keys):
        return next((info[k][:512] for k in keys if isinstance(info.get(k), str) and info[k]), '')
    row = {'bundleId': bundle, 'name': field('CFBundleDisplayName', 'CFBundleName') or bundle,
           'version': field('CFBundleShortVersionString', 'CFBundleVersion'),
           'user': info.get('ApplicationType') == 'User',
           'fileSharing': shares_documents(info)}
    if pinned:
        # Display fallbacks and truncated prefixes cannot verify a deployment.
        for key, source in (('version', 'CFBundleShortVersionString'), ('versionCode', 'CFBundleVersion')):
            value = info.get(source)
            row[key] = value if valid_text(value, 512) else ''
    return row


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
        await afc.remove(f'{STAGING_ROOT}/{marker.stem}.ipa')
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


async def install_ipa(udid, proxy, path, directory, on_install_dispatch=None, expected_device_id=None):
    try:
        source = path.open('rb')
    except OSError as error:
        raise ValueError('install-failed') from error
    with source, lock_staging(directory):
        async with media_files(udid, expected_device_id) as afc:
            await afc.makedirs(STAGING_ROOT)
            marker = record_upload(directory)
            remote = f'{STAGING_ROOT}/{marker.name}'
            confirmed = False
            try:
                handle = await afc.open_upload(remote)
                try:
                    while chunk := source.read(1024 * 1024):
                        await afc.write_upload(handle, chunk)
                finally:
                    if afc.synchronized:
                        async with asyncio.timeout(2):
                            await afc.close_upload(handle)
                if expected_device_id is not None:
                    # The upload may have outlived the previewed USB attachment.
                    await usb_id(udid, expected_device_id)
                marker = marker.rename(marker.with_suffix('.pending-install'))
                sync_directory(directory)
                if on_install_dispatch:
                    on_install_dispatch()
                try:
                    await proxy.install(remote)
                except DeviceServiceError as error:
                    if str(error) not in ('install-failed', 'signature-invalid'):
                        raise DeviceServiceError('install-outcome-unknown') from error
                    confirmed = True
                    raise
                except (Exception, asyncio.CancelledError) as error:
                    raise DeviceServiceError('install-outcome-unknown') from error
                else:
                    confirmed = True
            finally:
                # Keep the durable marker on disconnect, cancellation or a lost reply.
                # Cleanup failures must not turn a confirmed installation into a retry.
                if confirmed:
                    try:
                        marker = marker.rename(marker.with_suffix('.ipa'))
                    except OSError:
                        # The device replied. Still try to remove this upload using
                        # the original marker without replacing the device outcome.
                        pass
                try:
                    if afc.synchronized and (confirmed or marker.suffix == '.ipa'):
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
    from usb_rsd import usb_rsd
    async with usb_rsd(lockdown) as rsd:
        yield rsd


async def process_apps(lockdown, bundle=None):
    try:
        async with await lockdown.start_lockdown_service('com.apple.mobile.installation_proxy') as stream:
            proxy = InstallationProxy(PlistService((stream.reader, stream.writer)))
            return await installed_apps(proxy, bundle)
    except asyncio.IncompleteReadError as error:
        raise ConnectionError('device-disconnected') from error


async def process_rows(lockdown, udid, sampling=False):
    from dtx_connection import DvtProvider
    reason = None
    try:
        async with asyncio.timeout(10):
            async with developer_provider(lockdown) as provider, DvtProvider(provider) as dvt:
                processes = bounded(await running_processes(dvt.dtx))
            apps = await process_apps(lockdown)
        users = {bid for bid, app in apps.items() if isinstance(app, dict) and app.get('ApplicationType') == 'User'}
    except (OSError, UnsupportedUsbDeveloperVersion) as error:
        reason = 'developer-usb-version' if isinstance(error, UnsupportedUsbDeveloperVersion) else 'developer-services'
        # Without a developer service, os_trace still exposes PID/name. It
        # does not establish a process-to-bundle identity for termination.
        try:
            payload = bounded(await pid_list(udid))
        except Exception as fallback:
            # Malformed frames and service refusals can both become generic relay errors.
            if not sampling or error_code(fallback, 'processes') != 'device-error':
                raise
            if isinstance(error, (ConnectionError, TimeoutError)):
                raise error
            raise ValueError(reason) from fallback
        processes = [{'pid': int(pid), 'name': value.get('ProcessName')}
                     for pid, value in payload.items() if isinstance(value, dict) and re.fullmatch('[0-9]{1,10}', str(pid))]
        users = set()
    reported = False
    for item in processes:
        if not isinstance(item, dict):
            continue
        pid, name, bundle = item.get('pid'), item.get('name'), item.get('bundleIdentifier')
        if type(pid) is not int or not 0 <= pid <= 2**31 - 1 or not isinstance(name, str):
            continue
        row = {'pid': pid, 'name': name[:512]}
        if sampling and reason:
            row['reason'] = reason
            reported = True
        if pid > 1 and isinstance(bundle, str) and BUNDLE.fullmatch(bundle) and bundle in users:
            row['bundleId'] = bundle
            if (sampling and apps[bundle].get('CFBundleIdentifier') == bundle and
                    (started := process_lifetime(item, lockdown.device_id))):
                row['started'] = started
        yield row
    if sampling and reason and not reported:
        raise ValueError(reason)


async def control_app(lockdown, request):
    bundle = request['bundleId']
    async with developer_provider(lockdown) as provider:
        if request['op'] == 'launch' and lockdown.product_version.split('.')[0] == '26':
            from core_launch import app_launcher
            async with app_launcher(provider) as launch:
                await launch(bundle, kill_existing=False)
            return
        from dtx_connection import DvtProvider
        async with DvtProvider(provider) as dvt:
            service = await ProcessChannel.open(dvt.dtx)
            if request['op'] == 'launch':
                await service.launch(bundle)
            else:
                await service.terminate(bundle, request['pid'])


async def log_rows(udid, on_ready=None):
    async with paired_service(udid, 'com.apple.os_trace_relay') as service:
        read = service.reader.readexactly
        await service.send(start_activity_request())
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
            yield decode_log_record(await read(size))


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
    if op in ('webPages', 'webDom'):
        from web_inspection import inspect_web
        return await inspect_web(request['udid'], request, emit_row)
    if op == 'files':
        return await list_files(request, emit_row)
    if op in ('apps', 'uninstall', 'install'):
        expected = request.get('expectedDeviceId')
        pin = {'expected_device_id': expected} if expected is not None else {}
        async with paired_service(request['udid'], 'com.apple.mobile.installation_proxy', **pin) as service:
            proxy = InstallationProxy(service, report_signature_error=expected is not None)
            if op == 'install':
                return await install_ipa(request['udid'], proxy, Path(request['path']),
                                         staging_directory(request['udid']), on_install_dispatch, expected)
            bundle = request.get('bundleId')
            apps = await installed_apps(proxy, bundle)
            if op == 'apps':
                for bid, app in apps.items():
                    if expected is not None and (bid != bundle or app.get('CFBundleIdentifier') != bid):
                        continue
                    if BUNDLE.fullmatch(bid):
                        emit_row(app_row(bid, app, pinned=expected is not None))
            elif apps.get(bundle, {}).get('ApplicationType') == 'User':
                await proxy.uninstall(bundle)
            else:
                raise ValueError('app-unavailable')
        return
    from developer_lockdown import developer_device
    pin = {'expected_device_id': int(request['started'].split(':')[0])} if op == 'performance' else {}
    async with developer_device(request['udid'], **pin) as lockdown:
        if op == 'processes':
            async for row in process_rows(lockdown, request['udid'], request.get('sampling', False)):
                emit_row(row)
        elif op == 'performance':
            from dtx_connection import DvtProvider
            bundle = request['bundleId']
            app = (await process_apps(lockdown, bundle)).get(bundle)
            if (not isinstance(app, dict) or app.get('ApplicationType') != 'User'
                    or app.get('CFBundleIdentifier') != bundle):
                raise ValueError('app-unavailable')
            async with developer_provider(lockdown) as provider, DvtProvider(provider) as dvt:
                sample = await sample_memory(dvt.dtx, request, lockdown.device_id)
            emit_row(sample)
        else:
            bundle = request.get('bundleId')
            apps = await process_apps(lockdown, bundle)
            app = apps.get(bundle)
            if not isinstance(app, dict) or not app or (op == 'terminate' and app.get('ApplicationType') != 'User'):
                raise ValueError('app-unavailable')
            await control_app(lockdown, request)


def error_code(error, op):
    if isinstance(error, ValueError) and str(error) in ERRORS:
        return str(error)
    if isinstance(error, DeviceServiceError):
        return str(error)
    if op == 'performance' and isinstance(error, OSError) and not isinstance(error, (TimeoutError, ConnectionError)):
        return 'developer-services'
    if op not in ('processes', 'launch', 'terminate'):
        if isinstance(error, TimeoutError):
            return 'timeout'
        if isinstance(error, (ConnectionError, EOFError, FileNotFoundError)):
            return 'disconnected'
        if op in ('install', 'uninstall') and isinstance(error, OSError):
            return op + '-failed'
        return 'device-error'
    if op in ('launch', 'terminate'):
        reason = launch_rejection(getattr(getattr(error, 'error', error), 'user_info', None))
        if reason:
            return reason
    if isinstance(error, ConnectionError):
        return 'disconnected'
    if isinstance(error, TimeoutError):
        return 'timeout'
    if op in ('launch', 'terminate') and isinstance(error, DeveloperServiceUnavailable):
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
        code = error_code(error, op)
        if (op == 'install' and 'expectedDeviceId' in request and code == 'install-failed'
                and not isinstance(error, DeviceServiceError)):
            # A local file or journal error is not a device rejection.
            code = 'device-error'
        emit({'error': code})
        sys.exit(1)
