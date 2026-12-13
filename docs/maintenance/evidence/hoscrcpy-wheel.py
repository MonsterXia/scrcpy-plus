# SPDX-License-Identifier: MIT
"""Read the pinned recorder wheel and ELF mini debug info offline. Never load a library."""

import argparse
import ast
import csv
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
SDK_SHA256 = "2ce60b1893cc2be471a8cd7eab7e4127e41921f1f89a32a134c730ba15c8c0fd"
DESCRIPTOR_SHA256 = "7761eaf13feb66c27d0fc5e419e0fa5afc3fe3b314c578a85f2ead8bb312398e"
PREFIXES = (b"_ZN4grpc", b"_ZN6google8protobuf", b"_ZN4absl12lts_20250127", b"_ZNSt3__h")
OHOS = (b"_ZN4OHOS", b"_ZNK4OHOS")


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


def check_build_markers(outer, functions, filename):
    # These six ARM64 libraries have the same startup sections. Compare the
    # complete sections, not occurrences of short instruction strings.
    startup = bytes.fromhex("5f2403d5 fd7bbfa9 fd030091 fd7bc1a8 c0035fd6")
    check(outer[".init"][2] == outer[".fini"][2] == startup, "AArch64 startup")
    note = struct.pack("<III12sI", 12, 4, 1, b"OHOS", 1)
    check(outer[".note.ohos.ident"][2] == note, "OHOS note")
    check({b"__on_dlclose_late", b"__emutls_unregister_key"}.issubset(functions), "crtplus")
    for source in (b"scrcpy_server_so.cpp", b"rpc_server.cpp", b"native_screen_encoder.cpp"):
        check(b"_GLOBAL__sub_I_" + source in functions and b"[" + source + b":(" in outer[".rodata"][2],
              source)

    # Match an undefined dynamic symbol, independently of inline functions.
    imports = {string(outer[".dynstr"][2], name)
               for name, _, _, index, _, _ in struct.iter_unpack("<IBBHQQ", outer[".dynsym"][2])
               if not index}
    prefix = b"_ZN6google8protobuf8internal14UntypedMapBase"
    clear = prefix + b"10ClearTableENS2_10ClearInputE"
    impl = prefix + b"14ClearTableImplEb"
    june = filename == "libscrcpy_server_unix_6.6-20260629.z.so"
    check(imports & {clear, impl} == {impl if june else clear}, "Protobuf map ABI")


def inspect_library(data, grpc_headers, filename):
    outer = sections(data)
    _, base, code = outer[".text"]
    dynamic = list(struct.iter_unpack("<QQ", outer[".dynamic"][2]))
    needed = {string(outer[".dynstr"][2], value).decode("ascii") for tag, value in dynamic if tag == 1}
    soname = [string(outer[".dynstr"][2], value) for tag, value in dynamic if tag == 14]
    check(soname == [b"libscrcpy_server.z.so"], "SONAME")
    mini = sections(lzma.decompress(outer[".gnu_debugdata"][2]))
    text_index, text_address, _ = mini[".text"]
    check(text_address == base, "mini ELF .text")
    functions = []
    for name, info, _, index, value, size in struct.iter_unpack("<IBBHQQ", mini[".symtab"][2]):
        if (info & 15) != 2 or index != text_index or not size:  # STT_FUNC
            continue
        symbol = string(mini[".strtab"][2], name)
        check(base <= value < value + size <= base + len(code), symbol)
        functions.append(symbol)
    check_build_markers(outer, set(functions), filename)
    counts = [sum(name.startswith(prefix) for name in functions) for prefix in PREFIXES]
    rodata = outer[".rodata"][2]
    headers = set(re.findall(rb"\.\./\.\./\.\./third_party/grpc/include/grpcpp/([a-z_/]+\.h)\0", rodata))
    check(all(counts) and headers == grpc_headers, "gRPC header paths and component markers")
    check(b"ignored == tag" in rodata and any(name.startswith(b"_ZN4grpc15CompletionQueue5Pluck")
                                             for name in functions), "gRPC CompletionQueue")
    tagged = sum(name.startswith(b"_ZNSt3__h") and b"B6v15004" in name for name in functions)
    ohos = [name for name in functions if name.startswith(OHOS)]
    audio = [name for name in ohos if b"13AudioStandard" in name]
    check(len(ohos) - len(audio) == 4 and tagged > 0, "OHOS utility and libc++ symbols")
    check(sum(b"11MarshallingERNS_6ParcelE" in name for name in audio) == 3, "audio parcel functions")
    callback = any(b"21AudioCapturerCallback10OnMetaData" in name for name in audio)
    check(len(audio) == 12 + int(callback), "audio symbols")
    build_id = outer[".note.gnu.build-id"][2]
    check(len(build_id) == 32 and build_id[12:16] == b"GNU\0", "build ID")
    return (counts + [tagged, len(audio), callback, b"google/protobuf/map_field.h\0" in rodata],
            needed, build_id[16:].hex())


