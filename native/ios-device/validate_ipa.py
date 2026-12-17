"""Validate a preinstalled unsigned WDA IPA without extracting it."""

import argparse
import hashlib
import plistlib
import zipfile

from package_wda import WDA_BUILD


RUNNER = 'Payload/WebDriverAgentRunner-Runner.app/'
TEST = RUNNER + 'PlugIns/WebDriverAgentRunner.xctest/'
BROADCAST = RUNNER + 'PlugIns/WebDriverAgentBroadcast.appex/'
RUNNER_ID = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner'

# Primary icons emitted by actool for the pinned Xcode 27.2 unsigned build.
PRIMARY_ICON_FILES = {
    'CFBundleIcons': ['AppIcon60x60'],
    'CFBundleIcons~ipad': ['AppIcon60x60', 'AppIcon76x76'],
}
ICON_SHA256 = {
    'AppIcon60x60@2x.png': '499aaff49d9b4073d9b4c9425872c1da10c6b8e3d1fc44c5fbb6bd01af3557f0',
    'AppIcon76x76@2x~ipad.png': 'f52e45ce2adc6dbf2cb95474a9de60ab24526707e62be571861e85a9a242de66',
}


def read_required(archive, path):
    try:
        return archive.read(path)
    except KeyError as exc:
        raise ValueError(f'Missing {path}') from exc


def check_primary_icons(prefix, info):
    for key, files in PRIMARY_ICON_FILES.items():
        icons = info.get(key)
        primary = icons.get('CFBundlePrimaryIcon') if isinstance(icons, dict) else None
        path = f'{prefix}Info.plist: {key}.CFBundlePrimaryIcon'
        if not isinstance(primary, dict):
            raise ValueError(f'Missing or invalid {path}')
        if primary.get('CFBundleIconName') != 'AppIcon':
            raise ValueError(f'{path}: expected CFBundleIconName AppIcon')
        if primary.get('CFBundleIconFiles') != files:
            raise ValueError(f'{path}: expected CFBundleIconFiles {files}')


def check_branding(archive, runner, test):
    broadcast = plistlib.loads(read_required(archive, BROADCAST + 'Info.plist'))
    for prefix, info, expected in ((RUNNER, runner, 'Scrcpy Plus'),
                                   (TEST, test, 'Scrcpy Plus'),
                                   (BROADCAST, broadcast, 'Scrcpy Plus Broadcast')):
        if info.get('CFBundleDisplayName') != expected:
            raise ValueError(f'{prefix}Info.plist: expected CFBundleDisplayName {expected!r}')
        if info.get('CFBundleVersion') != WDA_BUILD:
            raise ValueError(f'{prefix}Info.plist: expected CFBundleVersion {WDA_BUILD!r}')
    if broadcast.get('CFBundleIdentifier') != RUNNER_ID + '.broadcast':
        raise ValueError('Unexpected broadcast bundle')
    extension = broadcast.get('NSExtension')
    if (not isinstance(extension, dict)
            or extension.get('NSExtensionPointIdentifier') != 'com.apple.broadcast-services-upload'):
        raise ValueError(f'{BROADCAST}Info.plist: unexpected NSExtensionPointIdentifier')

    for prefix, info in ((RUNNER, runner), (TEST, test), (BROADCAST, broadcast)):
        check_primary_icons(prefix, info)
    for name in (*ICON_SHA256, 'Assets.car'):
        data = read_required(archive, RUNNER + name)
        for prefix in (TEST, BROADCAST):
            if data != read_required(archive, prefix + name):
                raise ValueError(f'{prefix}{name} differs from Runner')
        if name == 'Assets.car':
            # The catalog layout varies with the build target. Check the source
            # filename embedded by actool to detect a stale upstream catalog.
            if not data.startswith(b'BOMStore') or b'scrcpy-plus-1024.png\0' not in data:
                raise ValueError('Missing Scrcpy Plus icon in Assets.car')
            if b'icon-1024.png\0' in data:
                raise ValueError('Upstream icon still present in Assets.car')
        elif hashlib.sha256(data).hexdigest() != ICON_SHA256[name]:
            raise ValueError(f'Unexpected Scrcpy Plus icon SHA-256 for {name}')


def validate(ipa, *, require_branding=False):
    with zipfile.ZipFile(ipa) as archive:
        names = archive.namelist()
        if len(set(name.rstrip('/') for name in names)) != len(names):
            raise ValueError('Duplicate WDA archive entries')
        for name in names:
            parts = name.split('/')
            if name.startswith(RUNNER + 'Frameworks/XC') and parts[3].endswith('.framework'):
                raise ValueError('Preinstalled WDA must use on-device XCTest frameworks')
            if (name.startswith('/') or '..' in parts or name.endswith('embedded.mobileprovision')
                    or any(part.startswith('._') or part == '__MACOSX' for part in parts)):
                raise ValueError('Unsafe or signed WDA archive')
        runner = plistlib.loads(read_required(archive, RUNNER + 'Info.plist'))
        if runner.get('CFBundleIdentifier') != RUNNER_ID:
            raise ValueError('Unexpected Runner')
        test = plistlib.loads(read_required(archive, TEST + 'Info.plist'))
        if test.get('CFBundleIdentifier') != RUNNER_ID + '.tests':
            raise ValueError('Unexpected XCTest bundle')
        if require_branding:
            check_branding(archive, runner, test)
        elif not any(name.endswith('WebDriverAgentBroadcast.appex/Info.plist') for name in names):
            raise ValueError('Missing broadcast extension')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ipa')
    parser.add_argument('--require-branding', action='store_true',
                        help='require Scrcpy Plus display names and compiled icons')
    args = parser.parse_args()
    validate(args.ipa, require_branding=args.require_branding)
