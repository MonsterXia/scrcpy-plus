# SPDX-License-Identifier: MIT
"""Reproduce the OpenHarmony 7.0 reference notices and check SDK HDC inputs offline."""

import argparse
import json
import runpy
import struct
import tarfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
REFERENCE = runpy.run_path(str(HERE / "check-hdc-notices.py"))
HOST, check, sha = REFERENCE["HOST"], REFERENCE["check"], REFERENCE["sha"]
protocol = runpy.run_path(str(HERE / "hdc-source-check.py"))["protocol"]

# Project, public SDK manifest revision, Git archive SHA-256, shared texts, additions.
INPUTS = [
    ("HDC", "developtools_hdc", "e7468ef49421bf3e78d79f7dd2ec77260ecbe0c0",
     "0eab41d8179a70b0a6a3d8776227f2200e01078f8dd2e994e6ff98130156c3ee",
     ["LICENSE"], ["src/common/hdc_ssl.cpp", "src/common/hdc_statistic_reporter.cpp", "src/host/runtime_config.cpp"]),
    ("libsec (libboundscheck 1.1.16)", "third_party_bounds_checking_function", "2ae82839ecaaa7d031e66ccbd2076d671acfd615",
     "59a2edd31dabd1cffff4ab3eb30a77506eb1a3fa979fd5823a9b410aeb3547e1",
     ["LICENSE", "src/memcpy_s.c"], []),
    ("libuv 1.52.0", "third_party_libuv", "26cb8e7ae51f0d1ee65a390e3225224c28fca2fe",
     "f02951d843f836fd74339e0dcb425ebb6804e17027fc9ab5d51b19acd9d77d1a",
     ["LICENSE", "LICENSE-extra", "include/uv/tree.h", "src/heap-inl.h", "src/inet.c", "src/random.c",
      "src/strscpy.c", "src/win/snprintf.c", "src/unix/log_unix.c"], ["src/idna.c"]),
    ("LZ4 1.10.0 library", "third_party_lz4", "20813c1a8e000c80c6ceab35e4ecea44d01a58ec",
     "b238d070abc81ebcb002533eec242373ff37585c2607038a25d5cf1041270b04",
     ["lib/LICENSE"], ["lib/lz4.c"]),
    ("libcrypto and libssl (OpenSSL 3.0.9)", "third_party_openssl", "448a110352e8c36cc29828f53ffe0a44c1d56500",
     "751f9c0494bf098e1356fa8b986d16f0b644dd5264988c5d489e251a3ce0a4e8",
     ["AUTHORS.md", "COPYRIGHT.OpenSource", "LICENSE.txt", "NOTICE"], []),
]
OBJECTS = {
    "mac-arm64": "e1fb89be33555908116596a890ed16ab4908f1d0da1cb4ff73955306c5c75dfa",
    "mac-x64": "c17c096da0cafd48f83e3b066ad5954fb87c223b26114437e31a35180f83e1c1",
}


def check_sources(directory):
    historical = (HOST / "hdc-reference-notices.txt").read_bytes()
    sections = [
        b"OpenHarmony 7.0 source references for SDK Toolchains 26.0.0.38",
        b"These references come from the public OpenHarmony 7.0 SDK source manifest.\n"
        b"The exact build inputs of the SDK Manager executables remain unconfirmed.\n"
        b"Shared texts are reproduced in the accompanying historical references.\n"
        b"For C and C++ files the cited text is the opening license comment.",
    ]
    for title, project, revision, digest, shared, extra in INPUTS:
        path = directory / f"{project}-{revision}.tar.gz"
        check(sha(path.read_bytes()) == digest, path)
        with tarfile.open(path) as archive:
            check(archive.pax_headers.get("comment") == revision, project)
            sources = {}
            for entry in archive:
                name = entry.name.partition("/")[2]
                if entry.isfile() and (project == "developtools_hdc" or name in shared + extra):
                    sources[name] = archive.extractfile(entry).read()
        if project == "developtools_hdc":
            hdc = sources
            check(b"HDC_VERSION_NUMBER = 0x30200500;" in hdc["src/common/define.h"], title)
            check(protocol(hdc) == "73c487f8b34a2ba5", "protocol")
        sections.extend([
            title.encode(), f"https://github.com/openharmony/{project}/tree/{revision}".encode(),
            ("Shared texts in the historical references\n" + "\n".join("  " + name for name in shared)).encode(),
        ])
        for name in shared + extra:
            data = sources[name]
            if name.endswith((".c", ".cpp", ".h")):
                data = data[:data.index(b"*/") + 2]
                check(data.startswith(b"/*") and b"Copyright" in data, name)
            if name in shared:
                check(data in historical, f"{project}/{name}")
            else:
                sections.extend([name.encode(), data])
    result = b"\n\n".join(sections) + b"\n"
    check(result == (HOST / "hdc-sdk-reference-notices.txt").read_bytes(), "SDK source references")
    print(len(INPUTS), "source archives,", len(result), "notice bytes,", sha(result))
    return hdc


