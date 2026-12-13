"""Audit installed Electron or test a replacement in a private runtime."""
import argparse
from contextlib import contextmanager, ExitStack
import hashlib
import html
import json
import os
from pathlib import Path
import platform
import plistlib
import shutil
import stat
import struct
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
    'SOURCES.md': '1548905817b93a1637d8cf11eb136f9ecd99e548ca42cdbcc5348241b382cebb',
    'patch-notices.txt': '1892ccb93fc135c0a089f808a1163b1777882fe20658305473ff9190706e17b0',
    'COPYING.LGPLv2.1': '246041b6ecf9bc32d718a62c57877c78b5eb397b6467e74ed7ae2626ab189c30',
    'link_with_loader_path.patch': 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238',
    'rebuild-ffmpeg.sh': '44a97124af019654e9905eac560ba2f502ac81d249f081f4244a93c16a02495a',
}
FRAMEWORK = 'Contents/Frameworks/Electron Framework.framework/Versions/A'
MAC_LIBRARY = FRAMEWORK + '/Libraries/libffmpeg.dylib'
FFMPEG_COMMIT = '9db86ce5b5b454dfc96c435f9f0723012980c37f'
FFMPEG_TREE = '92494155280ad804b8f3da29425fb0b32b6c27e4'
PATCHED_BUILD = '52271b59775f510d3fcb03dfd1b694789d92508ce2a63dba63fe18497635e2c9'
SDK_VERSION = '10.0.28000.2270'
SDK_PACKAGE = '0a4887a64d1b17128f9ffd80032f20debabf943f34eea927aac00cc46cb32879'
SDK_TERMS = 'dd07eb178e00c6bba4148457fc00ff77cd4887eb521d504186fe59c9ec8bbe62'
D3D_DLL = 'd3dcompiler_47.dll'
D3D_REDIST = 'c/Redist/D3D/x64/' + D3D_DLL
D3D_SHA256 = 'f5c95e919b4ffa1ac71049cd45b9f986d2965e6888395ca2806337985334fa56'
# Pin the matching rebuild inputs for each historical SOURCES.md.
LEGACY_D3D_MATERIALS = {
    # v1.0.5-dev.5 installation and v1.0.5-dev.7
    'f75086761de40e29aa8f622162994644fdf57565a20b59a9b7abb482d838e1e0': {
        'rebuild-ffmpeg.sh': 'a648165d15bcb83d67432f8eeacb9e9f6a1e733a1c2bf7a6ea9e61a69055582f',
    },
    # f872aef9, before the separate patch notices
    '62665b513eff548633354cc91c2e50f8fd2febd13d7a52ada8c93c19e753b6e9': {
        'rebuild-ffmpeg.sh': MATERIALS['rebuild-ffmpeg.sh'],
    },
    # c4ee17fb
    '25eccba0fb039685bb46862c688f6bc4252a93d77243c73e6452fd0a23104dd4': {
        'rebuild-ffmpeg.sh': MATERIALS['rebuild-ffmpeg.sh'],
        'patch-notices.txt': MATERIALS['patch-notices.txt'],
    },
}


def sha256(path):
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
        return digest.hexdigest()


@contextmanager
def archive_snapshot(path):
    # Pin a private snapshot, including for ditto, which takes a pathname.
    with tempfile.TemporaryDirectory(prefix='electron-archive-') as tmp, \
            (Path(tmp) / 'runtime.zip').open('x+b') as snapshot:
        digest = hashlib.sha256()
        with path.open('rb') as source:
            for block in iter(lambda: source.read(1024 * 1024), b''):
                snapshot.write(block)
                digest.update(block)
        snapshot.seek(0)
        yield digest.hexdigest(), snapshot


@contextmanager
def verified_runtime(path):
    with archive_snapshot(path) as (digest, snapshot):
        target = next((key for key, value in ARCHIVES.items() if digest == value), None)
        if not target:
            raise ValueError(f'Expected an official Electron {VERSION} runtime ZIP')
        yield target, snapshot


