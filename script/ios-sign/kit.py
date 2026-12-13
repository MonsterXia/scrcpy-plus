# SPDX-License-Identifier: MIT
"""Prepare, pair with the installed helper, and verify the release source kit."""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

from rebuild import build


ROOT = Path(__file__).resolve().parents[2]
SIGNER = "ios-sign.exe" if os.name == "nt" else "ios-sign"


# Git Bash tar can interpret a Windows drive letter as a remote archive host.
TAR = str(Path(os.environ["SystemRoot"]) / "System32/tar.exe") if os.name == "nt" else "tar"


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def text(*args, cwd=ROOT):
    return subprocess.check_output(args, cwd=cwd, encoding="utf-8").strip()


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def check_signer_license(source):
    manifest = tomllib.loads((source / "Cargo.toml").read_text(encoding="utf-8"))
    expected = (ROOT / "LICENSES/MIT.txt").read_bytes()
    if (manifest["package"].get("license") != "MIT" or
            (source / "LICENSE").read_bytes() != expected or
            (source / "LICENSES/MIT.txt").read_bytes() != expected):
        raise ValueError("Signer kit must carry the matching MIT declaration and license")


def signer_inputs(source):
    files = [source / name for name in ("Cargo.toml", "Cargo.lock", "LICENSE")]
    for name in ("src", "forks"):
        files.extend(p for p in (source / name).rglob("*") if p.is_file())
    return {p.relative_to(source).as_posix(): sha(p) for p in sorted(files)}


def check_source_kit(source, info):
    check_signer_license(source)
    if info.get("signerInputs") != signer_inputs(source):
        raise ValueError("Signer sources differ from the recorded build inputs")


def prepare(work):
    source = work / "source"
    source.mkdir(parents=True)
    native = ROOT / "native/ios-sign"
    for directory in ["src", "tests", "forks"]:
        shutil.copytree(native / directory, source / directory, ignore=shutil.ignore_patterns("target", "Cargo.lock"))
    (source / "LICENSES").mkdir()
    shutil.copyfile(ROOT / "LICENSES/MIT.txt", source / "LICENSES/MIT.txt")
    for file in ["Cargo.toml", "Cargo.lock", "LICENSE"]:
        shutil.copyfile(native / file, source / file)
    check_signer_license(source)
    for file in ["vendor/ios-sign/LGPL-2.1.txt",
                 "script/ios-sign/rebuild.py", "script/ios-sign/README.md"]:
        shutil.copy(ROOT / file, source)
    (source / ".cargo").mkdir()
    config = text("cargo", "vendor", "--locked", "--versioned-dirs", "vendor", cwd=source)
    (source / ".cargo/config.toml").write_text(config + "\n", encoding="utf-8")
    compiler = text(os.environ.get("RUSTC", "rustc"), "-vV")
    target = next(line[6:] for line in compiler.splitlines() if line.startswith("host: "))
    if target not in {"x86_64-pc-windows-msvc", "aarch64-apple-darwin"}:
        raise ValueError(f"Unsupported release host: {target}")
    info = dict(sourceCommit=text("git", "rev-parse", "HEAD"), target=target, rustc=compiler,
                cargo=text("cargo", "-V"), lockSha256=sha(source / "Cargo.lock"),
                signerInputs=signer_inputs(source))
    if sys.platform == "darwin":
        info.update(clang=text("xcrun", "clang", "--version"), sdk=text("xcrun", "--show-sdk-version"),
                    deploymentTarget=os.environ.get("MACOSX_DEPLOYMENT_TARGET"))
    save(source / "build-info.json", info)
    features = text("cargo", "tree", "--frozen", "--target", target, "-e", "features", cwd=source)
    (source / "features.txt").write_text(features + "\n", encoding="utf-8")
    binary = build(source, work / "target")
    shutil.copy(binary, work / SIGNER)
    for name in ["ios-sign.map", "link-command.txt"]:
        shutil.copyfile(work / "target" / name, source / name)
    info["buildSignerSha256"] = sha(binary)
    save(source / "build-info.json", info)


