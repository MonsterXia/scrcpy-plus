# SPDX-License-Identifier: MIT
"""Verify the Hypium archive survey and compare ARM64 ELF files offline."""

import argparse
import csv
import hashlib
import re
import struct
import tarfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIRROR = "uitestkit_sdk-1.1.0.zip"
OLD = "raw.githubusercontent.com-5.0.7.200.tar.gz"
SDIST = "xdevice-devicetest-6.0.5.200.tar.gz"
WHEEL = "xdevice_devicetest-26.0.0.500-py3-none-any.whl"
OHOS = "xdevice_ohos-26.0.0.500-py3-none-any.whl"
HISTORICAL = "ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b"
OTHER = "950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27"
CURRENT = "6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53"
CJSON_LICENSE = "a36dda207c36db5818729c54e7ad4e8b0c6fba847491ba64f372c1a2037b6d5c"
CJSON_NAMES = "a914ad2c3b03f94fb7ce9912334a677d3e28d9b82933f6fd0e8615330e964c14"
# Reference sources only. The 1.7.15 files also match OpenHarmony-v4.0-Release.
CJSON_SOURCES = {
    "1.7.15": (
        ("d348621ca93571343a56862df7de4ff3bc9b5667", "008d9b4f83db8acf147b65fcefd0f82d8b44d7c2"),
        "971822d8c3cbb22c180f16cea9ef66ee5d3e10dcade6c61d4ac9a18f475d8520",
        "c25b54ebc98e814eb7b3eeaf12ce899806f87ff5a275b20a3b77dbb3968e5d0b",
    ),
    "1.7.18": (
        ("acc76239bee01d8e9c858ae2cab296704e52d916",),
        "75c51de8fa40ac9d7a99319c6330719bd692eb81c0a869265f3d4c682533f9b9",
        "0578cc29132912edbc88f83207a8fc76e5db3db0605497e909a9384ef3cc474b",
    ),
}


