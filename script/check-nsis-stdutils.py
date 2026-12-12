"""Compare the shipped StdUtils kit and the six historical VC6 object claims."""
import argparse
import csv
import hashlib
from pathlib import Path
import struct
import tarfile
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor/nsis"
KIT = "StdUtils-1.14-source.zip"
KIT_HASH = "62f61c969681cb0497e002897b828aa2915cbf400714f53aacc64a5c177b7f80"
VC6_HASH = "3efc3ddf045a459a2b6403f0b821be2cb7c316ffca67dddddb346cea7a9e4f63"
# Exact .text lengths and offsets in the 1.14 Unicode DLL. -1 means absent.
EXPECTED = {"chkstk": (47, 0x12ce0), "ulldiv": (104, 0x12c70), "lldiv": (170, -1),
            "ullshr": (31, 0x12c30), "llshr": (33, -1), "llshl": (31, 0x12c50)}
NOTICES = {"LGPL-2.1.txt": "LGPL.txt",
           "StdUtils-Apache.txt": "Contrib/StdUtils/src/Base64.cpp",
           "StdUtils-BLAKE2.txt": "Contrib/StdUtils/src/blake2/COPYING.txt",
           "StdUtils-RHash.txt": "Contrib/StdUtils/src/rhash/COPYING.txt",
           "StdUtils-Clarification.txt": "LGPL_CLARIFICATION.txt"}


def checked(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch for {path.name}")
    return path


def check_notices(kit, notices):
    for file, origin in NOTICES.items():
        actual = (notices / file).read_bytes()
        source = kit.read(origin)
        if file == "StdUtils-Apache.txt":
            start = source.index(b"/* ===")
            source = source[start:source.index(b"*/", start) + 2]
        # Some upstream texts have CRLF or extra page breaks. Also require
        # the installed bytes to match the checked-in copy without normalization.
        if actual != (VENDOR / file).read_bytes() or actual.split() != source.split():
            raise ValueError(f"Notice differs from reference: {file}")


def object_sections(lib):
    """Read the pinned MS archive's long-name table and x86 COFF object sections."""
    wanted = {fr"build\intel\dll_obj\{name}.obj".encode(): name for name in EXPECTED}
    sections = {}
    names = b""
    pos = 8
    if not lib.startswith(b"!<arch>\n"):
        raise ValueError("Expected an MS library archive")
    while pos < len(lib):
        header = lib[pos:pos + 60]
        size = int(header[48:58])
        member = lib[pos + 60:pos + 60 + size]
        if header[58:] != b"`\n" or size < 0 or len(member) != size:
            raise ValueError("Invalid archive member")
        pos += 60 + size + size % 2
        key = header[:16].strip()
        if key == b"//":
            names = member
        if not key.startswith(b"/") or not key[1:].isdigit():
            continue
        # A suffix search for lldiv.obj or llshr.obj also finds the unsigned versions.
        filename = names[int(key[1:]):].split(b"\0", 1)[0]
        if filename not in wanted:
            continue
        name = wanted[filename]
        machine, count = struct.unpack_from("<HH", member)
        if machine != 0x14c or struct.unpack_from("<H", member, 16)[0] != 0:
            raise ValueError(f"Expected i386 object {name}")
        for i in range(count):
            section = 20 + i * 40
            if member[section:section + 8] != b".text\0\0\0":
                continue
            length, offset = struct.unpack_from("<II", member, section + 16)
            if not length or offset + length > len(member) or name in sections:
                raise ValueError(f"Invalid or duplicate .text for {name}")
            sections[name] = member[offset:offset + length]
    if sections.keys() != EXPECTED.keys():
        raise ValueError(f"Missing COFF objects: {EXPECTED.keys() - sections.keys()}")
    return sections


def audit(downloads, notices, candidate):
    with (VENDOR / "sources.tsv").open(encoding="utf-8") as stream:
        hashes = {r["archive"]: r["sha256"] for r in csv.DictReader(stream, delimiter="\t")}

    def upstream(name):
        return checked(downloads / name, hashes[name])

    with ZipFile(upstream("StdUtils.2018-10-27.zip")) as original:
        dll = original.read("Plugins/Unicode/StdUtils.dll")
    with (ROOT / "docs/maintenance/dev5-native.tsv").open(encoding="utf-8") as stream:
        expected = [r["sha256"] for r in csv.DictReader(stream, delimiter="\t")
                    if r["component"] == "NSIS outer" and r["member"] == "$PLUGINSDIR/StdUtils.dll"]
    if expected != [hashlib.sha256(dll).hexdigest()]:
        raise ValueError("StdUtils.dll differs from the installer reference")
    with (tarfile.open(upstream("StdUtils.2018-10-27.sources.tbz2")) as source,
          ZipFile(upstream("nsis-2.46-Unicode-src.zip")) as api,
          ZipFile(checked(notices / KIT, KIT_HASH)) as kit):
        for name in kit.namelist():
            prefix = "Unicode-NSIS-2.46/"
            content = (api.read(name.removeprefix(prefix)) if name.startswith(prefix)
                       else source.extractfile(name).read())
            if kit.read(name) != content:
                raise ValueError(f"Offline source differs from upstream: {name}")
        check_notices(kit, notices)
        lib = source.extractfile("Contrib/StdUtils/lib/msvcrt_vc6.lib").read()
        if hashlib.sha256(lib).hexdigest() != VC6_HASH:
            raise ValueError("Unexpected msvcrt_vc6.lib")
        print(f"{len(kit.namelist())} kit files and {len(NOTICES)} notices matched. StdUtils.dll {expected[0]}")
    trial = candidate.read_bytes() if candidate else None
    for name, body in sorted(object_sections(lib).items()):
        offset = dll.find(body)
        if (len(body), offset) != EXPECTED[name]:
            raise ValueError(f"Review object {name} against upstream DLL")
        extra = f", comparison file offset {trial.find(body):#x}" if trial is not None else ""
        print(f"{name}.obj .text {len(body)} bytes, upstream offset {offset:#x}{extra}")
    print("Offsets are raw byte matches only. -0x1 indicates no match.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path, help="directory of archives from vendor/nsis/sources.tsv")
    parser.add_argument("--notices", type=Path, default=VENDOR, help="extracted licenses/nsis directory")
    parser.add_argument("--compare", type=Path, help="optional alternative DLL for observation only")
    args = parser.parse_args()
    audit(args.downloads, args.notices, args.compare)
