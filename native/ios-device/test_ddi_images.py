"""Offline DDI regression tests. Only synthetic images and isolated directories."""
import hashlib
import io
import os
import plistlib
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import ddi_images as ddi


MANIFEST = 'BuildManifest.plist'
PERSONALIZED = 'Xcode_iOS_DDI_Personalized'
CRYPTEX = 'Xcode_iOS_DDI_Cryptex'
LEGACY = {'DeveloperDiskImage.dmg': b'legacy-image', 'DeveloperDiskImage.dmg.signature': b'signature'}
COMPONENTS = {
    PERSONALIZED: {'PersonalizedDMG': 'Image.dmg', 'LoadableTrustCache': 'Image.dmg.trustcache'},
    CRYPTEX: {'Cryptex1,GenericDmg': 'Image.dmg', 'Cryptex1,GenericTrustCache': 'Image.dmg.trustcache',
              'Cryptex1,CryptexInfoPlist': 'Image.dmg.cryptex_info', 'Cryptex1,GenericVolume': 'Image.dmg.root_hash'},
}
ORIGINAL = {PERSONALIZED: '022-22446-061.dmg', CRYPTEX: '022-22432-061.dmg'}


def fixture(selected):
    identities = []
    files = {}
    for variant, components in COMPONENTS.items():
        manifest = {}
        for key, published in components.items():
            data = key.encode()
            name = published
            if variant != selected:
                name = published.replace('Image.dmg', ORIGINAL[variant])
                if name != ORIGINAL[variant]:
                    name = 'Firmware/' + name
            if selected in (None, variant):
                files[name] = data
            manifest[key] = {'Digest': hashlib.sha384(data).digest(), 'Info': {'Path': name}}
        identities.append({'Manifest': manifest, 'Info': {'Variant': variant}})
    files[MANIFEST] = plistlib.dumps({'BuildIdentities': identities, 'ProductBuildVersion': '27B52'})
    return files


def pins(variant):
    return {name: (hashlib.sha256 if name == MANIFEST else hashlib.sha384)(data).hexdigest()
            for name, data in fixture(variant).items()}


def legacy_pins():
    return tuple(hashlib.sha1(b'blob %d\x00' % len(data) + data).hexdigest() for data in LEGACY.values())


def write_files(root, files):
    for name, data in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


class Response(io.BytesIO):
    def __init__(self, data, status=200, headers=None):
        super().__init__(data)
        self.status = status
        self.headers = Message()
        for name, value in ([('Content-Length', str(len(data)))] if headers is None else headers):
            self.headers[name] = value

    def read1(self, size):
        return super().read1(min(size, 13))


def serve(url, timeout):
    folder, name = url.split('/')[-2:]
    data = LEGACY if folder == '16.4' else fixture(folder)
    return Response(data[name])


def parallel_client(cache):
    """A separate helper process with its own offline transport."""
    def request(url, timeout):
        # Duplicate fetches fail the test, even when they publish identical bytes.
        (cache / ('request-' + url.split('/')[-1])).touch(exist_ok=False)
        time.sleep(0.05)
        return serve(url, timeout)

    with patch.object(ddi, '_open', request), patch.dict(ddi._DEVELOPER_BLOBS, {'16.4': legacy_pins()}):
        return [p.read_bytes() for p in ddi.fetch_developer_ddi('16.4', cache_dir=cache)]


class ImageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.cache = self.home / 'cache'
        self.enterContext(patch.object(Path, 'home', return_value=self.home))
        self.enterContext(patch.object(ddi, '_cache_root', return_value=self.cache))
        self.enterContext(patch.dict(ddi._PINS, {variant: pins(variant) for variant in COMPONENTS}))
        self.enterContext(patch.dict(ddi._DEVELOPER_BLOBS, {'16.4': legacy_pins()}))
        self.open = self.enterContext(patch.object(ddi, '_open', side_effect=serve))

    def personalized(self):
        return ddi.fetch_personalized_ddi(cache_dir=self.cache)

    def cryptex(self):
        return ddi.fetch_cryptex_ddi(cache_dir=self.cache)

    def legacy(self):
        return ddi.fetch_developer_ddi('16.4.1', cache_dir=self.cache)

    def assert_unpublished(self):
        self.assertFalse([p for p in self.cache.iterdir() if p.suffix != '.lock'])

    def test_personalized_order_urls_and_offline_hit(self):
        result = self.personalized()
        self.assertEqual([p.name for p in result], ['Image.dmg', MANIFEST, 'Image.dmg.trustcache'])
        self.assertEqual({p.name: p.read_bytes() for p in result}, fixture(PERSONALIZED))
        self.assertCountEqual([args.args[0] for args in self.open.call_args_list], [
            f'https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/{ddi._REVISION}/'
            f'PersonalizedImages/{PERSONALIZED}/{name}' for name in fixture(PERSONALIZED)])
        self.open.side_effect = AssertionError('offline')
        self.assertEqual(self.personalized(), result)

    def test_cryptex_is_a_separate_complete_restore_directory(self):
        image, *_ = self.personalized()
        root = self.cryptex()
        self.assertNotEqual(root, image.parent)
        self.assertEqual({p.name: p.read_bytes() for p in root.iterdir()}, fixture(CRYPTEX))
        self.assertEqual(self.cryptex(), root)
        self.assertEqual(self.open.call_count, 8)

    def test_both_formats_from_same_original_restore_with_firmware_subdirectory(self):
        original = self.home / 'Restore'
        files = fixture(None)
        files[MANIFEST] = plistlib.dumps(plistlib.loads(files[MANIFEST]), fmt=plistlib.FMT_BINARY)
        write_files(original, files)
        paths = ddi.fetch_personalized_ddi(cache_dir=self.cache, restore_dir=original)
        root = ddi.fetch_cryptex_ddi(cache_dir=self.cache, restore_dir=original)
        self.assertEqual({p.name: p.read_bytes() for p in paths}, fixture(PERSONALIZED))
        self.assertEqual({p.name: p.read_bytes() for p in root.iterdir()}, fixture(CRYPTEX))
        self.open.assert_not_called()
        self.assertEqual({p.relative_to(original).as_posix(): p.read_bytes()
                          for p in original.rglob('*') if p.is_file()}, files)

    def test_invalid_restore_does_not_control_file_paths_or_poison_cache(self):
        original = self.home / 'Restore'
        files = fixture(None)
        files[MANIFEST] = files[MANIFEST].replace(b'022-22432-061.dmg', b'../outside')
        write_files(original, files)
        root = ddi.fetch_cryptex_ddi(cache_dir=self.cache, restore_dir=original)
        self.assertEqual(self.open.call_count, 5)
        self.assertEqual((root / MANIFEST).read_bytes(), fixture(CRYPTEX)[MANIFEST])
        self.assertFalse((self.home / 'outside').exists())

    def test_previous_personalized_and_cryptex_caches_are_read_only(self):
        previous = self.home / '.pymobiledevice3'
        files = fixture(PERSONALIZED)
        files['Image.trustcache'] = files.pop('Image.dmg.trustcache')
        write_files(previous / PERSONALIZED, files)
        write_files(previous / CRYPTEX, fixture(CRYPTEX))
        self.assertEqual(ddi.fetch_personalized_ddi()[2].read_bytes(), b'LoadableTrustCache')
        self.assertEqual((ddi.fetch_cryptex_ddi() / 'Image.dmg.root_hash').read_bytes(), b'Cryptex1,GenericVolume')
        self.open.assert_not_called()
        self.assertEqual({p.name: p.read_bytes() for p in (previous / PERSONALIZED).iterdir()}, files)

    def test_old_cache_with_same_build_but_wrong_payload_is_skipped(self):
        previous = self.home / '.pymobiledevice3' / PERSONALIZED
        write_files(previous, {**fixture(PERSONALIZED), 'Image.dmg': b'broken'})
        result = ddi.fetch_personalized_ddi(restore_dir=self.home / 'missing')
        self.assertEqual(result[0].read_bytes(), b'PersonalizedDMG')
        self.assertEqual((previous / 'Image.dmg').read_bytes(), b'broken')
        self.assertEqual(self.open.call_count, 3)

    def test_no_userprofile_does_not_prevent_cold_download(self):
        with patch.object(Path, 'home', side_effect=RuntimeError('no home directory')):
            result = ddi.fetch_cryptex_ddi(restore_dir=self.home / 'missing')
        self.assertEqual(result, self.cryptex())

    def test_split_restore_directory_is_accepted_without_renaming_originals(self):
        src = self.home / 'Restore'
        write_files(src, fixture(CRYPTEX))
        root = ddi.fetch_cryptex_ddi(cache_dir=self.cache, restore_dir=src)
        self.assertNotEqual(root, src)
        self.assertEqual({p.name: p.read_bytes() for p in root.iterdir()}, fixture(CRYPTEX))
        self.open.assert_not_called()

    def test_legacy_version_is_selected_without_patch_or_fallback(self):
        self.assertEqual([p.read_bytes() for p in self.legacy()], list(LEGACY.values()))
        self.assertEqual([args.args[0] for args in self.open.call_args_list],
                         [f'{ddi._BASE}/DeveloperDiskImages/16.4/{name}' for name in LEGACY])
        self.assertEqual(self.legacy(), ddi.fetch_developer_ddi('16.4', cache_dir=self.cache))
        for bad in ('', '16', '16.4a', '16.4/..', '16.4.0.0', '17.0', '16.9', '16.4\n'):
            with self.subTest(version=bad), self.assertRaises(ddi.DdiError):
                ddi.fetch_developer_ddi(bad, cache_dir=self.cache)
        self.assertEqual(self.open.call_count, 2)

    def test_original_xcode_legacy_pair_can_be_used_offline(self):
        app = self.home / 'Xcode.app'
        src = app / 'Contents/Developer/Platforms/iPhoneOS.platform/DeviceSupport/16.4'
        write_files(src, LEGACY)
        result = ddi.fetch_developer_ddi('16.4.1', cache_dir=self.cache, xcode=app)
        self.open.assert_not_called()
        self.assertEqual({p.name: p.read_bytes() for p in result}, LEGACY)
        self.assertEqual({p.name: p.read_bytes() for p in src.iterdir()}, LEGACY)

    def test_wrong_signature_does_not_replace_or_mix_with_legacy_pair(self):
        src = self.home / '.pymobiledevice3/Xcode.app/Contents/Developer/Platforms/iPhoneOS.platform/DeviceSupport/16.4'
        write_files(src, {**LEGACY, 'DeveloperDiskImage.dmg.signature': b'incorrect'})
        self.open.side_effect = [Response(b'legacy-image'), Response(b'incorrect')]
        with self.assertRaises(ddi.DdiError):
            ddi.fetch_developer_ddi('16.4', xcode=self.home / 'missing.app')
        self.assert_unpublished()
        self.assertEqual((src / 'DeveloperDiskImage.dmg.signature').read_bytes(), b'incorrect')

    def test_interrupted_last_member_then_retry(self):
        def broken(url, timeout):
            if url.endswith('.root_hash'):
                raise URLError('offline')
            return serve(url, timeout)

        self.open.side_effect = broken
        with self.assertRaises(URLError):
            self.cryptex()
        self.assert_unpublished()
        self.open.side_effect = serve
        self.assertEqual((self.cryptex() / 'Image.dmg.root_hash').read_bytes(), b'Cryptex1,GenericVolume')

    def test_deadline_applies_to_slow_reads_and_cleans_up(self):
        response = Response(LEGACY['DeveloperDiskImage.dmg'])
        self.open.side_effect = [response]
        with patch.object(ddi, 'time') as clock:
            clock.monotonic.side_effect = [0, 1, 180]
            with self.assertRaises(TimeoutError):
                self.legacy()
        self.assertTrue(response.closed)
        self.assert_unpublished()

    def test_wrong_cryptex_payload_prevents_publication(self):
        def wrong(url, timeout):
            if url.endswith('.cryptex_info'):
                return Response(b'wrong')
            return serve(url, timeout)

        self.open.side_effect = wrong
        with self.assertRaisesRegex(ddi.DdiError, 'digest'):
            self.cryptex()
        self.assert_unpublished()

    def test_http_error_truncation_overrun_and_ambiguous_framing(self):
        data = LEGACY['DeveloperDiskImage.dmg']
        length = ('Content-Length', str(len(data)))
        cases = [
            Response(data, status=404), Response(data, status=206), Response(b''),
            Response(data[:-1], headers=[length]), Response(data + b'?', headers=[length]),
            Response(data, headers=[length, length]), Response(data, headers=[('Content-Length', '-1')]),
            Response(data, headers=[('Content-Length', '900000000')]),
            Response(data, headers=[('Content-Range', 'bytes 0-11/15')]),
            Response(data, headers=[('Content-Encoding', 'gzip')]),
            Response(data, headers=[length, ('Transfer-Encoding', 'chunked')]),
            Response(data[:-1], headers=[]), Response(b'<html>Oops</html>'),
        ]
        for i, response in enumerate(cases):
            self.open.side_effect = [response]
            with self.subTest(i=i), self.assertRaises(ddi.DdiError):
                self.legacy()
            self.assertTrue(response.closed)
            self.assert_unpublished()

    def test_no_content_length_still_requires_exact_bytes_and_has_a_limit(self):
        self.open.side_effect = [Response(b'legacy-image', headers=[]), Response(b'x' * 4097, headers=[])]
        with self.assertRaisesRegex(ddi.DdiError, 'oversized'):
            self.legacy()
        self.assert_unpublished()
        self.open.side_effect = [Response(data, headers=[]) for data in LEGACY.values()]
        self.assertEqual([p.read_bytes() for p in self.legacy()], list(LEGACY.values()))

    def test_bad_manifest_is_rejected_before_any_payload_request(self):
        bad = fixture(CRYPTEX)[MANIFEST].replace(b'27B52', b'27B53')
        self.open.side_effect = [Response(bad)]
        with self.assertRaises(ddi.DdiError):
            self.cryptex()
        self.assertEqual(self.open.call_count, 1)
        self.assertTrue(self.open.call_args.args[0].endswith('/' + MANIFEST))
        self.assert_unpublished()

    def test_same_size_corrupt_cache_and_missing_member_are_refetched(self):
        root = self.cryptex()
        for name, data in fixture(CRYPTEX).items():
            with self.subTest(file=name):
                file = root / name
                file.write_bytes(bytes(len(data)))
                self.open.reset_mock()
                self.assertEqual(self.cryptex(), root)
                self.assertEqual(file.read_bytes(), data)
                self.assertEqual(self.open.call_count, 5)
        (root / 'Image.dmg').unlink()
        self.assertEqual((self.cryptex() / 'Image.dmg').read_bytes(), b'Cryptex1,GenericDmg')

    def test_failed_repair_preserves_existing_files(self):
        paths = self.personalized()
        paths[-1].write_bytes(b'bad')
        before = [p.read_bytes() for p in paths]
        self.open.side_effect = [Response(fixture(PERSONALIZED)[MANIFEST]), TimeoutError()]
        with self.assertRaises(TimeoutError):
            self.personalized()
        self.assertEqual([p.read_bytes() for p in paths], before)
        self.assertFalse(list(self.cache.glob('.ddi-*')))

    @unittest.skipIf(os.name == 'nt', 'requires creation of symlinks')
    def test_symlink_member_never_writes_through_and_linked_directory_is_rejected(self):
        image, *_ = self.personalized()
        target = self.home / 'outside'
        target.write_bytes(b'outside')
        image.unlink()
        image.symlink_to(target)
        self.assertFalse(self.personalized()[0].is_symlink())
        self.assertEqual(target.read_bytes(), b'outside')
        moved = image.parent.rename(self.home / 'moved')
        image.parent.symlink_to(moved, target_is_directory=True)
        with self.assertRaises(ddi.DdiError):
            self.personalized()

    def test_concurrent_threads_share_one_download(self):
        gate = threading.Barrier(5)

        def get():
            gate.wait(timeout=5)
            return self.personalized()

        with ThreadPoolExecutor(max_workers=5) as pool:
            results = [future.result(timeout=10) for future in [pool.submit(get) for _ in range(5)]]
        self.assertEqual(len(set(results)), 1)
        self.assertEqual(self.open.call_count, 3)

    def test_concurrent_processes_publish_only_one_pair(self):
        code = ('import sys; from pathlib import Path; from test_ddi_images import parallel_client; '
                'print(parallel_client(Path(sys.argv[1])))')
        children = [subprocess.Popen([sys.executable, '-B', '-c', code, str(self.cache)],
                                     cwd=Path(__file__).parent, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                    for _ in range(2)]
        try:
            for child in children:
                out, err = child.communicate(timeout=10)
                self.assertEqual(child.returncode, 0, err)
                self.assertEqual(out.decode().strip(), repr(list(LEGACY.values())))
        finally:
            for child in children:
                if child.poll() is None:
                    child.kill()
                    child.communicate()
        self.legacy()
        self.open.assert_not_called()


class TransportTests(unittest.TestCase):
    def test_http_errors_close_the_response_and_redirects_are_disabled(self):
        with (patch.dict(sys.modules, {'certifi': SimpleNamespace(where=lambda: 'ca-bundle')}),
              patch.object(ddi.ssl, 'create_default_context') as tls,
              patch.object(ddi.urllib.request, 'build_opener') as build):
            url = f'{ddi._BASE}/test'
            body = io.BytesIO(b'error')
            build.return_value.open.side_effect = HTTPError(url, 302, 'redirect', Message(), body)
            with self.assertRaises(ddi.DdiError):
                ddi._open(url, 20)
            tls.assert_called_once_with(cafile='ca-bundle')
            self.assertTrue(body.closed)
            redirect = build.call_args.args[0]
            self.assertIsNone(redirect.redirect_request(None, None, 302, '', {}, 'http://invalid'))
            build.return_value.open.side_effect = URLError(TimeoutError())
            with self.assertRaises(TimeoutError):
                ddi._open(url, 20)


if __name__ == '__main__':
    unittest.main()
