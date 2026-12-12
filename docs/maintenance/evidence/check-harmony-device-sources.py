# SPDX-License-Identifier: MIT
"""Compare the pinned Hypium and HOScrcpy distributions offline. No extraction."""

import argparse
import base64
import csv
import hashlib
import io
import json
import tarfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
AGENT = "uitest_agent_v1.1.3.so"
AGENT_SHA = "6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53"
OLD_AGENT = "uitest_agent_v1.1.0.so"
ZIP = "uitestkit_sdk-1.1.0.zip"
JAR = "hosScrcpy-1.0.18-beta.jar"
WHEEL = "xdevice_devicetest-26.0.0.500-py3-none-any.whl"
DIST_INFO = "xdevice_devicetest-26.0.0.500.dist-info/"
LICENSE = "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594"


def check(ok, label):
    if not ok:
        raise ValueError(f"Source evidence mismatch: {label}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rows(path):
    with path.open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))


def checked_wheel(archive):
    """Check every RECORD digest and length, including the license and ELF files."""
    prefix = DIST_INFO
    index = prefix + "RECORD"
    files = {name: archive.read(name) for name in archive.namelist()}
    remaining = set(files)
    for name, digest, size in csv.reader(io.StringIO(files[index].decode())):
        remaining.remove(name)
        if name == index:
            check(not digest and not size, index)
            continue
        data = files[name]
        expected = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")
        check(digest == "sha256=" + expected and size == str(len(data)), name)
    check(not remaining and len(files) == len(archive.infolist()) == 74, "wheel members")
    check(b"License-File: LICENSE" in files[prefix + "METADATA"], "METADATA")
    check(sha(files[prefix + "licenses/LICENSE"]) == LICENSE, "wheel license")
    check(files[prefix + "licenses/LICENSE"] == (ROOT / "vendor/native-video/xdevice-devicetest-LICENSE").read_bytes(),
          "wheel license in desktop notices")
    return files