def check_mac(target, data, hdc):
    names = REFERENCE["object_list"](data)
    check(sha(("\n".join(names) + "\n").encode()) == OBJECTS[target], target)
    check(len(names) == len(set(names)), "duplicate object")
    for name in names:
        if name.startswith("developtools/hdc/"):
            source = name.removeprefix("developtools/hdc/").replace("/hdc/", "/").removesuffix(".o") + ".cpp"
            check(source in hdc, source)
    counts = Counter(name.split("/")[-1].partition("(")[0] if name.startswith("third_party/openssl/")
                     else name.split("/")[1] for name in names)
    print(target, len(names), "objects", dict(counts))
    offset = 32
    for _ in range(struct.unpack_from("<I", data, 16)[0]):
        command, size = struct.unpack_from("<II", data, offset)
        if command == 0x1D:  # LC_CODE_SIGNATURE. Inspect the label only, not certificate validity.
            start, length = struct.unpack_from("<II", data, offset + 8)
            check(b"Developer ID Application: OpenAtom Foundation (RVSQZNHQM5)" in data[start:start + length],
                  f"{target} signature label")
            return
        offset += size
    raise ValueError(f"Missing code signature in {target}")


def check_cache(directory, hdc):
    sdk = json.loads((HOST / "sdk.json").read_bytes())
    members = json.loads((HOST / "members.json").read_bytes())
    targets = runpy.run_path(str(HERE / "check-hdc-sdk.py"))["TARGETS"]
    check(sdk["version"] == "26.0.0.38" and set(sdk["targets"]) == {*OBJECTS, "win-x64"}, "SDK targets")
    for target, pin in sdk["targets"].items():
        expected = members[pin["sha256"]]
        check(expected.keys() == pin["sizes"].keys() == set(targets[target][1]), target)
        for name, digest in expected.items():
            data = (directory / target / name).read_bytes()
            check(len(data) == pin["sizes"][name] and sha(data) == digest, f"{target}/{name}")
            if name.startswith("libusb_shared."):
                continue
            check(protocol(hdc).encode() + b"\0" in data, f"{target} protocol")
            if target in OBJECTS:
                check_mac(target, data, hdc)
            else:
                for marker in (b"1.52.0", b"1.10.0", b"OpenSSL Default Provider\0" + b"3.0.9",
                               b"LIFE_BARRIER) && (((barrier_t *)*barrier)->busy > 0)\0../src/barrier.c",
                               b"LIFE_RWLOCK) && (((rwlock_t *)*rwl)->busy > 0)\0../src/rwlock.c",
                               b"libcxxabi/src/cxa_personality.cpp", b"libcxxabi/src/cxa_demangle.cpp"):
                    print(target, marker, data.index(marker + b"\0"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Directory of <project>-<revision>.tar.gz files")
    parser.add_argument("--cache", type=Path, help="Optional SDK cache with all three original target directories")
    args = parser.parse_args()
    host_sources = check_sources(args.archives)
    if args.cache:
        check_cache(args.cache, host_sources)
