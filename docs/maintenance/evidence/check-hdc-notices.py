# SPDX-License-Identifier: MIT
"""Verify HDC mirror members, Mach-O object lists and reference notices offline."""

import argparse
import hashlib
import json
import struct
import tarfile
import zipfile
from collections import Counter
from pathlib import Path

HOST = Path(__file__).resolve().parents[3] / "vendor/harmony-host"
SOURCES = [
    ("HDC", "developtools_hdc",
     ["5834599c805028ab715bc284db6d4c3f5e8ae963", "3575a53d73e486165b808b875635ef4be0774f3b"],
     ["src/common/base.cpp", "src/host/ext_client.cpp", "src/common/circle_buffer.cpp",
      "src/common/compress.cpp", "LICENSE"]),
    ("libsec (libboundscheck 1.1.16)", "third_party_bounds_checking_function",
     ["db9050d4cd95292166c1e66523b5124feb53fcf1"], ["src/memcpy_s.c", "LICENSE"]),
    ("libuv 1.48.0", "third_party_libuv",
     ["616d0c0105339489a876ab3e3e2de1318cf8eb0b", "056d379b1fd87cef66767f9462e54ea0fff8a990"],
     ["LICENSE", "LICENSE-extra", "include/uv/tree.h", "src/heap-inl.h", "src/inet.c",
      "src/random.c", "src/strscpy.c", "src/win/snprintf.c", "src/unix/log_unix.c"]),
    ("LZ4 1.9.4 library", "third_party_lz4",
     ["7beb6949241a883870eb6b955610fd67497b9e80"], ["lib/LICENSE"]),
    ("libcrypto (OpenSSL 3.0.9)", "third_party_openssl",
     ["b000219e108229128191d6d85881330e7972b35c", "b054f80759f66dd3949a5854ae70070ea6f54e13"],
     ["AUTHORS.md", "COPYRIGHT.OpenSource", "LICENSE.txt", "NOTICE"]),
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, label):
    if not condition:
        raise ValueError(f"HDC evidence mismatch: {label}")


def object_list(data):
    """N_OSO entries from the original thin little-endian Mach-O, without build paths."""
    check(data[:4] == bytes.fromhex("cffaedfe"), "Mach-O header")
    offset = 32
    for _ in range(struct.unpack_from("<I", data, 16)[0]):
        command, size = struct.unpack_from("<II", data, offset)
        if command == 2:  # LC_SYMTAB
            table, count, strings, length = struct.unpack_from("<IIII", data, offset + 8)
            names = []
            for i in range(count):
                index, kind = struct.unpack_from("<IB", data, table + 16 * i)
                if kind == 0x66:  # N_OSO
                    start = strings + index
                    name = data[start:data.index(b"\0", start, strings + length)].decode()
                    names.append(name.split("/obj/", 1)[1])
            return sorted(names)
        offset += size
    raise ValueError("Missing LC_SYMTAB")


def check_mirror(directory):
    members = json.loads((HOST / "mirror-members.json").read_bytes())
    for target, digest in [
        ("mac-arm64", "b646951c4881c156f2220f80c9f7a8c903f259891c04a0df3b9f5df0faabf5a6"),
        ("mac-x64", "69cee805ee5803acb4c6a1d82ff85ae8d9f653b91a7ba076ccdbc0eeb0dd346e"),
        ("win-x64", None),
    ]:
        archive = directory / f"hdc-{target}.zip"
        expected = members[sha(archive.read_bytes())]
        with zipfile.ZipFile(archive) as source:
            check(sorted(source.namelist()) == sorted(expected), target)
            for name, value in expected.items():
                check(sha(source.read(name)) == value, name)
            if digest:
                names = object_list(source.read("hdc"))
                check(sha(("\n".join(names) + "\n").encode()) == digest, target)
                print(target, len(names), Counter("/".join(n.split("/")[:2]) for n in names))
            else:
                check("hdc.exe" in expected, target)
                print(target, "ZIP and members only")


def reference_notices(directory):
    sections = []
    for component, project, revisions, files in SOURCES:
        sections.append(component.encode())
        texts = {}
        for revision in revisions:
            sections.append(f"https://github.com/openharmony/{project}/tree/{revision}".encode())
            stem = f"{project}-{revision}"
            with tarfile.open(directory / (stem + ".tar.gz")) as archive:
                for name in files:
                    data = archive.extractfile(stem + "/" + name).read()
                    if name.endswith((".cpp", ".c", ".h")):
                        data = data[:data.index(b"*/") + 2]
                        check(data.startswith(b"/*") and b"Copyright" in data, name)
                        name += " (opening comment)"
                    check(texts.setdefault(name, data) == data, name)
        # OpenSSL publishes the same bytes as both LICENSE.txt and NOTICE.
        if "NOTICE" in texts:
            check(texts["NOTICE"] == texts["LICENSE.txt"], component)
            texts["LICENSE.txt and NOTICE"] = texts.pop("NOTICE")
            del texts["LICENSE.txt"]
        for name, data in texts.items():
            sections.extend([name.encode(), data])
    return b"\n\n".join(sections)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path)
    directory = parser.parse_args().archives
    check_mirror(directory)
    notices = reference_notices(directory)
    check(notices == (HOST / "hdc-reference-notices.txt").read_bytes(), "reference notices")
    print("Verified reference notices", sha(notices))
