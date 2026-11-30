# SPDX-License-Identifier: MIT
"""Inventory selected dev.5 payloads from unpacked installers and the standalone CLI."""
import argparse
import hashlib
import tarfile
import zipfile
from pathlib import Path


def inventory(windows, mac_app, nsis, cli):
    rows = []

    def record(platform, component, member, data):
        rows.append((platform, component, member, str(len(data)), hashlib.sha256(data).hexdigest()))

    def files(platform, component, root, pattern):
        members = [f for f in root.glob(pattern) if f.is_file() and ':' not in f.name]
        if not members:
            raise ValueError(f"Missing {platform} input for {component}: {pattern}")
        for member in members:
            with member.open('rb') as stream:
                digest = hashlib.file_digest(stream, 'sha256').hexdigest()
            rows.append((platform, component, member.relative_to(root).as_posix(), str(member.stat().st_size), digest))

    for platform, root, prefix in [
        ('windows-x64', windows, 'resources/'),
        ('macos-arm64', mac_app, 'Contents/Resources/'),
    ]:
        for group, pattern in [
            ('Android server', 'android/*'), ('Android USB', 'app.asar.unpacked/node_modules/usb/prebuilds/*/*.node'),
            ('HDC', 'hdc/*'), ('Hypium', 'uitestkit_sdk/*'), ('HOScrcpy', 'native-video/*'),
            ('AirPlay', 'airplay/plus_airplay.node'), ('iOS USB', 'ios-provisioning/manifest.json'),
            ('iOS USB', 'ios-provisioning/device/ios-device' + ('.exe' if platform == 'windows-x64' else '')),
            ('iOS USB', 'ios-provisioning/THIRD_PARTY_NOTICES.txt'), ('iOS signer', 'ios-provisioning/ios-sign*'),
            ('WDA', 'ios-provisioning/WDA.ipa'), ('Desktop', 'app.asar'),
        ]:
            files(platform, group, root, prefix + pattern)
        archive = prefix + 'ios-provisioning/WDA.ipa'
        with zipfile.ZipFile(root / archive) as ipa:
            for info in ipa.infolist():
                if info.is_dir():
                    continue
                # Keep embedded executable code, symbols, and bundle metadata.
                data = ipa.read(info)
                if data[:4].hex() in {'cffaedfe', 'feedfacf', 'cafebabe', 'cefaedfe'} or info.filename.endswith('/Info.plist'):
                    record(platform, 'WDA nested', archive + '!/' + info.filename, data)

    files('windows-x64', 'Electron', windows, '*.dll')
    files('windows-x64', 'Electron', windows, 'LICENSE*')
    files('windows-x64', 'Electron', windows, 'Scrcpy Plus.exe')
    files('windows-x64', 'Frozen PyAV', windows, 'resources/ios-provisioning/device/_internal/av.libs/*.dll')
    files('macos-arm64', 'Electron', mac_app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework')
    files('macos-arm64', 'Electron', mac_app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/*.dylib')
    files('windows-x64', 'NSIS outer', nsis, '$PLUGINSDIR/*.dll')
    files('windows-x64', 'NSIS outer', nsis, '$R0/*.exe')
    with tarfile.open(cli, 'r:gz') as package:
        for info in package:
            if info.isfile():
                record('cli', 'CLI', info.name, package.extractfile(info).read())
    return sorted(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('windows', 'mac_app', 'nsis', 'cli'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    rows = inventory(args.windows, args.mac_app, args.nsis, args.cli)
    print('platform\tcomponent\tmember\tbytes\tsha256')
    for row in rows:
        print('\t'.join(row))
