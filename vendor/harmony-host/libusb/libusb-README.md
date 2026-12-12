# HDC host libusb 1.0.26

The shared library uses libusb under LGPL-2.1-or-later. The source ZIP contains the C sources and headers compiled for Darwin and Windows, the two OpenHarmony config.h files, AUTHORS and COPYING. The Linux-only OpenHarmony patch does not affect these targets.

Upstream OpenHarmony third_party_libusb revision `db68b08abad0202c528766dc9eb9b8881d74e221` supplies libusb-1.0.26.tar.bz2 (SHA-256 `12ce7a61fc9854d1d2a1ffe095f7b5fac19ddba095c259e6067a46500381b5a5`) and darwin/config.h and windows/config.h. Files under libusb/ and the two notices are unchanged archive members. [Upstream source and build definitions](https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221)

Scrcpy Plus modified the Windows build on 2026-12-12. After extracting the unchanged source ZIP, `rebuild-libusb.py` patches `alloc_root_hub_config_desc` in `libusb/os/windows_winusb.c` to zero-initialize the descriptor table with `calloc`. Cleanup can then safely skip the empty slot if the second allocation fails. The Darwin builds do not apply this change.

With Python 3 and Apple Clang or LLVM-MinGW installed, run the corresponding command from this directory. The source ZIP can be unpacked, modified and zipped again with the same member paths before rebuilding. If you change the patched line, adjust the replacement in the script as well.

```sh
python3 rebuild-libusb.py mac-arm64 output
python3 rebuild-libusb.py mac-x64 output
python3 rebuild-libusb.py win-x64 output --cc /path/to/x86_64-w64-mingw32-clang
```

The supplied builds used Apple Clang 21.0.0 with macOS SDK 27.2 on Apple Silicon and LLVM-MinGW 20250114 UCRT (Clang 19.1.7) targeting x86_64 Windows. The default Mac deployment targets are macOS 11 for arm64 and 10.13 for x86_64. The host interface is the dynamic libusb 1.0 API, version 1.0.26.11724. [Windows cross-toolchain](https://github.com/mstorsjo/llvm-mingw/releases/tag/20250114)

To use a replacement, copy the HDC executable into a writable directory outside the installed application, put the rebuilt library next to it using the original filename and point the application's HDC path setting to that executable. On Windows stop the HDC server using this copy before replacing a loaded DLL. On macOS the hardened HDC helper checks the library signature. For a local development copy sign the rebuilt dylib and the copied HDC helper ad hoc (`codesign --force --sign - FILE` on each), then run the copy with `-v`. Changing files inside a sealed app invalidates its signature. Production distribution needs a valid signing identity for the helper and library and a newly signed application bundle.
