from importlib import metadata
from pathlib import Path
import sys


def omitted_packages(device):
    from PyInstaller.archive.readers import CArchiveReader
    binary = device / ('ios-device.exe' if sys.platform == 'win32' else 'ios-device')
    modules = CArchiveReader(str(binary)).open_embedded_archive('PYZ.pyz').toc
    roots = {name.partition('.')[0].lower() for name in modules}
    loose = {entry.name.lower().partition('-')[0].partition('.')[0]
             for entry in (device / '_internal').iterdir()}
    return {'pyiosbackup', 'pycrashreport', 'pygnuutils', 'ipsw_parser', 'remotezip2', 'opack2', 'pytun_pmd3'} - roots - loose


output = Path(sys.argv[1])
# The build copies the audited onedir next to this file before generating
# notices. A standalone run may pass that directory as the second argument.
device = Path(sys.argv[2]) if len(sys.argv) > 2 else output.parent / 'device'
if len(sys.argv) > 2 or device.exists():
    omitted = omitted_packages(device)
else:
    # Without an artifact, retain the conditional AFC dependency.
    omitted = {'pyiosbackup', 'pycrashreport'}

out=['Python device helper dependency notices\n']
for d in sorted(metadata.distributions(),key=lambda d:d.metadata.get('Name','')):
    # Installed to resolve the upstream build requirements, excluded by ios-device.spec.
    if d.metadata.get('Name', '').lower().replace('-', '_') in omitted:
        continue
    out.append('\n'+d.metadata.get('Name','')+' '+d.version+'\n')
    out.append(d.metadata.get('License-Expression',d.metadata.get('License',''))+'\n')
    for f in d.files or []:
        p=Path(f)
        if p.name.upper().startswith(('LICENSE','COPYING','NOTICE')):
            absolute=Path(d.locate_file(f))
            if absolute.is_file(): out.append(absolute.read_text(encoding='utf-8', errors='replace')+'\n')
out.append('\nPython runtime license\n')
for p in [Path(sys.base_prefix)/'LICENSE.txt',Path(sys.base_prefix)/'lib/python3.13/LICENSE.txt']:
    if p.exists(): out.append(p.read_text(encoding='utf-8', errors='replace'))
output.write_text(''.join(out), encoding='utf-8')