def verify_sdk(package, terms):
    with archive_snapshot(package) as (digest, snapshot):
        if digest != SDK_PACKAGE:
            raise ValueError(f'Expected Microsoft.Windows.SDK.CPP {SDK_VERSION} nupkg')
        with zipfile.ZipFile(snapshot) as archive:
            if hashlib.sha256(archive.read(D3D_REDIST)).hexdigest() != D3D_SHA256:
                raise ValueError(f'Unexpected SDK member: {D3D_REDIST}')
    if sha256(terms) != SDK_TERMS:
        raise ValueError('Windows SDK terms differ from the reviewed RTF')
    return dict(version=SDK_VERSION, packageSha256=digest, termsSha256=SDK_TERMS, member=D3D_REDIST)


def member_fd(path):
    if os.name == 'nt':
        import _winapi
        import msvcrt
        # FILE_SHARE_READ only. Open a reparse point itself instead of its target.
        handle = _winapi.CreateFile(str(path), _winapi.GENERIC_READ, 1, 0,
                                    _winapi.OPEN_EXISTING, 0x00200000, 0)
        try:
            return msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY | os.O_NOINHERIT)
        except OSError:
            _winapi.CloseHandle(handle)
            raise
    # Anchor each lookup to the previous directory, including Versions/A on macOS.
    with ExitStack() as dirs:
        parent = None
        for part in path.parts[:-1]:
            parent = os.open(part, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY, dir_fd=parent)
            dirs.callback(os.close, parent)
        return os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)


@contextmanager
def open_member(path):
    try:
        fd = member_fd(path)
    except OSError as error:
        raise ValueError(f'Cannot open regular file without symlinks: {path}') from error
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or (os.name == 'nt' and (
                info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT or
                path.resolve() != path or not os.path.samestat(info, path.lstat()))):
            raise ValueError(f'Expected a regular file without symlinks: {path}')
        yield stream


def read_member(path):
    with open_member(path) as stream:
        return stream.read()


def windows_runtime_sections(stream):
    # electron-builder rewrites FileVersion, ProductVersion and icons in .rsrc.
    # Compare the release's code and read-only data without running the EXE.
    def read_exact(size):
        chunk = stream.read(size)
        if len(chunk) != size:
            raise ValueError('Truncated Electron executable')
        return chunk

    dos = read_exact(64)
    offset = struct.unpack_from('<I', dos, 60)[0]
    if dos[:2] != b'MZ' or not 64 <= offset <= 1024 * 1024:
        raise ValueError('Invalid Electron executable header')
    stream.seek(offset)
    signature, machine, count, optional_size = struct.unpack('<4sHH12xH2x', read_exact(24))
    if (signature != b'PE\0\0' or machine != 0x8664 or not 1 <= count <= 96 or
            read_exact(optional_size)[:2] != b'\x0b\x02'):
        raise ValueError('Expected an x64 PE32+ Electron executable')
    sections = {}
    for _ in range(count):
        name, size, start = struct.unpack('<8s8xII16x', read_exact(40))
        name = name.rstrip(b'\0')
        if name in (b'.text', b'.rdata'):
            if name in sections or not size:
                raise ValueError('Invalid Electron executable section')
            sections[name] = (start, size)
    if len(sections) != 2:
        raise ValueError('Missing Electron executable sections')
    hashes = {}
    for name, (start, size) in sorted(sections.items(), key=lambda item: item[1][0]):
        if start < stream.tell():
            raise ValueError('Overlapping Electron executable sections')
        stream.seek(start)
        digest = hashlib.sha256()
        while size:
            block = read_exact(min(size, 1024 * 1024))
            digest.update(block)
            size -= len(block)
        hashes[name.decode('ascii')] = digest.hexdigest()
    return hashes


def verify_materials(directory, pins=MATERIALS):
    materials = {}
    for name, expected in pins.items():
        materials[name] = read_member(directory / name)
        if hashlib.sha256(materials[name]).hexdigest() != expected:
            raise ValueError(f'Electron {VERSION} material mismatch: {directory / name}')
    return materials


def verify_project(root):
    package = json.loads((root / 'package.json').read_text(encoding='utf-8'))
    lock = json.loads((root / 'package-lock.json').read_text(encoding='utf-8'))['packages']
    if package['devDependencies']['electron'] != VERSION:
        raise ValueError(f'Expected Electron {VERSION} in package.json')
    if (lock['']['devDependencies']['electron'] != VERSION or
            lock['node_modules/electron']['version'] != VERSION):
        raise ValueError(f'Expected Electron {VERSION} in package-lock.json')
    verify_materials(root.resolve() / 'vendor/electron-runtime')


