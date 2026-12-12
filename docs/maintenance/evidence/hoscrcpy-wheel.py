# SPDX-License-Identifier: MIT
"""Read the pinned recorder wheel and ELF mini debug info offline. Never load a library."""

import argparse
import ast
import hashlib
import io
import json
import lzma
import re
import struct
import zipfile
from pathlib import Path

VENDOR = Path(__file__).resolve().parents[3] / "vendor" / "native-video"
WHEEL_SHA256 = "810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06"
DESCRIPTOR_SHA256 = "7761eaf13feb66c27d0fc5e419e0fa5afc3fe3b314c578a85f2ead8bb312398e"
PREFIXES = (b"_ZN4grpc", b"_ZN6google8protobuf", b"_ZN4absl12lts_20250127", b"_ZNSt3__h")


def check(ok, label):
    if not ok:
        raise ValueError(f"Recorder evidence mismatch: {label}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def string(table, offset):
    return table[offset:table.index(b"\0", offset)]


def sections(data):
    """ELF64 little-endian sections of these pinned AArch64 builds only."""
    check(data[:6] == b"\x7fELF\x02\x01" and data[18:20] == b"\xb7\0", "ELF format")
    offset, = struct.unpack_from("<Q", data, 40)
    size, count, names = struct.unpack_from("<HHH", data, 58)
    headers = [struct.unpack_from("<IIQQQQIIQQ", data, offset + i * size) for i in range(count)]
    start, length = headers[names][4:6]
    labels = data[start:start + length]
    result = {}
    for index, header in enumerate(headers):
        label, kind, _, address, start, length = header[:6]
        # SHT_NOBITS entries in the mini ELF give addresses without the original bytes.
        payload = b"" if kind == 8 else data[start:start + length]
        result[string(labels, label).decode("ascii")] = (index, address, payload)
    return result


def inspect_library(data):
    outer = sections(data)
    _, base, code = outer[".text"]
    dynamic = struct.iter_unpack("<QQ", outer[".dynamic"][2])
    needed = {string(outer[".dynstr"][2], value).decode("ascii") for tag, value in dynamic if tag == 1}
    mini = sections(lzma.decompress(outer[".gnu_debugdata"][2]))
    text_index, text_address, _ = mini[".text"]
    check(text_address == base, "mini ELF .text")
    functions = []
    for name, info, _, index, value, size in struct.iter_unpack("<IBBHQQ", mini[".symtab"][2]):
        if (info & 15) != 2 or index != text_index or not size:  # STT_FUNC
            continue
        symbol = string(mini[".strtab"][2], name)
        if symbol.startswith(PREFIXES):
            check(base <= value < value + size <= base + len(code), symbol)
            functions.append(symbol)
    counts = [sum(name.startswith(prefix) for name in functions) for prefix in PREFIXES]
    rodata = outer[".rodata"][2]
    headers = set(re.findall(rb"\.\./\.\./\.\./third_party/grpc/include/grpcpp/[a-z_/]+\.h\0", rodata))
    check(all(counts) and len(headers) == 14, "component markers")
    check(b"ignored == tag" in rodata and any(name.startswith(b"_ZN4grpc15CompletionQueue5Pluck")
                                             for name in functions), "gRPC CompletionQueue")
    check(any(b"B6v15004" in name for name in functions), "C++ ABI tag")
    return counts, needed, b"../../../third_party/protobuf/src/google/protobuf/map_field.h\0" in rodata


def check_licenses(directory):
    notices = (VENDOR / "embedded-reference-notices.txt").read_bytes()
    parts = notices.split(b"----- END LICENSE -----\n")
    check(len(parts) == 4 and not parts[-1], "reference notices")
    revisions = set()
    for part in parts[:-1]:
        header, data = part.split(b"----- BEGIN LICENSE -----\n")
        check(header.endswith(b"LICENSE SHA-256 " + sha(data).encode() + b"\n"), "reference hash")
        commits = re.findall(rb"/([0-9a-f]{40})/LICENSE\n", header)
        check(len(commits) in (2, 4), "source revisions")
        revisions.update(commits)
        if directory:
            for commit in commits:
                path = directory / (commit.decode() + ".LICENSE")
                check(path.read_bytes() == data, path)
    check(len(revisions) == 8, "distinct source revisions")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wheel", type=Path)
    parser.add_argument("--resources", type=Path, help="also compare resources/native-video/")
    parser.add_argument("--licenses", type=Path, help="compare each <revision>.LICENSE supplied offline")
    args = parser.parse_args()
    manifest = json.loads((VENDOR / "manifest.json").read_bytes())
    pin = manifest["wheel"]
    data = args.wheel.read_bytes()
    check(len(data) == pin["size"] and sha(data) == pin["sha256"] == WHEEL_SHA256, "wheel")
    check_licenses(args.licenses)
    libraries = manifest["libraries"]
    check(len({item["file"] for item in libraries}) == len(libraries) == 6, "selection")
    dependencies = {}
    with zipfile.ZipFile(io.BytesIO(data)) as wheel:
        source = wheel.read("devicetest/controllers/tools/recorder/proto/scrcpy_pb2.py")
        descriptor, = (node.value for node in ast.walk(ast.parse(source))
                       if isinstance(node, ast.Constant) and isinstance(node.value, bytes)
                       and b"scrcpy.proto" in node.value)
        check(len(descriptor) == 509 and sha(descriptor) == DESCRIPTOR_SHA256, "descriptor")
        print("File  grpc  protobuf  absl_lts_20250127  std__h  map_field.h")
        for item in libraries:
            name = item["file"]
            content = wheel.read(pin["prefix"] + name)
            check(len(content) == item["size"] and sha(content) == item["sha256"], name)
            check(descriptor in content, f"{name} descriptor")
            if args.resources:
                check(content == (args.resources / "native-video" / name).read_bytes(), name)
            counts, dependencies[name], map_header = inspect_library(content)
            print(name, *counts, map_header)
    common = set.intersection(*dependencies.values())
    print("Shared DT_NEEDED", *sorted(common))
    for name, names in dependencies.items():
        if names - common:
            print(name, "additional DT_NEEDED", *sorted(names - common))


if __name__ == "__main__":
    main()
