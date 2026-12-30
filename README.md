# Scrcpy Plus

[![Version](https://img.shields.io/github/v/release/MonsterXia/scrcpy-plus?color=blue&label=version)](https://github.com/MonsterXia/scrcpy-plus/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)](https://github.com/MonsterXia/scrcpy-plus/releases)
[![Downloads](https://img.shields.io/github/downloads/MonsterXia/scrcpy-plus/total)](https://github.com/MonsterXia/scrcpy-plus/releases/latest)

**English** | [中文](README_ZH.md)

**[MIT](LICENSE)** covers original Scrcpy Plus work in the source and [1.0.5 desktop release](docs/releases/1.0.5.md). Third-party materials and earlier releases retain their own terms. See [license scope and third-party notices](NOTICE.md).

**[Scrcpy Plus 1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) is the latest stable release.** [Release notes](docs/releases/1.0.5.md) · [SHA-256 checksums](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/SHA256SUMS.txt)

| Download | Installation |
| --- | --- |
| [Windows x64 · EXE](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-win-x64.exe) | Quit the previous version before installing. The installer is unsigned. |
| [macOS 13+ · Apple Silicon DMG](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.dmg) | Drag the app into Applications. The app and DMG are signed with Developer ID and notarized. The ZIP is for in-app updates. |
| [Standalone CLI/MCP · TGZ](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/scrcpy-plus-cli-1.0.5.tgz) | Requires Node.js 22.12 or later and a matching desktop app running on the same computer. |

**[Chinese user guide · 中文使用手册](docs/scrcpy-plus/user-guide.zh-CN.md)** covers `master` at `afed1f80` on Windows x64 and Apple silicon Macs running macOS 13 or later. Stable 1.0.5 supports USB mirroring for Android, HarmonyOS and iPhone. Enable debugging on Android and HarmonyOS. On iPhone, trust the computer and run a signed WebDriverAgent. The first-run guide, sample orders, Test projects and AI assistant require the source build described in the guide.

Users of 1.0.5-dev.7 can update in the app with **Check for Updates**. Leave **Beta Update** off to get stable releases only. Install 1.0.5 manually if you use dev.6 or earlier. Intel Mac installers remain available for [older releases](https://github.com/MonsterXia/scrcpy-plus/releases).

Scrcpy Plus is the continuation of this project, now hosted at `MonsterXia/scrcpy-plus`. Update checks and issue links use the new repository. Existing Harmony users should manually install Plus; no automatic settings migration is provided. Existing Plus settings and application identity remain unchanged. Release history is preserved; the inherited Harmony documentation below describes historical versions. See the [migration record](docs/maintenance/scrcpy-plus-rename.md).

Scrcpy Plus is an Android, HarmonyOS and iOS mirroring workbench based on Scrcpy Harmony. Version 1.0.5 supports USB iPhone mirroring and keeps wireless AirPlay reception disabled. See the [integration guide](docs/scrcpy-plus/integration.md) and [migration checklist](docs/maintenance/mit-runbook.md).

Merged mirrors keep each device’s live view and controls. Drop one or more APK files onto an Android mirror or its pane in a merged window to install them on that device. If the active Android user changes during a batch, installation stops and the remaining files are listed as skipped. Select an Android phone in Overview to manage apps, capture screenshots, use a shell or Logcat, inspect processes and UI layouts, and debug WebViews enabled by the foreground app. The HarmonyOS and USB iPhone panes share a compact toolbar. The iPhone mode picker switches between ReplayKit video and WDA screenshots. See the [mirroring guide](docs/scrcpy-plus/integration.md).

Drop photos or videos onto an Android USB or HarmonyOS mirror, including a pane in a merged window. Check the device, folder and files before starting the transfer. Existing files are skipped. Drop APK or HAP packages separately to install them. See [media transfers](docs/scrcpy-plus/integration.md#投屏拖放图片和视频).

In **Applications → App links**, preview a link and confirm a single launch. Android targets the selected package for the current user. HarmonyOS chooses the handler, so another app may receive the link. A trusted USB iPhone needs developer services and a running Scrcpy Plus WDA Runner. Check the foreground app and page text separately. [Saved links](docs/scrcpy-plus/app-links.md) omit query parameters and fragments.

**Settings → [Android notifications](docs/scrcpy-plus/android-notifications.md)** can show new notifications from selected apps on one trusted USB phone. Requires a separately installed companion in the foreground and approval on the phone for each session. Text and sound are off by default. Physical phone validation is pending.

**USB iPhone mirroring** uses the same WDA Runner on Windows and macOS. Installing the Runner built with Xcode 27.2 requires **iOS 17.0 or later**. Starting it automatically over USB requires **iOS 17.4 or later**. ReplayKit video, screenshots and input all require WDA to be running. USB discovery and device overview work independently of WDA. Read the [upgrade notes](docs/scrcpy-plus/ios-usb-wda.md#系统要求与升级) before updating the desktop app.

Scrcpy Plus can sign and install WDA with your Apple ID and renew it while the app is running and the iPhone is connected. Earlier tests covered video, input and reconnection on an iPhone 13 and [in-app setup and renewal on macOS](docs/maintenance/ios-desktop-provisioning.md). The updated Runner passed [rotation and reconnection tests](docs/maintenance/device-regression-2026-12-17.md#iphone-投屏专项) on a development build. The macOS release passed [USB tests with Android, iPhone and HarmonyOS devices](docs/maintenance/release-1.0.5.md#三机真机回归), including an in-place WDA upgrade, rotation and text input on iPhone.

**AI phone control in builds from this branch.** Open **Settings → AI & automation**, choose Codex, Claude Code or Cursor, test the connection and copy the generated [MCP configuration](docs/scrcpy-plus/automation/mcp.md). Merge it into the client and reload. The desktop app includes the runtime, so no separate Node.js install is needed. Start with `phone_observe` and tap a numbered control with `phone_tap`. The release downloads above predate this settings panel.

[Limited exploration](docs/scrcpy-plus/automation/exploration.md) lets you approve each proposed visit in a local demo or a compatible USB Android test app.

**Parallel tests and recording in this branch.** Open **Multi-device mirroring → Automation** to record one mirror, add assertions and run the script on selected devices. Switch the MCP tool mode to **Multi-device automation** to use the same scripts with your assistant. The installed app also includes the [workflow CLI and a sample test](docs/scrcpy-plus/automation/workflows.md).

Use [workflow app links](docs/scrcpy-plus/automation/workflows.md#用应用链接启动场景) to open the selected route for each platform and check the landing page. Supply query values at runtime and review each launch before running.

The shared local service, standalone Node CLI and [MCP stdio adapter](docs/scrcpy-plus/automation/mcp.md) expose sessions, screenshots, input, mirror window layouts, Android and Harmony workspace tools, and USB iOS overview. See the [automation guide](docs/scrcpy-plus/automation/README.md) and [Agent skill](.agents/skills/scrcpy-plus-automation/SKILL.md). Windows installation and upgrade checks ran on hosted runners. Physical devices were tested on macOS only.

## Three-device walkthrough

Why do only two devices say **Saved offline**? Look at the iOS pane on the right. This sample deliberately keeps that device waiting for a network.

<a href="docs/scrcpy-plus/showcase/en-mirrors.png"><img src="docs/scrcpy-plus/showcase/en-mirrors.png" width="680" alt="Android, HarmonyOS and iOS show the Spruce Lake trail side by side. The first two buttons say Saved offline in green. The third says Waiting for network in amber."></a>

Windows x64 · master [`afed1f80`](https://github.com/MonsterXia/scrcpy-plus/tree/afed1f803c13bd8040855e0abc93aa1d7f7ae067) · version field 1.0.5 · simulated devices. These screens show work in development. See the [release notes](docs/releases/1.0.5.md) for the stable build. Select any screenshot to open the original.

<details>
<summary>See four more screens, from the test run to an exported reproduction script</summary>

**Run one test on three devices.** Check the trail name, wait 2.5 seconds, capture a checkpoint and check the offline status.

<a href="docs/scrcpy-plus/showcase/en-running.png"><img src="docs/scrcpy-plus/showcase/en-running.png" width="810" alt="Automation tests with three devices selected. Each progress bar shows one of three steps complete."></a>

**Find the failed step.** Expand the iOS result to see which text the last assertion expected.

<a href="docs/scrcpy-plus/showcase/en-failure.png"><img src="docs/scrcpy-plus/showcase/en-failure.png" width="810" alt="Android and HarmonyOS pass. Step 3 on iOS cannot find Saved offline."></a>

**Compare the same checkpoint.** Open the screenshots from step 2 and compare the three status buttons.

<a href="docs/scrcpy-plus/showcase/en-comparison.png"><img src="docs/scrcpy-plus/showcase/en-comparison.png" width="810" alt="The three screenshots after step 2 show two green buttons and one amber button on iOS."></a>

**Create a reproduction script.** Choose **Record a problem** on the failed row, review the text in the export preview, select all three steps and export JSON.

<a href="docs/scrcpy-plus/showcase/en-reproduction.png"><img src="docs/scrcpy-plus/showcase/en-reproduction.png" width="810" alt="All three steps are selected in Export preview. A message under the JSON preview confirms the export."></a>

</details>

[Watch the 58-second demo](docs/scrcpy-plus/showcase/walkthrough.webm) · [Offline player, captions and chapter list](docs/scrcpy-plus/showcase/README.md#video) · [Capture instructions and sources](docs/scrcpy-plus/showcase/README.md#capture-instructions)

## Development prereleases

Download earlier prereleases from [GitHub Releases](https://github.com/MonsterXia/scrcpy-plus/releases). Recent changes are summarized below.

| Version | Changes |
| --- | --- |
| [v1.0.5-dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) | Adds Android and HarmonyOS file management and in-app updates. Improves HarmonyOS reconnects and Android Logcat. [Release notes](docs/releases/prereleases.md#v105-dev7) |
| [v1.0.5-dev.6](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.6) | Improves USB iPhone input and recovery, adds filters and plain-text export to Application Logs, and temporarily disables wireless AirPlay reception. [Release notes](docs/releases/prereleases.md#v105-dev6) |
| [v1.0.5-dev.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.5) | Adds USB iPhone workspace tools and merged-window PNG capture. The standalone CLI and MCP client expose 44 operations and include the agent command reference. [Release notes](docs/releases/prereleases.md#v105-dev5) |

Enable **Beta Update** to check for prereleases. See the [prerelease archive](docs/releases/prereleases.md) for earlier changes and verification records.

**Moving from Harmony to Plus:** Plus uses its own profile (`~/Library/Application Support/Scrcpy Plus` on macOS, `%APPDATA%\Scrcpy Plus` on Windows). Harmony settings require manual setup in Plus. Existing Plus installations continue using their Plus profile.

[Archived screenshot of the 1.0.5 application workspace with simulated data](https://github.com/MonsterXia/scrcpy-plus/blob/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/design/1.0.5-evidence/applications-en-dark-compact-final.jpg)

---

## Earlier Scrcpy Harmony releases

Scrcpy Harmony is a graphical HDC desktop tool for HarmonyOS devices, bringing together screen mirroring, device control, app management, logs, and debugging tools.

[Download Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/MonsterXia/scrcpy-plus/issues)

### Features

| Feature | Description |
| --- | --- |
| Screen mirroring and control | View the device screen, click and drag with your mouse, and send text or device key events |
| Device overview | View the device model, system version, and display information |
| Screenshots | Capture, view, and save device screenshots |
| App management | Install and uninstall apps, inspect app details, and clear app cache or data |
| Processes and logs | View processes, browse and filter HiLog output, and export logs |
| Debugging tools | Interactive terminal, [layout and overlap checks](docs/scrcpy-plus/integration.md#检查布局), port forwarding, and WebView debugging |
| Optional [virtual camera](docs/scrcpy-plus/virtual-camera.md) | Requires a separate Windows 11 x64 component or a signed camera extension on macOS 13+. Choose one mirror and consent each time. Includes areas hidden by cropping. System approval and meeting app compatibility are pending verification. |

### Download and installation

Visit [Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) and choose the installer for your operating system and processor:

| Platform | Installer suffix | Installation |
| --- | --- | --- |
| Windows x64 | `win-x64.exe` | Run the installer and follow the prompts |
| macOS Apple Silicon | `mac-arm64.dmg` | Open the disk image and drag the app into Applications |
| macOS Intel | `mac-x64.dmg` | Open the disk image and drag the app into Applications |

macOS requires **version 13 or later**. Linux installers are not currently available.

Installers include HDC and the required device resources; Node.js is not needed for normal use. See the [user guide](docs/user-guide.md) for detailed installation and connection steps.

**Scrcpy Harmony 1.0.4 shipped an unsigned Windows installer and ad-hoc signed Mac apps without Developer ID or notarization.** System installation warnings may still appear. Verify the download source and checksums; see the [1.0.4 release report](docs/releases/1.0.4.md) for publication status and actual validation results.

[Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) was the previous stable release. It passed installation and direct upgrade checks on all three platforms. See the release report for signing and device test limitations.

Version **1.0.3** remains available as the recovery version before dependency source migration. If switching from ECHO, configure settings again: its separate configuration directory is not migrated automatically. Device compatibility and pending validation are listed in the release report; include your version and commit when reporting a problem.

### Quick start

Version 1.0.4 automatically deploys bundled native capture libraries to compatible phones for H.264 mirroring; no preinstalled phone library or Java runtime is required. Unsupported devices fall back to JPEG.

Version 1.0.4 retries video once when the picture changes after JPEG fallback. You can also click **Switch to video** (切换到视频) in the screencast toolbar. JPEG stays active until the first decoded video frame is displayed; a failed attempt keeps JPEG running.

1. Enable developer options and USB debugging on your HarmonyOS device. Connect it to your computer with a USB data cable and authorize the debugging connection on the device. The settings location varies by system version.
2. Launch Scrcpy Harmony and select your device from the list at the top. If it does not appear, click **Refresh** (刷新) beside the list.
3. Click **Screencast** (投屏) to open the device screen, then click or drag with your mouse. Focus a phone text field and type or paste from your keyboard.
4. Switch between the **Apps** (应用), **Terminal** (终端), and **Logs** (日志) panels in the main window. In the HiLog or Logcat toolbar, choose **Save filtered results** (保存筛选结果) or **Save all** (保存全部).

The app uses its bundled HDC by default. To use another version, specify the executable path in **HDC location** (HDC 位置) in settings.

Version 1.0.4 supports English and Simplified Chinese throughout the app. In **Settings → Language** (设置 → 语言), choose **System Preference**, **English**, or **简体中文**, then restart the app to apply the choice to all windows and menus. Regional English and Chinese system locales use English and Simplified Chinese respectively; other system languages fall back to English. When developing UI, follow the [internationalization workflow](.agents/skills/scrcpy-plus-project/references/internationalization.md) and run `npm run check:i18n`.

#### Common questions

- **The device list is empty:** Make sure your cable supports data transfer and debugging is authorized on the device, then refresh the list. If you use a custom HDC, check that its configured path is valid.
- **The device appears, but screencasting or layout inspection fails:** These features also depend on compatibility between the device system and uitestkit. Include your device model, system version, and the exact error when reporting a problem.
- **How do I upgrade to Scrcpy Plus?** Install Plus manually if you use Scrcpy Harmony. In Scrcpy Plus 1.0.5-dev.7 or later, choose **Check for Updates → Download update**. When the download finishes, choose **Restart and install**. Scrcpy Plus 1.0.5 shows the downloaded size, total size, and live speed. If the server supports range requests, downloading the same update again resumes from where it stopped, even after cancellation. You can also install manually from the release page. macOS in-app installation requires a signed release with an update ZIP.

Report other problems through [Issues](https://github.com/MonsterXia/scrcpy-plus/issues) or **Help → Report Issue** (帮助 → 报告问题) in the app menu. Include the app version, desktop operating system, device model, HarmonyOS/HDC versions, reproduction steps, and expected and actual behavior. Remove device identifiers and personal information before uploading logs or screenshots.

## Repository structure

| Path | Maintained content |
| --- | --- |
| `src/main/`, `src/preload/` | Electron main process, device operations and IPC bridge |
| `src/renderer/`, `src/common/` | React windows, shared application types, translations and themes |
| `src/share/`, `src/renderer/icon/` | Shared Electron code and icon sources, tracked as ordinary directories |
| `vendor/packages/hdc-client/src/` | HDC client TypeScript, including Scrcpy Plus target discovery |
| `vendor/packages/utilities/src/`, `vendor/packages/utilities/test/` | 456 TypeScript utilities and their tests |
| `vendor/packages/ui-*/src/` | UI components, React wrappers, styles and shared code |
| `script/`, `test/`, `.github/workflows/` | Local generators, application regression tests, builds and CI |
| `build/`, `docs/` | Tracked application icons and project documentation |

`dist/`, `release/`, `resources/` and dependency build outputs are generated or downloaded. Edit the original sources rather than `node_modules` or generated files. See the [repository guide](docs/repository-guide.md) for the source/output map and build flow.

## Local development

The project uses Electron, React, and TypeScript. To build from source, use **Node.js 22.22.2 or later in the 22.x series**, Node.js 24.15.0 or later in the 24.x series, or Node.js 26 or later, plus Git. Device resource preparation uses `curl` and the ZIP extractor installed by npm.

```sh
git clone https://github.com/MonsterXia/scrcpy-plus.git
cd scrcpy-plus
npm ci
npm run init
```

`npm ci` installs the toolchain and compiles the local HDC client, utilities and UI components. These sources, shared Electron code and icons are tracked in the repository. Current builds need no submodule checkout. `npm run init` reuses verified HDC files in `resources/hdc` or the platform cache under `resources/hdc-cache`. On a cache miss it automatically downloads the [official OpenHarmony SDK Toolchains](vendor/harmony-host/sdk.json), verifies the archive and extracts HDC and its USB library. The UITest agent is prepared separately. See [local dependency maintenance](vendor/README.md) to edit and rebuild these sources. The published v1.0.3 recovery tag retains the old dependency/submodule structure.

Start the development build in one terminal:

```sh
npm run dev
```

Once local dependencies, the main process and preload have compiled and Vite is ready, launch the app in a second terminal:

```sh
npm start
```

The app depends on the Electron main process; the Vite page cannot run as a standalone browser app. Dependency source changes are compiled automatically. Wait for compilation and any Vite restart, then reload the renderer manually (HMR is disabled). Restart Electron after changing main-process or preload code, including dependencies they use.

### Editing local dependencies

Imports such as `@scrcpy-plus/hdc-client`, `@scrcpy-plus/utilities/trim` and `@scrcpy-plus/ui-setting` resolve to local `file:` dependencies. The HDC client combines the remaining upstream commands with [Scrcpy Plus client entry points, target discovery, host transport, target shell, port mappings, native file/package commands, streaming HiLog and UITest RPC transport](docs/maintenance/hdckit-migration.md).

```sh
npm run build:vendor
npm run test:utilities -- cloneDeep
npm run test:utilities -- --fallback cloneDeep
```

The first command rebuilds all 18 local packages without fetching their sources. The other commands test one utility module against production and fallback implementations. See [dependency maintenance](vendor/README.md) and the [utilities workflow](vendor/packages/utilities/MAINTENANCE.md) for source ownership, generated files and upstream updates.

Common validation and packaging commands:

```sh
npm test
npm run lint
npm run build
npm run pack -- --no-publish
```

`npm test` runs application regressions and both Node test modes for the utilities. Four cases depend on external fixtures and remain pending in each mode. Browser-only/manual upstream tests, full type checking and real-device acceptance remain separate. Installers are written to `release/<version>/`, with license notices included. The general toolchain and native device/packaging resources still require installation or download.

Run `npm run verify:desktop` after building to check Electron with simulated devices. The [device regression guide](test/device-regression/README.md) covers `npm run build:test-apps`, local signing and `npm run verify:devices`. Use `-- --plan` for an offline preview. Only `-- --run` enables installation, input and cleanup on explicitly configured test devices.

Release installers use the separate manual **Release Build** workflow on `master`. Its Mac arm64 job requires Developer ID signing and Apple notarization for the app and DMG, validates Gatekeeper and final update metadata, then uploads artifacts. Ordinary PR CI keeps ad-hoc packaging without notarization. See [release CI setup and operation](docs/maintenance/macos-release-ci.md).

See the [build guide](docs/build-guide.md) for a clean checkout, Windows shell configuration and troubleshooting, and the [maintainer reference](.agents/skills/scrcpy-plus-project/references/development.md) for validation scripts and CI details.

## Community

[Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Report a security issue](SECURITY.md) · [Accessibility](ACCESSIBILITY.md)

## Origins and maintenance

Scrcpy Plus originated from [liriliri/echo](https://github.com/liriliri/echo) by surunzi, licensed under [AGPL-3.0](LICENSES/AGPL-3.0.txt). MonsterXia maintains Scrcpy Plus independently and preserves the upstream history.

The [MIT License](LICENSE) covers the project's own code, tests, build scripts and documentation, including the standalone CLI/MCP implementation, the iOS signer crate and [Zzzzzzzjk’s original contributions in #87 and #109](docs/maintenance/external-contributions.md). It also covers the project's own [icon design, artwork and original parts of previews and screenshots](docs/maintenance/image-provenance.md). No trademark rights are granted.

Echo and other third-party materials retain their own terms. The desktop [package metadata](package.json) describes the combined application. Check [the component index](NOTICE.md) and the notices shipped with your release before redistributing it.

The local packages retain source credits for [hdckit](https://github.com/liriliri/hdckit) (HDC client), [Luna](https://github.com/liriliri/luna) (UI components), and [Licia](https://github.com/liriliri/licia) (utilities).

- [Scrcpy Plus user guide (Chinese)](docs/scrcpy-plus/user-guide.zh-CN.md) · [1.0.5 installation and upgrades](docs/releases/1.0.5.md#english)
- Earlier guides for the [1.0.5 workspace](docs/user-guide-1.0.5.md) and [Scrcpy Harmony 1.0.4](docs/user-guide.md)
- [Build guide](docs/build-guide.md): Set up a clean checkout, build, and launch Electron on Windows/macOS.
- [Repository guide](docs/repository-guide.md): Source layout, generated outputs and the local build flow.
- [Dependency maintenance](vendor/README.md): Modify local packages, preserve provenance and update upstream snapshots.
- [Maintenance plan](RUNBOOK.md): Progress, acceptance criteria, and next steps.
- [Maintenance sources](docs/maintenance/SOURCES.md): Upstream issues, pull requests, and archive index.
- [Changelog](CHANGELOG.md): Release changes and version history.

The linked user guide, build guide, maintainer reference, maintenance documents, and release report are currently available in Chinese.
