"""Inventory an unsigned WDA IPA without extracting, signing or running it."""

import argparse
import hashlib
import io
import json
import plistlib
import re
import stat
import struct
import sys
import uuid
import zipfile
import zlib
from pathlib import Path
from xml.parsers.expat import ExpatError


SOURCE = Path(__file__).resolve().parents[1] / "vendor/ios-wda/manifest.json"
ROOT = "Payload/WebDriverAgentRunner-Runner.app/"
RUNNER_ID = "io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner"
TEST = "PlugIns/WebDriverAgentRunner.xctest/"
TESTING = "Frameworks/Testing.framework/"
SUPPORT = "Frameworks/libXCTestSwiftSupport.dylib"
BUNDLES = {
    "": ("WebDriverAgentRunner-Runner", RUNNER_ID),
    TESTING: ("Testing", "com.apple.dt.swift-testing"),
    TEST: ("WebDriverAgentRunner", RUNNER_ID + ".tests"),
    TEST + "Frameworks/WebDriverAgentLib.framework/": ("WebDriverAgentLib", "com.facebook.WebDriverAgentLib"),
    "PlugIns/WebDriverAgentBroadcast.appex/": ("WebDriverAgentBroadcast", RUNNER_ID + ".broadcast"),
}
BINARIES = {prefix + exe for prefix, (exe, _) in BUNDLES.items()} | {SUPPORT}
REQUIRED = BINARIES | {prefix + "Info.plist" for prefix in BUNDLES} | {"PkgInfo", TESTING + "version.plist"}
TESTING_RUNTIME = {name for name in REQUIRED if name.startswith(TESTING) or name == SUPPORT}
PLIST_FIELDS = (
    "CFBundleIdentifier", "CFBundleExecutable", "CFBundleVersion", "CFBundleShortVersionString",
    "DTXcode", "DTXcodeBuild", "DTSDKName", "DTSDKBuild", "MinimumOSVersion",
    "ProjectName", "SourceVersion", "BuildVersion", "BuildAliasOf",
)
LIMIT = 128 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_slice(data):
    # mach-o/loader.h: mach_header_64 followed by ncmds variable-length commands.
    magic, cpu, subtype, _, count, size = struct.unpack_from("<6I", data)
    if magic != 0xFEEDFACF or cpu != 0x0100000C or 32 + size > len(data):
        raise ValueError("expected 64-bit ARM Mach-O")
    info = {"arch": "arm64e" if (subtype & 0xFFFFFF) == 2 else "arm64",
            "sha256": digest(data), "bytes": len(data), "loads": []}
    offset = 32
    for _ in range(count):
        cmd, length = struct.unpack_from("<II", data, offset)
        if length < 8 or offset + length > 32 + size:
            raise ValueError("invalid load command length")
        command = data[offset:offset + length]
        if cmd == 0x1B:
            info["uuid"] = str(uuid.UUID(bytes=command[8:24])).upper()
        elif cmd in (0xC, 0xD):  # LC_LOAD_DYLIB / LC_ID_DYLIB
            start, _, version, _ = struct.unpack_from("<4I", command, 8)
            if start < 24 or b"\0" not in command[start:]:
                raise ValueError("invalid dylib name")
            name = command[start:].split(b"\0", 1)[0].decode()
            if cmd == 0xD:
                info["installName"] = name
                info["currentVersion"] = f"{version >> 16}.{version >> 8 & 255}.{version & 255}"
            elif name.startswith("@rpath/"):
                info["loads"].append(name)
        offset += length
    if offset != 32 + size:
        raise ValueError("invalid load command count")
    return info


def slices(data):
    # mach-o/fat.h: even a single device slice may have a big-endian fat header.
    if not data.startswith(b"\xca\xfe\xba\xbe"):
        return [read_slice(data)]
    count, = struct.unpack_from(">I", data, 4)
    if not 1 <= count <= 16:
        raise ValueError("invalid architecture count")
    result = []
    regions = []
    for i in range(count):
        cpu, subtype, offset, size, _ = struct.unpack_from(">5I", data, 8 + i * 20)
        if offset < 8 + count * 20 or offset + size > len(data):
            raise ValueError("invalid slice bounds")
        if any(offset < end and offset + size > start for start, end in regions):
            raise ValueError("overlapping slices")
        regions.append((offset, offset + size))
        part = data[offset:offset + size]
        if struct.unpack_from("<II", part, 4) != (cpu, subtype):
            raise ValueError("inconsistent slice architecture")
        result.append(read_slice(part))
    return result


def member_info(name, data):
    info = {"bytes": len(data), "sha256": digest(data)}
    if name.endswith(".plist"):
        try:
            fields = plistlib.loads(data)
        except (plistlib.InvalidFileException, ExpatError, AttributeError, LookupError, OverflowError) as exc:
            raise ValueError("invalid plist data") from exc
        if not isinstance(fields, dict):
            raise ValueError("expected a plist dictionary")
        info["plist"] = {k: fields[k] for k in PLIST_FIELDS if k in fields}
        if any(not isinstance(v, (str, int)) for v in info["plist"].values()):
            raise ValueError("invalid plist metadata")
    if name in BINARIES:
        info["slices"] = slices(data)
        info["xctestMarkers"] = sorted(set(x.decode() for x in re.findall(rb"XCTest-\d+(?:\.\d+)*", data)))
    return info


