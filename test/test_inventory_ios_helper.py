# SPDX-License-Identifier: MIT
"""Offline CLI fixtures for the installed and standalone frozen iOS inventories."""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from PyInstaller.archive.writers import CArchiveWriter, ZlibArchiveWriter


SCRIPT = Path(__file__).resolve().parents[1] / 'script/inventory-ios-helper.py'


class InventoryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.device = self.root / 'device'
        self.internal = self.device / '_internal'
        self.internal.mkdir(parents=True)
        self.base = self.internal / 'base_library.zip'
        self.notices = self.root / 'THIRD_PARTY_NOTICES.txt'
        self.write_notices()
        self.write_zip('encodings/__init__.pyc')

    def freeze(self, *names, windows=False):
        # Real archive indices, with no bootloader and no executable permissions.
        pyz = str(self.root / 'PYZ.pyz')
        entries = [(name, name + '.py', 'PYMODULE') for name in names]
        code = {name: compile('raise AssertionError', name, 'exec') for name in names}
        ZlibArchiveWriter(pyz, entries, code)
        binary = self.device / ('ios-device.exe' if windows else 'ios-device')
        CArchiveWriter(str(binary), [('PYZ.pyz', pyz, False, 'z')], 'python313.dll')

    def write_zip(self, *names):
        with ZipFile(self.base, 'w') as library:
            for name in names:
                library.writestr(name, b'not executable')

    def metadata(self, name, version):
        directory = self.internal / f'{name}-{version}.dist-info'
        directory.mkdir()
        (directory / 'METADATA').write_text(f'Name: {name}\nVersion: {version}\n', encoding='utf8')
        return directory

    def write_notices(self, *lines):
        self.notices.write_bytes('\r\n'.join([
            'Python device helper dependency notices', '', *lines,
            'Python runtime license', 'pyiosbackup 1.2', 'Rust signing component dependencies',
            'remotezip2 0.0.2', '',
        ]).encode())

    def invoke(self, *args, status=0, error=None):
        result = subprocess.run([sys.executable, '-IB', SCRIPT, *args], capture_output=True, text=True)
        self.assertEqual(result.returncode, status, result.stderr or result.stdout)
        if error:
            self.assertIn(error, result.stderr)
        return result.stdout

    def scan(self, *args, status=0):
        return json.loads(self.invoke('--json', '--onedir', self.device, self.notices, *args, status=status))

    def test_installed_windows_original_cli_and_two_directions_of_drift(self):
        self.freeze('ioregistry.api', 'ioregistry', windows=True)
        (self.root / 'manifest.json').write_text('{"platform":"win32","arch":"x64"}')
        installer = self.root / 'setup.exe'
        installer.write_bytes(b'installer')
        self.metadata('av', '19.0.2')
        self.write_notices('ioregistry 0.0.6', 'av 19.0.2')
        output = self.invoke(self.root, installer, 'ioregistry', 'av')
        self.assertTrue(output.startswith('Installed iOS helper inventory: '))
        report = json.loads(output.split(': ', 1)[1])
        self.assertEqual(report['installerSha256'], hashlib.sha256(b'installer').hexdigest())
        self.assertEqual(report['platform'], 'win32')
        self.assertEqual(report['arch'], 'x64')
        self.assertEqual(report['pyzModules'], 2)
        self.assertEqual(set(report['packages']), {'ioregistry', 'av'})
        self.assertEqual(report['packages']['av']['metadata'][0]['path'], 'device/_internal/av-19.0.2.dist-info/METADATA')
        self.assertEqual(report['packages']['ioregistry']['noticeVersions'], ['0.0.6'])
        self.assertEqual(report['drift'], {'ioregistry': ['missingMetadata'], 'av': ['missingCode']})

    def test_installed_mac_custom_root_keeps_double_underscore_and_limits_scope(self):
        self.freeze('custom__name.child', 'custom_name', 'pycrashreport')
        (self.root / 'manifest.json').write_text('{"platform":"darwin","arch":"arm64"}')
        installer = self.root / 'desktop.dmg'
        installer.touch()
        self.metadata('custom_name', '1.2')
        self.write_notices('custom-name 1.2')
        report = json.loads(self.invoke('--json', '--fail-on-drift', self.root, installer, 'custom__name'))
        self.assertEqual(report['packages']['custom__name']['pyzModules'], 1)
        self.assertEqual(report['restrictedRoots'], [])
        self.assertEqual(report['drift'], {})

    def test_consistent_restricted_package_is_not_drift_but_fails_the_installed_check(self):
        self.freeze('ioregistry', windows=True)
        self.metadata('ioregistry', '0.0.6')
        self.write_notices('ioregistry 0.0.6')
        (self.root / 'manifest.json').write_text('{"platform":"win32","arch":"x64"}')
        installer = self.root / 'setup.exe'
        installer.write_bytes(b'installer')
        args = (self.root, installer)
        baseline = self.invoke('--fail-on-drift', *args)
        blocked = self.invoke('--fail-on-drift', '--fail-on-blockers', *args, status=1)
        self.assertEqual(baseline, blocked)
        report = json.loads(blocked.removeprefix('Installed iOS helper inventory: '))
        self.assertEqual(report['restrictedRoots'], ['ioregistry'])
        self.assertEqual(report['drift'], {})

    def test_blocker_check_rejects_conflict_versions_and_partial_scans(self):
        self.freeze('remotezip2')
        self.metadata('remotezip2', '0.0.2')
        self.write_notices('remotezip2 0.0.2')
        blocked = self.scan('--fail-on-blockers', status=1)
        self.assertEqual(blocked['unresolvedReleases'], ['remotezip2==0.0.2'])
        self.assertEqual(blocked['restrictedRoots'], [])
        self.assertEqual(blocked['drift'], {})
        self.invoke('--onedir', '--fail-on-blockers', self.device, self.notices, 'av',
                    status=2, error='requires all default targets')

    def test_blocker_check_allows_other_versions_and_does_not_replace_drift_check(self):
        self.freeze('remotezip2', 'av')
        self.metadata('remotezip2', '0.0.3')
        self.write_notices('remotezip2 0.0.3')
        report = self.scan('--fail-on-blockers')
        self.assertEqual(report['unresolvedReleases'], [])
        self.assertEqual(report['drift'], {'av': ['missingMetadata', 'missingNotice']})
        self.assertEqual(self.scan('--fail-on-drift', '--fail-on-blockers', status=1), report)

    def test_mac_ddi_parser_and_native_extension_are_observations(self):
        self.freeze('pyimg4', 'pyimg4.parser', 'pyimg4_extra')
        (self.internal / 'lzss.cpython-313-darwin.so').touch()
        self.metadata('pyimg4', '0.8.9')
        self.metadata('pylzss', '0.3.9')
        self.write_notices('PyIMG4 0.8.9', 'PyLZSS 0.3.9')
        report = self.scan('--fail-on-drift')
        self.assertEqual(report['platform'], 'darwin')
        self.assertEqual(report['restrictedRoots'], [])
        self.assertEqual(report['unresolvedReleases'], [])
        self.assertEqual(report['drift'], {})
        self.assertEqual(report['packages']['pyimg4']['pyzModules'], 2)
        self.assertEqual(report['packages']['pyimg4']['noticeVersions'], ['0.8.9'])
        extension = report['packages']['pylzss']
        self.assertEqual(extension['looseModules'], 1)
        self.assertEqual(extension['looseSources'], 0)
        self.assertEqual(extension['metadata'][0]['path'], '_internal/pylzss-0.3.9.dist-info/METADATA')
        self.assertEqual(extension['noticeVersions'], ['0.3.9'])
        self.assertEqual(self.scan('pylzss', '--fail-on-drift')['packages'], {'pylzss': extension})
        self.write_notices('pylzss 0.3.9')
        self.assertEqual(self.scan('--fail-on-drift', status=1)['drift'], {'pyimg4': ['missingNotice']})

    def test_installed_windows_extension_drift_uses_distribution_records(self):
        self.freeze('other', windows=True)
        (self.root / 'manifest.json').write_text('{"platform":"win32","arch":"x64"}')
        installer = self.root / 'setup.exe'
        installer.touch()
        extension = self.internal / 'lzss.cp313-win_amd64.pyd'
        extension.touch()
        self.metadata('lzss', '9.0')
        self.write_notices('lzss 9.0')
        legacy = self.scan('lzss', '--fail-on-drift')
        self.assertEqual(legacy['packages']['lzss']['noticeVersions'], ['9.0'])

        def audit(status=1):
            return json.loads(self.invoke('--json', '--fail-on-drift', self.root, installer,
                                          'pylzss', status=status))

        report = audit()
        self.assertEqual(report['drift'], {'pylzss': ['missingMetadata', 'missingNotice']})
        self.assertEqual(report['packages']['pylzss']['looseModules'], 1)
        self.metadata('pylzss', '0.3.9')
        self.write_notices('pylzss 0.3.8')
        self.assertEqual(audit()['drift'], {'pylzss': ['versionMismatch']})
        self.write_notices('pylzss 0.3.9')
        self.assertEqual(audit(status=0)['drift'], {})
        extension.unlink()
        for filename in ('lzss.old.pyd', 'lzss_extra.pyd', 'pylzss.pyd'):
            (self.internal / filename).touch()
        self.assertEqual(audit()['drift'], {'pylzss': ['missingCode']})

    def test_pyz_and_base_library_only_ignore_prefixes_and_non_python_notices(self):
        self.freeze('pygnuutils.cli.ls', 'pygnuutils_extra', 'foo.pyiosbackup')
        self.write_zip('ipsw_parser/build_identity.pyc', r'ipsw_parser\__init__.py',
                       'remotezip2.pyc', 'pyiosbackup_backup.py', 'other/pyiosbackup.py', 'opack2/readme.txt')
        report = self.scan('--fail-on-drift', status=1)
        self.assertEqual(report['platform'], 'darwin')
        self.assertEqual(report['restrictedRoots'], ['ipsw_parser', 'pygnuutils'])
        self.assertEqual(report['packages']['pygnuutils']['pyzModules'], 1)
        self.assertEqual(report['packages']['ipsw_parser']['baseLibraryModules'], 2)
        self.assertEqual(report['packages']['remotezip2']['baseLibraryModules'], 1)
        self.assertEqual(report['baseLibraryModules'], 5)
        self.assertEqual(report['baseLibrarySha256'], hashlib.sha256(self.base.read_bytes()).hexdigest())
        self.assertEqual(report['drift'], {name: ['missingMetadata', 'missingNotice']
                                           for name in ['pygnuutils', 'ipsw_parser', 'remotezip2']})
        self.assertEqual(report['unresolvedReleases'], [])

    def test_loose_code_normalized_names_and_exact_conflict_version(self):
        self.freeze('pytun_pmd3.wintun', 'remotezip2', windows=True)
        (self.internal / 'pmd_net_proto').mkdir()
        (self.internal / 'pmd_net_proto/api.py').write_text('raise AssertionError')
        (self.internal / 'pmd_net_proto/api.cp313-win_amd64.pyd').touch()
        (self.internal / 'pmd_net_addr.py').touch()
        (self.internal / '__pycache__').mkdir()
        (self.internal / '__pycache__/pmd_net_addr.cpython-313.pyc').touch()
        self.metadata('pmd_net_proto', '1.0')
        self.metadata('pmd_net_addr', '2.0')
        self.metadata('pytun_pmd3', '3.0.3')
        self.metadata('remotezip2', '0.0.3')
        self.write_notices('PMD-net.proto 1.0', 'pmd-net-addr 2.0', 'pytun-pmd3 3.0.3', 'remotezip2 0.0.3')
        report = self.scan('--fail-on-drift')
        self.assertEqual(report['platform'], 'win32')
        self.assertEqual(report['drift'], {})
        self.assertEqual(report['unresolvedReleases'], ['pytun-pmd3==3.0.3'])
        self.assertEqual(report['restrictedRoots'], ['pmd_net_addr', 'pmd_net_proto'])
        self.assertEqual(report['metadataFiles'], 4)
        for name in report['restrictedRoots']:
            self.assertEqual(report['packages'][name]['looseModules'], 2)
            self.assertEqual(report['packages'][name]['looseSources'], 1)

    def test_duplicate_and_conflicting_evidence_is_not_collapsed(self):
        self.freeze('opack2', 'pygnuutils')
        self.metadata('opack2', '1.2')
        self.metadata('opack2', '1.3')
        self.metadata('pygnuutils', '2.0')
        self.write_notices('opack2 1.3', 'OPACK2 1.3', 'pygnuutils 2.1', 'pycrashreport 1.1')
        report = self.scan('--fail-on-drift', status=1)
        self.assertEqual(report['packages']['opack2']['noticeEntries'], 2)
        self.assertEqual(report['drift'], {
            'opack2': ['duplicateMetadata', 'duplicateNotice', 'versionMismatch'],
            'pygnuutils': ['versionMismatch'],
            'pycrashreport': ['missingCode', 'missingMetadata'],
        })

    def test_dotted_backup_files_cannot_hide_missing_code(self):
        self.freeze('other')
        self.write_zip('encodings/__init__.pyc', 'remotezip2.backup.py', 'av.event.pyc',
                       '__pycache__/pygnuutils.copy.pyc', '__pycache__/opack2.cpython-313.opt-1.pyc')
        for name in ('pygnuutils.disabled.py', 'av.old.pyd', 'remotezip2.copy.so',
                     'ipsw_parser.cpython-313-darwin.so', 'pyiosbackup.abi3.so'):
            (self.internal / name).touch()
        self.metadata('av', '19.0.2')
        self.write_notices('av 19.0.2')
        report = self.scan('--fail-on-drift', status=1)
        self.assertEqual(report['drift']['av'], ['missingCode'])
        self.assertEqual(report['restrictedRoots'], ['ipsw_parser', 'opack2', 'pyiosbackup'])
        self.assertNotIn('remotezip2', report['drift'])
        self.assertEqual(report['baseLibraryModules'], 2)
        self.assertEqual(report['looseModules'], 2)

    def test_non_ascii_metadata_fields_are_reported_without_losing_json(self):
        self.freeze('pyiosbackup')
        folder = self.metadata('pyiosbackup', '1.0')
        (folder / 'METADATA').write_bytes(b'Name: pyiosbackup\nVersion: 1.0\xff\n')
        self.write_notices('pyiosbackup 1.0')
        report = self.scan('--fail-on-drift', status=1)
        self.assertEqual(report['drift'], {'pyiosbackup': ['missingMetadata']})
        self.assertEqual(report['metadataIssues'][0]['issue'], 'missingOrAmbiguousFields')

    def test_incomplete_or_misnamed_dist_info_does_not_silently_disappear(self):
        self.freeze('other')
        (self.internal / 'pyiosbackup-1.0.dist-info').mkdir()
        folder = self.metadata('opack2', '1.0')
        (folder / 'METADATA').write_text('Name: other\nVersion: 2.0\n')
        duplicate = self.metadata('pygnuutils', '0.1')
        (duplicate / 'METADATA').write_text('Name: pygnuutils\nVersion: 0.1\nVersion: 0.2\n')
        report = self.scan('--fail-on-drift', status=1)
        self.assertEqual([entry['issue'] for entry in report['metadataIssues']], [
            'directoryMismatch', 'missingOrAmbiguousFields', 'missingOrLinkedMetadata',
        ])
        self.assertEqual(report['restrictedRoots'], [])

    def test_missing_or_corrupt_input_never_reports_zero_matches(self):
        self.freeze('example')

        def invalid(error):
            self.assertEqual(self.invoke('--onedir', self.device, self.notices, status=2, error=error), '')

        self.base.unlink()
        invalid('base_library.zip')
        self.base.write_bytes(b'bad')
        invalid('not a zip file')
        self.write_zip('../pygnuutils.pyc')
        invalid('Unexpected base library member')
        self.write_zip('encodings/__init__.pyc')
        self.notices.write_text('pygnuutils 1.0\n')
        invalid('Missing Python notices section')
        self.write_notices()
        self.freeze('second', windows=True)
        invalid('Expected exactly one')

    def test_default_targets_track_installer_preflight(self):
        source = (SCRIPT.parent / 'lib/installer-license.mjs').read_text(encoding='utf8')

        def values(name):
            body = source.split(f'const {name} = new Set([', 1)[1].split('])', 1)[0]
            return set(re.findall(r"'([^']+)'", body))

        restricted = values('restrictedPython')
        conflicts = dict(n.removesuffix('.dist-info').rsplit('-', 1) for n in values('unresolvedMetadata'))
        self.freeze(*sorted(restricted | conflicts.keys()))
        self.write_notices(*(f'{name} {version}' for name, version in conflicts.items()))
        report = self.scan()
        self.assertEqual(set(report['packages']), restricted | conflicts.keys() | {'av', 'pyimg4', 'pylzss'})
        self.assertEqual(set(report['restrictedRoots']), restricted)
        self.assertEqual(report['unresolvedReleases'], sorted(
            f"{name.replace('_', '-')}=={version}" for name, version in conflicts.items()))


if __name__ == '__main__':
    unittest.main()
