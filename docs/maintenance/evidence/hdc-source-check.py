# SPDX-License-Identifier: MIT
"""Verify recorded HDC sources offline without unpacking or running them."""

import argparse
import csv
import hashlib
import json
import re
import tarfile
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
HOST = HERE.parents[2] / "vendor/harmony-host"
WINPTHREADS = "mingw-w64-libraries/winpthreads"
DEPENDENCIES = {
    "bounds_checking_function": "libsec_static",
    "libusb": "libusb",
    "libuv": "uv_static",
    "lz4": "liblz4_static",
    "openssl": "libcrypto_static",
}


def check(ok, detail):
    if not ok:
        raise ValueError(f"HDC source evidence mismatch: {detail}")


def read_sources(directory):
    sources = {}
    selected = ("tag/", "ohos/sdk/", WINPTHREADS + "/src/", WINPTHREADS + "/include/")
    individual = {"BUILD.gn", "prebuilts_download_config.json", WINPTHREADS + "/COPYING"}
    with (HERE / "hdc-sources.tsv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream, delimiter="\t"):
            path = directory / row["file"]
            check(hashlib.sha256(path.read_bytes()).hexdigest() == row["sha256"], path)
            project, revision = path.name.removesuffix(".tar.gz").rsplit("-", 1)
            with tarfile.open(path) as archive:
                check(archive.pax_headers.get("comment") == revision, path)
                files = {}
                for entry in archive:
                    name = entry.name.partition("/")[2]
                    needed = project == "developtools_hdc" or name in individual or name.startswith(selected)
                    if entry.isfile() and needed:
                        files[name] = archive.extractfile(entry).read()
                sources.setdefault(project, {})[revision] = files
    return sources


def protocol(files):
    # These inputs have an opening brace on each struct line. Use LF as on the build hosts.
    lines = []
    for path in files["scripts/file_path.cfg"].decode().splitlines():
        depth = 0
        for line in files[path.strip().lstrip("/")].decode().splitlines():
            text = line.strip()
            if depth:
                lines.append(text)
                depth += int("{" in text) - int("}" in text)
            if "struct" in text:
                lines.append(text)
                depth += 1
    return hashlib.sha256(("\n".join(lines) + "\n").encode()).hexdigest()[:16]


def host_files(files):
    return {name: data for name, data in files.items()
            if name.startswith(("src/common/", "src/host/")) and name.endswith((".h", ".cpp"))}


def check_sdk_manifest(version, manifest):
    # Compare the exact SDK member, keeping original whitespace and line endings.
    lines = manifest.splitlines(keepends=True)
    if version == "5.0.2":
        expected = "0f49b03f0df59ad363c4eac4a78e1f50538df7113f57752595bdd49c81e2123f"
    else:
        check(version == "5.0.3", version)
        expected = "14bba3ae219b1e2579c6add1b0a655366ac30bede75c2aa52217afab30c7a906"
        # Only these two project lines move between the 5.0.3 tag and SDK.
        for name, old, new in ((b"kernel_linux_5.10", 172, 170),
                               (b"multimedia_media_foundation", 192, 189)):
            line = lines.pop(old - 1)
            check(b'<project name="' + name + b'"' in line, name)
            lines.insert(new - 1, line)
    check(hashlib.sha256(b"".join(lines)).hexdigest() == expected, version + " SDK manifest")


def check_release(sources, version, count, expected_version, expected_protocol):
    manifest, = (value for files in sources["manifest"].values() for value in files.values()
                 if f'dest-branch="OpenHarmony-{version}-Release"'.encode() in value)
    check_sdk_manifest(version, manifest)
    revisions = {p.get("name"): p.get("revision") for p in ET.fromstring(manifest).findall("project")}
    build = sources["build"][revisions["build"]]
    modules = json.loads(build["ohos/sdk/ohos_sdk_description_std.json"])
    for label in ("//developtools/hdc:hdc", "//third_party/libusb:libusb"):
        item, = (m for m in modules if m.get("module_label") == label)
        check(item["install_dir"] == "toolchains" and {"windows", "darwin"} <= set(item["target_os"]), label)
    for tool in (b"mingw:mingw_x86_64", b"mac:clang_arm64", b"mac:clang_x64"):
        check(tool in build["ohos/sdk/sdk.gni"], tool)
    check(b"mingw-w64/11.0.1/clang-mingw-20240510" in build["prebuilts_download_config.json"], version)
    hdc = sources["developtools_hdc"][revisions["developtools_hdc"]]
    gn = hdc["BUILD.gn"].decode()
    host = gn.split('ohos_executable("hdc") {', 1)[1].split("\n}", 1)[0]
    for name, lib in DEPENDENCIES.items():
        project = "third_party_" + name
        dep = sources[project][revisions[project]]
        check(f'"{name}:{lib}"' in host and f'("{lib}")'.encode() in dep["BUILD.gn"], name)
    check('"-lpthread"' in host and b"hdc_support_uart = true" in hdc["hdc.gni"], version)
    files = host_files(hdc)
    compiled = {name for name in files if name.endswith(".cpp")}
    common = gn.split("hdc_common_sources = [", 1)[1].split("hash_sources", 1)[0]
    names = set(re.findall(r'"(src/(?:common|host)/\w+\.cpp)"', common + host))
    check("sources += hdc_common_sources" in host and 'hdc_common_sources += [ "src/common/uart.cpp" ]' in gn, version)
    check(len(compiled) == count and compiled == names | {"src/common/uart.cpp"}, version)
    check(all(b"Apache License, Version 2.0" in data.split(b"*/", 1)[0] for data in files.values()), version)
    number = re.search(rb"HDC_VERSION_NUMBER = (0x[0-9a-fA-F]+);", files["src/common/define.h"])
    check(number and int(number[1], 16) == expected_version, version)
    check(protocol(hdc) == expected_protocol, version)
    print(version, hashlib.sha256(manifest).hexdigest(), len(files), "host files,",
          count, "C++ sources,", expected_protocol)
    return files


def check_winpthreads(sources, executable):
    (revision, files), = sources["mingw-w64"].items()
    sections = [
        b"Winpthreads (MinGW-w64 11.0.1, Windows HDC reference)",
        f"https://github.com/mingw-w64/mingw-w64/tree/{revision}/{WINPTHREADS}".encode(),
        b"MIT copyright lines from the reference source headers",
    ]
    for name in ("src/barrier.c", "src/rwlock.c", "src/mutex.c", "src/spinlock.c", "include/pthread_signal.h"):
        data = files[f"{WINPTHREADS}/{name}"]
        credits = [line.strip() for line in data.splitlines() if b"Copyright (c)" in line]
        sections.append(b"\n".join([name.encode(), *credits]))
    sections.extend([b"COPYING", files[f"{WINPTHREADS}/COPYING"]])
    check(b"\n\n".join(sections) == (HOST / "hdc-winpthreads-reference.txt").read_bytes(), "Winpthreads notices")
    print("Winpthreads reference notices verified")
    if executable is None:
        return
    binary = executable.read_bytes()
    members = json.loads((HOST / "mirror-members.json").read_bytes())
    digest = hashlib.sha256(binary).hexdigest()
    check(any(m.get("hdc.exe") == digest for m in members.values()), "Windows HDC")
    for name in ("src/barrier.c", "src/rwlock.c"):
        data = files[f"{WINPTHREADS}/{name}"]
        assertion, = re.findall(rb"assert\((.*?LIFE_\w+.*?busy > 0\))\);", data)
        marker = assertion + b"\0../" + name.encode() + b"\0"
        check(binary.count(marker) == 1, name)
        print(name, "assertion offset", binary.index(marker))
    for marker in (b"1.48.0", b"1.9.4", b"OpenSSL Default Provider\0" + b"3.0.9",
                   b"7bca7aebfc4e7048", b"host_shell_option.cpp", b"tlv.cpp",
                   b"libcxxabi/src/cxa_personality.cpp", b"libcxxabi/src/cxa_demangle.cpp"):
        check(marker + b"\0" in binary, marker)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path)
    parser.add_argument("--windows", type=Path, help="Optional original hdc.exe for byte comparisons")
    args = parser.parse_args()
    sources = read_sources(args.archives)
    original = check_release(sources, "5.0.2", 32, 0x30100100, "47d583e40754ffe6")
    updated = check_release(sources, "5.0.3", 34, 0x30100400, "7bca7aebfc4e7048")
    early = sources["developtools_hdc"]["2ad99c50e1b4cf71e2acc7be40e23fa3436d391d"]
    check(protocol(early) == "47d583e40754ffe6", "early protocol")
    older = host_files(early)
    check(original.keys() == older.keys() and
          [n for n in original if original[n] != older[n]] == ["src/host/host_usb.cpp"], "early USB change")
    additions = {"src/common/tlv.cpp", "src/common/tlv.h",
                 "src/host/host_shell_option.cpp", "src/host/host_shell_option.h"}
    check(set(updated) == set(original) | additions, "new files")
    check_winpthreads(sources, args.windows)
