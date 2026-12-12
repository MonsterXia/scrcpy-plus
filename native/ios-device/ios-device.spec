# The desktop helper provides its own stdio protocol. The upstream CLI is
# the only consumer of the backup and crash report services.
import sys
from pathlib import Path

from PyInstaller.archive.readers import CArchiveReader
from PyInstaller.utils.hooks import collect_all, copy_metadata, is_module_or_submodule

unused_packages = {'pyiosbackup', 'pycrashreport', 'ipsw_parser', 'remotezip2', 'opack2', 'pytun_pmd3'}
unused_sources = [
    'remote/tunnel_service.py', 'remote/userspace_tunnel.py', 'remote/rsd_tunnel.py',
    'remote/native_tunnel.py', 'remote/module_imports.py', 'tunneld', 'doctor.py',
    '__main__.py', 'cli', 'services/mobilebackup2.py', 'services/crash_reports.py',
    'services/os_trace.py', 'services/webinspector.py', 'services/web_protocol',
    # collect_all otherwise pulls in Typer, the WebDAV server and packet
    # capture via standalone tools. Keep recursive metadata and its notices.
    'resources', 'services/mobile_activation.py', 'services/webdav.py',
    'services/pcapd.py', 'services/bt_packet_logger.py',
    'remote/core_device', 'dtx', 'dtx_proxy_service.py', 'dtx_service.py', 'dtx_service_provider.py',
    'services/dvt', 'services/accessibilityaudit.py', 'services/simulate_location.py',
    'restore/base_restore.py', 'restore/preflight.py',
    'restore/recovery.py', 'restore/restore.py', 'restore/restore_options.py', 'restore/restored_client.py',
]
# Let Analysis follow actual service imports. In particular, a workspace
# using the upstream installation proxy still needs AFC and pygnuutils.
on_demand = ['services/afc.py', 'services/house_arrest.py', 'services/installation_proxy.py']


def module_names(paths):
    return ['pymobiledevice3.' + path.removesuffix('.py').replace('/', '.') for path in paths]


def matches(name, modules):
    return any(is_module_or_submodule(name, module) for module in modules)


skip_collection = unused_sources + on_demand
skip_imports = module_names(skip_collection)
datas, binaries, hiddenimports = collect_all(
    'pymobiledevice3',
    filter_submodules=lambda name: not matches(name, skip_imports),
    exclude_datas=skip_collection,
)
unused_metadata = {entry for package in unused_packages for entry in copy_metadata(package)}
datas.extend(entry for entry in copy_metadata('pymobiledevice3', recursive=True) if entry not in unused_metadata)
for package in ('developer_disk_image', 'certifi'):
    data, libs, modules = collect_all(package)
    datas.extend(data)
    binaries.extend(libs)
    hiddenimports.extend(modules)

unused_modules = [*sorted(unused_packages), *module_names(unused_sources)]
excludes = unused_modules.copy()
if sys.platform == 'win32':
    # The upstream HEVC viewer uses PyAV. The desktop decodes USB video in Electron.
    excludes.append('av')

analysis = Analysis(['device.py'], binaries=binaries, datas=datas, hiddenimports=hiddenimports, excludes=excludes)
payload = analysis.datas
if not any(is_module_or_submodule(entry[0], 'pygnuutils') for entry in analysis.pure):
    unused_packages.add('pygnuutils')
    unused_modules.extend(['pygnuutils', *module_names(on_demand)])
    metadata_dirs = {dest for _, dest in copy_metadata('pygnuutils')}
    payload = [entry for entry in payload if Path(entry[0]).parts[0] not in metadata_dirs]
archive = PYZ(analysis.pure)
interpreter_options = [('O', None, 'OPTION')] * sys.flags.optimize
exe = EXE(archive, analysis.scripts, interpreter_options, exclude_binaries=True, name='ios-device', upx=True, console=True)
COLLECT(exe, analysis.binaries, payload, name='ios-device', upx=True)

# Audit the executable and its onedir data before producing distribution notices.
root = Path(DISTPATH) / 'ios-device'
executable = 'ios-device.exe' if sys.platform == 'win32' else 'ios-device'
modules = CArchiveReader(str(root / executable)).open_embedded_archive('PYZ.pyz').toc
# The image mounter still needs the old lockdown and remote discovery backends.
for name in ('developer_lockdown', 'usb_rsd', 'rsd_session', 'xpc_transport', 'xpc_values', 'core_launch',
             'pymobiledevice3.lockdown', 'pymobiledevice3.remote.remote_service_discovery',
             'pymobiledevice3.remote.remotexpc', 'pymobiledevice3.remote.xpc_message'):
    if name not in modules:
        raise ValueError(f'Missing USB developer module in the frozen iOS helper PYZ: {name}')
for name in modules:
    if matches(name, unused_modules):
        raise ValueError(f'Excluded module remains in the frozen iOS helper PYZ: {name}')
internal = root / '_internal'
if not internal.is_dir():
    raise ValueError('Missing frozen iOS helper data directory')
for path in internal.rglob('*'):
    relative = path.relative_to(internal)
    name = '.'.join(part for part in relative.parts if part != '__pycache__').lower()
    if matches(name, unused_modules) or name.partition('-')[0] in unused_packages:
        raise ValueError(f'Excluded package data remains in the frozen iOS helper: {relative}')
if 'pygnuutils' not in unused_packages:
    if 'pygnuutils' not in modules or not any(internal.glob('pygnuutils-*.dist-info/METADATA')):
        raise ValueError('Missing pygnuutils code or metadata required by the frozen iOS helper')
print('Verified frozen iOS helper: upstream CLI excluded. Removed code, data and metadata for',
      ', '.join(sorted(unused_packages)))
