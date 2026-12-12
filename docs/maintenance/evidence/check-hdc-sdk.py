# SPDX-License-Identifier: MIT
"""Verify OpenHarmony Toolchains ZIPs and reproduce HDC and libusb notices offline."""

import argparse
import hashlib
import io
import json
import zipfile
from pathlib import Path

HOST = Path(__file__).resolve().parents[3] / "vendor/harmony-host"
TARGETS = {
    "win-x64": ("windows-x64.zip", ("hdc.exe", "libusb_shared.dll")),
    "mac-arm64": ("darwin-arm64.zip", ("hdc", "libusb_shared.dylib")),
    "mac-x64": ("darwin-x64.zip", ("hdc", "libusb_shared.dylib")),
}
FILES = b"=" * 60 + b"\nNotices for file(s):\n"
SOFTWARE = b"-" * 60 + b"\nNotices for software(s):\n"


def check(ok, detail):
    if not ok:
        raise ValueError(f"HDC SDK evidence mismatch: {detail}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def matches_target(data, target):
    # The SDK metadata omits the CPU type. Inspect the PE or Mach-O header.
    if target == "win-x64":
        offset = int.from_bytes(data[60:64], "little")
        return data.startswith(b"MZ") and data.startswith(b"PE\0\0\x64\x86", offset)
    cpu = 0x0100000C if target == "mac-arm64" else 0x01000007
    return data.startswith(b"\xcf\xfa\xed\xfe" + cpu.to_bytes(4, "little"))


def notice_for(notice, name):
    path = f"/toolchains/{name}".encode()
    matches = []
    for group in notice.split(FILES)[1:]:
        files, separator, body = group.partition(SOFTWARE)
        check(separator, "NOTICE.txt group separator")
        if path in files.splitlines():
            matches.append(body)
    check(len(matches) == 1, f"NOTICE.txt group for {name}")
    body = matches[0]
    if name.startswith("hdc"):
        check(b"Apache License" in body and b"Version 2.0, January 2004" in body, name)
    else:
        check(body.startswith(b"Software: libusb\nVersion: 1.0.28\nPath: //third_party/libusb\n")
              and b"GNU LESSER GENERAL PUBLIC LICENSE" in body, name)
    return body


def read_target(directory, sdk, members, target):
    filename, names = TARGETS[target]
    pin = sdk["targets"][target]
    data = (directory / filename).read_bytes()
    check(len(data) == pin["size"] and sha(data) == pin["sha256"], filename)
    expected = members[pin["sha256"]]
    check(expected.keys() == pin["sizes"].keys() == set(names), f"{target} member names")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        paths = archive.namelist()
        check(len(paths) == len(set(paths)), f"{target} duplicate ZIP entries")
        meta = json.loads(archive.read("toolchains/oh-uni-package.json"))
        check(meta["path"] == "toolchains" and meta["displayName"] == "Toolchains"
              and meta["releaseType"] == "Release" and meta["version"] == sdk["version"]
              and meta["platformVersion"] == sdk["version"].rsplit(".", 1)[0]
              and meta["apiVersion"] == sdk["apiVersion"], f"{target} oh-uni-package.json")
        notice = archive.read("toolchains/NOTICE.txt")
        check(sha(notice) == pin["noticeSha256"], f"{target} NOTICE.txt")
        groups = {}
        for name in names:
            binary = archive.read("toolchains/" + name)
            check(len(binary) == pin["sizes"][name] and sha(binary) == expected[name]
                  and matches_target(binary, target), f"{target} {name}")
            groups[name] = notice_for(notice, name)
        print(target, pin["sha256"], *names)
        return groups


def verify(directory, write):
    sdk = json.loads((HOST / "sdk.json").read_bytes())
    members = json.loads((HOST / "members.json").read_bytes())
    check(sdk["targets"].keys() == TARGETS.keys(), "SDK targets")
    # Only merge byte-identical software sections, including upstream whitespace.
    groups = {}
    for target in TARGETS:
        for name, body in read_target(directory, sdk, members, target).items():
            groups.setdefault(body, []).append(f"{target:<11}/toolchains/{name}\n".encode())
    check(len(groups) == 2 and all(len(files) == 3 for files in groups.values()), "shared NOTICE.txt groups")
    output = [
        f"OpenHarmony SDK Toolchains {sdk['version']}\n".encode(),
        b"HDC and libusb entries from toolchains/NOTICE.txt\n\n",
    ]
    for body, files in groups.items():
        output.extend([FILES, *files, SOFTWARE, body])
    notices = b"".join(output)
    path = HOST / "sdk-notices.txt"
    if write:
        path.write_bytes(notices)
    check(path.read_bytes() == notices, path)
    print(path.name, len(notices), sha(notices))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Directory containing " + ", ".join(t[0] for t in TARGETS.values()))
    parser.add_argument("--write", action="store_true", help="Regenerate vendor/harmony-host/sdk-notices.txt")
    args = parser.parse_args()
    verify(args.archives, args.write)
