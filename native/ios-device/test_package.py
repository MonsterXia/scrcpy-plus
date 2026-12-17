import hashlib
import io
import plistlib
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path
from unittest.mock import patch

import validate_ipa
from package_wda import package


class BrandingTests(unittest.TestCase):
    runner = 'Payload/WebDriverAgentRunner-Runner.app/'
    plugin = runner + 'PlugIns/WebDriverAgentRunner.xctest/'
    broadcast = runner + 'PlugIns/WebDriverAgentBroadcast.appex/'
    icons = {'AppIcon60x60@2x.png': b'phone icon', 'AppIcon76x76@2x~ipad.png': b'tablet icon'}

    def setUp(self):
        bundle = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner'
        self.files = {}
        for prefix, suffix in ((self.runner, ''), (self.plugin, '.tests'), (self.broadcast, '.broadcast')):
            info = {
                'CFBundleIdentifier': bundle + suffix,
                'CFBundleVersion': '2',
                'CFBundleDisplayName': 'Scrcpy Plus Broadcast' if prefix == self.broadcast else 'Scrcpy Plus',
            }
            if prefix == self.broadcast:
                info['NSExtension'] = {'NSExtensionPointIdentifier': 'com.apple.broadcast-services-upload'}
            info['CFBundleIcons'] = {'CFBundlePrimaryIcon': {
                'CFBundleIconName': 'AppIcon', 'CFBundleIconFiles': ['AppIcon60x60'],
            }}
            info['CFBundleIcons~ipad'] = {'CFBundlePrimaryIcon': {
                'CFBundleIconName': 'AppIcon', 'CFBundleIconFiles': ['AppIcon60x60', 'AppIcon76x76'],
            }}
            self.files[prefix + 'Info.plist'] = plistlib.dumps(info)
        for prefix in (self.runner, self.plugin, self.broadcast):
            for name, data in self.icons.items():
                self.files[prefix + name] = data
            self.files[prefix + 'Assets.car'] = b'BOMStore\0AppIcon\0scrcpy-plus-1024.png\0'
        # Keep the fixture independent of Xcode and exercise actual digest comparisons.
        hashes = {name: hashlib.sha256(data).hexdigest() for name, data in self.icons.items()}
        self.assertEqual(validate_ipa.ICON_SHA256.keys(), hashes.keys())
        for digest in validate_ipa.ICON_SHA256.values():
            self.assertRegex(digest, r'^[0-9a-f]{64}$')
        patcher = patch.dict(validate_ipa.ICON_SHA256, hashes)
        patcher.start()
        self.addCleanup(patcher.stop)

    def archive(self, changes=None):
        output = io.BytesIO()
        with zipfile.ZipFile(output, 'w') as archive:
            for name, data in {**self.files, **(changes or {})}.items():
                if data is not None:
                    archive.writestr(name, data)
        return output

    def test_branded_archive_passes(self):
        validate_ipa.validate(self.archive(), require_branding=True)

    def test_prebuilt_ipa_requires_the_current_build_in_all_three_bundles(self):
        for prefix in (self.runner, self.plugin, self.broadcast):
            path = prefix + 'Info.plist'
            for build in (None, '1', '3'):
                with self.subTest(prefix=prefix, build=build):
                    info = plistlib.loads(self.files[path])
                    if build is None:
                        del info['CFBundleVersion']
                    else:
                        info['CFBundleVersion'] = build
                    ipa = self.archive({path: plistlib.dumps(info)})
                    validate_ipa.validate(ipa)
                    with self.assertRaisesRegex(ValueError, 'CFBundleVersion'):
                        validate_ipa.validate(ipa, require_branding=True)

    def test_requires_the_branded_extension_to_be_the_broadcast_upload_provider(self):
        path = self.broadcast + 'Info.plist'
        for entry in (None, 'invalid', {'NSExtensionPointIdentifier': 'com.apple.share-services'}):
            with self.subTest(entry=entry):
                info = plistlib.loads(self.files[path])
                if entry is None:
                    del info['NSExtension']
                else:
                    info['NSExtension'] = entry
                with self.assertRaisesRegex(ValueError, 'NSExtensionPointIdentifier'):
                    validate_ipa.validate(self.archive({path: plistlib.dumps(info)}), require_branding=True)

    def test_rejects_catalogs_with_both_new_and_upstream_icon_renditions(self):
        both = self.files[self.runner + 'Assets.car'] + b'icon-1024.png\0'
        ipa = self.archive({prefix + 'Assets.car': both for prefix in (self.runner, self.plugin, self.broadcast)})
        with self.assertRaisesRegex(ValueError, 'Assets.car'):
            validate_ipa.validate(ipa, require_branding=True)

    def test_rejects_unreferenced_icons_even_if_all_assets_are_present(self):
        for prefix in (self.runner, self.plugin, self.broadcast):
            path = prefix + 'Info.plist'
            for key in ('CFBundleIcons', 'CFBundleIcons~ipad'):
                with self.subTest(prefix=prefix, key=key):
                    info = plistlib.loads(self.files[path])
                    del info[key]
                    ipa = self.archive({path: plistlib.dumps(info)})
                    validate_ipa.validate(ipa)
                    with self.assertRaisesRegex(ValueError, key):
                        validate_ipa.validate(ipa, require_branding=True)

    def test_rejects_wrong_primary_icon_names_and_files(self):
        for prefix in (self.runner, self.plugin, self.broadcast):
            path = prefix + 'Info.plist'
            for key in ('CFBundleIcons', 'CFBundleIcons~ipad'):
                for field, value in (('CFBundleIconName', 'OtherIcon'), ('CFBundleIconFiles', ['AppIcon76x76'])):
                    with self.subTest(prefix=prefix, key=key, field=field):
                        info = plistlib.loads(self.files[path])
                        info[key]['CFBundlePrimaryIcon'][field] = value
                        with self.assertRaisesRegex(ValueError, field):
                            validate_ipa.validate(self.archive({path: plistlib.dumps(info)}), require_branding=True)

    def test_old_display_names_are_only_accepted_in_legacy_mode(self):
        for prefix in (self.runner, self.plugin, self.broadcast):
            with self.subTest(prefix=prefix):
                path = prefix + 'Info.plist'
                info = plistlib.loads(self.files[path])
                info['CFBundleDisplayName'] = 'WebDriverAgent Broadcast' if prefix == self.broadcast else 'Mobilerun'
                ipa = self.archive({path: plistlib.dumps(info)})
                validate_ipa.validate(ipa)
                with self.assertRaisesRegex(ValueError, 'CFBundleDisplayName'):
                    validate_ipa.validate(ipa, require_branding=True)

    def test_requires_original_bundle_identifiers_and_broadcast_path(self):
        for prefix in (self.runner, self.plugin, self.broadcast):
            with self.subTest(prefix=prefix):
                path = prefix + 'Info.plist'
                info = plistlib.loads(self.files[path])
                info['CFBundleIdentifier'] = 'other'
                with self.assertRaisesRegex(ValueError, 'Unexpected'):
                    validate_ipa.validate(self.archive({path: plistlib.dumps(info)}), require_branding=True)
        path = self.broadcast + 'Info.plist'
        misplaced = self.archive({path: None, 'other/WebDriverAgentBroadcast.appex/Info.plist': self.files[path]})
        with self.assertRaisesRegex(ValueError, 'WebDriverAgentBroadcast.appex'):
            validate_ipa.validate(misplaced, require_branding=True)

    def test_all_three_bundles_require_matching_nonempty_assets(self):
        for name in (*self.icons, 'Assets.car'):
            for prefix in (self.runner, self.plugin, self.broadcast):
                for data in (None, b'different'):
                    with self.subTest(name=name, prefix=prefix, data=data):
                        with self.assertRaisesRegex(ValueError, name):
                            validate_ipa.validate(self.archive({prefix + name: data}), require_branding=True)
            # Matching copies alone do not rule out stale upstream assets.
            old = b'old icon' if name in self.icons else b'BOMStore\0AppIcon\0icon-1024.png\0'
            for data in (b'', old):
                with self.subTest(name=name, data=data):
                    stale = self.archive({prefix + name: data for prefix in (self.runner, self.plugin, self.broadcast)})
                    with self.assertRaisesRegex(ValueError, name):
                        validate_ipa.validate(stale, require_branding=True)


