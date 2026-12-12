import runpy
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


class NoticesTests(unittest.TestCase):
    def test_frozen_code_or_loose_metadata_keeps_the_corresponding_notice(self):
        names = ['pyiosbackup', 'pycrashreport', 'pygnuutils', 'pymobiledevice3', 'ipsw-parser', 'remotezip2', 'opack2', 'pytun-pmd3']
        # These tools lose their import path, but recursive wheel metadata remains.
        retained = ['typer', 'pydantic', 'pydantic_core', 'ASGIWebDAV', 'uvicorn', 'python-pcapng']
        names.extend(retained)
        distributions = [SimpleNamespace(metadata={'Name': name}, version='1', files=[]) for name in names]
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'THIRD_PARTY_NOTICES.txt'
            internal = output.parent / 'device' / '_internal'
            internal.mkdir(parents=True)
            (internal / 'pycrashreport-1.dist-info').mkdir()
            for name in retained:
                (internal / (name.replace('-', '_') + '-1.dist-info')).mkdir()
            with patch('importlib.metadata.distributions', return_value=distributions), \
                 patch.object(sys, 'argv', ['notices.py', str(output)]), \
                 patch.object(sys, 'base_prefix', directory), \
                 patch('PyInstaller.archive.readers.CArchiveReader') as reader:
                archive = reader.return_value.open_embedded_archive.return_value
                samples = {'pygnuutils': 'pygnuutils.cli.ls', 'ipsw-parser': 'ipsw_parser.build_identity',
                           'remotezip2': 'remotezip2', 'opack2': 'opack2', 'pytun-pmd3': 'pytun_pmd3.wintun'}
                for package in (None, *samples):
                    archive.toc = {} if package is None else {samples[package]: None}
                    runpy.run_path(str(Path(__file__).with_name('notices.py')))
                    notices = output.read_text(encoding='utf-8')
                    self.assertIn('pycrashreport 1\n', notices)
                    self.assertIn('pymobiledevice3 1\n', notices)
                    for name in retained:
                        self.assertIn(name + ' 1\n', notices)
                    self.assertNotIn('pyiosbackup 1\n', notices)
                    for name in samples:
                        self.assertEqual(name + ' 1\n' in notices, name == package)

    def test_excludes_only_removed_distributions(self):
        names = ['PyCrashReport', 'pyiosbackup', 'pycrashreporting', 'pygnuutils',
                 'pymobiledevice3', 'pytun-pmd3', 'remotezip2']
        distributions = [SimpleNamespace(metadata={'Name': name, 'License': name + '-license'},
                                         version='1', files=[]) for name in names]
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'NOTICES.txt'
            with patch('importlib.metadata.distributions', return_value=distributions), \
                 patch.object(sys, 'argv', ['notices.py', str(output)]), \
                 patch.object(sys, 'base_prefix', directory):
                runpy.run_path(str(Path(__file__).with_name('notices.py')))
            notices = output.read_text(encoding='utf-8')
            for name in names[:2]:
                self.assertNotIn(name + ' 1\n', notices)
                self.assertNotIn(name + '-license', notices)
            for name in names[2:]:
                self.assertIn(name + ' 1\n' + name + '-license\n', notices)

    def test_unicode_licenses_are_utf8_under_windows_default_encoding(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            license_file = root / 'LICENSE'
            license_file.write_text('版权所有 café \ufffd\n', encoding='utf-8')
            output = root / 'NOTICES.txt'
            distribution = SimpleNamespace(
                metadata={'Name': 'fixture', 'License': 'MIT'}, version='1',
                files=['LICENSE'], locate_file=lambda _: license_file)
            original_open = Path.open

            def windows_open(path, mode='r', buffering=-1, encoding=None,
                             errors=None, newline=None):
                if 'b' not in mode and encoding in (None, 'locale'):
                    encoding = 'cp1252'
                return original_open(path, mode, buffering, encoding, errors, newline)

            with patch('importlib.metadata.distributions', return_value=[distribution]), \
                 patch.object(sys, 'argv', ['notices.py', str(output)]), \
                 patch.object(sys, 'base_prefix', str(root)), \
                 patch.object(Path, 'open', windows_open):
                runpy.run_path(str(Path(__file__).with_name('notices.py')))
            self.assertIn('版权所有 café \ufffd\n', output.read_text(encoding='utf-8'))


if __name__ == '__main__':
    unittest.main()