def check(ok, label):
    if not ok:
        raise ValueError(f"Hypium evidence mismatch: {label}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pins(name):
    with (HERE / name).open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    hashes = {row["file"]: row["sha256"] for row in rows}
    check(len(rows) == len(hashes), name)
    return hashes


def members(path):
    if path.name.endswith(".tar.gz"):
        with tarfile.open(path, "r:gz") as tar:
            for item in tar:
                if item.isfile():
                    yield item.name, tar.extractfile(item).read()
    else:
        with zipfile.ZipFile(path) as archive:
            for item in archive.infolist():
                if not item.is_dir():
                    yield item.filename, archive.read(item)


def check_cjson_names(names):
    lines = "".join(name + "\n" for name in sorted(names))
    check(len(names) == 78 and sha(lines.encode("ascii")) == CJSON_NAMES, "cJSON function names")


def check_cjson_sources(directory):
    license_text = (HERE.parents[2] / "vendor/harmony-host/hypium-cjson-LICENSE").read_bytes()
    check(sha(license_text) == CJSON_LICENSE, "cJSON license")
    if directory is None:
        return
    for version, (revisions, source_sha, header_sha) in CJSON_SOURCES.items():
        for revision in revisions:
            license_path = directory / f"{revision}.LICENSE"
            check(license_path.read_bytes() == license_text, license_path)
            for suffix, digest in (("cJSON.c", source_sha), ("cJSON.h", header_sha)):
                path = directory / f"{revision}.{suffix}"
                data = path.read_bytes()
                check(sha(data) == digest, path)
                names = re.findall(rb"^CJSON_PUBLIC\(.*?\)\s+(cJSON_\w+)\(", data, re.M)
                check_cjson_names([name.decode("ascii") for name in names])
                if suffix == "cJSON.h":
                    values = re.findall(rb"^#define CJSON_VERSION_(?:MAJOR|MINOR|PATCH) (\d+)$", data, re.M)
                    check(b".".join(values).decode("ascii") == version, revision)
            print("cJSON", version, revision, "license, source and header matched")


def cjson_version(blobs, addresses, function):
    """Check the specific AArch64 sprintf call in these three pinned files without loading them."""
    address, size = function
    check(size == 64, "cJSON_Version size")
    start = address - addresses[".text"]
    adr, move, *args, branch = struct.unpack_from("<6I", blobs[".text"], start + 24)
    # ADR x1, format: signed 21-bit PC-relative offset split into immhi and immlo.
    check(adr & 0x9F00001F == 0x10000001, "cJSON format instruction")
    delta = ((adr >> 5) & 0x7FFFF) << 2 | ((adr >> 29) & 3)
    if delta & (1 << 20):
        delta -= 1 << 21
    offset = address + 24 + delta - addresses[".rodata"]
    check(offset >= 0 and blobs[".rodata"][offset:offset + 9] == b"%i.%i.%i\0", "cJSON format")
    # MOV x0, x19 leaves x1 intact. Three MOVZ instructions set w2, w3 and w4, then BL to sprintf@plt.
    check(move == 0xAA1303E0, "cJSON destination instruction")
    for register, word in enumerate(args, 2):
        check((word & 0xFFE0001F) == (0x52800000 | register), "cJSON version argument")
    check(branch & 0xFE000000 == 0x94000000, "cJSON version call")
    target = address + 44 + 4 * (branch & 0x03FFFFFF)
    slot = target - addresses[".plt"]
    check(32 <= slot < len(blobs[".plt"]) and slot % 16 == 0, "cJSON PLT slot")
    # These PLTs have a 32-byte header followed by one 16-byte entry per relocation.
    _, info, _ = struct.unpack_from("<QQq", blobs[".rela.plt"], (slot - 32) // 16 * 24)
    name, = struct.unpack_from("<I", blobs[".dynsym"], (info >> 32) * 24)
    check(info & 0xFFFFFFFF == 1026 and blobs[".dynstr"][name:name + 8] == b"sprintf\0", "cJSON sprintf")
    return ".".join(str((word >> 5) & 0xFFFF) for word in args)


def elf(data, digest, text_size, signed, expected_cjson):
    """Read ELF64 section tables only after checking the pinned file."""
    check(sha(data) == digest and data[:6] == b"\x7fELF\x02\x01" and data[18:20] == b"\xb7\0", digest)
    offset = struct.unpack_from("<Q", data, 40)[0]
    stride, count, strings_index = struct.unpack_from("<HHH", data, 58)
    sections = [struct.unpack_from("<IIQQQQIIQQ", data, offset + i * stride) for i in range(count)]

    def contents(section):
        return data[section[4]:section[4] + section[5]]

    def string(table, index):
        return table[index:table.index(b"\0", index)].decode("ascii")

    names = contents(sections[strings_index])
    labels = [string(names, section[0]) for section in sections]
    blobs = {name: contents(section) for name, section in zip(labels, sections)}
    addresses = {name: section[3] for name, section in zip(labels, sections)}
    check(len(blobs[".text"]) == text_size, ".text")
    # DER signingTime OID, SET, UTCTime. This attribute is signer-provided.
    tag = bytes.fromhex("06092a864886f70d010905310f170d")
    check(data.count(tag) == 1 and tag + signed in data, "signingTime")
    print(digest, "signingTime", signed.decode(), ".text", text_size, sha(blobs[".text"]))

    strings = blobs[".dynstr"]
    dynamic = struct.iter_unpack("<qQ", blobs[".dynamic"])
    needed = {string(strings, value) for key, value in dynamic if key == 1}
    imports, exports = set(), set()
    cjson = {}
    base = addresses[".text"]
    for index, info, _, section, address, size in struct.iter_unpack("<IBBHQQ", blobs[".dynsym"]):
        if index and section == 0:
            imports.add(string(strings, index))
        elif index and (info >> 4) in (1, 2):
            name = string(strings, index)
            exports.add(name)
            if name.startswith("cJSON_"):
                check(info & 15 == 2 and labels[section] == ".text", name)
                check(name not in cjson and base <= address < address + size <= base + text_size, name)
                cjson[name] = address, size
    check_cjson_names(cjson)
    actual = cjson_version(blobs, addresses, cjson["cJSON_Version"])
    check(actual == expected_cjson, "cJSON version")
    print("cJSON_Version arguments", actual, "functions in .text", len(cjson))
    return needed, imports, exports


def compare(directory, cjson_directory=None):
    check_cjson_sources(cjson_directory)
    devices = pins("harmony-device-sources.tsv")
    sources = pins("hypium-sources.tsv")
    check(len(sources) == 28, "companion archives")
    for name in (MIRROR, OLD, SDIST, WHEEL):
        sources[name] = devices[name]
    check(len(sources) == 32, "combined archive inventory")
    for name, digest in sources.items():
        check(sha((directory / name).read_bytes()) == digest, name)

    count = 0
    drivers = {}
    for name in sources.keys() - {MIRROR, OLD, SDIST, WHEEL}:
        for member, data in members(directory / name):
            if name.startswith("hmdriver2-"):
                if data.startswith(b"\x7fELF"):
                    drivers.setdefault(name, []).append(sha(data))
            else:
                check(not data.startswith(b"\x7fELF"), (name, member))
                count += 1
    older = "e103dc14bf5f70d343c4e170f3e6d5945a0ac7a19e424ed6a13091a75dbf5d5b"
    check(count == 2111 and len(drivers) == 3, "archive inventory")
    for version in ("1.0.1", "1.2.11", "1.4.3"):
        expected = [older] if version == "1.0.1" else [older, OTHER]
        check(sorted(drivers[f"hmdriver2-{version}-py3-none-any.whl"]) == sorted(expected), version)

    proxy = dict(members(directory / OHOS))
    check(sha(proxy["ohos/proxy/proxy_base.py"]) ==
          "7d6c9f95e891b28380aead49a076b13244c24f28c7af20f14c0bce0755ec532a", "agent selection")
    check(sha(proxy["ohos/environment/device.py"]) ==
          "fad75ebbe47bdf6c7431056647b2e4739a1331bd52812f010a8aa257eff96377", "socket mode")
    package = dict(members(directory / WHEEL))
    sdist = dict(members(directory / SDIST))
    license_text = (HERE.parents[2] / "vendor/native-video/xdevice-devicetest-LICENSE").read_bytes()
    for archive in (package, sdist):
        notices = [data for name, data in archive.items() if re.search("license|notice|copyright", name, re.I)]
        check(notices == [license_text], "package license")
    historical = dict(members(directory / MIRROR))["uitest_agent_v1.1.0.so"]
    old_path = "xdevice-devicetest-5.0.7.200/res/prototype/native/uitest_agent_v1.1.0.so"
    other = dict(members(directory / OLD))[old_path]
    path = "res/prototype/native/uitest_agent_v1.1.3.so"
    current = package["devicetest/" + path]
    check(current == sdist["xdevice-devicetest-6.0.5.200/" + path], "production 1.1.3")
    print("Production 1.1.3 from", WHEEL)
    baseline = elf(current, CURRENT, 80796, b"241127013306Z", "1.7.18")
    print("Historical dev.5 1.1.0 from", MIRROR)
    check(elf(historical, HISTORICAL, 80024, b"240809070518Z", "1.7.15") == baseline, "dev.5 names")
    print("Other 1.1.0 from the 5.0.7.200 copy")
    check(elf(other, OTHER, 80020, b"240809083101Z", "1.7.15") == baseline, "5.0.7 names")
    check(tuple(map(len, baseline)) == (8, 122, 222), "dynamic name counts")
    print("32 archives checked. Matching names: 8 libraries, 122 imports, 222 exports.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path)
    parser.add_argument("--cjson", type=Path, help="compare <revision>.LICENSE, .cJSON.c and .cJSON.h")
    args = parser.parse_args()
    compare(args.archives, args.cjson)
