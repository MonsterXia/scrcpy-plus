# SPDX-License-Identifier: MIT
"""Exercise both frozen layouts without launching any device operations."""
import os
from contextlib import chdir
from pathlib import Path
from runpy import run_path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

import notices

LIBRARIES = {'darwin': 'libios_usb_stream.dylib', 'win32': 'ios_usb_stream.dll', 'linux': 'libios_usb_stream.so'}
NETWORK = ('pmd_net_addr', 'pmd_net_proto', 'pmd_pytcp')
RETIRED = (*NETWORK, 'typing_extensions')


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
        info = self.internal / 'cryptography-1.0.dist-info'
        info.mkdir()
        (info / 'METADATA').write_text('Name: cryptography\nVersion: 1.0\n', encoding='utf-8')
        self.stream = self.internal / LIBRARIES[sys.platform]
        self.stream.write_bytes(b'USB cdylib')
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
        if self.stream.name != LIBRARIES['win32']:
            self.stream.rename(self.internal / LIBRARIES['win32'])
        with patch.object(sys, 'platform', 'win32'):
            names = notices.audit(self.device)
        self.reader.assert_called_once_with(str(self.device / 'ios-device.exe'))
        self.assertIn('cffi', names)
        self.assertNotIn('pycparser', names)
        self.assertTrue({name.replace('_', '-') for name in RETIRED}.isdisjoint(names))

    def test_missing_route_or_unexpected_pyz(self):
        for name in sorted(self.modules):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Missing helper'):
                self.modules.remove(name)
                try:
                    notices.audit(self.device)
                finally:
                    self.modules.add(name)
        for name in ('pymobiledevice3.exceptions', 'pyimg4.parser', 'unused_package', 'ioregistry',
                     *RETIRED, 'pmd_pytcp.stack', 'usb_stream.pmd_net_addr'):
            self.modules.add(name)
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Unreviewed'):
                notices.audit(self.device)
            self.modules.remove(name)

    def test_hidden_archive_metadata_and_binary_drift(self):
        for name in ('__pycache__/pymobiledevice3.cpython-313.pyc', 'PyIMG4/parser.pyc',
                     'developer-disk-image-0.3.0.dist-info/METADATA', 'ioregistry\\__init__.py',
                     'pmd_net_addr/__init__.pyc', 'pmd_pytcp/stack.pyc', 'pmd_net_proto\\frame.pyc'):
            with ZipFile(self.library, 'w') as z:
                z.writestr(name, b'')
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Unexpected frozen'):
                notices.audit(self.device)
        with ZipFile(self.library, 'w'):
            pass
        for name in ('lzss.cp313-win_amd64.pyd', 'av.libs', 'PyMobileDevice3-11.dist-info',
                     'pmd-net-addr-0.0.3.dist-info', 'pmd_net_proto-0.0.3.dist-info', 'pmd_pytcp.pyc',
                     'typing_extensions.py', 'vendor/pmd_pytcp-0.3.9.dist-info/METADATA'):
            f = self.internal / name
            f.parent.mkdir(parents=True, exist_ok=True)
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

    def test_requires_usb_stream_and_one_nonempty_top_level_library(self):
        self.assertIn('usb_stream', self.modules)
        nested = self.internal / 'usb_stream' / self.stream.name
        nested.parent.mkdir()
        self.stream.rename(nested)
        with self.assertRaisesRegex(ValueError, 'USB stream'):
            notices.audit(self.device)
        self.stream.write_bytes(b'library')
        with self.assertRaisesRegex(ValueError, 'USB stream'):
            notices.audit(self.device)
        nested.unlink()
        foreign = self.internal / next(n for n in LIBRARIES.values() if n != self.stream.name)
        foreign.write_bytes(b'foreign')
        with self.assertRaisesRegex(ValueError, 'USB stream'):
            notices.audit(self.device)
        foreign.unlink()
        self.stream.write_bytes(b'')
        with self.assertRaisesRegex(ValueError, 'USB stream'):
            notices.audit(self.device)

    def run_spec(self, library):
        src = Path(__file__).parent
        (self.root / 'notices.py').write_bytes((src / 'notices.py').read_bytes())
        (self.root / 'device.py').write_text('import usb_rsd\n', encoding='utf-8')
        (self.root / 'test_device.py').write_text('import pymobiledevice3\n', encoding='utf-8')
        build = {key: Mock() for key in ('Analysis', 'PYZ', 'EXE', 'COLLECT')}
        build.update(SPECPATH=str(self.root), DISTPATH=str(self.root))
        with patch.dict(os.environ):
            if library is None:
                os.environ.pop('IOS_USB_STREAM_LIBRARY', None)
            else:
                os.environ['IOS_USB_STREAM_LIBRARY'] = str(library)
            run_path(str(src / 'ios-device.spec'), init_globals=build)
        return build['Analysis'].call_args.kwargs

    def test_spec_bundles_the_platform_library_and_audits_output(self):
        for platform, name in LIBRARIES.items():
            with self.subTest(platform=platform), patch.object(sys, 'platform', platform):
                source = self.root / name
                source.write_bytes(b'USB cdylib')
                if self.stream.name != name:
                    self.stream = self.stream.rename(self.internal / name)
                options = self.run_spec(source)
                self.assertEqual(options['binaries'], [(str(source), '.')])
                self.assertFalse(options.get('datas'))
                self.assertTrue({'pymobiledevice3', 'pyimg4', *NETWORK}.isdisjoint(options['excludes']))
                self.assertIn('typing_extensions', options['excludes'])
        self.assertEqual(self.reader.call_count, len(LIBRARIES))

    def test_spec_rejects_missing_relative_empty_directory_and_other_platform_library(self):
        for platform, name in LIBRARIES.items():
            with self.subTest(platform=platform), patch.object(sys, 'platform', platform):
                source = self.root / platform / name
                source.parent.mkdir()
                wrong = source.with_name(next(n for n in LIBRARIES.values() if n != name))
                wrong.write_bytes(b'wrong platform')
                for path in (None, '', name, source, wrong):
                    with self.subTest(path=path), self.assertRaisesRegex(ValueError, 'IOS_USB_STREAM_LIBRARY'):
                        self.run_spec(path)
                source.mkdir()
                with self.assertRaisesRegex(ValueError, 'IOS_USB_STREAM_LIBRARY'):
                    self.run_spec(source)
                source.rmdir()
                source.touch()
                with self.assertRaisesRegex(ValueError, 'IOS_USB_STREAM_LIBRARY'):
                    self.run_spec(source)
                source.write_bytes(b'library')
                with chdir(source.parent), self.assertRaisesRegex(ValueError, 'IOS_USB_STREAM_LIBRARY'):
                    self.run_spec(name)

    def test_missing_wheel_cannot_hide_a_delayed_import(self):
        src = Path(__file__).parent
        (self.root / 'notices.py').write_bytes((src / 'notices.py').read_bytes())
        for dependency in ('pymobiledevice3.service_connection', 'pyimg4', 'requests', *RETIRED):
            (self.root / 'device.py').write_text(f'def delayed():\n    from {dependency} import item\n')
            with self.subTest(dependency=dependency), self.assertRaisesRegex(ValueError, 'Retired import'):
                run_path(str(src / 'ios-device.spec'), init_globals={'SPECPATH': str(self.root)})
