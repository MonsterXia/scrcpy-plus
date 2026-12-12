"""Offline fixtures for the Electron archive, installed FFmpeg and rebuild inputs."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import shutil
import struct
import tempfile
import unittest
from unittest.mock import patch
import zipfile


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('probe', ROOT / 'script/check-electron-replacement.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


def windows_exe(code=b'electron code', data=b'Electron/45.0.0', resources=b'app version'):
    # Minimal PE32+ layout. Packaging rewrites the resources, including FileVersion.
    image = bytearray(512)
    image[:2] = b'MZ'
    struct.pack_into('<I', image, 60, 64)
    struct.pack_into('<4sHH12xH2xH', image, 64, b'PE\0\0', 0x8664, 3, 240, 0x20b)
    table = 64 + 24 + 240
    for index, (name, content) in enumerate([(b'.text', code), (b'.rdata', data), (b'.rsrc', resources)]):
        struct.pack_into('<8s8xII', image, table + index * 40, name, len(content), len(image))
        image.extend(content)
    return image


class ElectronRuntimeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.app = self.root / 'test product'
        self.zip = self.root / 'runtime.zip'
        self.materials = self.app / 'resources/electron-runtime'
        shutil.copytree(ROOT / 'vendor/electron-runtime', self.materials)
        (self.app / 'LICENSE.electron.txt').write_bytes(b'license')
        (self.app / 'LICENSES.chromium.html').write_bytes(b'credits')
        (self.app / 'ffmpeg.dll').write_bytes(b'release')
        (self.app / 'Scrcpy Plus.exe').write_bytes(windows_exe())
        with zipfile.ZipFile(self.zip, 'w') as archive:
            archive.writestr('version', probe.VERSION)
            archive.writestr('LICENSE', b'license')
            archive.writestr('LICENSES.chromium.html', b'credits')
            archive.writestr('ffmpeg.dll', b'release')
            archive.writestr('electron.exe', windows_exe(resources=b'original version'))
        pins = patch.dict(probe.ARCHIVES, {'win32-x64': probe.sha256(self.zip)})
        pins.start()
        self.addCleanup(pins.stop)

    def test_installed_dll_and_materials(self):
        report = probe.audit_installation(self.zip, self.app)
        self.assertEqual(report['target'], 'win32-x64')
        self.assertEqual(report['executableSectionSha256'], {
            '.text': hashlib.sha256(b'electron code').hexdigest(),
            '.rdata': hashlib.sha256(b'Electron/45.0.0').hexdigest(),
        })
        self.assertEqual(report['installedSha256'], probe.sha256(self.app / 'ffmpeg.dll'))
        self.assertEqual(report['installedSha256'], report['officialSha256'])
        for file in [self.app / 'ffmpeg.dll', self.app / 'LICENSE.electron.txt',
                     self.app / 'LICENSES.chromium.html', *(self.materials / name for name in probe.MATERIALS)]:
            with self.subTest(file=file.name):
                original = file.read_bytes()
                file.write_bytes(original + b'!')
                with self.assertRaisesRegex(ValueError, file.name):
                    probe.audit_installation(self.zip, self.app)
                file.write_bytes(original)

    def test_missing_or_external_dll(self):
        library = self.app / 'ffmpeg.dll'
        external = library.rename(self.root / 'external.dll')
        with self.assertRaisesRegex(ValueError, 'ffmpeg.dll'):
            probe.audit_installation(self.zip, self.app)
        if os.name != 'nt':  # Creating symlinks on Windows can require extra privileges.
            library.symlink_to(external)
            with self.assertRaisesRegex(ValueError, 'ffmpeg.dll'):
                probe.audit_installation(self.zip, self.app)

    def test_rejects_wrong_archive_before_extraction(self):
        self.zip.write_bytes(b'unrelated ZIP')
        with self.assertRaisesRegex(ValueError, 'official Electron'):
            probe.audit_installation(self.zip, self.app)

    def test_rejects_mixed_windows_runtime_with_matching_dll(self):
        exe = self.app / 'Scrcpy Plus.exe'
        for other in [windows_exe(code=b'other build'), windows_exe(data=b'Electron/45.0.1'),
                      windows_exe()[:515], b'not an executable']:
            with self.subTest(size=len(other)):
                exe.write_bytes(other)
                with self.assertRaisesRegex(ValueError, 'executable'):
                    probe.audit_installation(self.zip, self.app)
        exe.unlink()
        with self.assertRaisesRegex(ValueError, 'Scrcpy Plus.exe'):
            probe.audit_installation(self.zip, self.app)

    def test_zip_replaced_after_hash_cannot_supply_members(self):
        replacement = self.root / 'other.zip'
        with zipfile.ZipFile(replacement, 'w') as new, zipfile.ZipFile(self.zip) as old:
            for name in old.namelist():
                new.writestr(name, b'other' if name == 'ffmpeg.dll' else old.read(name))
        (self.app / 'ffmpeg.dll').write_bytes(b'other')
        open_zip = zipfile.ZipFile

        def swap_then_open(source):
            replacement.replace(self.zip)
            return open_zip(source)

        with patch.object(zipfile, 'ZipFile', side_effect=swap_then_open):
            with self.assertRaisesRegex(ValueError, 'ffmpeg.dll'):
                probe.audit_installation(self.zip, self.app)

    def test_replacement_probe_uses_verified_snapshot_even_for_in_place_writes(self):
        expected = self.zip.read_bytes()
        with probe.verified_runtime(self.zip) as (target, snapshot):
            self.zip.write_bytes(b'replaced')
            self.assertEqual(target, 'win32-x64')
            self.assertEqual(snapshot.read(), expected)
            self.assertEqual(Path(snapshot.name).read_bytes(), expected)
        self.assertFalse(Path(snapshot.name).exists())

    @unittest.skipIf(os.name == 'nt', 'Windows symlinks can require extra privileges')
    def test_member_replaced_by_symlink_at_open(self):
        library = (self.app / 'ffmpeg.dll').resolve()
        external = self.root / 'external.dll'
        external.write_bytes(b'release')
        path_open, os_open = Path.open, os.open

        def swap(name):
            if Path(name).name == library.name:
                library.unlink()
                library.symlink_to(external)

        def open_path(path, *args, **kwargs):
            swap(path)
            return path_open(path, *args, **kwargs)

        def open_fd(name, *args, **kwargs):
            swap(name)
            return os_open(name, *args, **kwargs)

        with patch.object(Path, 'open', open_path), patch.object(os, 'open', open_fd):
            with self.assertRaisesRegex(ValueError, 'ffmpeg.dll'):
                probe.read_member(library)
        self.assertTrue(library.is_symlink())

    @unittest.skipIf(os.name == 'nt', 'Windows symlinks can require extra privileges')
    def test_external_material_directory(self):
        external = self.materials.rename(self.root / 'outside')
        self.materials.symlink_to(external, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'SOURCES.md'):
            probe.audit_installation(self.zip, self.app)

    def test_version_drift(self):
        shutil.copyfile(ROOT / 'package.json', self.root / 'package.json')
        lock = self.root / 'package-lock.json'
        data = json.loads((ROOT / 'package-lock.json').read_text(encoding='utf-8'))
        data['packages']['node_modules/electron']['version'] = '45.0.1'
        lock.write_text(json.dumps(data), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'package-lock.json'):
            probe.verify_project(self.root)

    def test_same_material_drift_in_project_and_app(self):
        source = self.root / 'vendor/electron-runtime'
        shutil.copytree(self.materials, source)
        for name in ('package.json', 'package-lock.json'):
            shutil.copyfile(ROOT / name, self.root / name)
        for base in (source, self.materials):
            (base / 'link_with_loader_path.patch').write_bytes(b'unreviewed')
        with self.assertRaisesRegex(ValueError, 'link_with_loader_path.patch'):
            probe.verify_project(self.root)

    def test_mac_resigning_only_touches_copies(self):
        framework = 'Contents/Frameworks/Electron Framework.framework/Versions/A'
        installed = self.app / framework
        (installed / 'Resources').mkdir(parents=True)
        info = installed / 'Resources/Info.plist'
        info.write_bytes(plistlib.dumps({'CFBundleVersion': probe.VERSION}))
        library = installed / 'Libraries/libffmpeg.dylib'
        library.parent.mkdir()
        library.write_bytes(b'release+signed')
        resources = self.app / 'Contents/Resources'
        self.materials.parent.rename(resources)
        for name in ('LICENSE.electron.txt', 'LICENSES.chromium.html'):
            (self.app / name).rename(resources / name)
        with zipfile.ZipFile(self.zip, 'a') as archive:
            archive.writestr(f'Electron.app/{framework}/Libraries/libffmpeg.dylib', b'release+original')
        with patch.dict(probe.ARCHIVES, {'darwin-arm64': probe.sha256(self.zip)}), \
                patch.object(probe.subprocess, 'run') as run:
            def codesign(command, check):
                self.assertTrue(check)
                self.assertEqual(Path(command[0]).name, 'codesign')
                file = Path(command[-1])
                self.assertNotEqual(file, library)
                if '--remove-signature' in command:
                    file.write_bytes(file.read_bytes().split(b'+')[0])
                if '--sign' in command:
                    file.write_bytes(file.read_bytes() + b'+normalized')

            run.side_effect = codesign
            report = probe.audit_installation(self.zip, self.app)
            self.assertNotEqual(report['installedSha256'], report['officialSha256'])
            self.assertEqual(library.read_bytes(), b'release+signed')
            self.assertEqual(report['normalizedSha256'], hashlib.sha256(b'release+normalized').hexdigest())
            commands = [call.args[0] for call in run.call_args_list]
            self.assertEqual(len(commands), 6)
            for offset, name in [(0, 'official'), (3, 'installed')]:
                copy = commands[offset][-1]
                self.assertEqual(copy.name, name)
                self.assertEqual(commands[offset:offset + 3], [
                    ['codesign', '--verify', '--strict', copy],
                    ['codesign', '--remove-signature', copy],
                    ['codesign', '--sign', '-', '--timestamp=none', '--identifier', 'ffmpeg', copy],
                ])
            library.write_bytes(b'modified+signed')
            with self.assertRaisesRegex(ValueError, 'libffmpeg.dylib'):
                probe.audit_installation(self.zip, self.app)
            info.write_bytes(plistlib.dumps({'CFBundleVersion': '45.0.1'}))
            with self.assertRaisesRegex(ValueError, 'CFBundleVersion'):
                probe.audit_installation(self.zip, self.app)


if __name__ == '__main__':
    unittest.main()
