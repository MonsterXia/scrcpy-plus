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
CURRENT = "ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b"
OTHER = "950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27"
CANDIDATE = "6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53"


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


def elf(data, digest, text_size, signed):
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
    blobs = {string(names, section[0]): contents(section) for section in sections}
    check(len(blobs[".text"]) == text_size, ".text")
    # DER signingTime OID, SET, UTCTime. This attribute is signer-provided.
    tag = bytes.fromhex("06092a864886f70d010905310f170d")
    check(data.count(tag) == 1 and tag + signed in data, "signingTime")
    print(digest, "signingTime", signed.decode(), ".text", text_size, sha(blobs[".text"]))

    strings = blobs[".dynstr"]
    dynamic = struct.iter_unpack("<qQ", blobs[".dynamic"])
    needed = {string(strings, value) for key, value in dynamic if key == 1}
    imports, exports = set(), set()
    for index, info, _, section, _, _ in struct.iter_unpack("<IBBHQQ", blobs[".dynsym"]):
        if index and section == 0:
            imports.add(string(strings, index))
        elif index and (info >> 4) in (1, 2):
            exports.add(string(strings, index))
    return needed, imports, exports


def compare(directory):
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
    current = dict(members(directory / MIRROR))["uitest_agent_v1.1.0.so"]
    old_path = "xdevice-devicetest-5.0.7.200/res/prototype/native/uitest_agent_v1.1.0.so"
    other = dict(members(directory / OLD))[old_path]
    path = "res/prototype/native/uitest_agent_v1.1.3.so"
    candidate = package["devicetest/" + path]
    check(candidate == sdist["xdevice-devicetest-6.0.5.200/" + path], "candidate")
    baseline = elf(current, CURRENT, 80024, b"240809070518Z")
    check(elf(other, OTHER, 80020, b"240809083101Z") == baseline, "5.0.7 names")
    check(elf(candidate, CANDIDATE, 80796, b"241127013306Z") == baseline, "candidate names")
    check(tuple(map(len, baseline)) == (8, 122, 222), "dynamic name counts")
    print("32 archives checked. Matching names: 8 libraries, 122 imports, 222 exports.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path)
    compare(parser.parse_args().archives)