def check_references(directory):
    path = Path(__file__).with_name("hoscrcpy-references.tsv")
    with path.open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    check(len({item["file"] for item in rows}) == len(rows) == 37, "reference inventory")
    musl = (VENDOR / "hoscrcpy-musl-COPYRIGHT").read_bytes()
    check([item["sha256"] for item in rows if item["file"] == "musl-COPYRIGHT"] == [sha(musl)],
          "musl COPYRIGHT")
    headers = {row["url"].split("/include/grpcpp/")[1].encode("ascii")
               for row in rows if row["file"].startswith("grpc-")}
    check(len(headers) == 14, "gRPC references")
    if directory:
        notices = (VENDOR / "embedded-reference-notices.txt").read_bytes()
        files = {}
        for row in rows:
            name = row["file"]
            data = (directory / name).read_bytes()
            check(sha(data) == row["sha256"], name)
            files[name] = data
            if name.endswith(".h"):
                line = re.search(rb"Copyright [^\r\n]+", data)
                check(line and line[0] in notices, name + " attribution")
            if name.endswith("-LICENSE"):
                check(data + b"\n" == (VENDOR / "xdevice-devicetest-LICENSE").read_bytes(), name)
        check(b"OnMetaData(" not in files["audio-audio_capturer.h"] and
              b"OnMetaData(" in files["v7-audio-audio_capturer.h"], "callback comparison")
        check(b"_LIBCPP_VERSION 15004" in files["libcxx-include-__config"] and
              b"['LIBCXX_ABI_NAMESPACE'] = '__h'" in files["llvm-build-build.py"], "libc++ ABI reference")
        check(b"void ClearTable(ClearInput input);" in files["protobuf-map.h"] and
              b"void ClearTableImpl(bool reset);" in files["v7-protobuf-map.h"], "Protobuf map ABI references")
        check(b"__on_dlclose_late" in files["musl-crtplus.c"] and
              b"__emutls_unregister_key" in files["musl-crtplus.c"] and
              files["musl-crti.s"].count(b"hint #34") == 2 and
              b"hint #34" not in files["musl-ported-crti.s"], "musl startup references")
        print(len(rows), "OpenHarmony reference files matched")
    return headers


def check_sdk(path, manifest, descriptor, libraries):
    data = path.read_bytes()
    check(len(data) == manifest["size"] and sha(data) == manifest["sha256"] == SDK_SHA256, "SDK archive")
    with zipfile.ZipFile(io.BytesIO(data)) as sdk:
        # The pinned JAR stores these strings as single CONSTANT_Utf8 entries.
        def constant(class_name, value):
            content = sdk.read("com/huawei/hosscrcpy/" + class_name + ".class")
            encoded = value.decode("latin1").encode("utf-8").replace(b"\0", b"\xc0\x80")
            check(content.count(b"\x01" + len(encoded).to_bytes(2, "big") + encoded) == 1, class_name)

        for item in manifest["libraries"]:
            check(sdk.read(item["entry"]) == libraries[item["file"]], item["entry"])
            constant("a/f", item["entry"].encode("ascii"))
        for value in (b"com/huawei/hosscrcpy/a/f", b"libscreen_casting.z.so", b"/data/local/tmp/%s",
                      b"-s %s:%s -t %s file send %s %s",
                      b"/system/bin/uitest start-daemon singleness --extension-name %s %s &"):
            constant("api/HosRemoteDevice", value)
        constant("protocol/Scrcpy", descriptor)
    print("SDK matched all six ELF files, selection strings, device commands and protocol descriptor")


