# Rebuilding the Scrcpy Plus iOS signing helper

Extract the entire archive (including `.cargo/config.toml`) and open a terminal in its root. Use Python 3.11 or newer, the Rust/Cargo release and host in `build-info.json`, and the platform C compiler and SDK (Xcode command line tools on macOS, Visual Studio C++ build tools with the Windows SDK on Windows x64). Use the same Rust host ABI. On Windows install NASM and CMake if required by the locked native build dependencies. Run these commands on the target OS.

1. Run `python rebuild.py` to compile the original locked sources offline and produce the executable under `target/<target>/release/`. The linker writes `target/ios-sign.map`.
2. To change the signing library, copy `vendor/apple-codesign-quick-0.1.0` to a writable directory outside `vendor`, then edit that copy. From a fresh extraction run `python rebuild.py --library PATH_TO_COPY`. Cargo uses the local path override and updates the extracted lockfile offline. The output path is the same. Use `--output DIR` to select another build directory.
3. The archive includes the compiler-reported final linker command, release link map, Cargo features, license texts, installed notices and the pre-packaging and installed signer hashes. The installer name and digest in `build-info.json` identify the matching installer. Local paths, linker versions and platform signatures can change the executable digest.

The root crate declares AGPL-3.0. Its independently authored stdin input module refers to the included `LICENSES/MIT.txt`. Each vendored dependency retains its own license. The signing library declares LGPL-2.1-or-later. Rebuilding the helper uses no Apple account, device or signing identity.
