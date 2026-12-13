"""Offline fixtures for the Electron archive, installed FFmpeg and rebuild inputs."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import shutil
import struct
import subprocess
import sys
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
            archive.writestr(probe.D3D_DLL, b'redist')
            archive.writestr('electron.exe', windows_exe(resources=b'original version'))
        pins = patch.dict(probe.ARCHIVES, {'win32-x64': probe.sha256(self.zip)})
        pins.start()
        self.addCleanup(pins.stop)
        self.enterContext(patch.object(probe, 'D3D_SHA256', hashlib.sha256(b'redist').hexdigest()))

    def test_installed_dll_and_materials(self):
        report = probe.audit_installation(self.zip, self.app)
        self.assertEqual(report['target'], 'win32-x64')
        self.assertEqual(report['executableSectionSha256'], {
            '.text': hashlib.sha256(b'electron code').hexdigest(),
            '.rdata': hashlib.sha256(b'Electron/45.0.0').hexdigest(),
        })
        self.assertEqual(report['installedSha256'], probe.sha256(self.app / 'ffmpeg.dll'))
        self.assertEqual(report['installedSha256'], report['officialSha256'])
        self.assertEqual(report['d3dCompilerDelivery'], 'not-bundled')
        self.assertEqual(report['archiveD3dCompilerSha256'], probe.D3D_SHA256)
        self.assertNotIn('d3dCompilerSha256', report)
        self.assertNotIn('windowsSdk', report)
        self.assertNotIn('ffmpegSource', report)
        self.assertEqual(report['noticeSha256']['LICENSES.chromium.html'], hashlib.sha256(b'credits').hexdigest())
        for file in [self.app / 'ffmpeg.dll', self.app / 'LICENSE.electron.txt',
                     self.app / 'LICENSES.chromium.html', *(self.materials / name for name in probe.MATERIALS)]:
            with self.subTest(file=file.name):
                original = file.read_bytes()
                file.write_bytes(original + b'!')
                with self.assertRaisesRegex(ValueError, file.name):
                    probe.audit_installation(self.zip, self.app)
                file.write_bytes(original)

    def test_d3d_rejects_upgrade_leftovers_including_nested_and_mixed_case(self):
        for file in [self.app / probe.D3D_DLL, self.materials / probe.D3D_DLL.upper()]:
            with self.subTest(file=file):
                file.write_bytes(b'redist')
                with self.assertRaisesRegex(ValueError, 'application-local d3dcompiler_47.dll'):
                    probe.audit_installation(self.zip, self.app)
                file.unlink()

    def test_legacy_d3d_requires_explicit_request_original_dll_and_matching_materials(self):
        def legacy():
            return probe.audit_installation(self.zip, self.app, legacy_bundled_d3d=True)

        dll = self.app / probe.D3D_DLL
        with self.assertRaisesRegex(ValueError, probe.D3D_DLL):
            legacy()
        dll.write_bytes(b'redist')
        with self.assertRaisesRegex(ValueError, 'legacy bundled D3D SOURCES.md'):
            legacy()
        source = self.materials / 'SOURCES.md'
        source.write_bytes(b'old instructions')
        with patch.dict(probe.LEGACY_D3D_MATERIALS, {
            probe.sha256(source): {'rebuild-ffmpeg.sh': probe.MATERIALS['rebuild-ffmpeg.sh']},
        }):
            report = legacy()
            self.assertEqual(report['d3dCompilerDelivery'], 'legacy-bundled')
            self.assertEqual(report['d3dCompilerSha256'], probe.sha256(dll))
            self.assertEqual(report['materials']['SOURCES.md'], probe.sha256(source))
            (self.materials / 'rebuild-ffmpeg.sh').write_bytes(b'other version')
            with self.assertRaisesRegex(ValueError, 'rebuild-ffmpeg.sh'):
                legacy()
            dll.write_bytes(b'wrong DLL')
            with self.assertRaisesRegex(ValueError, probe.D3D_DLL):
                legacy()

    def test_sdk_requires_pinned_package_redist_member_and_terms(self):
        package = self.root / 'sdk.nupkg'
        terms = self.root / 'sdk.rtf'
        terms.write_bytes(b'reviewed terms')
        with zipfile.ZipFile(package, 'w') as archive:
            archive.writestr(probe.D3D_REDIST, b'redist')
            archive.writestr('c/bin/10.0.28000.0/x64/' + probe.D3D_DLL, b'bin!!!')
        with patch.object(probe, 'SDK_PACKAGE', probe.sha256(package)), \
                patch.object(probe, 'SDK_TERMS', probe.sha256(terms)):
            sdk = (package, terms)
            report = probe.audit_installation(self.zip, self.app, windows_sdk=sdk)
            self.assertEqual(report['windowsSdk']['member'], 'c/Redist/D3D/x64/d3dcompiler_47.dll')
            self.assertEqual(report['d3dCompilerDelivery'], 'not-bundled')
            with patch.object(probe, 'D3D_SHA256', hashlib.sha256(b'bin!!!').hexdigest()):
                with self.assertRaisesRegex(ValueError, 'SDK member'):
                    probe.verify_sdk(*sdk)
                with self.assertRaisesRegex(ValueError, 'd3dcompiler_47.dll'):
                    probe.audit_installation(self.zip, self.app)
            terms.write_bytes(b'other terms')
            with self.assertRaisesRegex(ValueError, 'terms'):
                probe.verify_sdk(*sdk)
            package.write_bytes(b'other package')
            with self.assertRaisesRegex(ValueError, 'nupkg'):
                probe.verify_sdk(*sdk)

    def test_system_probe_requires_both_locations_and_the_rendered_pixel(self):
        system = self.root / 'System32'
        system.mkdir()
        (system / probe.D3D_DLL).write_bytes(b'system copy')
        archive = self.zip.read_bytes()
        self.enterContext(patch.object(sys, 'argv', ['probe', str(self.zip), '--probe-system-d3d']))
        self.enterContext(patch.object(probe.platform, 'system', return_value='Windows'))
        self.enterContext(patch.object(probe.platform, 'machine', return_value='AMD64'))
        self.enterContext(patch.dict(os.environ, SystemRoot=str(self.root)))
        self.enterContext(patch('builtins.print'))

        variants = []

        def render(command, **kwargs):
            temp = command[0].parent
            report = Path(command[2].split('=', 1)[1])
            variants.append(report.stem)
            bundled = report.stem == 'bundled'
            self.assertEqual((temp / probe.D3D_DLL).exists(), bundled)
            lib = temp if bundled or fault == 'path' else system
            library = str(lib / probe.D3D_DLL)
            if report.stem == 'software':
                self.assertIn('--use-angle=swiftshader', command)
                library = str(temp / probe.D3D_DLL) if fault == 'software' else ''
            color = [0, 0, 0, 0] if fault == 'pixel' else [0, 255, 0, 255]
            report.write_text(json.dumps(dict(library=library, color=color)), encoding='utf-8')

        self.enterContext(patch.object(probe.subprocess, 'run', side_effect=render))
        fault = None
        probe.main()
        self.assertEqual(variants, ['bundled', 'system', 'software'])
        for fault in ['path', 'pixel', 'software']:
            with self.assertRaisesRegex(ValueError, 'D3DCompiler'):
                probe.main()
        self.assertEqual(archive, self.zip.read_bytes())

    def test_ffmpeg_git_objects_notice_config_and_patch(self):
        source = self.root / 'source'
        subprocess.run(['git', 'init', '-q', source], check=True)
        config = source / 'chromium/config/Chrome/win/x64/config.h'
        config.parent.mkdir(parents=True)
        config.write_bytes(b'#define CONFIG_GPL 0\n#define CONFIG_NONFREE 0\n#define CONFIG_VERSION3 0\n')
        shutil.copyfile(self.materials / 'COPYING.LGPLv2.1', source / 'COPYING.LGPLv2.1')
        (source / 'CREDITS.chromium').write_bytes(b'MIT & LGPL\n')
        build = source / 'BUILD.gn'
        build.write_bytes(b'before\n')
        subprocess.run(['git', '-C', source, '-c', 'core.autocrlf=false', 'add', '.'], check=True)
        tree = subprocess.check_output(['git', '-C', source, 'write-tree']).decode().strip()
        build.write_bytes(b'local edits')
        page = b'<span class="title">ffmpeg</span><pre>MIT &amp; LGPL\r\n</pre>'
        diff = b'--- a/BUILD.gn\n+++ b/BUILD.gn\n@@ -1 +1 @@\n-before\n+after\n'
        with patch.object(probe, 'FFMPEG_COMMIT', tree), patch.object(probe, 'FFMPEG_TREE', tree), \
                patch.object(probe, 'PATCHED_BUILD', hashlib.sha256(b'after\n').hexdigest()):
            def verify(content=page):
                return probe.verify_ffmpeg_source(source, 'win32-x64', content, diff)

            self.assertEqual(verify()['files'], 4)
            self.assertEqual(build.read_bytes(), b'local edits')
            for malformed in [page * 2, page.replace(b'MIT', b'other'), page.replace(b'</pre>', b'')]:
                with self.assertRaisesRegex(ValueError, 'FFmpeg'):
                    verify(malformed)
            with patch.object(probe, 'PATCHED_BUILD', 'changed'):
                with self.assertRaisesRegex(ValueError, 'BUILD.gn'):
                    verify()
            with patch.object(probe, 'FFMPEG_TREE', 'other'):
                with self.assertRaisesRegex(ValueError, 'tree'):
                    verify()
            config.write_bytes(config.read_bytes().replace(b'GPL 0', b'GPL 1'))
            subprocess.run(['git', '-C', source, '-c', 'core.autocrlf=false', 'add', 'chromium'], check=True)
            changed = subprocess.check_output(['git', '-C', source, 'write-tree']).decode().strip()
            with patch.object(probe, 'FFMPEG_COMMIT', changed), patch.object(probe, 'FFMPEG_TREE', changed):
                with self.assertRaisesRegex(ValueError, 'CONFIG_GPL'):
                    verify()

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
            with self.assertRaisesRegex(ValueError, 'require a Windows ZIP'):
                probe.audit_installation(self.zip, self.app, legacy_bundled_d3d=True)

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
