"""Offline tests for exact CRT object matching and the isolated replacement trial."""
from pathlib import Path
import runpy
import struct
import tempfile
import unittest
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
AUDIT = runpy.run_path(str(ROOT / "script/check-nsis-stdutils.py"))
REBUILD = runpy.run_path(str(ROOT / "script/nsis/rebuild-stdutils.py"))


def archive(names):
    def member(key, data):
        header = key.ljust(48) + str(len(data)).encode().ljust(10) + b"`\n"
        return header + data + b"\n" * (len(data) % 2)

    table = b""
    bodies = b""
    for name in names:
        # One x86 COFF section, followed by synthetic machine code.
        text = name.encode()
        data = struct.pack("<HH16x8s8xII16x", 0x14c, 1, b".text", len(text), 60) + text
        bodies += member(f"/{len(table)}".encode(), data)
        table += fr"build\intel\dll_obj\{name}.obj".encode() + b"\0"
    return b"!<arch>\n" + member(b"//", table) + bodies


class StdUtilsTests(unittest.TestCase):
    def test_signed_and_unsigned_members_are_distinct(self):
        names = list(AUDIT["EXPECTED"])
        for order in (names, names[::-1]):
            self.assertEqual(AUDIT["object_sections"](archive(order)), {n: n.encode() for n in names})

    def test_missing_signed_member_cannot_fall_back_to_unsigned(self):
        with self.assertRaisesRegex(ValueError, "Missing COFF objects"):
            AUDIT["object_sections"](archive(["chkstk", "ulldiv", "ullshr", "llshl"]))

    def test_duplicate_member_rejected(self):
        with self.assertRaisesRegex(ValueError, "duplicate .text"):
            AUDIT["object_sections"](archive([*AUDIT["EXPECTED"], "lldiv"]))

    def test_archive_tampering_rejected_before_parsing(self):
        with tempfile.TemporaryDirectory() as root:
            bad = Path(root) / "StdUtils.2018-10-27.zip"
            bad.write_bytes(b"not the release")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                AUDIT["audit"](bad.parent, AUDIT["VENDOR"], None)

    def test_extracted_notices_must_match_the_kit_and_the_pinned_bytes(self):
        with tempfile.TemporaryDirectory() as root, ZipFile(AUDIT["VENDOR"] / AUDIT["KIT"]) as kit:
            notices = Path(root)
            for name in AUDIT["NOTICES"]:
                (notices / name).write_bytes((AUDIT["VENDOR"] / name).read_bytes())
            AUDIT["check_notices"](kit, notices)
            (notices / "StdUtils-Apache.txt").write_bytes(b"")
            with self.assertRaisesRegex(ValueError, "StdUtils-Apache.txt"):
                AUDIT["check_notices"](kit, notices)

    def test_trial_leaves_the_pinned_kit_intact_and_marks_every_change(self):
        with tempfile.TemporaryDirectory() as root:
            output = Path(root) / "new"
            project = REBUILD["prepare"](output)
            self.assertNotIn("msvcrt_vc6", (project / "StdUtils.vcxproj").read_text("utf-8-sig"))
            self.assertFalse((project / "lib/msvcrt_vc6.lib").exists())
            self.assertIn("CommandLineToArgvW", (project / "src/ParameterParser.cpp").read_text("utf-8"))
            kit = AUDIT["checked"](AUDIT["VENDOR"] / AUDIT["KIT"], AUDIT["KIT_HASH"])
            with ZipFile(kit) as original:
                changed = [output / n for n in original.namelist() if (output / n).read_bytes() != original.read(n)]
                self.assertEqual(len(changed), 6)
                for file in changed:
                    self.assertIn(REBUILD["CHANGE"], file.read_text("utf-16" if file.suffix == ".rc" else "utf-8-sig"))
            with self.assertRaises(FileExistsError):
                REBUILD["prepare"](output)


if __name__ == "__main__":
    unittest.main()
