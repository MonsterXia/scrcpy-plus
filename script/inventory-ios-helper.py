# SPDX-License-Identifier: MIT
"""Read an installed or standalone frozen iOS helper without running its code."""
import argparse
import hashlib
import json
import re
import struct
from collections import Counter, defaultdict
from email.parser import BytesParser
from pathlib import Path, PurePosixPath
from zipfile import BadZipFile, ZipFile

from packaging.utils import canonicalize_name
from PyInstaller.archive.readers import CArchiveReader


# Keep the restricted roots and conflicts aligned with script/lib/installer-license.mjs.
RESTRICTED = {
    'developer_disk_image', 'ioregistry', 'ipsw_parser', 'opack2', 'pmd_net_addr',
    'pmd_net_proto', 'pmd_pytcp', 'pycrashreport', 'pygnuutils', 'pyiosbackup', 'pymobiledevice3',
}
UNRESOLVED = {'remotezip2': '0.0.2', 'pytun_pmd3': '3.0.3'}
# Track historical PyAV and the DDI parser's dependencies separately from preflight blockers.
DEFAULT_MODULES = sorted(RESTRICTED | UNRESOLVED.keys() | {'av', 'pyimg4', 'pylzss'})
EXECUTABLES = {'darwin': 'ios-device', 'win32': 'ios-device.exe'}


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read_notices(file):
    notices = file.read_text(encoding='utf-8')
    header = 'Python device helper dependency notices\n'
    python, separator, _ = notices.partition('\nPython runtime license\n')
    if not python.startswith(header) or not separator:
        raise ValueError('Missing Python notices section')
    versions = defaultdict(list)
    for name, version in re.findall(r'^([\w.-]+) ([0-9][\w.+!-]*)$', python, re.MULTILINE):
        versions[canonicalize_name(name)].append(version)
    return versions


def read_metadata(internal, root):
    metadata = defaultdict(list)
    issues = []
    for directory in sorted(internal.iterdir()):
        if not directory.name.lower().endswith('.dist-info'):
            continue
        file = directory / 'METADATA'
        path = file.relative_to(root).as_posix()
        if directory.is_symlink() or directory.is_junction() or file.is_symlink() or not file.is_file():
            issues.append({'path': path, 'issue': 'missingOrLinkedMetadata'})
            continue
        with file.open('rb') as stream:
            fields = BytesParser().parse(stream, headersonly=True)
        # BytesParser can return Header objects for invalid bytes. Keep the
        # rest of the inventory usable even when one distribution is broken.
        names = fields.get_all('Name', [])
        versions = fields.get_all('Version', [])
        if len(names) != 1 or len(versions) != 1 or not all(
                isinstance(v, str) and v and v.isascii() for v in names + versions):
            issues.append({'path': path, 'issue': 'missingOrAmbiguousFields'})
            continue
        name = canonicalize_name(names[0])
        version = versions[0]
        folder_name, _, folder_version = directory.stem.rpartition('-')
        if (canonicalize_name(folder_name), folder_version) != (name, version):
            issues.append({'path': path, 'issue': 'directoryMismatch', 'name': name, 'version': version})
        metadata[name].append({'path': path, 'version': version, 'sha256': digest(file)})
    return metadata, issues


def module_root(path):
    suffix = path.suffix.lower()
    if suffix not in {'.py', '.pyc', '.pyo', '.so', '.pyd'}:
        return None
    # Only strip recognized CPython tags. A backup like av.old.py is not av.
    stem = path.stem.lower()
    if suffix in {'.so', '.pyd'}:
        stem = re.sub(r'\.(?:abi3|(?:cpython-|cp)\d+[a-z]*(?:-[\w-]+)?)$', '', stem)
    if path.parent.name == '__pycache__' and suffix == '.pyc':
        stem = re.sub(r'\.cpython-\d+[a-z]*(?:\.opt-\d+)?$', '', stem)
    if '.' in stem or path.parts[0].lower().endswith('.dist-info'):
        return None
    if len(path.parts) == 1 or path.parts[0] == '__pycache__':
        return stem
    return path.parts[0].lower()


def base_modules(file):
    roots = Counter()
    with ZipFile(file) as library:
        for entry in library.infolist():
            if entry.is_dir():
                continue
            path = PurePosixPath(entry.filename.replace('\\', '/'))
            if path.is_absolute() or '..' in path.parts:
                raise ValueError(f'Unexpected base library member: {entry.filename}')
            if root := module_root(path):
                roots[root] += 1
    if not roots:
        raise ValueError('No modules in base_library.zip')
    return roots


def loose_modules(internal):
    def fail(error):
        raise error

    modules, sources = Counter(), Counter()
    for directory, dirs, files in internal.walk(on_error=fail):
        dirs[:] = [d for d in dirs if not d.lower().endswith('.dist-info') and not (directory / d).is_junction()]
        for filename in files:
            path = (directory / filename).relative_to(internal)
            if root := module_root(path):
                modules[root] += 1
                if path.suffix.lower() == '.py':
                    sources[root] += 1
    return modules, sources


