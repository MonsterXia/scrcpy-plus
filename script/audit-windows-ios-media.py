"""Inspect the Windows onedir helper extracted from a desktop installer."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path

import pefile
from PyInstaller.archive.readers import CArchiveReader


def dll_imports(path):
    directories = ["IMAGE_DIRECTORY_ENTRY_IMPORT", "IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT"]
    with pefile.PE(str(path), fast_load=True) as pe:
        pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY[d] for d in directories])
        return sorted({entry.dll.decode("ascii") for table in ("DIRECTORY_ENTRY_IMPORT", "DIRECTORY_ENTRY_DELAY_IMPORT")
                       for entry in getattr(pe, table, [])}, key=str.lower)


def audit(root, inventory):
    if os.name == "nt":
        # A deep checkout can push unpacked files past MAX_PATH.
        absolute = str(root.resolve())
        if not absolute.startswith("\\\\?\\"):
            absolute = "\\\\?\\UNC\\" + absolute[2:] if absolute.startswith("\\\\") else "\\\\?\\" + absolute
        root = Path(absolute)
    helper = root / "resources/ios-provisioning/device"
    manifest = json.loads((helper.parent / "manifest.json").read_text(encoding="utf-8"))
    expected, verified_links = {}, set()
    for entry in manifest["files"]:
        member = entry["file"]
        if not member.startswith("device/"):
            continue
        kind = entry.get("type")
        location = helper.parent / member
        if kind == "directory":
            # The installer may omit empty directories.
            if location.is_symlink() or (location.exists() and not location.is_dir()):
                raise ValueError(f"Unexpected type for helper directory: {member}")
        elif kind == "symlink":
            if (not location.is_symlink() or location.readlink().as_posix() != entry["target"]
                    or not location.resolve(strict=True).is_relative_to(helper.parent.resolve())):
                raise ValueError(f"Unlisted or modified helper link: {member}")
            verified_links.add(member)
        else:
            expected[member] = entry["sha256"]
    executable = helper / "ios-device.exe"
    pyz = CArchiveReader(str(executable)).open_embedded_archive("PYZ.pyz")
    modules = sorted(name for name in pyz.toc if name == "av" or name.startswith("av."))
    media_dll = re.compile(r"^(?:lib)?(?:avcodec|x264|x265)(?:[-.\d].*)?\.dll$", re.I)
    media_files, linked, avcodec, metadata = [], {}, {}, []
    files = sorted(p for p in root.rglob("*") if p.is_file())
    pe_count = 0
    with inventory.open("w", encoding="utf-8", newline="\n") as out:
        out.write("sha256\tbytes\tpath\n")
        for p in files:
            rel = p.relative_to(root).as_posix()
            with p.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            out.write(f"{digest}\t{p.stat().st_size}\t{rel}\n")
            if not p.is_relative_to(helper):
                continue
            member = p.relative_to(helper.parent).as_posix()
            if member not in verified_links and (p.is_symlink() or expected.pop(member, None) != digest):
                raise ValueError(f"Unlisted or modified helper file: {rel}")
            parts = p.relative_to(helper).as_posix().lower().split("/")
            if "av" in parts or "av.libs" in parts or media_dll.match(p.name):
                media_files.append(rel)
            if p.name == "METADATA" and p.parent.match("av-*.dist-info"):
                metadata.append(rel)
            if p.suffix.lower() in {".dll", ".pyd", ".exe"}:
                imports = dll_imports(p)
                pe_count += 1
                if any(media_dll.match(dll) for dll in imports):
                    linked[rel] = [dll for dll in imports if media_dll.match(dll)]
                if re.match(r"^(?:lib)?avcodec", p.name, re.I):
                    avcodec[rel] = imports
    if expected:
        raise ValueError(f"Missing helper file: {next(iter(expected))}")
    return dict(files=len(files), helperPEs=pe_count, pyzModules=len(pyz.toc), avModules=modules,
                mediaFiles=media_files, mediaImports=linked, avcodecImports=avcodec, avMetadata=metadata)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("unpacked", type=Path)
    parser.add_argument("inventory", type=Path, help="TSV output outside the unpacked tree")
    parser.add_argument("--expect-no-pyav", action="store_true")
    args = parser.parse_args()
    if args.inventory.resolve().is_relative_to(args.unpacked.resolve()):
        parser.error("place inventory outside the unpacked tree")
    result = audit(args.unpacked, args.inventory)
    print(json.dumps(result, indent=2))
    if args.expect_no_pyav and any(result[key] for key in ("avModules", "mediaFiles", "mediaImports")):
        raise SystemExit("Frozen Windows helper contains PyAV media code or links")