def verify_ffmpeg_source(repo, target, chromium, patch):
    # Inspect the pinned Git objects, even if the user has edited the checkout.
    def git(*args, data=None):
        return subprocess.check_output(['git', '--no-replace-objects', '-C', repo, *args],
                                       input=data, env={**os.environ, 'GIT_NO_LAZY_FETCH': '1'})

    def blob(name):
        return git('cat-file', 'blob', f'{FFMPEG_COMMIT}:{name}')

    tree = git('rev-parse', '--verify', FFMPEG_COMMIT + '^{tree}').decode().strip()
    if tree != FFMPEG_TREE:
        raise ValueError('Unexpected FFmpeg tree')
    files = git('ls-tree', '-r', '--object-only', tree)
    count = len(files.splitlines())
    if not count or git('cat-file', '--batch-check=%(objecttype)', data=files) != b'blob\n' * count:
        raise ValueError('Incomplete local FFmpeg source')
    if hashlib.sha256(blob('COPYING.LGPLv2.1')).hexdigest() != MATERIALS['COPYING.LGPLv2.1']:
        raise ValueError('FFmpeg COPYING.LGPLv2.1 differs from the shipped license')
    credits = blob('CREDITS.chromium')
    title = '<span class="title">ffmpeg</span>'
    page = chromium.decode('utf-8')
    if page.count(title) != 1:
        raise ValueError('Expected a single FFmpeg entry in Chromium notices')
    entry = page.split(title)[1].split('<div class="product">')[0]
    text = entry.partition('<pre>')[2].partition('</pre>')
    if not text[1] or html.unescape(text[0]).replace('\r\n', '\n').strip() != credits.decode('utf-8').strip():
        raise ValueError('Chromium FFmpeg notice differs from CREDITS.chromium')
    platform_dir = 'mac/arm64' if target == 'darwin-arm64' else 'win/x64'
    config = blob(f'chromium/config/Chrome/{platform_dir}/config.h')
    for flag in ['GPL', 'NONFREE', 'VERSION3']:
        if f'#define CONFIG_{flag} 0'.encode() not in config.splitlines():
            raise ValueError(f'Unexpected FFmpeg CONFIG_{flag}')
    # The pinned Electron patch changes only BUILD.gn. Never modify the supplied checkout.
    with tempfile.TemporaryDirectory(prefix='electron-patch-') as scratch:
        build = Path(scratch) / 'BUILD.gn'
        build.write_bytes(blob('BUILD.gn'))
        subprocess.run(['git', '-c', 'core.autocrlf=false', 'apply', '--no-index', '-'],
                       cwd=scratch, input=patch, check=True)
        if sha256(build) != PATCHED_BUILD:
            raise ValueError('Unexpected patched FFmpeg BUILD.gn')
    return dict(commit=FFMPEG_COMMIT, tree=tree, files=count, configSha256=hashlib.sha256(config).hexdigest(),
                creditsSha256=hashlib.sha256(credits).hexdigest())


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


