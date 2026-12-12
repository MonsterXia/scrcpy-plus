#!/usr/bin/env python3
"""Rebuild the shared libusb used by the HDC host in a separate output directory."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("target", choices=["mac-arm64", "mac-x64", "win-x64"])
parser.add_argument("output", type=Path, help="directory for the replacement library")
parser.add_argument("--cc", help="compiler executable (Apple Clang or LLVM-MinGW)")
args = parser.parse_args()

common = ["core", "descriptor", "hotplug", "io", "sync", "strerror"]
if args.target == "win-x64":
    cc = args.cc or "x86_64-w64-mingw32-clang"
    config = "windows"
    backend = ["events_windows", "threads_windows", "windows_common", "windows_usbdk", "windows_winusb"]
    flags = ["-shared", "-DPLATFORM_WINDOWS", "-Wl,--no-insert-timestamp", "-Wl,-s"]
    library = "libusb_shared.dll"
else:
    cc = args.cc or "clang"
    config = "darwin"
    backend = ["darwin_usb", "events_posix", "threads_posix"]
    target = "arm64-apple-macos11" if args.target == "mac-arm64" else "x86_64-apple-macos10.13"
    library = "libusb_shared.dylib"
    flags = ["-target", target, "-dynamiclib", "-DPLATFORM_POSIX", "-framework", "IOKit",
             "-framework", "CoreFoundation", "-framework", "Security", "-lobjc",
             "-Wl,-install_name,@rpath/" + library, "-Wl,-S", "-Wl,-x"]

source = Path(__file__).resolve().with_name("libusb-source.zip")
output = args.output.resolve()
output.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    with zipfile.ZipFile(source) as archive:
        archive.extractall(tmp)
    if args.target == "win-x64":
        # Scrcpy Plus, 2026-12-12: the destructor visits the first slot even
        # when the subsequent root hub descriptor allocation fails.
        winusb = Path(tmp, "libusb/os/windows_winusb.c")
        original = winusb.read_bytes()
        before = b"priv->config_descriptor = malloc(sizeof(*priv->config_descriptor));"
        # Keep the original line count used by libusb diagnostics.
        after = (b"/* Scrcpy Plus, 2026-12-12: zero-initialize root hub descriptors. */ "
                 b"priv->config_descriptor = calloc(1, sizeof(*priv->config_descriptor));")
        if original.count(before) != 1:
            raise RuntimeError("Review the Windows root hub allocation patch")
        winusb.write_bytes(original.replace(before, after))
    inputs = [f"libusb/{name}.c" for name in common] + [f"libusb/os/{name}.c" for name in backend]
    subprocess.run([cc, "-Os", "-I" + config, "-Ilibusb", "-Ilibusb/os", *inputs, *flags,
                    "-o", str(output / library)], cwd=tmp, check=True,
                   env={**os.environ, "ZERO_AR_DATE": "1"})
