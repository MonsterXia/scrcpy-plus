# SPDX-License-Identifier: MIT
"""Build the offline fixtures. No device discovery or installation."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

HERE = Path(__file__).resolve().parent
APPS = json.loads((HERE / 'apps.json').read_bytes())
WINDOWS = sys.platform == 'win32'
VERSION = '1.0.'
PAGES = ('one.html', 'two.html')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, cwd=None, env=None, timeout=120):
    result = subprocess.run([str(arg) for arg in args], env=env, cwd=cwd,
                            capture_output=True, timeout=timeout)
    # Compiler output can include provisioning identities and signing material.
    if result.returncode:
        raise ValueError(f'{Path(args[0]).name} failed ({result.returncode})')
    return result.stdout


def write_json(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')


def tool(folder, name):
    file = folder / (name + ('.exe' if WINDOWS else ''))
    require(file.is_file(), f'{name} not found, check SDK / JDK configuration')
    return file


def android(work, output, bundle, unsigned):
    home = Path.home()
    default = (home / 'Library/Android/sdk' if sys.platform == 'darwin' else
               home / 'AppData/Local/Android/Sdk' if WINDOWS else home / 'Android/Sdk')
    sdk = Path(os.getenv('ANDROID_HOME') or os.getenv('ANDROID_SDK_ROOT') or default)
    platform = os.getenv('ANDROID_PLATFORM') or '35'
    require(re.fullmatch(r'[1-9][0-9]*(?:\.[0-9]+)?', platform),
            'Set ANDROID_PLATFORM to an SDK platform number such as 35 or 36')
    jar = sdk / 'platforms' / f'android-{platform}' / 'android.jar'
    require(jar.is_file(), f'Set ANDROID_HOME and install platforms;android-{platform}')
    tools = sdk / 'build-tools'
    versions = [p.name for p in tools.glob('*') if re.fullmatch(r'\d+\.\d+\.\d+', p.name)]
    version = os.getenv('SP_ANDROID_BUILD_TOOLS') or max(
        versions, key=lambda v: tuple(map(int, v.split('.'))), default=None)
    require(version and version in versions, 'Install Android SDK build-tools or set SP_ANDROID_BUILD_TOOLS')
    tools = tools / version
    javac = shutil.which('javac')
    require(os.getenv('JAVA_HOME') or javac, 'Set JAVA_HOME to JDK 17 or later')
    jdk = Path(os.environ['JAVA_HOME']) / 'bin' if os.getenv('JAVA_HOME') else Path(javac).parent
    java, javac = tool(jdk, 'java'), tool(jdk, 'javac')
    aapt = tool(tools, 'aapt2')
    classes, dex = work / 'classes', work / 'dex'
    classes.mkdir()
    dex.mkdir()
    run(javac, '--release', '8', '-encoding', 'UTF-8', '-classpath', jar,
        '-d', classes, HERE / 'android/MainActivity.java')
    run(java, '-cp', tools / 'lib/d8.jar', 'com.android.tools.r8.D8', '--lib', jar,
        '--min-api', 26, '--output', dex, *classes.rglob('*.class'))
    store = work / 'fixture.p12'
    signing = dict(os.environ, SP_TEST_PASS=secrets.token_hex(24))
    if not unsigned:
        run(tool(jdk, 'keytool'), '-genkeypair', '-keystore', store, '-alias', 'fixture',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '365', '-dname', 'CN=SP Check',
            '-storepass:env', 'SP_TEST_PASS', '-keypass:env', 'SP_TEST_PASS', env=signing)
    source = (HERE / 'android/AndroidManifest.xml').read_text(encoding='utf-8')
    for n, target in enumerate(output):
        manifest = work / 'AndroidManifest.xml'
        manifest.write_text(source.replace('versionCode="1"', f'versionCode="{n+1}"')
                            .replace('versionName="1.0.0"', f'versionName="{VERSION}{n}"'),
                            encoding='utf-8')
        raw, aligned = work / 'raw.apk', work / 'aligned.apk'
        run(aapt, 'link', '--manifest', manifest, '-A', HERE / 'shared', '-I', jar, '-o', raw)
        with zipfile.ZipFile(raw, 'a') as archive:
            archive.write(dex / 'classes.dex', 'classes.dex')
        run(tool(tools, 'zipalign'), '-f', '4', raw, aligned)
        if unsigned:
            aligned.replace(target)
        else:
            signer = (java, '-jar', tools / 'lib/apksigner.jar')
            run(*signer, 'sign', '--ks', store, '--ks-pass', 'env:SP_TEST_PASS',
                '--ks-key-alias', 'fixture', '--v4-signing-enabled', 'false',
                '--out', target, aligned, env=signing)
            run(*signer, 'verify', target)
        info = run(aapt, 'dump', 'badging', target)
        require(f"name='{bundle}' versionCode='{n+1}' versionName='{VERSION}{n}'".encode() in info
                and (bundle + '.MainActivity').encode() in info and b'SP Check' in info
                and b'uses-permission:' not in info, 'APK metadata / permissions mismatch')


def ios(work, output, bundle, unsigned):
    require(sys.platform == 'darwin', 'iOS requires macOS with Xcode')
    env = dict(os.environ, TMPDIR=str(work))
    flags = ['CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO']
    if not unsigned:
        team = env.get('SP_IOS_TEAM', '')
        require(re.fullmatch('[A-Z0-9]{10}', team), 'Set SP_IOS_TEAM or use --unsigned')
        flags = [f'DEVELOPMENT_TEAM={team}', 'CODE_SIGN_STYLE=Automatic',
                 'CODE_SIGN_IDENTITY=Apple Development']
    for file in ('Main.m', 'Info.plist', 'SPCheck.xcodeproj/project.pbxproj'):
        (work / file).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(HERE / 'ios' / file, work / file)
    # No provisioning, device registration, dependency fetching or automatic login.
    run('xcrun', 'xcodebuild', '-project', 'SPCheck.xcodeproj', '-scheme', 'SPCheck',
        '-configuration', 'Debug', '-destination', 'generic/platform=iOS',
        '-derivedDataPath', work / 'DerivedData', '-disableAutomaticPackageResolution',
        '-skipPackageUpdates', *flags, 'build', cwd=work, env=env, timeout=240)
    app = work / 'Payload/SPCheck.app'
    shutil.copytree(work / 'DerivedData/Build/Products/Debug-iphoneos/SPCheck.app',
                    app, symlinks=True)
    require(not any(p.is_symlink() for p in app.rglob('*')), 'Unexpected symlink in iOS app')
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    require(info['CFBundleIdentifier'] == bundle and info['CFBundleDisplayName'] == 'SP Check'
            and info['CFBundleShortVersionString'] == VERSION + '0'
            and info['DTPlatformName'] == 'iphoneos', 'iOS app metadata mismatch')
    if not unsigned:
        run('codesign', '--verify', '--strict', app)
        profile = plistlib.loads(run('security', 'cms', '-D', '-i', app / 'embedded.mobileprovision'))
        require(team in profile['TeamIdentifier'] and profile.get('ProvisionedDevices')
                and profile['Entitlements'].get('get-task-allow'), 'Expected a development profile')
    with zipfile.ZipFile(output[0], 'x', compression=zipfile.ZIP_DEFLATED) as archive:
        for entry in [app.parent, app, *sorted(app.rglob('*'))]:
            archive.write(entry, entry.relative_to(work))


def harmony_project(root, bundle, n, unsigned):
    """Create a minimal stage-mode project inside the private build directory."""
    source = HERE / 'harmony'
    profile = json.loads((source / 'build-profile.json5').read_bytes())
    if not unsigned:
        path = Path(os.getenv('SP_HARMONY_PROFILE', ''))
        require(path.is_absolute() and path.is_file(),
                'Set SP_HARMONY_PROFILE to a local build-profile.json5 or use --unsigned')
        # Import only the signing entry. Do not build another project's code or plugins.
        configs = json.loads(path.read_bytes())['app']['signingConfigs']
        selected = [item for item in configs if item['name'] == 'default']
        require(len(selected) == 1, 'Expected one default signing configuration')
        profile['app']['signingConfigs'] = selected
        profile['app']['products'][0]['signingConfig'] = 'default'
    write_json(root / 'build-profile.json5', profile)
    write_json(root / 'hvigor/hvigor-config.json5', {
        'modelVersion': '5.0.0', 'properties': {'hvigor.dependency.useNpm': True},
        'dependencies': {}})
    write_json(root / 'entry/build-profile.json5',
               {'apiType': 'stageMode', 'buildOption': {}, 'targets': [{'name': 'default'}]})
    for folder, task in [(root, 'appTasks'), (root / 'entry', 'hapTasks')]:
        pkg = {'name': 'entry', 'version': VERSION + str(n), 'dependencies': {}}
        if folder == root:
            pkg.update(name='sp-check', modelVersion='5.0.0', devDependencies={})
        write_json(folder / 'oh-package.json5', pkg)
        (folder / 'hvigorfile.ts').write_text(
            f"import {{ {task} }} from '@ohos/hvigor-ohos-plugin';\n"
            f"export default {{ system: {task}, plugins: [] }};\n", encoding='utf-8')
    write_json(root / 'AppScope/app.json5', {'app': {
        'bundleName': bundle, 'vendor': 'scrcpyplus', 'versionName': VERSION + str(n),
        'versionCode': 1000000 + n, 'icon': '$media:app_icon', 'label': '$string:app_name'}})
    base = root / 'AppScope/resources/base'
    write_json(base / 'element/string.json', {'string': [{'name': 'app_name', 'value': 'SP Check'}]})
    (base / 'media').mkdir()
    shutil.copyfile(source / 'app_icon.svg', base / 'media/app_icon.svg')
    main = root / 'entry/src/main'
    write_json(main / 'resources/base/profile/main_pages.json', {'src': ['pages/Index']})
    write_json(main / 'resources/base/element/color.json',
               {'color': [{'name': 'start_window_background', 'value': '#F6F9FC'}]})
    shutil.copyfile(source / 'module.json5', main / 'module.json5')
    for folder, name in [('entryability', 'EntryAbility.ets'), ('pages', 'Index.ets')]:
        (main / 'ets' / folder).mkdir(parents=True)
        shutil.copyfile(source / name, main / 'ets' / folder / name)
    shutil.copytree(HERE / 'shared', main / 'resources/rawfile')


def harmony(work, output, bundle, unsigned):
    home = Path(os.getenv('DEVECO_HOME', '/Applications/DevEco-Studio.app/Contents'))
    tools = home / 'tools'
    node = tools / 'node'
    java = home / ('jbr/Contents/Home' if sys.platform == 'darwin' else 'jbr')
    sdk = Path(os.getenv('DEVECO_SDK_HOME', home / 'sdk'))
    require((tools / 'hvigor/bin/hvigorw.js').is_file(),
            'Set DEVECO_HOME to the folder containing tools, jbr and sdk')
    node_bin = node if WINDOWS else node / 'bin'
    paths = [java / 'bin', node_bin, tools / 'hvigor/bin', tools / 'ohpm/bin']
    env = dict(os.environ, NODE_HOME=str(node), JAVA_HOME=str(java), DEVECO_SDK_HOME=str(sdk),
               PATH=os.pathsep.join([*map(str, paths), os.environ['PATH']]))
    for n, target in enumerate(output):
        root = work / f'project-{n}'
        harmony_project(root, bundle, n, unsigned)
        run(tool(node_bin, 'node'), tools / 'hvigor/bin/hvigorw.js', 'assembleHap',
            '-p', 'product=default', '-p', 'buildMode=debug', '--no-daemon', '--no-parallel',
            cwd=root, env=env, timeout=300)
        suffix = 'unsigned' if unsigned else 'signed'
        built = root / f'entry/build/default/outputs/default/entry-default-{suffix}.hap'
        require(built.is_file(), f'Missing {suffix} HAP')
        shutil.copyfile(built, target)
        with zipfile.ZipFile(target) as archive:
            meta = json.loads(archive.read('module.json'))
            require(meta['app']['bundleName'] == bundle
                    and meta['app']['versionName'] == VERSION + str(n)
                    and meta['app']['versionCode'] == 1000000 + n
                    and not meta['module'].get('requestPermissions')
                    and meta['module']['mainElement'] == 'EntryAbility', 'HAP metadata mismatch')
        if not unsigned:
            sign = (tool(java / 'bin', 'java'), '-jar',
                    sdk / 'default/openharmony/toolchains/lib/hap-sign-tool.jar')
            run(*sign, 'verify-app', '-inFile', target, '-outCertChain', root / 'signer.cer',
                '-outProfile', root / 'signer.p7b', cwd=root)
            run(*sign, 'verify-profile', '-inFile', root / 'signer.p7b',
                '-outFile', root / 'profile.json', cwd=root)
            data = json.loads((root / 'profile.json').read_bytes())
            info = data.get('content', data.get('profile', data))
            if isinstance(info, str):
                info = json.loads(info)
            require(info['type'] == 'debug' and info['bundle-info']['bundle-name'] == bundle
                    and int(info['validity']['not-before']) <= time.time() <= int(info['validity']['not-after'])
                    and info['debug-info']['device-ids'], 'Expected a matching debug profile')


def build(platform, unsigned):
    spec = APPS[platform]
    bundle = spec['bundle']
    if platform == 'harmony':
        bundle = os.getenv('SP_HARMONY_BUNDLE', bundle)
        require(bundle in (spec['bundle'], spec['alternateBundle']), 'Unsupported Harmony test bundle')
    dest = HERE.parents[1] / '.device-regression' / ('unsigned' if unsigned else 'apps') / platform
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='sp-check-') as tmp:
        work = Path(tmp)
        count = 1 if platform == 'ios' else 2
        output = [work / f"SPCheck-{VERSION}{n}.{spec['extension']}" for n in range(count)]
        print(f'Building {platform} ({"unsigned" if unsigned else "local development"})', flush=True)
        try:
            {'android': android, 'harmony': harmony, 'ios': ios}[platform](work, output, bundle, unsigned)
        except ValueError as error:
            if ' failed (' in str(error):
                hint = {'ios': 'DEVELOPER_DIR and existing Xcode development team / profile',
                        'android': 'ANDROID_HOME, build-tools and JDK',
                        'harmony': 'DEVECO_HOME, SDK, Hvigor cache and signing config'}
                raise ValueError(f'{error}. Check {hint[platform]}') from error
            raise
        receipt = {'platform': platform, 'bundle': bundle, 'signed': not unsigned, 'packages': []}
        for n, file in enumerate(output):
            with zipfile.ZipFile(file) as archive:
                require(archive.testzip() is None, 'Corrupt test package')
                if platform == 'ios':
                    require(archive.getinfo('Payload/SPCheck.app/SPCheck').external_attr >> 16 & 0o111,
                            'Missing executable')
                else:
                    for name in PAGES:
                        matches = [p for p in archive.namelist() if p.endswith('/' + name)]
                        require(len(matches) == 1 and archive.read(matches[0]) ==
                                (HERE / 'shared' / name).read_bytes(), 'Offline page mismatch')
            receipt['packages'].append({'name': file.name, 'version': VERSION + str(n),
                                        'sha256': hashlib.sha256(file.read_bytes()).hexdigest()})
        write_json(work / 'manifest.json', receipt)
        # Stage on the destination filesystem. Publish the receipt last so a
        # reader cannot accept a partial set after an interrupted build.
        with tempfile.TemporaryDirectory(dir=dest) as staging:
            for file in [*output, work / 'manifest.json']:
                temp = Path(staging) / file.name
                shutil.copyfile(file, temp)
                temp.replace(dest / file.name)
        print(f'Verified {count} package(s) in {dest.relative_to(HERE.parents[1])}')


def main():
    require(sys.version_info >= (3, 9), 'Python 3.9 or later required')
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--platform', choices=APPS, action='append', help='Repeat to select several platforms')
    parser.add_argument('--unsigned', action='store_true', help='Compile without accessing signing identities')
    args = parser.parse_args()
    for platform in dict.fromkeys(args.platform or APPS):
        build(platform, args.unsigned)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, subprocess.TimeoutExpired, zipfile.BadZipFile) as error:
        print('Build stopped:', str(error) if isinstance(error, ValueError) else type(error).__name__,
              file=sys.stderr)
        sys.exit(1)
