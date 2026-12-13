# HOScrcpy device resources

`manifest.json` pins six ARM64 libraries found byte for byte in two archives.
The default source is the xdevice-devicetest 26.0.0.500 wheel from Huawei
Cloud. Only the six listed files in `devicetest/res/recorder/` are selected.
`xdevice-devicetest-LICENSE` preserves the wheel's Apache 2.0 text. The
HOScrcpy v1.0.16-beta release's SDK 1.0.18-beta remains a supported offline
input. `LICENSE` preserves the HOScrcpy project's MIT text and its unfilled
copyright placeholder. These texts alone do not establish the terms for
each binary and embedded component. Scrcpy Plus records its separate
distribution and device deployment scope in THIRD_PARTY_NOTICES.txt.
This does not relicense any third-party file or cover the complete SDK.

`node script/native-video-resources.mjs` verifies the archive and extracts
only the pinned `.so` entries into ignored `resources/native-video/` with
the manifest and notices. Use `--archive <path>` with either pinned archive
for offline preparation. Node verifies archive and member sizes and SHA-256
digests. No Python or Java code from the archives is run or bundled.

These signed native libraries run as UITest extensions on the phone.
Compatibility depends on the device loader and firmware. File naming alone
does not establish compatibility: the client probes candidates in order and
remembers a successful one for that driver. On the tested device, the April
2026 6.6 library worked while the June 2026 one did not. Unsupported devices
use JPEG. Desktop preparation verifies SHA-256/ELF; signature acceptance is
performed by the device, not claimed as an offline signature verification.

## Sources

- https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/
- https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/releases/tag/v1.0.16-beta
- https://api.gitcode.com/api/v5/repos/OpenHarmonyToolkitsPlaza/HOScrcpy/releases
- https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/blob/main/LICENSE
