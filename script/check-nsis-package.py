"""Verify the shipped Windows installer and uninstaller against the NSIS audit."""
import argparse
import csv
import hashlib
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
UNINSTALLER = "Uninstall Scrcpy Plus.exe"
# Raw .text of the official 3.04 strlen_8192 Stubs/zlib-x86-unicode.
STUB_CODE = "ce82fa2004645edaffdd8fd1f54321b03658763348fada9402003d62f0ddff6b"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_stub(path):
    with path.open("rb") as stream:
        stream.seek(60)
        pe_offset, = struct.unpack("<I", stream.read(4))
        stream.seek(pe_offset)
        signature, machine, count, _, _, _, optional_size, _ = struct.unpack(
            "<4sHHIIIHH", stream.read(24))
        if signature != b"PE\0\0" or machine != 0x14c:
            raise ValueError(f"Expected x86 PE in {path.name}")
        stream.seek(optional_size, 1)
        for _ in range(count):
            section = stream.read(40)
            if section[:8].rstrip(b"\0") == b".text":
                size, start = struct.unpack_from("<II", section, 16)
                stream.seek(start)
                if hashlib.sha256(stream.read(size)).hexdigest() == STUB_CODE:
                    return
                break
    raise ValueError(f"Unexpected NSIS stub code in {path.name}")


def check_plugins(archive, output, expected, extra=()):
    tool = shutil.which("7zz") or shutil.which("7z")
    if not tool:
        raise RuntimeError("7-Zip is required to inspect NSIS archives")
    check_stub(archive)
    subprocess.run([tool, "x", "-bd", "-y", f"-o{output}", str(archive),
                    "$PLUGINSDIR/*.dll", *extra], check=True, stdout=subprocess.DEVNULL)
    actual = {file.name: digest(file) for file in (output / "$PLUGINSDIR").glob("*")}
    if actual != expected:
        raise ValueError(f"{archive.name}: expected {expected}, found {actual}")
    print(f"{archive.name} {digest(archive)}: zlib x86 Unicode, {len(actual)} DLL hashes matched")


def check_installed(directory, embedded):
    installed = directory / UNINSTALLER
    if digest(installed) != digest(embedded):
        raise ValueError("Installed uninstaller differs from the embedded executable")
    checked_in = ROOT / "vendor/nsis"
    notices = directory / "licenses/nsis"
    expected = {file.name: digest(file) for file in checked_in.iterdir() if file.is_file()}
    actual = {file.name: digest(file) for file in notices.iterdir() if file.is_file()}
    if expected != actual:
        raise ValueError("Installed NSIS license files differ from vendor/nsis")
    print(f"Installed uninstaller and {len(actual)} notice files matched")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installer", type=Path)
    parser.add_argument("--installed", type=Path)
    parser.add_argument("--dev5", action="store_true", help="audit the historical dev.5 installer")
    parser.add_argument("--nsis7z-sha256", help="trusted SHA-256 of the independently built scrcpy7z.dll")
    args = parser.parse_args()
    if args.nsis7z_sha256 and (args.dev5 or len(args.nsis7z_sha256) != 64 or
                              any(c not in "0123456789abcdef" for c in args.nsis7z_sha256)):
        parser.error("Expected a lowercase SHA-256 for a current installer")
    with (ROOT / "docs/maintenance/dev5-native.tsv").open() as inventory:
        plugins = {row["member"].split("/")[-1]: row["sha256"]
                   for row in csv.DictReader(inventory, delimiter="\t")
                   if row["component"] == "NSIS outer" and row["member"].endswith(".dll")}
    if not args.dev5:
        del plugins["WinShell.dll"]
    extractor = "nsis7z.dll"
    if args.nsis7z_sha256:
        del plugins[extractor]
        extractor = "scrcpy7z.dll"
        plugins[extractor] = args.nsis7z_sha256
    with tempfile.TemporaryDirectory() as directory:
        outer = Path(directory) / "installer"
        inner = Path(directory) / "uninstaller"
        check_plugins(args.installer, outer, plugins, [f"$R0/{UNINSTALLER}"])
        embedded = outer / "$R0" / UNINSTALLER
        check_plugins(embedded, inner, {k: v for k, v in plugins.items() if k != extractor})
        if args.installed:
            check_installed(args.installed, embedded)


if __name__ == "__main__":
    main()
