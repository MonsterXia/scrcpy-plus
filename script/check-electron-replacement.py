"""Compare the original and rebuilt FFmpeg using a disposable official Electron runtime."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import zipfile


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runtime_zip', type=Path)
    parser.add_argument('rebuilt_library', type=Path)
    args = parser.parse_args()
    if platform.system() == 'Darwin' and platform.machine() == 'arm64':
        archive_hash = '896c3a50b148e89a158dca08a6996a022ddf39b23aac871e107f5b4087f8caa9'
        executable = Path('Electron.app/Contents/MacOS/Electron')
        library = Path('Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib')
    elif platform.system() == 'Windows' and platform.machine().lower() in ('amd64', 'x86_64'):
        archive_hash = 'ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47'
        executable = Path('electron.exe')
        library = Path('ffmpeg.dll')
    else:
        parser.error('Use macOS arm64 or Windows x64 with native Python 3.11+')
    if sha256(args.runtime_zip) != archive_hash:
        parser.error('Expected the official Electron 45.0.0 ZIP for this host')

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