def seal(work, installed, installer):
    source = work / "source"
    info = json.loads((source / "build-info.json").read_text(encoding="utf-8"))
    check_source_kit(source, info)
    helper = installed / SIGNER
    original = work / SIGNER
    if sha(original) != info["buildSignerSha256"]:
        raise ValueError("Prepared signer changed after build")
    installed_hash = sha(helper)
    if installed_hash != sha(original):
        if sys.platform != "darwin":
            raise ValueError("Installed signer differs from source build")
        # The packager re-signs nested Mach-O binaries. Compare disposable copies.
        with tempfile.TemporaryDirectory() as tmp:
            copies = [Path(tmp) / name for name in ("built", "installed")]
            for binary, copy in zip((original, helper), copies):
                shutil.copy(binary, copy)
                subprocess.run(["codesign", "--remove-signature", copy], check=True)
                # Removal alone leaves __LINKEDIT.vmsize sized for the previous signature.
                # Allocate the same signature on both copies before comparing every byte.
                subprocess.run(["codesign", "--sign", "-", "--timestamp=none",
                                "--identifier", "ios-sign-kit-comparison", copy], check=True)
            if sha(copies[0]) != sha(copies[1]):
                raise ValueError("Installed signer differs after normalizing signatures")
    notices = installed / "THIRD_PARTY_NOTICES.txt"
    lgpl = (source / "LGPL-2.1.txt").read_text(encoding="utf-8")
    installed_text = notices.read_text(encoding="utf-8")
    if lgpl not in installed_text:
        raise ValueError("Installed notices omit LGPL text")
    header = "scrcpy-plus-ios-sign 0.1.0 — MIT\n\n"
    if header + (source / "LICENSE").read_text(encoding="utf-8") not in installed_text:
        raise ValueError("Installed notices omit the signer's MIT declaration or text")
    ca_notice = (source / "forks/APPLE-CERTIFICATES.txt").read_text(encoding="utf-8")
    if not ca_notice.strip() or installed_text.count(ca_notice) != 1:
        raise ValueError("Expected one matching Apple certificate notice in the installed helper")
    shutil.copyfile(notices, source / notices.name)
    info.update(installedSignerSha256=installed_hash, installer=installer.name,
                installerSha256=sha(installer), noticesSha256=sha(notices))
    save(source / "build-info.json", info)
    archive = installer.parent / f"ios-sign-relink-{info['target']}.tar.gz"
    subprocess.run([TAR, "-czf", archive, "-C", source, "."], check=True)
    print(archive, sha(archive))


def verify(archive):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        source = root / "source"
        source.mkdir()
        subprocess.run([TAR, "-xzf", archive.resolve(), "-C", source], check=True)
        info = json.loads((source / "build-info.json").read_text(encoding="utf-8"))
        check_source_kit(source, info)
        if sha(source / "THIRD_PARTY_NOTICES.txt") != info["noticesSha256"]:
            raise ValueError("Archived signer notices differ from the installed copy")
        # Use only the kit and the installed SDK/toolchain, including on a runner with a warm cache.
        os.environ["CARGO_HOME"] = str(root / "cargo")
        library = root / "modified"
        shutil.copytree(source / "forks/apple-codesign-quick", library)
        rs = library / "src/macho.rs"
        before, marker = "invalid fat arch alignment", "RELINK_VERIFIED fat arch alignment"
        content = rs.read_text(encoding="utf-8")
        if content.count(before) != 1:
            raise ValueError("Unexpected locked signing library source")
        rs.write_text(content.replace(before, marker), encoding="utf-8")
        # Execute the recipient's build entry point from the extracted kit.
        subprocess.run([sys.executable, source / "rebuild.py", "--library", library,
                        "--output", root / "target"], cwd=source, check=True)
        exe = root / "target" / info["target"] / "release" / ("scrcpy-plus-" + SIGNER)
        if marker.encode() not in exe.read_bytes():
            raise ValueError("Relinked helper did not include the modified signing library")
        result = subprocess.run([exe], input=b'{"op":"unknown","scope":"' + b'a'*64 + b'"}\n',
                                capture_output=True, timeout=10)
        if (result.returncode, result.stdout.splitlines(), result.stderr) != (1, [b'{"error":"protocol"}'], b''):
            raise ValueError("Relinked helper failed its protocol smoke test")
        print("Verified relocated source kit:", archive.name, sha(archive))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("prepare").add_argument("work", type=Path)
    seal_args = commands.add_parser("seal")
    for field in ["work", "installed", "installer"]:
        seal_args.add_argument(field, type=Path)
    commands.add_parser("verify").add_argument("archive", type=Path)
    args = parser.parse_args()
    if args.command == "prepare":
        prepare(args.work.resolve())
    elif args.command == "seal":
        seal(args.work.resolve(), args.installed.resolve(), args.installer.resolve())
    else:
        verify(args.archive.resolve())
