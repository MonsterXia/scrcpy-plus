# SPDX-License-Identifier: MIT
"""Recheck the two disputed wheels, their sources, and both dev.5 PyInstaller archives offline."""

import argparse
import ast
import hashlib
import json
import re
import subprocess
import tarfile
from email.parser import BytesParser
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from PyInstaller.archive.readers import CArchiveReader


PACKAGES = {
    "remotezip2-0.0.2": (
        "python-remotezip2", "314d80868670b0a3481bfd9dba0fa7ea0566b036",
        "9b01aacfa81329b47963e3183e65650f81438d76315695b0390b573b2512da4a",
        "db38fb14d0c297af6da8756808bb25f9d3b2c23c7639a14f7a74794b2fc9a261",
    ),
    "pytun_pmd3-3.0.3": (
        "pytun-pmd3", "c860a6407aeff62eb198702942995c75bc653c2e",
        "d3e884bb907d6050ba4f9e680392a67d8590dbee47c7ae0b638b13105ae562e1",
        "7fa822092139b4b77e08fad9233dbd4a6fcca2cf2423b0775db962ca5e87a017",
    ),
}
MODULES = {
    "remotezip2", "pytun_pmd3", "pytun_pmd3.darwin", "pytun_pmd3.exceptions",
    "pytun_pmd3.linux", "pytun_pmd3.wintun",
}


def equal(label, actual, expected):
    if actual != expected:
        raise ValueError(f"Mismatch: {label}")


def check_hash(path, expected):
    with path.open("rb") as stream:
        equal(path.name, hashlib.file_digest(stream, "sha256").hexdigest(), expected)


def blob(cache, repo, commit, name):
    return subprocess.check_output(["git", "--git-dir", cache / (repo + ".git"), "show", f"{commit}:{name}"])


def check_sources(cache):
    sources, metadata = {}, {}
    for dist, (repo, commit, wheel_hash, sdist_hash) in PACKAGES.items():
        wheel = cache / (dist + "-py3-none-any.whl")
        sdist = cache / (dist + ".tar.gz")
        check_hash(wheel, wheel_hash)
        check_hash(sdist, sdist_hash)
        with ZipFile(wheel) as w, tarfile.open(sdist) as t:
            def archived(name):
                return t.extractfile(f"{dist}/{name}").read()

            for name in ("LICENSE", "pyproject.toml"):
                equal(name, archived(name), blob(cache, repo, commit, name))
            for name in w.namelist():
                data = w.read(name)
                if ".dist-info/" in name:
                    if name.endswith(("/METADATA", "/LICENSE")):
                        metadata[name] = data
                        equal(name, data, archived("PKG-INFO" if name.endswith("/METADATA") else "LICENSE"))
                elif name == "pytun_pmd3/_version.py":
                    equal(name, archived(name).replace(b"'gc860a6407'", b"None"), data)
                else:
                    equal(name, data, archived(name))
                    equal(name, data, blob(cache, repo, commit, name))
                    sources[name] = data
            msg = BytesParser().parsebytes(metadata[f"{dist}.dist-info/METADATA"])
            print(dist, msg["License"].splitlines()[0], [c for c in msg.get_all("Classifier") if c.startswith("License")])

    parent = "f4e6fdc14cfc88c554ce697d2c915b636abf4054"
    pr = "e238b75bb8817be108cab50f9f7dddf8cf48ae0c"
    before_formatting = "29b4894c070811537568c4c12c1d93f22a5555cf"
    original = blob(cache, "python-remotezip", pr, "remotezip.py")
    equal("PR #29 / fork initial module", original, blob(cache, "python-remotezip2", before_formatting, "remotezip2.py"))
    equal("PR #29 / wheel AST", ast.dump(ast.parse(original)), ast.dump(ast.parse(sources["remotezip2.py"])))
    for rev in (parent, pr):
        equal("remotezip LICENSE", blob(cache, "python-remotezip", rev, "LICENSE"), metadata["remotezip2-0.0.2.dist-info/LICENSE"])
        equal("zip64 fixture", blob(cache, "python-remotezip", rev, "test_data/zip64.zip"), sources["test_data/zip64.zip"])
    equal("pytun LICENSE", blob(cache, "pytun", "8e66674075d14643399d6e32d6657e5b8c1c63d2", "LICENSE"),
          metadata["pytun_pmd3-3.0.3.dist-info/licenses/LICENSE"])
    official = cache / "wintun-0.14.1.zip"
    check_hash(official, "07c256185d6ee3652e09fa55c0b673e2624b565e02c4b9091c79ca7d2f24ef51")
    with ZipFile(official) as z:
        members = {n for n in z.namelist() if not n.endswith("/")}
        bundled = {n.removeprefix("pytun_pmd3/") for n in sources if n.startswith("pytun_pmd3/wintun/")}
        equal("Wintun members", members, bundled)
        for name in sorted(members):
            equal(name, z.read(name), sources["pytun_pmd3/" + name])
            print(name, hashlib.sha256(z.read(name)).hexdigest())
    return sources, metadata