def inventory(ipa):
    if ipa.stat().st_size > LIMIT:
        raise ValueError("IPA too large")
    raw = ipa.read_bytes()
    files = {}
    seen = set()
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        if len(entries) > 4096 or sum(e.file_size for e in entries) > LIMIT:
            raise ValueError("IPA exceeds inventory limits")
        for entry in entries:
            path = entry.filename.removesuffix("/")
            parts = path.split("/")
            if (entry.orig_filename != entry.filename or "\\" in path or path.casefold() in seen
                    or any(p in ("", ".", "..", "__MACOSX", "_CodeSignature") or p.startswith("._") for p in parts)
                    or parts[-1] == "embedded.mobileprovision" or stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError(f"unsafe, signed or duplicate IPA entry: {path!r}")
            seen.add(path.casefold())
            if entry.is_dir():
                continue
            if not path.startswith(ROOT):
                raise ValueError(f"unexpected IPA root: {path!r}")
            name = path[len(ROOT):]
            try:
                files[name] = member_info(name, archive.read(entry))
            except (ValueError, TypeError, struct.error) as exc:
                raise ValueError(f"invalid {name!r}: {exc}") from exc
    return {"bytes": len(raw), "sha256": digest(raw), "root": ROOT, "files": files}


def check_materials(files, issues, *, no_bundled_testing=False):
    # Keep the historical layout strict. CI explicitly selects the Xcode 27 layout.
    required = REQUIRED - TESTING_RUNTIME if no_bundled_testing else REQUIRED
    for name in sorted(required):
        if name not in files:
            issues.append(f"missing: {name}")
        elif not files[name]["bytes"]:
            issues.append(f"empty: {name}")
    for name in sorted(files.keys() - required):
        if name.startswith("Frameworks/") or name.endswith(".dylib") or ".framework/" in name:
            issues.append(f"unexpected framework material: {name}")
    for prefix, (exe, identifier) in BUNDLES.items():
        name = prefix + "Info.plist"
        if name not in files:
            continue
        fields = files[name]["plist"]
        for key, expected in (("CFBundleExecutable", exe), ("CFBundleIdentifier", identifier)):
            if fields.get(key) != expected:
                issues.append(f"{name}: unexpected {key}")
        for key in ("CFBundleVersion", "CFBundleShortVersionString", "DTSDKName", "DTXcodeBuild"):
            if not fields.get(key):
                issues.append(f"{name}: missing {key}")
    if TESTING + "Info.plist" in files and TESTING + "version.plist" in files:
        for key in ("CFBundleVersion", "CFBundleShortVersionString"):
            if files[TESTING + "Info.plist"]["plist"].get(key) != files[TESTING + "version.plist"]["plist"].get(key):
                issues.append(f"Testing.framework: inconsistent {key}")


def check_manifest(path, commit, sha256, issues):
    if not path.is_file():
        issues.append("missing provisioning manifest")
        return None
    raw = path.read_bytes()
    manifest = json.loads(raw)
    if (not isinstance(manifest, dict) or type(manifest.get("version")) is not int
            or manifest["version"] != 1 or not isinstance(manifest.get("files"), list)):
        raise ValueError("invalid provisioning manifest")
    result = {k: manifest.get(k) for k in ("platform", "arch", "wdaCommit")}
    result["sha256"] = digest(raw)
    if result["wdaCommit"] != commit:
        issues.append("manifest wdaCommit differs from vendor/ios-wda/manifest.json")
    entries = [e for e in manifest["files"] if isinstance(e, dict) and e.get("file") == "WDA.ipa"]
    if len(entries) != 1 or "type" in entries[0] or "target" in entries[0]:
        issues.append("expected one regular WDA.ipa in manifest")
    else:
        result["ipaSha256"] = entries[0].get("sha256")
        if result["ipaSha256"] != sha256:
            issues.append("manifest WDA.ipa sha256 mismatch")
    return result


def compare(ipa, baseline):
    old, new = baseline["files"], ipa["files"]
    return {
        "sha256": baseline["sha256"],
        "removed": sorted(old.keys() - new.keys()),
        "added": sorted(new.keys() - old.keys()),
        "changed": {n: old[n]["sha256"] for n in sorted(old.keys() & new.keys())
                    if old[n]["sha256"] != new[n]["sha256"]},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--manifest", type=Path, help="provisioning manifest (default: adjacent manifest.json)")
    group.add_argument("--ipa-only", action="store_true", help="skip provisioning manifest for standalone CI IPA")
    parser.add_argument("--no-bundled-testing", action="store_true",
                        help="require the IPA to omit Testing.framework and libXCTestSwiftSupport.dylib")
    parser.add_argument("--baseline", type=Path, help="reference IPA for exact archive and member comparison")
    args = parser.parse_args()
    raw = SOURCE.read_bytes()
    source = json.loads(raw)
    if (not isinstance(source, dict) or not re.fullmatch("[a-f0-9]{40}", str(source.get("commit")))
            or not re.fullmatch("[a-f0-9]{64}", str(source.get("sha256")))):
        raise ValueError("invalid WDA source manifest")
    issues = []
    ipa = inventory(args.ipa)
    result = {"ipa": ipa, "issues": issues, "manifest": None,
              "source": {"manifestSha256": digest(raw), "commit": source["commit"],
                         "archiveSha256": source["sha256"]}}
    check_materials(ipa["files"], issues, no_bundled_testing=args.no_bundled_testing)
    if not args.ipa_only:
        path = args.manifest or args.ipa.with_name("manifest.json")
        result["manifest"] = check_manifest(path, source["commit"], ipa["sha256"], issues)
    if args.baseline:
        result["baseline"] = compare(ipa, inventory(args.baseline))
        if result["baseline"]["sha256"] != ipa["sha256"]:
            issues.append("IPA differs from baseline")
    print(json.dumps(result, indent=2, sort_keys=True))
    return int(bool(issues))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, zlib.error) as error:
        print(f"WDA audit failed: {error}", file=sys.stderr)
        sys.exit(2)
