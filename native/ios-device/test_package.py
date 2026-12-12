import subprocess, sys, tempfile, unittest, plistlib, warnings, zipfile
from pathlib import Path
from package_wda import package
class PackageTests(unittest.TestCase):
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
                    self.assertEqual(archive.read(prefix + name), data)
            validator = Path(__file__).with_name('validate_ipa.py')
            subprocess.run([sys.executable, validator, output], check=True)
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
