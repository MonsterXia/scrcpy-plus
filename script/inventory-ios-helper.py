# SPDX-License-Identifier: MIT
"""Read a frozen iOS helper from an installed app, without running its code."""
import argparse
import hashlib
import json
import re
from collections import Counter
from email.parser import BytesParser
from pathlib import Path

from packaging.utils import canonicalize_name
from PyInstaller.archive.readers import CArchiveReader


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def inventory(helper, installer, packages):
    manifest_file = helper / 'manifest.json'
    manifest = json.loads(manifest_file.read_bytes())
    executable = {'darwin': 'ios-device', 'win32': 'ios-device.exe'}[manifest['platform']]
    binary = helper / 'device' / executable
    archive = CArchiveReader(str(binary))
    pyz = archive.open_embedded_archive('PYZ.pyz')
    roots = Counter(name.partition('.')[0] for name in pyz.toc)

    notices_file = helper / 'THIRD_PARTY_NOTICES.txt'
    notices = notices_file.read_text(encoding='utf-8')
    header = 'Python device helper dependency notices\n'
    python, separator, _ = notices.partition('\nPython runtime license\n')
    if not python.startswith(header) or not separator:
        raise ValueError('Missing Python notices section')
    versions = {}
    for name, version in re.findall(r'^([\w.-]+) ([0-9][\w.+!-]*)$', python, re.MULTILINE):
        versions.setdefault(canonicalize_name(name), set()).add(version)

    metadata = {}
    for file in sorted((binary.parent / '_internal').glob('*.dist-info/METADATA')):
        with file.open('rb') as stream:
            fields = BytesParser().parse(stream, headersonly=True)
        metadata.setdefault(canonicalize_name(fields['Name']), []).append({
            'path': file.relative_to(helper).as_posix(), 'version': fields['Version'], 'sha256': digest(file),
        })

    return {
        'platform': manifest['platform'], 'arch': manifest['arch'],
        'installer': installer.name, 'installerSha256': digest(installer),
        'helperSha256': digest(binary), 'manifestSha256': digest(manifest_file),
        'noticesSha256': digest(notices_file), 'pyzSha256': hashlib.sha256(archive.extract('PYZ.pyz')).hexdigest(),
        'pyzModules': len(pyz.toc),
        'packages': {module: {
            'pyzModules': roots[module], 'metadata': metadata.get(canonicalize_name(module), []),
            'noticeVersions': sorted(versions.get(canonicalize_name(module), ())),
        } for module in packages},
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('helper', type=Path, help='installed ios-provisioning directory')
    parser.add_argument('installer', type=Path, help='installer used to create the installed app')
    parser.add_argument('modules', nargs='+', help='Python import roots whose distribution has the same normalized name')
    args = parser.parse_args()
    print('Installed iOS helper inventory: ' + json.dumps(inventory(args.helper, args.installer, args.modules)))
