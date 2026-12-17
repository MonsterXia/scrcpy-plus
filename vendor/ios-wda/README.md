# Device-side WDA source and local patch

`manifest.json` pins the droidrun/WebDriverAgent source commit, archive hash and license. `script/ios-wda.mjs` downloads that source into ignored `build/ios-wda`; no prebuilt mobilerun-ios executable is included.

`session-ownership.patch` is a Scrcpy Plus modification to `FBSessionCommands.m`. The upstream serialized session-creation handler now refuses an existing active session instead of terminating it. Status advertises ownership protocol version 1 and a process UUID. A creation request carrying a different expected UUID is refused before allocating a session. This prevents both concurrent-client replacement and allocation into a Runner that restarted between status and creation.

The manifest records the patch, original target and patched target SHA-256 values. Preparation verifies those hashes and applies the patch once; unexpected source modifications fail rather than being overwritten. Rebuild and reinstall the dedicated signed Runner when upgrading from an unpatched version. The desktop rejects an older Runner before session creation.

`localPatch` applies two edits to `FBTCPSocket.m` under a single pair of file hashes. Media listeners bind to loopback. HTTP uses the scheme’s `USE_IP=127.0.0.1`. On EOF or receive failure the listener removes the client and cancels the accepted Network.framework connection. Its later cancellation callback sees the client has already been removed.

On macOS, `npm run ios:wda -- check-sockets` compiles the pinned listener and a loopback probe with Xcode. After one warm-up exchange it alternates graceful closes and TCP resets across 128 clients. The probe checks both the disconnect callbacks and the number of stream sockets still open. It needs no signing team or phone. Rebuild and install the updated Runner to pick up the fix on a device.

## Runner name and icon

The `branding` entries in [the manifest](manifest.json) rename the app and XCTest plug-in to **Scrcpy Plus** and the ReplayKit extension to **Scrcpy Plus Broadcast**. They update two broadcast error messages and replace the upstream icon in the extracted asset catalog. The broadcast target compiles that same catalog with `AppIcon` selected for Debug and Release. The build verifies the original files and the replacements. The upstream archive, bundle identifiers, protocol routes and copyright notices stay intact.

The [icon generator](../../script/generate-app-icons.mjs) renders [the project design](../../script/lib/app-icon-design.mjs) as an opaque [1024 × 1024 PNG](scrcpy-plus-1024.png). To update the artwork, run `npm run gen:app-icons`, review the generated files, then update the icon digest in the manifest and the manifest digest in [the notices generator](../../script/ios-wda-notices.mjs). Normal builds use the checked-in PNG.

CI and desktop builds run `python3 native/ios-device/validate_ipa.py <unsigned.ipa> --require-branding` on the unsigned package, including external inputs. Review the catalogs, iPhone and iPad primary icon references and compiled PNGs for the app, the XCTest plug-in and the broadcast extension before updating [the validator](../../native/ios-device/validate_ipa.py). The default mode remains available for inspecting historical packages.

The [packager](../../native/ios-device/package_wda.py) assigns build 2 to all three bundles so an installed update can be distinguished from the original package. The branding check requires that build number in all three bundles, including those supplied via `IOS_WDA_IPA`. It also requires the broadcast upload extension point and rejects catalogs that still include the upstream icon filename. Verify the broadcast picker separately on a device. A check of the Home Screen icon alone cannot establish which image iOS displays in the sharing sheet.

## Desktop notices

[`source-attributions.txt`](source-attributions.txt) collects additional BSD copyright lines, the CocoaAsyncSocket attributions and the Apache-2.0 headers in the pinned source. The LRUCache header mentions a NOTICE file. The archive contains no such file.

[`ios-wda-notices.mjs`](../../script/ios-wda-notices.mjs) checks these materials and appends the source notices, the local changes and the full BSD and Apache-2.0 terms to the WDA section of the desktop helper notices. On source or patch upgrades, [review the compiled inputs and distribution materials](../../docs/maintenance/wda-distribution-provenance.md) before updating the digests. Verify the build provenance of any externally supplied IPA separately.
