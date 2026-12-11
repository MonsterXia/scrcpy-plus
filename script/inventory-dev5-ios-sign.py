# SPDX-License-Identifier: MIT
"""Compare dev.5's two signing executables, Cargo build logs, notices and lockfile."""
import argparse
import csv
import hashlib
import re
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

import lief


REPO = Path(__file__).resolve().parents[1]


def inspect_binary(path, platform):
    if platform == "windows-x64":
        binary = lief.PE.parse(str(path))
        if binary.header.machine.name != "AMD64":
            raise ValueError("Expected x64 PE")
        imports = [entry.name for entry in binary.imports]
        delay = [entry.name for entry in binary.delay_imports]
        print("PE imports:", ", ".join(imports), " delay:", delay, file=sys.stderr)
    else:
        executable = lief.MachO.parse(str(path))
        binary = executable.at(0)
        if executable.size != 1 or binary.header.cpu_type.name != "ARM64":
            raise ValueError("Expected arm64 Mach-O")
        print("Mach-O imports:", ", ".join(lib.name for lib in binary.libraries), file=sys.stderr)
    data = path.read_bytes().replace(b"\\", b"/")
    for source in (b"macho.rs", b"signature.rs"):
        if b"apple-codesign-quick-0.1.0/src/" + source not in data:
            raise ValueError(f"{platform} lacks the recorded {source!r} marker")


def collect(platform, directory, job, locked, inventory):
    signer = directory / ("ios-sign.exe" if platform == "windows-x64" else "ios-sign")
    notices = directory / "THIRD_PARTY_NOTICES.txt"
    for path in (signer, notices):
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != inventory[platform, path.name]:
            raise ValueError(f"{platform}/{path.name} differs from the dev.5 inventory")
    inspect_binary(signer, platform)
    text = notices.read_text(encoding="utf-8")
    rust = text.split("\nRust signing component dependencies\n", 1)[1].split("\nWDA\n", 1)[0]
    entries = re.findall(r"^([\w-]+) ([\w.+-]+) — (.+)$", rust, re.MULTILINE)
    licenses = {(name, version): license for name, version, license in entries}
    if len(entries) != len(locked) or licenses.keys() != locked:
        raise ValueError(f"{platform} notice entries differ from Cargo.lock")
    build = job.split("> scrcpy-plus@1.0.5-dev.5 build:ios", 1)[1]
    build, finished, _ = build.partition("Finished `release` profile")
    compiled = set(re.findall(r"\bCompiling ([\w-]+) v([\w.+-]+)", build))
    if not finished or ("scrcpy-plus-ios-sign", "0.1.0") not in compiled or compiled - locked:
        raise ValueError(f"{platform} signing build log differs from the lock or is incomplete")
    print(f"{platform}: {len(compiled)} compiled, {len(entries)} notice entries,"
          f" nab138 copyright occurrences: {text.count('Copyright (c) 2025 nab138')}", file=sys.stderr)
    return licenses, compiled


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("windows", type=Path, help="directory containing ios-sign.exe and its notices")
    parser.add_argument("mac", type=Path, help="directory containing ios-sign and its notices")
    parser.add_argument("logs", type=Path, help="Actions run 46350485773 logs ZIP")
    parser.add_argument("output", type=Path, help="output TSV file")
    args = parser.parse_args()
    release_lock = subprocess.check_output(
        ["git", "show", "v1.0.5-dev.5:native/ios-sign/Cargo.lock"], cwd=REPO, encoding="utf-8"
    )
    locked = {(pkg["name"], pkg["version"]) for pkg in tomllib.loads(release_lock)["package"]}
    with (REPO / "docs/maintenance/dev5-native.tsv").open(encoding="utf-8") as stream:
        inventory = {(r["platform"], Path(r["member"]).name): r["sha256"]
                     for r in csv.DictReader(stream, delimiter="\t") if "/ios-provisioning/" in r["member"]}
    with zipfile.ZipFile(args.logs) as logs:
        windows, win_compiled = collect("windows-x64", args.windows,
            logs.read("1_windows-release.txt").decode("utf-8-sig"), locked, inventory)
        mac, mac_compiled = collect("macos-arm64", args.mac,
            logs.read("0_macos-release.txt").decode("utf-8-sig"), locked, inventory)
    if windows != mac:
        raise ValueError("The two Rust notice license expressions differ")
    with args.output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
        writer.writerow(["crate", "version", "notice_expression", "compiled_windows_x64", "compiled_macos_arm64"])
        for key in sorted(locked):
            writer.writerow([*key, windows[key], int(key in win_compiled), int(key in mac_compiled)])


if __name__ == "__main__":
    main()