def check_installer(cache, scratch, sevenzip, release, source_files, metadata):
    filename = release["name"]
    installer = cache / filename
    check_hash(installer, release["sha256"])
    windows = filename.endswith(".exe")
    archive = installer
    base = "Scrcpy Plus 1.0.5-dev.5-arm64/Scrcpy Plus.app/Contents/Resources/ios-provisioning"
    if windows:
        inner = "$PLUGINSDIR/app-64.7z"
        subprocess.run([sevenzip, "x", installer, f"-o{scratch}", inner], stdout=subprocess.DEVNULL, check=True)
        archive = scratch / inner
        base = "resources/ios-provisioning"

    helper_name = "ios-device.exe" if windows else "ios-device"
    device = base + "/device"
    listing = subprocess.check_output([sevenzip, "l", "-slt", "-ba", "-sccUTF-8", archive]).decode("utf-8")
    paths = {line[7:].replace("\\", "/") for line in listing.splitlines() if line.startswith("Path = ")}
    if device + "/" + helper_name not in paths:
        raise ValueError(f"Missing helper in archive listing: {device}/{helper_name}")
    loose = {p for p in paths if "wintun" in p.lower() or p.rsplit("/", 1)[-1].lower() == "zip64.zip"}
    equal("loose Wintun or ZIP64 fixture", loose, set())
    internal = device + "/_internal/"
    listed_metadata = {p for p in paths if p.startswith(internal) and p.endswith(".dist-info/METADATA")}
    equal("listed distribution metadata count", len(listed_metadata), 89 if windows else 90)
    members = [device + "/" + helper_name, base + "/THIRD_PARTY_NOTICES.txt", base + "/manifest.json"]
    members.append(f"{device}/_internal/*.dist-info/METADATA")
    members.extend(f"{device}/_internal/{name}" for name in metadata if name.endswith("/LICENSE"))
    subprocess.run([sevenzip, "x", archive, f"-o{scratch}", *members], stdout=subprocess.DEVNULL, check=True)
    helper = scratch / device / helper_name
    outer = CArchiveReader(str(helper))
    pyz = outer.open_embedded_archive("PYZ.pyz")
    found = {n for n in pyz.toc if n.split(".")[0] in ("remotezip2", "pytun_pmd3")}
    equal("PYZ modules", found, MODULES)
    for module in sorted(found):
        path = module.replace(".", "/") + ("/__init__.py" if module == "pytun_pmd3" else ".py")
        code = pyz.extract(module)
        equal(module, compile(source_files[path], code.co_filename, "exec", dont_inherit=True, optimize=0), code)
    manifest = json.loads((scratch / base / "manifest.json").read_bytes())
    hashes = {f["file"]: f["sha256"] for f in manifest["files"]}
    for name, data in metadata.items():
        relative = "device/_internal/" + name
        equal(name, (scratch / base / relative).read_bytes(), data)
        equal(relative, hashes[relative], hashlib.sha256(data).hexdigest())
    parents = set()
    metadata_files = sorted((helper.parent / "_internal").glob("*.dist-info/METADATA"))
    equal("extracted metadata paths", {file.relative_to(scratch).as_posix() for file in metadata_files}, listed_metadata)
    for file in metadata_files:
        msg = BytesParser().parsebytes(file.read_bytes())
        for req in msg.get_all("Requires-Dist", []):
            if re.match(r"(?i)^(remotezip2|pytun[-_]pmd3|ipsw[-_]parser)\b", req):
                parents.add((msg["Name"], msg["Version"], req))
    equal("incoming Requires-Dist", parents, {
        ("pymobiledevice3", "11.57.1", "pytun-pmd3>=3.0.3"),
        ("pymobiledevice3", "11.57.1", "ipsw_parser>=1.9.0"),
        ("ipsw-parser", "1.9.1", "remotezip2"),
    })
    print(filename, len(metadata_files), "METADATA", "Requires-Dist", sorted(parents))
    notices = (scratch / base / "THIRD_PARTY_NOTICES.txt").read_text(encoding="utf-8")
    for label in ("remotezip2 0.0.2", "pytun-pmd3 3.0.3", "Prebuilt Binaries License"):
        if label not in notices.splitlines():
            raise ValueError(f"Missing notice: {label}")
    print(filename, "helper", hashlib.sha256(helper.read_bytes()).hexdigest())
    print("PYZ", len(pyz.toc), hashlib.sha256(outer.extract("PYZ.pyz")).hexdigest(), sorted(found))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--sevenzip", default="7z")
    args = parser.parse_args()
    sources, metadata = check_sources(args.cache)
    evidence = Path(__file__).resolve().parents[1] / "docs/releases/1.0.5-dev.5-evidence.json"
    files = json.loads(evidence.read_bytes())["manifest"]["files"]
    installers = [f for f in files if f["name"].endswith((".exe", ".dmg"))]
    equal("dev.5 installer count", len(installers), 2)
    with TemporaryDirectory(dir=args.cache) as scratch:
        for release in installers:
            check_installer(args.cache, Path(scratch), args.sevenzip, release, sources, metadata)


if __name__ == "__main__":
    main()
