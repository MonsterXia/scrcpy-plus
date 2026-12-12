# SPDX-License-Identifier: MIT
"""Build the supplied signing helper from local sources using the recorded Rust toolchain."""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path


def build(source, output, library=None):
    info = json.loads((source / "build-info.json").read_text(encoding="utf-8"))
    toolchain = subprocess.check_output(
        [os.environ.get("RUSTC", "rustc"), "-vV"], text=True, cwd=source
    )
    if toolchain.strip() != info["rustc"].strip():
        raise RuntimeError("Select the rustc version and host recorded in build-info.json")
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    target = info["target"]
    args = ["cargo", "rustc", "--release", "--target", target, "--target-dir", str(output)]
    if library:
        # Cargo updates the lockfile in the user's extracted working copy for this path patch.
        patch = "patch.crates-io.apple-codesign-quick.path=" + json.dumps(library.resolve().as_posix())
        args.extend(["--offline", "--config", patch])
    else:
        args.append("--frozen")
    # A fresh map path makes Cargo invoke the final linker even on a warm build.
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        link_map = Path(tmp) / "ios-sign.map"
        map_arg = ("/MAP:" if target.endswith("-msvc") else "-Wl,-map,") + str(link_map)
        command_path = Path(tmp) / "link-command.txt"
        with command_path.open("wb") as command:
            subprocess.run([*args, "--", "--print", "link-args", "-C", "link-arg=" + map_arg],
                           cwd=source, stdout=command, check=True)
        if not link_map.is_file() or not command_path.stat().st_size:
            raise RuntimeError("Linker command or map missing")
        link_map.replace(output / link_map.name)
        command_path.replace(output / command_path.name)
    name = "scrcpy-plus-ios-sign" + (".exe" if target.endswith("-msvc") else "")
    return output / target / "release" / name


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("target"))
    parser.add_argument("--library", type=Path, help="modified copy of apple-codesign-quick 0.1.0")
    args = parser.parse_args()
    print(build(Path(__file__).resolve().parent, args.output, args.library))
