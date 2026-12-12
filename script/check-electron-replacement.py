"""Check installed FFmpeg against official Electron or probe a rebuilt library."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import tempfile
import zipfile


VERSION = '45.0.0'
ARCHIVES = {
    'darwin-arm64': '896c3a50b148e89a158dca08a6996a022ddf39b23aac871e107f5b4087f8caa9',
    'win32-x64': 'ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47',
}
# Keep a reviewed baseline independent of both the checkout and the packaged copies.
MATERIALS = {
    'SOURCES.md': 'f75086761de40e29aa8f622162994644fdf57565a20b59a9b7abb482d838e1e0',
    'COPYING.LGPLv2.1': '246041b6ecf9bc32d718a62c57877c78b5eb397b6467e74ed7ae2626ab189c30',
    'link_with_loader_path.patch': 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238',
    'rebuild-ffmpeg.sh': 'a648165d15bcb83d67432f8eeacb9e9f6a1e733a1c2bf7a6ea9e61a69055582f',
}
FRAMEWORK = 'Contents/Frameworks/Electron Framework.framework/Versions/A'
MAC_LIBRARY = FRAMEWORK + '/Libraries/libffmpeg.dylib'


def sha256(path):
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
        return digest.hexdigest()


def read_member(path):
    # The pinned paths use Versions/A directly, never a framework alias.
    if not path.is_file() or path.resolve() != path:
        raise ValueError(f'Expected a regular file without symlinks: {path}')
    return path.read_bytes()


def verify_materials(directory):
    for name, expected in MATERIALS.items():
        if hashlib.sha256(read_member(directory / name)).hexdigest() != expected:
            raise ValueError(f'Electron {VERSION} material mismatch: {directory / name}')


def verify_project(root):
    package = json.loads((root / 'package.json').read_text(encoding='utf-8'))
    lock = json.loads((root / 'package-lock.json').read_text(encoding='utf-8'))['packages']
    if package['devDependencies']['electron'] != VERSION:
        raise ValueError(f'Expected Electron {VERSION} in package.json')
    if (lock['']['devDependencies']['electron'] != VERSION or
            lock['node_modules/electron']['version'] != VERSION):
        raise ValueError(f'Expected Electron {VERSION} in package-lock.json')
    verify_materials(root.resolve() / 'vendor/electron-runtime')


def normalized_mac_hashes(official, installed):
    # Removing the signature alone leaves __LINKEDIT.vmsize dependent on its size.
    # Re-sign only private copies with the same identifier and compare entire files.
    with tempfile.TemporaryDirectory(prefix='electron-signatures-') as scratch:
        hashes = []
        for name, content in [('official', official), ('installed', installed)]:
            copy = Path(scratch) / name
            copy.write_bytes(content)
            subprocess.run(['codesign', '--verify', '--strict', copy], check=True)
            subprocess.run(['codesign', '--remove-signature', copy], check=True)
            subprocess.run(['codesign', '--sign', '-', '--timestamp=none', '--identifier', 'ffmpeg', copy],
                           check=True)
            hashes.append(sha256(copy))
        return hashes


def audit_installation(runtime_zip, app):
    digest = sha256(runtime_zip)
    target = next((key for key, value in ARCHIVES.items() if digest == value), None)
    if not target:
        raise ValueError(f'Expected an official Electron {VERSION} runtime ZIP')
    app = app.resolve()
    mac = target == 'darwin-arm64'
    resources = app / ('Contents/Resources' if mac else 'resources')
    notices = resources if mac else app
    library = MAC_LIBRARY if mac else 'ffmpeg.dll'
    with zipfile.ZipFile(runtime_zip) as archive:
        if archive.read('version').decode('ascii').strip() != VERSION:
            raise ValueError(f'Expected Electron {VERSION} in ZIP')
        if mac:
            info = plistlib.loads(read_member(app / FRAMEWORK / 'Resources/Info.plist'))
            if info['CFBundleVersion'] != VERSION:
                raise ValueError(f'Expected Electron Framework CFBundleVersion {VERSION}')
        for name, source in [('LICENSE.electron.txt', 'LICENSE'),
                             ('LICENSES.chromium.html', 'LICENSES.chromium.html')]:
            if read_member(notices / name) != archive.read(source):
                raise ValueError(f'Installed {name} differs from {target} ZIP')
        official = archive.read('Electron.app/' + library if mac else library)
    verify_materials(resources / 'electron-runtime')
    installed = read_member(app / library)
    report = dict(electron=VERSION, target=target, archiveSha256=digest, materials=MATERIALS,
                  officialSha256=hashlib.sha256(official).hexdigest(),
                  installedSha256=hashlib.sha256(installed).hexdigest())
    if mac:
        expected, actual = normalized_mac_hashes(official, installed)
        if expected != actual:
            raise ValueError('Installed libffmpeg.dylib differs after normalizing signatures')
        report['normalizedSha256'] = actual
    elif installed != official:
        raise ValueError('Installed ffmpeg.dll differs from the official Electron ZIP')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runtime_zip', type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('rebuilt_library', nargs='?', type=Path)
    mode.add_argument('--installed', type=Path, help='Audit a macOS .app or Windows installation directory')
    args = parser.parse_args()
    verify_project(Path(__file__).resolve().parents[1])
    if args.installed:
        print(json.dumps(audit_installation(args.runtime_zip, args.installed)))
        return
    if platform.system() == 'Darwin' and platform.machine() == 'arm64':
        archive_hash = ARCHIVES['darwin-arm64']
        executable = Path('Electron.app/Contents/MacOS/Electron')
        library = Path('Electron.app') / MAC_LIBRARY
    elif platform.system() == 'Windows' and platform.machine().lower() in ('amd64', 'x86_64'):
        archive_hash = ARCHIVES['win32-x64']
        executable = Path('electron.exe')
        library = Path('ffmpeg.dll')
    else:
        parser.error('Use macOS arm64 or Windows x64 with native Python 3.11+')
    if sha256(args.runtime_zip) != archive_hash:
        parser.error(f'Expected the official Electron {VERSION} ZIP for this host')

    fixture = Path(__file__).resolve().with_name('check-electron-ffmpeg.cjs')
    with tempfile.TemporaryDirectory(prefix='electron-ffmpeg-') as scratch:
        root = Path(scratch)
        if platform.system() == 'Darwin':
            subprocess.run(['ditto', '-x', '-k', args.runtime_zip, root], check=True)
        else:
            with zipfile.ZipFile(args.runtime_zip) as archive:
                archive.extractall(root)
        for variant in ('official', 'rebuilt'):
            if variant == 'rebuilt':
                if sha256(root / library) == sha256(args.rebuilt_library):
                    parser.error('Expected a different library for the replacement probe')
                shutil.copyfile(args.rebuilt_library, root / library)
            print(variant, library.name, sha256(root / library), flush=True)
            report = root / (variant + '.json')
            subprocess.run([root / executable, fixture, '--probe-report=' + str(report), '--probe-library=' + variant,
                            '--user-data-dir=' + str(root / ('profile-' + variant))], check=True, timeout=90)
            # Windows GUI processes can exit without forwarding console output.
            evidence = json.loads(report.read_text(encoding='utf-8'))
            if evidence['variant'] != variant or set(evidence['results']) != {'wav', 'flac'}:
                raise ValueError(f'Incomplete renderer report for {variant}')
            print(json.dumps(evidence), flush=True)


if __name__ == '__main__':
    main()
