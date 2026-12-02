# The desktop helper does not expose the upstream CLI or service for device backups.
import sys
from pathlib import Path

from PyInstaller.archive.readers import CArchiveReader
from PyInstaller.utils.hooks import collect_all, copy_metadata

backup_modules = ('pymobiledevice3.cli.backup', 'pymobiledevice3.services.mobilebackup2')
datas, binaries, hiddenimports = collect_all(
    'pymobiledevice3',
    filter_submodules=lambda name: name not in backup_modules,
    exclude_datas=['cli/backup.py', 'services/mobilebackup2.py'],
)
backup_metadata = set(copy_metadata('pyiosbackup'))
datas.extend(entry for entry in copy_metadata('pymobiledevice3', recursive=True) if entry not in backup_metadata)
for package in ('developer_disk_image', 'certifi'):
    data, libs, modules = collect_all(package)
    datas.extend(data)
    binaries.extend(libs)
    hiddenimports.extend(modules)

excludes = ['pyiosbackup', *backup_modules]
if sys.platform == 'win32':
    # The upstream HEVC viewer uses PyAV. The desktop decodes USB video in Electron.
    excludes.append('av')

analysis = Analysis(['device.py'], binaries=binaries, datas=datas, hiddenimports=hiddenimports, excludes=excludes)
archive = PYZ(analysis.pure)
interpreter_options = [('O', None, 'OPTION')] * sys.flags.optimize
exe = EXE(archive, analysis.scripts, interpreter_options, exclude_binaries=True, name='ios-device', upx=True, console=True)
COLLECT(exe, analysis.binaries, analysis.datas, name='ios-device', upx=True)

# Audit the executable and its onedir data before producing distribution notices.
root = Path(DISTPATH) / 'ios-device'
executable = 'ios-device.exe' if sys.platform == 'win32' else 'ios-device'
modules = CArchiveReader(str(root / executable)).open_embedded_archive('PYZ.pyz').toc
if any(name == 'pyiosbackup' or name.startswith('pyiosbackup.') or name in backup_modules for name in modules):
    raise ValueError('Backup code remains in the frozen iOS helper')
internal = root / '_internal'
if any(internal.glob('pyiosbackup*')) or any((internal / (name.replace('.', '/') + '.py')).exists() for name in backup_modules):
    raise ValueError('Backup package data remains in the frozen iOS helper')
print('Verified frozen iOS helper: backup modules, loose sources and distribution metadata excluded.')