class PackageTests(unittest.TestCase):
    def test_packaged_icon_update_has_one_new_build_number_across_bundles(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / 'WebDriverAgentRunner-Runner.app'
            output = Path(tmp) / 'WDA.ipa'
            bundle = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner'
            paths = ('Info.plist', 'PlugIns/WebDriverAgentRunner.xctest/Info.plist',
                     'PlugIns/WebDriverAgentBroadcast.appex/Info.plist')
            for name in paths:
                path = app / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(plistlib.dumps({'CFBundleIdentifier': bundle, 'CFBundleVersion': '1',
                                                'CFBundleShortVersionString': '1.0'}))
            package(app, output)
            with zipfile.ZipFile(output) as archive:
                for name in paths:
                    info = plistlib.loads(archive.read('Payload/' + app.name + '/' + name))
                    self.assertEqual(info['CFBundleVersion'], '2')
                    self.assertEqual(info['CFBundleShortVersionString'], '1.0')
                    self.assertEqual(plistlib.loads((app / name).read_bytes())['CFBundleVersion'], '1')

    def test_unsigned_archive_is_clean_and_nested_test_id_is_rewritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); app=p/'Runner.app'; test=app/'PlugIns'/'WebDriverAgentRunner.xctest'; test.mkdir(parents=True)
            for folder,bid in ((app,'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner'),(test,'io.scrcpyplus.unsigned.WebDriverAgentRunner')):
                (folder/'Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier':bid}))
            (app/'._junk').write_text('metadata')
            for framework in ('XCTestCore', 'AppSupport'):
                folder = app/'Frameworks'/(framework+'.framework')
                folder.mkdir(parents=True)
                (folder/framework).write_bytes(b'fixture')
            output=p/'test.ipa'; package(app,output)
            with zipfile.ZipFile(output) as z:
                self.assertFalse(any('/._' in n for n in z.namelist()))
                self.assertFalse(any('Frameworks/XCTestCore.framework/' in n for n in z.namelist()))
                self.assertIn('Payload/Runner.app/Frameworks/AppSupport.framework/AppSupport', z.namelist())
                info=plistlib.loads(z.read('Payload/Runner.app/PlugIns/WebDriverAgentRunner.xctest/Info.plist'))
                self.assertTrue(info['CFBundleIdentifier'].endswith('.xctrunner.tests'))
            (app/'embedded.mobileprovision').write_text('private')
            with self.assertRaises(ValueError): package(app,output)

    def test_packaging_omits_symbol_bundles_but_preserves_diagnostics_and_legacy_ipas(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / 'WebDriverAgentRunner-Runner.app'
            output = Path(tmp) / 'WDA.ipa'
            plugin = 'PlugIns/WebDriverAgentRunner.xctest'
            prefix = 'Payload/' + app.name + '/'
            bundle = 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner'
            files = {
                'Info.plist': plistlib.dumps({'CFBundleIdentifier': bundle}),
                plugin + '/Info.plist': plistlib.dumps({'CFBundleIdentifier': bundle + '.tests'}),
                plugin + '/WebDriverAgentRunner': b'test plugin',
                'PlugIns/WebDriverAgentBroadcast.appex/Info.plist': plistlib.dumps({}),
                'Frameworks/Testing.framework/Testing': b'framework',
                'Resources/notes.dSYM.txt': b'not a symbol bundle',
            }
            symbols = {
                plugin + '.dSYM/Contents/Info.plist': plistlib.dumps({'CFBundlePackageType': 'dSYM'}),
                plugin + '.dSYM/Contents/Resources/DWARF/WebDriverAgentRunner': b'debug symbols',
                'Frameworks/Testing.framework.dSYM/Contents/Resources/DWARF/Testing': b'more symbols',
            }
            for name, data in {**files, **symbols}.items():
                path = app / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            package(app, output)
            with zipfile.ZipFile(output) as archive:
                self.assertEqual(archive.namelist(), [prefix + name for name in sorted(files)])
                for name, data in files.items():
                    if name.endswith('Info.plist'):
                        data = plistlib.dumps({**plistlib.loads(data), 'CFBundleVersion': '2'})
                    self.assertEqual(archive.read(prefix + name), data)
            validator = Path(__file__).with_name('validate_ipa.py')
            subprocess.run([sys.executable, validator, output], check=True)
            result = subprocess.run([sys.executable, validator, output, '--require-branding'], capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'CFBundleDisplayName', result.stderr)
            with zipfile.ZipFile(output, 'a') as legacy:
                for name, data in symbols.items():
                    self.assertEqual((app / name).read_bytes(), data)
                    legacy.writestr(prefix + name, data)
            subprocess.run([sys.executable, validator, output], check=True)

    def test_failed_rebuild_keeps_existing_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            app = root / 'Runner.app'
            test = app / 'PlugIns' / 'WebDriverAgentRunner.xctest'
            test.mkdir(parents=True)
            (app / 'Info.plist').write_bytes(plistlib.dumps({
                'CFBundleIdentifier': 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner',
            }))
            (test / 'Info.plist').write_text('incomplete plist')
            output = root / 'WDA.ipa'
            output.write_bytes(b'previous-package')
            with self.assertRaises(plistlib.InvalidFileException):
                package(app, output)
            self.assertEqual(output.read_bytes(), b'previous-package')
            self.assertEqual(sorted(p.name for p in root.iterdir()), ['Runner.app', 'WDA.ipa'])

    def test_prebuilt_package_rejects_duplicate_entries(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / 'WDA.ipa'
            with warnings.catch_warnings(), zipfile.ZipFile(output, 'w') as archive:
                warnings.simplefilter('ignore', UserWarning)
                for content in (b'first', b'second'):
                    archive.writestr('Payload/WebDriverAgentRunner-Runner.app/Info.plist', content)
            validator = Path(__file__).with_name('validate_ipa.py')
            result = subprocess.run([sys.executable, validator, output], capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'Duplicate WDA archive entries', result.stderr)
if __name__=='__main__':unittest.main()
