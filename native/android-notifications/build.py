# SPDX-License-Identifier: MIT
"""Build and inspect the companion APK offline, without signing or installing."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
WINDOWS = sys.platform == 'win32'


def run(folder, name, *args):
    exe = folder / (name + ('.exe' if WINDOWS else ''))
    return subprocess.run([exe, *args], check=True, stdout=subprocess.PIPE, timeout=120).stdout


def build(work, output, check):
    home = Path.home()
    default = (home / 'Library/Android/sdk' if sys.platform == 'darwin' else
               home / 'AppData/Local/Android/Sdk' if WINDOWS else home / 'Android/Sdk')
    sdk = Path(os.getenv('ANDROID_HOME') or os.getenv('ANDROID_SDK_ROOT') or default)
    jar = sdk / 'platforms/android-36/android.jar'
    tools = max((p for p in (sdk / 'build-tools').glob('36.*') if re.fullmatch(r'36\.\d+\.\d+', p.name)),
                key=lambda p: tuple(map(int, p.name.split('.'))), default=None)
    if not jar.is_file() or not tools:
        raise SystemExit('Install Android SDK Platform 36 and Build Tools 36.x')
    jdk = (Path(os.environ['JAVA_HOME']) / 'bin' if os.getenv('JAVA_HOME')
           else Path(shutil.which('javac') or 'javac').parent)
    classes, dex, generated = work / 'classes', work / 'dex', work / 'generated'
    for directory in [classes, dex, generated]:
        directory.mkdir()
    if check:
        source = sdk / 'sources/android-36'
        if not source.is_dir():
            raise SystemExit('Install Sources for Android 36 for the offline checks')
        run(jdk, 'javac', '--release', '11', '-encoding', 'UTF-8', '-d', work,
            source / 'android/ravenwood/annotation/RavenwoodKeepWholeClass.java',
            source / 'com/android/internal/util/StringPool.java',
            *(source / 'android/util' / (name + '.java') for name in
              ['JsonScope', 'JsonToken', 'JsonReader', 'MalformedJsonException']),
            HERE / 'src/Request.java', HERE / 'src/Events.java', HERE / 'src/Session.java',
            HERE / 'test/Check.java')
        print(run(jdk, 'java', '-ea', '-cp', work, 'io.scrcpyplus.notifications.Check').decode().strip())
    raw, apk = work / 'raw.apk', work / 'unsigned.apk'
    res = work / 'resources.zip'
    run(tools, 'aapt2', 'compile', '--dir', HERE / 'res', '-o', res)
    run(tools, 'aapt2', 'link', '--manifest', HERE / 'AndroidManifest.xml', '-I', jar,
        '--java', generated, '-o', raw, res)
    run(jdk, 'javac', '--release', '11', '-encoding', 'UTF-8', '-classpath', jar, '-d', classes,
        *sorted(generated.rglob('*.java')), *sorted((HERE / 'src').glob('*.java')))
    run(jdk, 'java', '-cp', tools / 'lib/d8.jar', 'com.android.tools.r8.D8',
        '--min-api', '28', '--lib', jar, '--output', dex, *sorted(classes.rglob('*.class')))
    with zipfile.ZipFile(raw, 'a') as archive:
        archive.write(dex / 'classes.dex', 'classes.dex')
    run(tools, 'zipalign', '4', raw, apk)
    run(tools, 'zipalign', '-c', '4', apk)
    info = run(tools, 'aapt2', 'dump', 'badging', apk)
    if (b"name='io.scrcpyplus.notifications'" not in info or b"uses-permission" in info
            or b'application-debuggable' in info or b"provides-component:'notification-listener'" not in info
            or not re.search(rb"(?m)^(?:minSdkVersion|sdkVersion):'28'", info)
            or b"targetSdkVersion:'36'" not in info):
        raise SystemExit('Unexpected APK metadata or permissions')
    output.parent.mkdir(parents=True, exist_ok=True)
    with apk.open('rb') as source, output.open('xb') as destination:
        shutil.copyfileobj(source, destination)
    print('Unsigned companion APK:', output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Run host tests with SDK 36 sources')
    parser.add_argument('output', type=Path, help='A new unsigned APK path')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='sp-notification-build-') as scratch:
        build(Path(scratch), args.output, args.check)