def compare(directory, resources):
    pins = rows(HERE / "harmony-device-sources.tsv")
    hashes = {row["file"]: row["sha256"] for row in pins}
    check(len(hashes) == len(pins) == 18, "archive inventory")

    def verified(name):
        data = (directory / name).read_bytes()
        check(sha(data) == hashes[name], name)
        return io.BytesIO(data)

    history = rows(HERE.parent / "dev5-native.tsv")

    def compare_history(component, relative, data):
        matches = [row for row in history if row["component"] == component
                   and row["member"].endswith("/" + relative)]
        check(sorted(row["platform"] for row in matches) == ["macos-arm64", "windows-x64"], relative)
        for row in matches:
            check((row["sha256"], int(row["bytes"])) == (sha(data), len(data)), row["member"])

    # dev.5 shipped all three mirror members. None belong to the current resource directory.
    with zipfile.ZipFile(verified(ZIP)) as mirror:
        check(sorted(mirror.namelist()) == ["README.md", "minUiTestVersion.txt", OLD_AGENT], ZIP)
        for name in mirror.namelist():
            compare_history("Hypium", "uitestkit_sdk/" + name, mirror.read(name))
        historical = mirror.read(OLD_AGENT)

    with zipfile.ZipFile(verified(WHEEL)) as archive:
        files = checked_wheel(archive)
    agent = files["devicetest/res/prototype/native/" + AGENT]
    check(sha(agent) == AGENT_SHA, "production 1.1.3")
    selected = {AGENT: agent, "xdevice-devicetest-LICENSE": files[DIST_INFO + "licenses/LICENSE"]}
    members = json.loads((ROOT / "vendor/harmony-host/members.json").read_bytes())
    check(hashes[ZIP] not in members, "historical ZIP in current index")
    check(members.get(hashes[WHEEL]) == {name: sha(data) for name, data in selected.items()},
          "production Hypium members")
    sdk = resources / "uitestkit_sdk"
    check(not sdk.is_symlink() and {path.name for path in sdk.iterdir()} == set(selected), sdk)
    for name, data in selected.items():
        path = sdk / name
        check(not path.is_symlink() and path.is_file() and path.read_bytes() == data, path)
    for name in (OLD_AGENT, AGENT):
        check(not (ROOT / "vendor/packages/hdckit/uitestkit_sdk" / name).exists(), "duplicate hdckit agent")

    # Check even renamed files of the same length in the other top-level archives.
    matching_packages = []

    def compare_member(name, member, data):
        check(data != historical, (name, member))
        if data == agent:
            check(member.endswith((AGENT, "uitest_agent_1.1.3.so")), (name, member))
            matching_packages.append(name)

    sizes = {len(historical), len(agent)}
    for name in sorted(hashes.keys() - {ZIP}):
        if name.endswith(".tar.gz"):
            with tarfile.open(fileobj=verified(name), mode="r:gz") as tar:
                for item in tar:
                    if item.isfile() and (item.size in sizes or item.name.endswith("1.1.3.so")):
                        compare_member(name, item.name, tar.extractfile(item).read())
        else:
            with zipfile.ZipFile(verified(name)) as archive:
                for item in archive.infolist():
                    if item.file_size in sizes or item.filename.endswith("1.1.3.so"):
                        compare_member(name, item.filename, archive.read(item))
    expected = [row["file"] for row in pins if row["url"].startswith("https://mirrors.huaweicloud.com/")]
    check(len(expected) == 7 and matching_packages == sorted(expected + ["hosScrcpy-1.0.10-beta.jar"]),
          "production 1.1.3 sources")

    old = "raw.githubusercontent.com-5.0.7.200.tar.gz"
    check(hashes[old] == hashes["public.uiauto.devsleep.com-5.0.7.200.tar.gz"], "5.0.7 copies")
    with tarfile.open(fileobj=verified(old), mode="r:gz") as tar:
        prefix = "xdevice-devicetest-5.0.7.200/"
        different = tar.extractfile(prefix + "res/prototype/native/" + OLD_AGENT).read()
        check(sha(tar.extractfile(prefix + "LICENSE").read()) == LICENSE, old)
    check(sha(different) == "950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27", old)
    for version in ("4", "9"):
        with zipfile.ZipFile(verified(f"hosscrcpy-1.0.{version}-beta.jar")) as jar:
            check(jar.read("uitest_agent.so") == different, version)
    for label, data in (("dev.5 " + OLD_AGENT, historical), ("5.0.7.200 " + OLD_AGENT, different),
                        ("production " + AGENT, agent)):
        note = data.index(bytes.fromhex("040000001000000003000000474e5500")) + 16
        print(label, len(data), sha(data), "GNU build ID", data[note:note + 16].hex())

    video = json.loads((ROOT / "vendor/native-video/manifest.json").read_text())
    check(hashes[JAR] == video["sha256"] and hashes[WHEEL] == video["wheel"]["sha256"]
          and len(video["libraries"]) == 6
          and len({lib["file"] for lib in video["libraries"]}) == 6, "SDK manifest")
    with zipfile.ZipFile(verified("HOScrcpy.zip")) as bundle:
        check(sha(bundle.read("HOScrcpy/libs/hosScrcpy-1.0.15-beta.jar")) == hashes[JAR], "nested SDK")
    with zipfile.ZipFile(verified(JAR)) as jar:
        check(sha(jar.read("uitest_agent_1.1.3.so")) ==
              "aa9b11f0bf7d2118f3fa323f1bf3961c19ebe12bdf544a90dc0f6ccdd72b482b", "SDK 1.1.3 variant")
        for lib in video["libraries"]:
            name = lib["file"]
            data = jar.read(lib["entry"])
            check((len(data), sha(data)) == (lib["size"], lib["sha256"]), name)
            check(data == files[video["wheel"]["prefix"] + name], name)
            check((resources / "native-video" / name).read_bytes() == data, name)
            compare_history("HOScrcpy", "native-video/" + name, data)
            print(name, sha(data))
    print("18 archives checked. 6 video libraries matched.")
    print("Production 1.1.3 and its package license matched the wheel and current resources.")
    print("Only the mirror ZIP contained the exact dev.5 1.1.0 bytes among direct members.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path)
    parser.add_argument("--resources", type=Path, default=ROOT / "resources")
    args = parser.parse_args()
    compare(args.archives, args.resources)