def check_licenses(directory):
    notices = (VENDOR / "embedded-reference-notices.txt").read_bytes()
    parts = notices.split(b"----- END LICENSE -----\n")
    check(len(parts) == 5 and not parts[-1], "reference notices")
    revisions = set()
    for part in parts[:-1]:
        header, data = part.split(b"----- BEGIN LICENSE -----\n")
        check(header.endswith(b"LICENSE SHA-256 " + sha(data).encode() + b"\n"), "reference hash")
        commits = re.findall(rb"/([0-9a-f]{40})/(?:libcxx/)?LICENSE(?:\.TXT)?\n", header)
        check(len(commits) in (2, 4), "source revisions")
        revisions.update(commits)
        if directory:
            for commit in commits:
                path = directory / (commit.decode() + ".LICENSE")
                check(path.read_bytes() == data, path)
    check(len(revisions) == 10, "distinct source revisions")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wheel", type=Path)
    parser.add_argument("--resources", type=Path, help="also compare resources/native-video/")
    parser.add_argument("--licenses", type=Path, help="compare each <revision>.LICENSE supplied offline")
    parser.add_argument("--headers", type=Path, help="compare the OpenHarmony reference inventory")
    parser.add_argument("--sdk", type=Path, help="compare the pinned SDK JAR without running Java")
    args = parser.parse_args()
    manifest = json.loads((VENDOR / "manifest.json").read_bytes())
    pin = manifest["wheel"]
    data = args.wheel.read_bytes()
    check(len(data) == pin["size"] and sha(data) == pin["sha256"] == WHEEL_SHA256, "wheel")
    check_licenses(args.licenses)
    headers = check_references(args.headers)
    libraries = manifest["libraries"]
    check(len({item["file"] for item in libraries}) == len(libraries) == 6, "selection")
    dependencies = {}
    selected = {}
    with zipfile.ZipFile(io.BytesIO(data)) as wheel:
        recorder = wheel.read("devicetest/controllers/tools/recorder/record_agent.py")
        check(all(marker in recorder for marker in (b'file.startswith("libscrcpy_server")',
              b"self._device.push_file(pc_path, device_path)", b"/data/local/tmp/libscreen_recorder.z.so",
              b"--extension-name libscreen_recorder.z.so")), "wheel deployment markers")
        source = wheel.read("devicetest/controllers/tools/recorder/proto/scrcpy_pb2.py")
        descriptor, = (node.value for node in ast.walk(ast.parse(source))
                       if isinstance(node, ast.Constant) and isinstance(node.value, bytes)
                       and b"scrcpy.proto" in node.value)
        check(len(descriptor) == 509 and sha(descriptor) == DESCRIPTOR_SHA256, "descriptor")
        print("File  grpc  protobuf  absl_lts_20250127  std__h  v15004  audio  OnMetaData  map_field.h  build-id")
        for item in libraries:
            name = item["file"]
            content = wheel.read(pin["prefix"] + name)
            check(len(content) == item["size"] and sha(content) == item["sha256"], name)
            check(descriptor in content, f"{name} descriptor")
            selected[name] = content
            if args.resources:
                check(content == (args.resources / "native-video" / name).read_bytes(), name)
            counts, dependencies[name], build_id = inspect_library(content, headers, name)
            print(name, *counts, build_id)
    if args.sdk:
        check_sdk(args.sdk, manifest, descriptor, selected)
    common = set.intersection(*dependencies.values())
    print("Shared DT_NEEDED", *sorted(common))
    for name, names in dependencies.items():
        if names - common:
            print(name, "additional DT_NEEDED", *sorted(names - common))


if __name__ == "__main__":
    main()
