import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import notices


class NoticesTests(unittest.TestCase):
    def test_only_audited_wheels_and_runtime_hooks_with_utf8_text(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / 'NOTICES.txt'
            (root / 'LICENSE').write_text('版权所有 café\n', encoding='utf-8')
            (root / 'LICENSE.txt').write_text('Python Software Foundation\n', encoding='utf-8')
            original_open = Path.open

            def windows_open(path, mode='r', buffering=-1, encoding=None, errors=None, newline=None):
                if 'b' not in mode and encoding in (None, 'locale'):
                    encoding = 'cp1252'
                return original_open(path, mode, buffering, encoding, errors, newline)

            def package(name):
                return SimpleNamespace(name=name, version='1', metadata={}, files=['LICENSE'],
                                       locate_file=lambda filename: root / filename)

            with patch.object(sys, 'base_prefix', directory), patch.object(notices, 'audit', return_value={'cffi'}), \
                 patch.object(Path, 'open', windows_open), \
                 patch.object(notices.metadata, 'distribution', side_effect=package) as selected:
                notices.write_notices(output, root)
            self.assertEqual([call.args[0] for call in selected.call_args_list],
                             ['cffi', 'pyinstaller', 'pyinstaller-hooks-contrib'])
            text = output.read_text(encoding='utf-8')
            self.assertTrue(text.startswith('Python device helper dependency notices\n'))
            self.assertIn('\nPython runtime license\n', text)
            self.assertEqual(text.count('版权所有 café'), 3)
            self.assertNotIn('pymobiledevice3', text)

    def test_removed_network_wheels_never_enter_the_notice_selection(self):
        removed = {'pmd-net-addr', 'pmd-net-proto', 'pmd-pytcp', 'typing-extensions'}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / 'NOTICES.txt'
            (root / 'LICENSE.txt').write_text('Python Software Foundation\n', encoding='utf-8')
            wheels = []

            def package(name):
                wheels.append(name)
                return SimpleNamespace(name=name, version='1', metadata={})

            with patch.object(sys, 'base_prefix', directory), patch.object(notices, 'audit_data'), \
                 patch('PyInstaller.archive.readers.CArchiveReader') as reader, \
                 patch.object(notices, 'license_texts', return_value=['fixture']), \
                 patch.object(notices.metadata, 'distribution', side_effect=package):
                reader.return_value.open_embedded_archive.return_value.toc = (
                    notices.LOCAL | notices.REQUIRED | notices.REQUIRED_SUBMODULES)
                notices.write_notices(output, root)
            self.assertIn('cryptography', wheels)
            self.assertTrue(removed.isdisjoint(wheels))
            text = output.read_text(encoding='utf-8').replace('_', '-')
            for name in removed:
                self.assertNotIn(name, text)

    def test_unverified_text_must_not_be_silently_omitted(self):
        with self.assertRaisesRegex(ValueError, 'Missing distribution license'):
            notices.license_texts(SimpleNamespace(name='fixture', version='1', files=[]))

    def test_credits_supplement_but_cannot_replace_the_license(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            package = SimpleNamespace(name='fixture', version='1', files=['AUTHORS'], locate_file=root.joinpath)
            (root / 'AUTHORS').write_text('Contributors', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Missing distribution license'):
                notices.license_texts(package)
            package.files.extend(['NOTICE', 'COPYING.txt'])
            (root / 'NOTICE').write_text('Attribution', encoding='utf-8')
            (root / 'COPYING.txt').write_text('  ', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Missing distribution license'):
                notices.license_texts(package)
            (root / 'COPYING.txt').write_text('Terms', encoding='utf-8')
            self.assertCountEqual(notices.license_texts(package), ['Contributors', 'Attribution', 'Terms'])