def check_d3d_delivery(app, legacy):
    # Include old upgrade leftovers and mixed-case names in extracted Windows
    # trees even when auditing on another OS. Never follow directory links.
    pending = [app]
    while pending:
        with os.scandir(pending.pop()) as entries:
            for entry in entries:
                if entry.name.casefold() == D3D_DLL and not (legacy and Path(entry.path) == app / D3D_DLL):
                    raise ValueError(f'Unexpected application-local {D3D_DLL}: {entry.path}')
                if entry.is_dir(follow_symlinks=False) and not (
                        os.name == 'nt' and entry.stat(follow_symlinks=False).st_file_attributes
                        & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                    pending.append(entry.path)


def audit_installation(runtime_zip, app, *, ffmpeg_source=None, windows_sdk=None, legacy_bundled_d3d=False):
    app = app.resolve()
    report = {}
    pins = MATERIALS
    with verified_runtime(runtime_zip) as (target, snapshot), zipfile.ZipFile(snapshot) as archive:
        mac = target == 'darwin-arm64'
        resources = app / ('Contents/Resources' if mac else 'resources')
        notices = resources if mac else app
        library = MAC_LIBRARY if mac else 'ffmpeg.dll'
        if archive.read('version').decode('ascii').strip() != VERSION:
            raise ValueError(f'Expected Electron {VERSION} in ZIP')
        if mac:
            if windows_sdk or legacy_bundled_d3d:
                raise ValueError('Windows SDK and legacy D3D checks require a Windows ZIP')
            info = plistlib.loads(read_member(app / FRAMEWORK / 'Resources/Info.plist'))
            if info['CFBundleVersion'] != VERSION:
                raise ValueError(f'Expected Electron Framework CFBundleVersion {VERSION}')
        else:
            with archive.open('electron.exe') as original, open_member(app / 'Scrcpy Plus.exe') as exe:
                sections = windows_runtime_sections(original)
                if windows_runtime_sections(exe) != sections:
                    raise ValueError(f'Installed executable differs from Electron {VERSION}')
            d3d = archive.read(D3D_DLL)
            if hashlib.sha256(d3d).hexdigest() != D3D_SHA256:
                raise ValueError(f'Expected the unmodified SDK x64 Redist {D3D_DLL} in ZIP')
            report['archiveD3dCompilerSha256'] = D3D_SHA256
            check_d3d_delivery(app, legacy_bundled_d3d)
            if legacy_bundled_d3d:
                if read_member(app / D3D_DLL) != d3d:
                    raise ValueError(f'Unexpected legacy {D3D_DLL}')
                sources = hashlib.sha256(read_member(resources / 'electron-runtime/SOURCES.md')).hexdigest()
                if sources not in LEGACY_D3D_MATERIALS:
                    raise ValueError('Expected reviewed legacy bundled D3D SOURCES.md')
                pins = {name: MATERIALS[name] for name in ('COPYING.LGPLv2.1', 'link_with_loader_path.patch')}
                pins.update({'SOURCES.md': sources, **LEGACY_D3D_MATERIALS[sources]})
                report['d3dCompilerSha256'] = D3D_SHA256
            report['d3dCompilerDelivery'] = 'legacy-bundled' if legacy_bundled_d3d else 'not-bundled'
            if windows_sdk:
                report['windowsSdk'] = verify_sdk(*windows_sdk)
        report['noticeSha256'] = {}
        for name, source in [('LICENSE.electron.txt', 'LICENSE'),
                             ('LICENSES.chromium.html', 'LICENSES.chromium.html')]:
            content = read_member(notices / name)
            if content != archive.read(source):
                raise ValueError(f'Installed {name} differs from {target} ZIP')
            report['noticeSha256'][name] = hashlib.sha256(content).hexdigest()
            if source == 'LICENSES.chromium.html':
                chromium = content
        official = archive.read('Electron.app/' + library if mac else library)
    materials = verify_materials(resources / 'electron-runtime', pins)
    if ffmpeg_source:
        report['ffmpegSource'] = verify_ffmpeg_source(ffmpeg_source, target, chromium,
                                                     materials['link_with_loader_path.patch'])
    installed = read_member(app / library)
    report.update(electron=VERSION, target=target, archiveSha256=ARCHIVES[target], materials=pins,
                  officialSha256=hashlib.sha256(official).hexdigest(),
                  installedSha256=hashlib.sha256(installed).hexdigest())
    if mac:
        expected, actual = normalized_mac_hashes(official, installed)
        if expected != actual:
            raise ValueError('Installed libffmpeg.dylib differs after normalizing signatures')
        report['normalizedSha256'] = actual
    else:
        if installed != official:
            raise ValueError('Installed ffmpeg.dll differs from the official Electron ZIP')
        report['executableSectionSha256'] = sections
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runtime_zip', type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('rebuilt_library', nargs='?', type=Path)
    mode.add_argument('--installed', type=Path, help='Audit a macOS .app or Windows installation directory')
    mode.add_argument('--probe-system-d3d', action='store_true',
                      help='Test Windows x64 WebGL2 with bundled and system D3DCompiler, then SwiftShader')
    parser.add_argument('--legacy-bundled-d3d', action='store_true',
                        help='Audit a historical Windows bundle that shipped the SDK DLL and its original notices')
    parser.add_argument('--windows-sdk', nargs=2, type=Path, metavar=('NUPKG', 'RTF'),
                        help='Compare the Windows Redist DLL with the pinned SDK package and check the SDK terms')
    parser.add_argument('--ffmpeg-source', type=Path, help='Check the pinned FFmpeg objects in a local Git repository')
    args = parser.parse_args()
    if (args.windows_sdk or args.ffmpeg_source or args.legacy_bundled_d3d) and not args.installed:
        parser.error('--windows-sdk, --ffmpeg-source and --legacy-bundled-d3d require --installed')
    verify_project(Path(__file__).resolve().parents[1])
    if args.installed:
        print(json.dumps(audit_installation(args.runtime_zip, args.installed,
                                            ffmpeg_source=args.ffmpeg_source, windows_sdk=args.windows_sdk,
                                            legacy_bundled_d3d=args.legacy_bundled_d3d)))
        return
    if platform.system() == 'Darwin' and platform.machine() == 'arm64':
        host = 'darwin-arm64'
        executable = Path('Electron.app/Contents/MacOS/Electron')
        library = Path('Electron.app') / MAC_LIBRARY
    elif platform.system() == 'Windows' and platform.machine().lower() in ('amd64', 'x86_64'):
        host = 'win32-x64'
        executable = Path('electron.exe')
        library = Path('ffmpeg.dll')
    else:
        parser.error('Use macOS arm64 or Windows x64 with native Python 3.11+')

    if args.probe_system_d3d and host != 'win32-x64':
        parser.error('--probe-system-d3d requires Windows x64')
    fixture = Path(__file__).resolve().with_name(
        'check-electron-d3d.mjs' if args.probe_system_d3d else 'check-electron-ffmpeg.cjs')
    with tempfile.TemporaryDirectory(prefix='electron-probe-') as scratch:
        root = Path(scratch)
        with verified_runtime(args.runtime_zip) as (target, snapshot):
            if target != host:
                parser.error(f'Expected the official Electron {VERSION} ZIP for this host')
            if host == 'darwin-arm64':
                subprocess.run(['ditto', '-x', '-k', snapshot.name, root], check=True)
            else:
                with zipfile.ZipFile(snapshot) as archive:
                    archive.extractall(root)
        variants = ('bundled', 'system', 'software') if args.probe_system_d3d else ('official', 'rebuilt')
        for variant in variants:
            if variant == 'system':
                (root / D3D_DLL).rename(root / 'disabled.dll')
            if variant == 'rebuilt':
                if sha256(root / library) == sha256(args.rebuilt_library):
                    parser.error('Expected a different library for the replacement probe')
                shutil.copyfile(args.rebuilt_library, root / library)
            if not args.probe_system_d3d:
                print(variant, library.name, sha256(root / library), flush=True)
            report = root / (variant + '.json')
            switches = ['--use-gl=angle', '--use-angle=swiftshader'] if variant == 'software' else []
            subprocess.run([root / executable, fixture, '--probe-report=' + str(report), '--probe-library=' + variant,
                            '--user-data-dir=' + str(root / ('profile-' + variant)), *switches], check=True, timeout=90)
            # Windows GUI processes can exit without forwarding console output.
            evidence = json.loads(report.read_text(encoding='utf-8'))
            if args.probe_system_d3d:
                directory = root if variant == 'bundled' else Path(os.environ['SystemRoot']) / 'System32'
                # SwiftShader may never load a D3D compiler. Reject app-local copies in either case.
                selected = Path(evidence['library']) if evidence['library'] else None
                valid = selected == directory / D3D_DLL or (variant == 'software' and selected is None)
                if not valid or evidence['color'] != [0, 255, 0, 255]:
                    raise ValueError(f'Unexpected D3DCompiler probe result for {variant}: {evidence}')
                evidence.update(variant=variant, sha256=sha256(selected) if selected else None)
            elif evidence['variant'] != variant or set(evidence['results']) != {'wav', 'flac'}:
                raise ValueError(f'Incomplete renderer report for {variant}')
            print(json.dumps(evidence), flush=True)


if __name__ == '__main__':
    main()
