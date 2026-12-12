"""Locate and verify iOS developer images. These synchronous APIs do no device I/O."""
import hashlib
import os
import plistlib
import re
import shutil
import ssl
import stat
import sys
import tempfile
import time
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from xml.parsers.expat import ExpatError


# See docs/maintenance/ios-ddi-images.md. Pin the split manifests themselves as
# well as their SHA-384 payload digests. Never take download paths from a plist.
_REVISION = 'a9ae4c1c47105d195d860badf04c0e2a835b99d8'
_BASE = f'https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/{_REVISION}'
_MANIFEST = 'BuildManifest.plist'
_PERSONALIZED = 'Xcode_iOS_DDI_Personalized'
_CRYPTEX = 'Xcode_iOS_DDI_Cryptex'
_PINS = {
    _PERSONALIZED: {
        _MANIFEST: '3c4eee2be4a0a853044dc32dbbd62699302b1dfd317aaf4f1cf36368b7639bb0',
        'Image.dmg': '070de37b20d5efed636b4e98cd15c511a5e1a3b2b22408d649f7ebbb62e09964e357ded59b0e3bf2b04599e9a38df092',
        'Image.dmg.trustcache': '72c209155acb3c693f070441b49389a5af073ff4e4877b6550517bc672306be5701cdf4659d45df20f8d948c06b90322',
    },
    _CRYPTEX: {
        _MANIFEST: '537391eb2f37e604fc693f422c1568af97220067853e663391ba3e8258569d6e',
        'Image.dmg': 'bfc0f37b6aced0dac290b870c7813eb4b2656acaa3e69238ab6af24caeb52581190dd3011f622f61a8f06a31d8ad04a7',
        'Image.dmg.trustcache': 'b6a8bbadbd2f90a09215fe6ce61e7ae37eaa4c1914098120ae714bff4095e4a9837c768c925959fbfdb82adc81c000d1',
        'Image.dmg.cryptex_info': '852a4cf24b6d4b4bf942c31da88bca938f6e5f8b4f661096b80b4411944fa53485f3b2a1ce0f160348bbfa91d9d43b36',
        'Image.dmg.root_hash': '326e563a2afb2cdb5365f77dc6834b82bcb3982809e8dda2df1416c8887dad295a42d22e28cfbe3703609556ca361b5c',
    },
}
# The original 27B52 Restore contains both variants in one manifest.
_RESTORE_IMAGES = {_PERSONALIZED: '022-22446-061.dmg', _CRYPTEX: '022-22432-061.dmg'}
_DEVICE_SUPPORT = Path('Contents/Developer/Platforms/iPhoneOS.platform/DeviceSupport')
_DEVELOPER = 'DeveloperDiskImage.dmg'
_SIGNATURE = _DEVELOPER + '.signature'

