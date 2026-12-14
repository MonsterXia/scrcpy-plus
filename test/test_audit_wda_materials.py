"""Black-box tests for script/audit-wda-materials.py, using only synthetic bytes."""

import hashlib
import json
import plistlib
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path


REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "script/audit-wda-materials.py"
COMMIT = json.loads((REPO / "vendor/ios-wda/manifest.json").read_bytes())["commit"]
APP = "Payload/WebDriverAgentRunner-Runner.app/"
ID = "io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner"
TEST = "PlugIns/WebDriverAgentRunner.xctest/"
FRAMEWORK = "Frameworks/Testing.framework/"
SUPPORT = "Frameworks/libXCTestSwiftSupport.dylib"
RUNNER = "WebDriverAgentRunner-Runner"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def thin(subtype=0):
    commands = struct.pack("<II16s", 0x1B, 24, bytes(range(16)))
    for cmd, name in [(0xD, b"@rpath/libXCTestSwiftSupport.dylib"), (0xC, b"@rpath/Testing.framework/Testing")]:
        commands += struct.pack("<6I40s", cmd, 64, 24, 0, 0x10203, 0, name)
    return struct.pack("<8I", 0xFEEDFACF, 0x0100000C, subtype, 6, 3, len(commands), 0, 0) + commands


def universal():
    first, second = thin(), thin(0x80000002)
    header = struct.pack(">II", 0xCAFEBABE, 2)
    header += struct.pack(">5I", 0x0100000C, 0, 48, len(first), 3)
    header += struct.pack(">5I", 0x0100000C, 0x80000002, 48 + len(first), len(second), 3)
    return header + first + second + b"XCTest-1234.5\0"


def materials():
    version = dict(CFBundleVersion="124.4", CFBundleShortVersionString="1.0")
    files = {"PkgInfo": b"APPL????", SUPPORT: universal(),
             FRAMEWORK + "version.plist": plistlib.dumps(dict(version, ProjectName="Citrine_iOS"))}
    for folder, executable, identifier in [
        ("", RUNNER, ID),
        (FRAMEWORK, "Testing", "com.apple.dt.swift-testing"),
        (TEST, "WebDriverAgentRunner", ID + ".tests"),
        (TEST + "Frameworks/WebDriverAgentLib.framework/", "WebDriverAgentLib", "com.facebook.WebDriverAgentLib"),
        ("PlugIns/WebDriverAgentBroadcast.appex/", "WebDriverAgentBroadcast", ID + ".broadcast"),
    ]:
        info = dict(version, CFBundleExecutable=executable, CFBundleIdentifier=identifier,
                    DTSDKName="iphoneos18.5", DTXcodeBuild="16F6")
        files[folder + executable] = thin()
        files[folder + "Info.plist"] = plistlib.dumps(info, fmt=plistlib.FMT_BINARY)
    return files


class WdaAuditTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="WDA fixture ")
        self.addCleanup(temp.cleanup)
        self.ipa = Path(temp.name) / "WDA.ipa"
        self.manifest = self.ipa.with_name("manifest.json")
        self.files = materials()

    def package(self, extra=()):
        with warnings.catch_warnings(), zipfile.ZipFile(self.ipa, "w", zipfile.ZIP_DEFLATED) as archive:
            warnings.filterwarnings("ignore", message="Duplicate name:")
            for name, data in self.files.items():
                archive.writestr(APP + name, data)
            for name in extra:
                archive.writestr(name, b"ignored")
        manifest = dict(version=1, wdaCommit=COMMIT, platform="win32", arch="x64",
                        files=[dict(file="WDA.ipa", sha256=sha(self.ipa.read_bytes()))])
        self.manifest.write_text(json.dumps(manifest))
        return manifest

    def audit(self, *options, code=0, error=None):
        proc = subprocess.run([sys.executable, SCRIPT, self.ipa, *options], cwd=self.ipa.parent,
                              capture_output=True, text=True)
        self.assertEqual(proc.returncode, 2 if error else code, proc.stderr or proc.stdout)
        if error:
            self.assertIn(error, proc.stderr)
            self.assertNotIn("Traceback", proc.stderr)
            self.assertEqual(proc.stdout, "")
        else:
            self.assertEqual(proc.stderr, "")
            return json.loads(proc.stdout)

    def test_inventory_versions_slices_and_manifest_are_read_only(self):
        manifest = self.package()
        before = {p: p.read_bytes() for p in self.ipa.parent.iterdir()}
        result = self.audit("--baseline", self.ipa)
        self.assertEqual(result["issues"], [])
        self.assertEqual(result["ipa"]["sha256"], manifest["files"][0]["sha256"])
        self.assertEqual(result["source"]["commit"], result["manifest"]["wdaCommit"])
        self.assertEqual(result["manifest"]["sha256"], sha(before[self.manifest]))
        files = result["ipa"]["files"]
        self.assertEqual({k: v["sha256"] for k, v in files.items()}, {k: sha(v) for k, v in self.files.items()})
        self.assertEqual(files["Info.plist"]["plist"]["DTXcodeBuild"], "16F6")
        self.assertEqual(files[FRAMEWORK + "version.plist"]["plist"]["ProjectName"], "Citrine_iOS")
        self.assertEqual(files[SUPPORT]["xctestMarkers"], ["XCTest-1234.5"])
        first, second = files[SUPPORT]["slices"]
        self.assertEqual([first["arch"], second["arch"]], ["arm64", "arm64e"])
        self.assertEqual(second["sha256"], sha(thin(0x80000002)))
        self.assertEqual(first["currentVersion"], "1.2.3")
        self.assertEqual(first["loads"], ["@rpath/Testing.framework/Testing"])
        self.assertEqual(first["uuid"], "00010203-0405-0607-0809-0A0B0C0D0E0F")
        self.assertEqual(before, {p: p.read_bytes() for p in self.ipa.parent.iterdir()})

    def test_matching_manifest_does_not_hide_missing_or_changed_materials(self):
        self.package()
        original = self.ipa.with_name("reference.ipa")
        self.ipa.rename(original)
        removed = [k for k in self.files if k.startswith(FRAMEWORK) or k == SUPPORT]
        for key in removed:
            del self.files[key]
        self.files[RUNNER] += b"new build"
        self.files["Frameworks/Other.dylib"] = thin()
        self.package()
        result = self.audit("--baseline", original, code=1)
        self.assertEqual(result["baseline"]["changed"], {RUNNER: sha(thin())})
        self.assertEqual(result["baseline"]["added"], ["Frameworks/Other.dylib"])
        self.assertEqual(result["baseline"]["removed"], sorted(removed))
        self.assertEqual(result["manifest"]["ipaSha256"], result["ipa"]["sha256"])
        self.assertIn("unexpected framework material: Frameworks/Other.dylib", result["issues"])
        for name in removed:
            self.assertIn("missing: " + name, result["issues"])

    def test_no_bundled_testing_requires_runner_and_rejects_each_runtime_member(self):
        removed = {k: self.files.pop(k) for k in list(self.files) if k.startswith(FRAMEWORK) or k == SUPPORT}
        self.package()
        options = ("--ipa-only", "--no-bundled-testing")
        self.assertEqual(self.audit(*options)["issues"], [])
        self.assertEqual(set(self.audit(code=1)["issues"]), {"missing: " + name for name in removed})
        for name, data in removed.items():
            with self.subTest(name=name):
                self.files[name] = data
                self.package()
                self.assertIn("unexpected framework material: " + name, self.audit(*options, code=1)["issues"])
                del self.files[name]
        del self.files[RUNNER]
        self.package()
        self.assertIn("missing: " + RUNNER, self.audit(*options, code=1)["issues"])

    def test_missing_runner_and_inconsistent_plists(self):
        del self.files[RUNNER]
        self.files[FRAMEWORK + "version.plist"] = plistlib.dumps({"CFBundleVersion": "99"})
        self.files[TEST + "Info.plist"] = plistlib.dumps({"CFBundleIdentifier": "unexpected"})
        self.package()
        issues = self.audit(code=1)["issues"]
        self.assertIn("missing: " + RUNNER, issues)
        self.assertIn("Testing.framework: inconsistent CFBundleVersion", issues)
        self.assertIn(TEST + "Info.plist: unexpected CFBundleIdentifier", issues)

    def test_manifest_required_unless_explicitly_skipped(self):
        self.package()
        alt = self.manifest.with_name("copied.json")
        self.manifest.rename(alt)
        self.assertIn("missing provisioning manifest", self.audit(code=1)["issues"])
        self.assertIsNone(self.audit("--ipa-only")["manifest"])
        self.assertEqual(self.audit("--manifest", alt)["manifest"]["platform"], "win32")

    def test_mismatched_commit_and_archive_digest(self):
        m = self.package()
        m.update(wdaCommit="0" * 40)
        m["files"][0]["sha256"] = "1" * 64
        self.manifest.write_text(json.dumps(m))
        issues = self.audit(code=1)["issues"]
        self.assertIn("manifest WDA.ipa sha256 mismatch", issues)
        self.assertIn("manifest wdaCommit differs from vendor/ios-wda/manifest.json", issues)

    def test_missing_duplicate_or_linked_manifest_member(self):
        m = self.package()
        entry = m["files"][0]
        for entries in ([], [entry, entry], [dict(entry, type="symlink", target="elsewhere")]):
            with self.subTest(entries=entries):
                self.manifest.write_text(json.dumps(dict(m, files=entries)))
                self.assertIn("expected one regular WDA.ipa in manifest", self.audit(code=1)["issues"])

    def test_unsafe_or_ambiguous_archive(self):
        link = zipfile.ZipInfo(APP + "link")
        link.external_attr = stat.S_IFLNK << 16
        for name in ("../file", "Info.plist", "info.plist", "embedded.mobileprovision", "_CodeSignature/file", link):
            with self.subTest(name=name):
                self.package([APP + name if isinstance(name, str) else name])
                self.audit(error="unsafe, signed or duplicate")

    def test_malformed_manifest_has_no_success_report(self):
        manifest = self.package()
        for version in (True, 2):
            with self.subTest(version=version):
                self.manifest.write_text(json.dumps(dict(manifest, version=version)))
                self.audit(error="invalid provisioning manifest")

    def test_bad_plist_encoding_or_date_has_no_success_report(self):
        for value in (b'<?xml version="1.0" encoding="x-invalid"?><plist/>',
                      b'<plist><dict><key>date</key><date>invalid</date></dict></plist>'):
            with self.subTest(value=value):
                self.files["Info.plist"] = value
                self.package()
                self.audit(error="invalid 'Info.plist'")

    def test_fat_slices_cannot_overlap(self):
        data = universal()
        self.files[SUPPORT] = data[:28] + data[8:28] + data[48:]
        self.package()
        self.audit(error="overlapping slices")

    def test_invalid_archive_plist_and_truncated_macho(self):
        self.ipa.write_bytes(b"not a zip")
        self.audit(error="not a zip")
        for name, value in [(RUNNER, thin()[:40]), (SUPPORT, universal()[:60]), ("Info.plist", b"bad")]:
            with self.subTest(name=name):
                self.files = materials()
                self.files[name] = value
                self.package()
                self.audit(error=f"invalid '{name}'")


if __name__ == "__main__":
    unittest.main()
