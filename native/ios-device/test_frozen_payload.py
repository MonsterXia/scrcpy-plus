# SPDX-License-Identifier: MIT
"""Exercise both frozen layouts without launching any device operations."""
from pathlib import Path
from runpy import run_path
import sys
import tempfile
import unittest
from unittest.mock import Mock, call, patch
from zipfile import ZipFile

import notices


class FrozenPayloadTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.device = self.root / 'ios-device'
        self.internal = self.device / '_internal'
        (self.internal / 'certifi').mkdir(parents=True)
        self.ca = self.internal / 'certifi' / 'cacert.pem'
        self.ca.write_bytes(b'fixture')
        self.library = self.internal / 'base_library.zip'
        with ZipFile(self.library, 'w') as z:
            z.writestr('encodings/ascii.pyc', b'')
        for name in notices.NETWORK:
            info = self.internal / (name.replace('-', '_') + '-1.0.dist-info')
            info.mkdir()
            (info / 'METADATA').write_text(f'Name: {name}\nVersion: 1.0\n', encoding='utf-8')
        self.backend = self.internal / '_cffi_backend.cpython-313-darwin.so'
        self.backend.touch()
        self.rust = self.internal / 'cryptography' / 'hazmat' / 'bindings' / '_rust.abi3.so'
        self.rust.parent.mkdir(parents=True)
        self.rust.touch()
        self.modules = notices.LOCAL | notices.REQUIRED
        reader = patch('PyInstaller.archive.readers.CArchiveReader')
        self.reader = reader.start()
        self.addCleanup(reader.stop)
        self.reader.return_value.open_embedded_archive.return_value.toc = self.modules
        versions = patch('notices.metadata.version', return_value='1.0')
        versions.start()
        self.addCleanup(versions.stop)

    def test_windows_archive_and_native_extension(self):
        self.backend.rename(self.internal / '_cffi_backend.cp313-win_amd64.pyd')
        self.rust.rename(self.rust.with_name('_rust.pyd'))
        with patch.object(sys, 'platform', 'win32'):
            names = notices.audit(self.device)
        self.reader.assert_called_once_with(str(self.device / 'ios-device.exe'))
        self.assertIn('cffi', names)
        self.assertNotIn('pycparser', names)

    def test_missing_route_or_unexpected_pyz(self):
        for name in sorted(self.modules):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Missing helper'):
                self.modules.remove(name)
                try:
                    notices.audit(self.device)
                finally:
                    self.modules.add(name)
        for name in ('pymobiledevice3.exceptions', 'pyimg4.parser', 'unused_package', 'ioregistry'):
            self.modules.add(name)
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Unreviewed'):
                notices.audit(self.device)
            self.modules.remove(name)

    def test_hidden_archive_metadata_and_binary_drift(self):
        for name in ('__pycache__/pymobiledevice3.cpython-313.pyc', 'PyIMG4/parser.pyc',
                     'developer-disk-image-0.3.0.dist-info/METADATA', 'ioregistry\\__init__.py'):
            with ZipFile(self.library, 'w') as z:
                z.writestr(name, b'')
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Unexpected frozen'):
                notices.audit(self.device)
        with ZipFile(self.library, 'w'):
            pass
        for name in ('lzss.cp313-win_amd64.pyd', 'av.libs', 'PyMobileDevice3-11.dist-info'):
            f = self.internal / name
            f.touch()
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Unexpected frozen'):
                notices.audit(self.device)
            f.unlink()

    def test_missing_binary_empty_ca_and_mismatched_versions(self):
        with patch('notices.metadata.version', return_value='2.0'), self.assertRaisesRegex(ValueError, 'metadata'):
            notices.audit(self.device)
        self.rust.unlink()
        with self.assertRaisesRegex(ValueError, 'cryptography'):
            notices.audit(self.device)
        self.backend.unlink()
        with self.assertRaisesRegex(ValueError, 'cffi'):
            notices.audit(self.device)
        self.ca.write_bytes(b'')
        with self.assertRaisesRegex(ValueError, 'certifi'):
            notices.audit(self.device)

    def test_metadata_required_for_all_remaining_network_packages(self):
        info = self.internal / 'pmd_net_proto-1.0.dist-info'
        info.rename(self.internal / 'unrelated')
        with self.assertRaisesRegex(ValueError, 'Missing metadata.*pmd-net-proto'):
            notices.audit(self.device)

    def test_spec_uses_only_the_network_metadata_and_audits_collected_output(self):
        src = Path(__file__).parent
        (self.root / 'notices.py').write_bytes((src / 'notices.py').read_bytes())
        (self.root / 'device.py').write_text('import usb_rsd\n', encoding='utf-8')
        (self.root / 'test_device.py').write_text('import pymobiledevice3\n', encoding='utf-8')
        build = {key: Mock() for key in ('Analysis', 'PYZ', 'EXE', 'COLLECT')}
        build.update(SPECPATH=str(self.root), DISTPATH=str(self.root))
        with patch('PyInstaller.utils.hooks.copy_metadata', side_effect=lambda name: [(name, '.')]) as copy:
            run_path(str(src / 'ios-device.spec'), init_globals=build)
        names = ['pmd-net-addr', 'pmd-net-proto', 'pmd-pytcp']
        self.assertEqual(copy.call_args_list, [call(name) for name in names])
        options = build['Analysis'].call_args.kwargs
        self.assertEqual(options['datas'], [(name, '.') for name in names])
        self.assertNotIn('pymobiledevice3', options['excludes'])
        self.assertNotIn('pyimg4', options['excludes'])
        self.reader.assert_called_once()

    def test_missing_wheel_cannot_hide_a_delayed_import(self):
        src = Path(__file__).parent
        (self.root / 'notices.py').write_bytes((src / 'notices.py').read_bytes())
        for dependency in ('pymobiledevice3.service_connection', 'pyimg4', 'requests'):
            (self.root / 'device.py').write_text(f'def delayed():\n    from {dependency} import item\n')
            with self.subTest(dependency=dependency), self.assertRaisesRegex(ValueError, 'Retired import'):
                run_path(str(src / 'ios-device.spec'), init_globals={'SPECPATH': str(self.root)})