def compare(code, versions, notices):
    if not (code or versions or notices):
        return []
    issues = []
    if not code:
        issues.append('missingCode')
    if not versions:
        issues.append('missingMetadata')
    if not notices:
        issues.append('missingNotice')
    if len(versions) > 1:
        issues.append('duplicateMetadata')
    if len(notices) > 1:
        issues.append('duplicateNotice')
    if versions and notices and set(versions) != set(notices):
        issues.append('versionMismatch')
    return issues


def scan(device, notices_file, packages, platform, root):
    binary = device / EXECUTABLES[platform]
    archive = CArchiveReader(str(binary))
    pyz = archive.open_embedded_archive('PYZ.pyz')
    roots = Counter(name.partition('.')[0].lower() for name in pyz.toc)
    internal = device / '_internal'
    base = internal / 'base_library.zip'
    library = base_modules(base)
    loose, sources = loose_modules(internal)
    metadata, metadata_issues = read_metadata(internal, root)
    notices = read_notices(notices_file)

    entries, drift = {}, {}
    restricted, unresolved = set(), set()
    for module in packages:
        name = canonicalize_name(module)
        # Distribution normalization collapses consecutive underscores, while
        # different Python import roots can legitimately differ by one.
        key = module.lower().replace('-', '_')
        # pylzss ships lzss.so / lzss.pyd. Only remap the code lookup so
        # an explicit lzss query still checks the distribution of that name.
        if key == 'pylzss':
            key = 'lzss'
        records = metadata.get(name, [])
        versions = [item['version'] for item in records]
        lines = notices.get(name, [])
        code = roots[key] + library[key] + loose[key]
        if code and key in RESTRICTED:
            restricted.add(key)
        if key in UNRESOLVED and UNRESOLVED[key] in versions + lines:
            unresolved.add(f'{name}=={UNRESOLVED[key]}')
        if issues := compare(code, versions, lines):
            drift[module] = issues
        entries[module] = {
            'pyzModules': roots[key], 'baseLibraryModules': library[key],
            'looseModules': loose[key], 'looseSources': sources[key],
            'metadata': records, 'noticeEntries': len(lines), 'noticeVersions': sorted(set(lines)),
        }

    return {
        'platform': platform, 'helperSha256': digest(binary),
        'noticesSha256': digest(notices_file), 'pyzSha256': hashlib.sha256(archive.extract('PYZ.pyz')).hexdigest(),
        'baseLibrarySha256': digest(base), 'pyzModules': len(pyz.toc),
        'baseLibraryModules': library.total(), 'looseModules': loose.total(), 'looseSources': sources.total(),
        'metadataFiles': sum(map(len, metadata.values())), 'metadataIssues': metadata_issues,
        'restrictedRoots': sorted(restricted), 'unresolvedReleases': sorted(unresolved),
        'packages': entries, 'drift': drift,
    }


def inventory(helper, installer, packages):
    manifest_file = helper / 'manifest.json'
    manifest = json.loads(manifest_file.read_bytes())
    result = scan(helper / 'device', helper / 'THIRD_PARTY_NOTICES.txt', packages, manifest['platform'], helper)
    return {
        **result, 'arch': manifest['arch'], 'installer': installer.name,
        'installerSha256': digest(installer), 'manifestSha256': digest(manifest_file),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--onedir', action='store_true', help='read a PyInstaller output and its Python notices')
    parser.add_argument('--json', action='store_true', help='print JSON without the log prefix')
    parser.add_argument('--fail-on-drift', action='store_true', help='exit 1 for inconsistent evidence')
    parser.add_argument('--fail-on-blockers', action='store_true',
                        help='exit 1 for restricted roots or unresolved releases in the default targets')
    parser.add_argument('helper', type=Path, help='installed ios-provisioning directory, or ios-device with --onedir')
    parser.add_argument('evidence', type=Path, help='corresponding installer, or notices file with --onedir')
    parser.add_argument('modules', nargs='*', help='import roots or pylzss for lzss (default: known targets)')
    args = parser.parse_args()
    if args.fail_on_blockers and args.modules:
        parser.error('--fail-on-blockers requires all default targets')
    packages = args.modules or DEFAULT_MODULES
    try:
        if args.onedir:
            platforms = [p for p, exe in EXECUTABLES.items() if (args.helper / exe).is_file()]
            if len(platforms) != 1:
                raise ValueError('Expected exactly one of ios-device and ios-device.exe')
            result = scan(args.helper, args.evidence, packages, platforms[0], args.helper)
        else:
            result = inventory(args.helper, args.evidence, packages)
    except (BadZipFile, KeyError, OSError, RuntimeError, ValueError, EOFError, struct.error) as error:
        parser.error(str(error))
    prefix = 'Frozen iOS helper inventory: ' if args.onedir else 'Installed iOS helper inventory: '
    print(('' if args.json else prefix) + json.dumps(result))
    if args.fail_on_blockers and (result['restrictedRoots'] or result['unresolvedReleases']):
        raise SystemExit(1)
    if args.fail_on_drift and (result['drift'] or result['metadataIssues']):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