# Pre-iOS 17 pairs have no manifest. Pin both Git blob IDs per version.
_DEVELOPER_BLOBS = {
    '11.4': ('7e530f535e91b1b4ed0f38cd71d37a23e99dece9', 'e92bb7a57f7bc91b50a8e6cc4dc100e1cf1fb706'),
    '12.0': ('d35cc563b51b998a8aa706e110df0ca875725d85', '005aa15b38a15823661624886a412ac0a24b96fa'),
    '12.1': ('466fe92b1137bd128c9f7bbc0fc19ae4c647ef06', 'e5467e85940044a9456568e6d7caafeec8968569'),
    '12.2': ('e9c4f020eb04d32f4145dc5bfd641adadd58ab67', 'e0f5d7ea7c58d783af847078b18b7cf6b1c40cb7'),
    '12.3': ('dcda553cabbda769db1b211230172e9d87161917', '6212de1574a0e35af58b245c1f65484a6d933e65'),
    '12.4': ('0fb8af3fd992879c258def48acc149343c716eff', '7e5d2a52a4f9df911326ec66d6dd4640192f6d90'),
    '13.0': ('704e5c70ad1117d3d06476728115d50e4278dc64', '59ab8572fd35f490b6c4cf32921a0538eae0c16f'),
    '13.1': ('ebf2dab7fbc4b1a32aa744d03e862d4db5db9dc3', '5aebc4c1b10bd744210e5c175095ceb349e0c7dc'),
    '13.2': ('cde21b998a7a4f057fc9b7880d204c09d0ec62a1', '12a0b4cce55b27e72a8ad3a6b434561a831c3e38'),
    '13.3': ('74a86a54351d3e1cd755ab906d5386ecff8bc9d8', '02df2b85d26fcddcaca459b25cf12c843240ea19'),
    '13.4': ('0701424aaae1e11b25cdafe9fbbd34588d6764fa', '89293c98ce55f0103f5ac06aeadcacfa79dbd20f'),
    '13.5': ('5f1cd5fc9d1b18c129fa1615b7e520eb7f34adf2', 'e647cec808a6a8a2b520fed8e1067f2bdc93221d'),
    '13.6': ('57b973aa4e8f1ee0d0fce53f87dbca39c8bc1eb4', 'b6eb5c23ef52bb18f2994ca84c43023b478e5926'),
    '13.7': ('c31ed3753facfbc4aae04bd187ab8afcd0baf28d', 'c528e1199429caf12bbd3a761dc5218f030e7b75'),
    '14.0': ('1633366d414375157bb78e938a21c49c59f053c6', 'b66a179249aba5152674328b022fe0a7822ffde6'),
    '14.1': ('fcf92720d5c11a8c8bd4483264c10b65b6e33029', '5ae250b3dc8fbd116e4b2bf99a6711a9b7e04298'),
    '14.2': ('47bd02b1d3a570e03a59d109374d97c0a47d742e', 'b14af21ac4922486870c3672fed5f307bc4a0a32'),
    '14.3': ('b04355486ef718bd723a4c8650f78082cc62be2f', 'e04a8215df94295b4c019fe96f6b9fdd2df70c4f'),
    '14.4': ('c5131e03cebd87a5e7a2b65d561c859b97f512ab', 'f216a586908469abc8bbabe8ccfd38ba78777b5a'),
    '14.5': ('1b6767b68089d8b70c1d3c71d513c585bbd4e7d0', 'b6e8bd4e8d66dd4251da1619574fe1249d2fe822'),
    '14.6': ('86bdc58ff11563b0568c5d11ff769fc20168cbc5', '77bc4f1a80067ba48010c13281c865d2a1d934b7'),
    '14.7': ('86bdc58ff11563b0568c5d11ff769fc20168cbc5', '77bc4f1a80067ba48010c13281c865d2a1d934b7'),
    '14.8': ('86bdc58ff11563b0568c5d11ff769fc20168cbc5', '77bc4f1a80067ba48010c13281c865d2a1d934b7'),
    '15.0': ('c1faa62fd75238d03ef96c0c26e8cf1a924c37fe', 'f97ee9d7785e6caf2a35efc54414c6bdf5160fa4'),
    '15.1': ('c1faa62fd75238d03ef96c0c26e8cf1a924c37fe', 'f97ee9d7785e6caf2a35efc54414c6bdf5160fa4'),
    '15.2': ('8769f6831f6d053be9a8c669270c608c65371b45', '73de769f85844aea2eb5e8fb7270e6a4c9125d64'),
    '15.3': ('8769f6831f6d053be9a8c669270c608c65371b45', '73de769f85844aea2eb5e8fb7270e6a4c9125d64'),
    '15.4': ('bff34b4853346bae3cee7056ba7b7b302fbee7a2', 'c19156b0d983955a8d87b91b66a5a430a4289a66'),
    '15.5': ('dff04de806e18f7d2b8e64c86b8a170652695780', '3d7a9d70ceb8c4bdc6baf6aa478c434eb93c5b2c'),
    '15.6': ('5da69478bac9bb06e8abf7344afa1f0cf72a3a9d', '7ff3fab78ff91314c1ba9092941c3c07f0966dec'),
    '15.7': ('f1d57e5a610c6647d3b70b8e69d5abf2bf6bef0a', '9c5a3acb82029cf856da7ae6e78cb8e947f3fdb7'),
    '15.8': ('dff04de806e18f7d2b8e64c86b8a170652695780', '3d7a9d70ceb8c4bdc6baf6aa478c434eb93c5b2c'),
    '16.0': ('22c520c0e3a00787864e56f26684f7a12cbbcc73', 'c76344989549ea69a5598918b6d2e6c93b5ec78e'),
    '16.1': ('865e19d43e632a27c786e003642f5fdcf0df4a3b', 'df51dbe79bbb96a1bc7015863d5649360614be9c'),
    '16.2': ('1a266248eb9764d61284f36d93eac2714b9b7af8', '5b27ae043a2a1ab109dd98719b63ae075ff42369'),
    '16.3': ('1a266248eb9764d61284f36d93eac2714b9b7af8', '5b27ae043a2a1ab109dd98719b63ae075ff42369'),
    '16.4': ('35f55979cfe16c265ba01c5981afa2d5cd2764c0', '6705a5aac7bdb0b116e24328cc68f1b352fe70fe'),
    '16.5': ('240921c39817f49fa335428a358f1a4ab9a6df9d', '153b51e82e815dcf906a3bb14c781a7160d412fa'),
    '16.6': ('35f55979cfe16c265ba01c5981afa2d5cd2764c0', '6705a5aac7bdb0b116e24328cc68f1b352fe70fe'),
    '16.7': ('35f55979cfe16c265ba01c5981afa2d5cd2764c0', '6705a5aac7bdb0b116e24328cc68f1b352fe70fe'),
}


