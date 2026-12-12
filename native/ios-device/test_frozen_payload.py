# SPDX-License-Identifier: MIT
"""Exercise both frozen layouts without launching any device operations."""
import os
from contextlib import chdir, contextmanager
from importlib import machinery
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
SUBMODULES = {
    'asn1crypto.cms', 'asn1crypto.parser', 'certifi.core',
    'cryptography.hazmat.bindings', 'cryptography.hazmat.primitives.serialization',
    'h11._connection', 'h11._events', 'hyperframe.exceptions', 'hyperframe.frame', 'packaging.version',
}
EXTENSIONS = {
    'darwin': ('_cffi_backend.cpython-313-darwin.so', '_rust.abi3.so'),
    'win32': ('_cffi_backend.cp313-win_amd64.pyd', '_rust.pyd'),
    'linux': ('_cffi_backend.so', '_rust.abi3.so'),
}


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
        self.info = self.internal / 'cryptography-1.0.dist-info'
        self.info.mkdir()
        (self.info / 'METADATA').write_text('Name: cryptography\nVersion: 1.0\n', encoding='utf-8')
        self.stream = self.internal / LIBRARIES[sys.platform]
        self.stream.write_bytes(b'USB cdylib')
        backend, rust = EXTENSIONS[sys.platform]
        self.backend = self.internal / backend
        self.backend.write_bytes(b'cffi')
        self.rust = self.internal / 'cryptography' / 'hazmat' / 'bindings' / rust
        self.rust.parent.mkdir(parents=True)
        self.rust.write_bytes(b'bindings')
        self.modules = notices.LOCAL | notices.REQUIRED | SUBMODULES
        reader = patch('PyInstaller.archive.readers.CArchiveReader')
        self.reader = reader.start()
        self.addCleanup(reader.stop)
        self.reader.return_value.open_embedded_archive.return_value.toc = self.modules
        versions = patch('notices.metadata.version', return_value='1.0')
        versions.start()
        self.addCleanup(versions.stop)

    @contextmanager
    def layout(self, platform):
        backend, rust = EXTENSIONS[platform]
        for attr, name in [('backend', backend), ('rust', rust), ('stream', LIBRARIES[platform])]:
            path = getattr(self, attr)
            if path.name != name:
                setattr(self, attr, path.rename(path.with_name(name)))
        suffixes = [backend.removeprefix('_cffi_backend'), rust.removeprefix('_rust'), self.backend.suffix]
        with patch.object(sys, 'platform', platform), patch.object(machinery, 'EXTENSION_SUFFIXES', suffixes):
            yield

    def test_platform_layouts_allow_standard_library_and_runtime_files(self):
        for platform, executable, extra in [
            ('win32', 'ios-device.exe', ['_overlapped.pyd', '_ssl.pyd', 'python313.dll', 'VCRUNTIME140.dll']),
            ('darwin', 'ios-device', ['python3.13/lib-dynload/_ssl.cpython-313-darwin.so', 'libffi.8.dylib']),
        ]:
            with self.subTest(platform=platform), self.layout(platform):
                for name in extra:
                    path = self.internal / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(b'runtime')
                names = notices.audit(self.device)
                self.reader.assert_called_with(str(self.device / executable))
                self.assertIn('cffi', names)
                self.assertNotIn('pycparser', names)
                self.assertTrue({name.replace('_', '-') for name in RETIRED}.isdisjoint(names))
                for name in extra:
                    (self.internal / name).unlink()

    def test_empty_foreign_or_unreviewed_extensions_fail_on_each_platform(self):
        for platform, foreign in [('win32', 'darwin'), ('darwin', 'win32')]:
            with self.subTest(platform=platform), self.layout(platform):
                for path, wrong in zip((self.backend, self.rust), EXTENSIONS[foreign]):
                    path.write_bytes(b'')
                    with self.subTest(empty=path.name), self.assertRaises(ValueError):
                        notices.audit(self.device)
                    path.write_bytes(b'extension')
                    swapped = path.rename(path.with_name(wrong))
                    with self.subTest(foreign=wrong), self.assertRaises(ValueError):
                        notices.audit(self.device)
                    swapped.rename(path)
                    backup = path.rename(path.with_name(path.stem + '.backup' + path.suffix))
                    with self.subTest(backup=backup.name), self.assertRaises(ValueError):
                        notices.audit(self.device)
                    backup.rename(path)
                extra = self.internal / ('unlisted' + self.backend.suffix)
                extra.write_bytes(b'unreviewed wheel')
                with self.assertRaisesRegex(ValueError, 'unlisted'):
                    notices.audit(self.device)
                extra.unlink()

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

    def test_metadata_folder_and_single_headers_must_match_the_build(self):
        renamed = self.info.rename(self.internal / 'cryptography-999.dist-info')
        with self.assertRaisesRegex(ValueError, 'metadata'):
            notices.audit(self.device)
        renamed.rename(self.info)
        record = self.info / 'METADATA'
        for extra in [b'Name: different\n', b'Version: 999\n']:
            record.write_bytes(b'Name: cryptography\nVersion: 1.0\n' + extra)
            with self.subTest(extra=extra), self.assertRaisesRegex(ValueError, 'metadata'):
                notices.audit(self.device)
        self.info.rename(self.internal / 'unrelated')
        with self.assertRaisesRegex(ValueError, 'metadata'):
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
            with self.subTest(platform=platform), self.layout(platform):
                source = self.root / name
                source.write_bytes(b'USB cdylib')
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