class DdiError(Exception):
    """No complete, verified image is available."""


def _limit(name):
    if name.endswith('.dmg'):
        return 256 << 20
    if name.endswith('.signature'):
        return 4096
    return 4 << 20


def _regular(path, *, directory=False):
    info = path.lstat()
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    if not expected(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise DdiError('unexpected DDI file type')
    return info.st_size


def _developer_digest(size):
    # The pinned IDs are Git blob hashes, including the object header.
    return hashlib.sha1(f'blob {size}\0'.encode('ascii'))


def developer_ddi_matches(release: str, image: bytes, signature: bytes) -> bool:
    """Check the exact upload buffers against the selected major.minor pair."""
    pins = _DEVELOPER_BLOBS.get(release)
    if pins is None:
        return False
    for payload, pin in zip((image, signature), pins, strict=True):
        digest = _developer_digest(len(payload))
        digest.update(payload)
        if digest.hexdigest() != pin:
            return False
    return True


def _verify(path, pin):
    size = _regular(path)
    if not 0 < size <= _limit(path.name):
        raise DdiError('invalid DDI size')
    if path.name in (_DEVELOPER, _SIGNATURE):
        digest = _developer_digest(size)
    else:
        digest = hashlib.sha256() if path.name == _MANIFEST else hashlib.sha384()
    with path.open('rb') as stream:
        while block := stream.read(256 << 10):
            size -= len(block)
            if size < 0:
                raise DdiError('DDI changed during verification')
            digest.update(block)
    if size or digest.hexdigest() != pin:
        raise DdiError('incorrect DDI digest')


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _open(url, timeout):
    # The packaged interpreter includes certifi, even on a clean Windows host.
    import certifi
    context = ssl.create_default_context(cafile=certifi.where())
    opener = urllib.request.build_opener(_NoRedirect(), urllib.request.HTTPSHandler(context=context))
    try:
        return opener.open(url, timeout=timeout)
    except urllib.error.HTTPError as error:
        error.close()
        raise DdiError(f'DDI HTTP status {error.code}') from error
    except urllib.error.URLError as error:
        if isinstance(error.reason, TimeoutError):
            raise TimeoutError('DDI request timed out') from error
        raise


def _download(url, path, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError('DDI deadline')
    with _open(url, min(20, remaining)) as response:
        headers = response.headers
        if (response.status != 200 or 'Content-Range' in headers
                or headers.get('Content-Encoding', 'identity').lower() != 'identity'):
            raise DdiError('unexpected DDI response')
        lengths = headers.get_all('Content-Length', [])
        limit = _limit(path.name)
        if lengths:
            if (len(lengths) != 1 or not re.fullmatch('[0-9]{1,10}', lengths[0])
                    or not 0 < int(lengths[0]) <= limit or 'Transfer-Encoding' in headers):
                raise DdiError('invalid DDI length')
            limit = int(lengths[0])
        total = 0
        with path.open('xb') as output:
            while block := response.read1(256 << 10):
                if time.monotonic() >= deadline:
                    raise TimeoutError('DDI deadline')
                total += len(block)
                if total > limit:
                    raise DdiError('oversized DDI response')
                output.write(block)
        if not total or lengths and total != limit:
            raise DdiError('incomplete DDI response')


@contextmanager
def _cache_lock(path, deadline):
    # Helpers run in separate processes. The OS releases this lock even if
    # Electron kills a helper in the middle of a download. Keep the inode.
    if path.exists() or path.is_symlink():
        _regular(path)
    fd = os.open(path, os.O_RDWR | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    try:
        while True:
            try:
                if sys.platform == 'win32':
                    import msvcrt
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except (BlockingIOError, PermissionError):
                if time.monotonic() >= deadline:
                    raise TimeoutError('DDI cache busy')
                time.sleep(0.05)
        yield
    finally:
        os.close(fd)


def _restore_manifest(source, stage, names):
    # An expanded Xcode restore uses build-numbered files. Normalize only
    # known names. The resulting full manifest must match the published pin.
    path = source / _MANIFEST
    if not 0 < _regular(path) <= _limit(_MANIFEST):
        raise DdiError('invalid Xcode manifest size')
    try:
        manifest = plistlib.loads(path.read_bytes())
        by_path = {relative: name for name, relative in names.items()}
        for identity in manifest['BuildIdentities']:
            for value in identity['Manifest'].values():
                info = value['Info']
                if info.get('Path') in by_path:
                    info['Path'] = by_path[info['Path']]
        (stage / _MANIFEST).write_bytes(plistlib.dumps(manifest))
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError, RecursionError,
            plistlib.InvalidFileException, ExpatError) as error:
        raise DdiError('invalid Xcode manifest') from error


def _stage_local(source, stage, pins, original):
    _regular(source, directory=True)
    if original:
        names = {name: ('Firmware/' if name != 'Image.dmg' else '') + name.replace('Image.dmg', original)
                 for name in pins if name != _MANIFEST}
        _restore_manifest(source, stage, names)
    else:
        names = {name: name for name in pins}
        if ('Image.dmg.trustcache' in pins and 'Image.dmg.root_hash' not in pins
                and not (source / 'Image.dmg.trustcache').exists()):
            names['Image.dmg.trustcache'] = 'Image.trustcache'
    for name, pin in pins.items():
        if name in names:
            file = source / names[name]
            _regular(file.parent, directory=True)
            if not 0 < _regular(file) <= _limit(name):
                raise DdiError('invalid local DDI size')
            shutil.copyfile(file, stage / name)
        _verify(stage / name, pin)


def _cache_root():
    if sys.platform == 'win32':
        local = os.environ.get('LOCALAPPDATA')
        base = Path(local) if local else Path.home() / 'AppData/Local'
    else:
        base = Path.home() / ('Library/Caches' if sys.platform == 'darwin' else '.cache')
    return base / 'Scrcpy Plus' / 'DDI'


def _previous_cache(relative):
    # Windows helpers inherit LOCALAPPDATA but may have no USERPROFILE.
    try:
        home = Path.home()
    except RuntimeError:
        return []
    return [(home / '.pymobiledevice3' / relative, None)]


def _prepare(folder, pins, cache_dir, sources):
    # Authenticate the manifest before reading or downloading a large image.
    if _MANIFEST in pins:
        pins = {_MANIFEST: pins[_MANIFEST], **pins}
    root = _cache_root() if cache_dir is None else Path(cache_dir)
    if cache_dir is None:
        root.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        _regular(root.parent, directory=True)
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    _regular(root, directory=True)
    key = f'{Path(folder).name}-{_REVISION[:12]}'
    entry = root / key
    deadline = time.monotonic() + 150
    with _cache_lock(root / (key + '.lock'), deadline):
        if entry.exists() or entry.is_symlink():
            _regular(entry, directory=True)
            try:
                for name, pin in pins.items():
                    _verify(entry / name, pin)
                return entry
            except (DdiError, OSError):
                pass
        with tempfile.TemporaryDirectory(prefix='.ddi-', dir=root) as scratch:
            stage = Path(scratch) / 'ready'
            stage.mkdir()
            for source, original in sources:
                try:
                    _stage_local(source, stage, pins, original)
                    break
                except (DdiError, OSError):
                    shutil.rmtree(stage)
                    stage.mkdir()
            else:
                for name, pin in pins.items():
                    _download(f'{_BASE}/{folder}/{name}', stage / name, deadline)
                    _verify(stage / name, pin)
            if entry.exists():
                # Repair only our known files. Never remove an unrelated
                # subtree or follow a corrupt member's symlink.
                for name in pins:
                    os.replace(stage / name, entry / name)
            else:
                os.replace(stage, entry)
        return entry


def _modern(variant, cache_dir, restore_dir):
    sources = []
    if cache_dir is None:
        sources.extend(_previous_cache(variant))
        if restore_dir is None and sys.platform == 'darwin':
            restore_dir = '/Library/Developer/DeveloperDiskImages/iOS_DDI/Restore'
    if restore_dir is not None:
        sources.append((Path(restore_dir), None))
        sources.append((Path(restore_dir), _RESTORE_IMAGES[variant]))
    return _prepare(f'PersonalizedImages/{variant}', _PINS[variant], cache_dir, sources)


def fetch_personalized_ddi(*, cache_dir=None, restore_dir=None) -> tuple[Path, Path, Path]:
    """Return (image, build manifest, trust cache) for the image mounter."""
    root = _modern(_PERSONALIZED, cache_dir, restore_dir)
    return root / 'Image.dmg', root / _MANIFEST, root / 'Image.dmg.trustcache'


def fetch_cryptex_ddi(*, cache_dir=None, restore_dir=None) -> Path:
    """Return a verified Restore directory with paths matching its manifest."""
    return _modern(_CRYPTEX, cache_dir, restore_dir)


def fetch_developer_ddi(product_version: str, *, cache_dir=None, xcode=None) -> tuple[Path, Path]:
    """Return a pre-iOS 17 image and its detached signature, matched by major.minor."""
    match = re.fullmatch(r'([0-9]{1,2}\.[0-9]{1,2})(?:\.[0-9]+)?', product_version)
    if not match or match[1] not in _DEVELOPER_BLOBS:
        raise DdiError('unsupported developer image version')
    version = match[1]
    image, signature = _DEVELOPER_BLOBS[version]
    sources = []
    if xcode is None and cache_dir is None and sys.platform == 'darwin':
        xcode = '/Applications/Xcode.app'
    if xcode is not None:
        sources.append((Path(xcode) / _DEVICE_SUPPORT / version, None))
    if cache_dir is None:
        sources.extend(_previous_cache('Xcode.app' / _DEVICE_SUPPORT / version))
    root = _prepare(f'DeveloperDiskImages/{version}', {_DEVELOPER: image, _SIGNATURE: signature},
                    cache_dir, sources)
    return root / _DEVELOPER, root / _SIGNATURE
