# Scrcpy Plus 与 Scrcpy Harmony 预发布记录

开发预发布的版本说明和验收证据统一汇总在本文。公开下载入口见项目的 [GitHub Releases](https://github.com/MonsterXia/scrcpy-plus/releases) 和[项目首页](../../README_ZH.md#开发预发布)。以下发行时间、验证结果和限制均按原版本记录。已归档版本保留源码标签与验证证据。

## 版本索引

- [v1.0.5-dev.7](#v105-dev7)
- [v1.0.5-dev.6](#v105-dev6)
- [v1.0.5-dev.5](#v105-dev5)
- [v1.0.5-dev.4](#v105-dev4)
- [v1.0.5-dev.3](#v105-dev3)
- [v1.0.5-dev.2](#v105-dev2)
- [v1.0.5-dev.1](#v105-dev1)
- [v1.0.5-dev.0](#v105-dev0)
- [v1.0.4-dev.3](#v104-dev3)
- [v1.0.4-dev.2](#v104-dev2)
- [v1.0.4-dev.1](#v104-dev1)
- [v1.0.4-dev.0](#v104-dev0)

## v1.0.5-dev.7

[GitHub Pre-release](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) · [源码标签 / Source tag](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.7) · [Changes since dev.6](https://github.com/MonsterXia/scrcpy-plus/compare/v1.0.5-dev.6...v1.0.5-dev.7)

### 中文

Windows 用户请先退出旧版。如仍有 HDC 服务占用旧版文件，请先结束相关调试会话，再停止该服务并安装。Windows 原位升级验收在停止测试机上的 HDC 服务后通过。

- Android 和鸿蒙新增「设备 → 文件」。可以浏览目录、上传和下载单个文件、新建文件夹、重命名普通文件、删除文件或空目录。遇到同名文件会保留原文件。鸿蒙默认打开 `/data/local/tmp`，文档目录的写入权限取决于设备。
- 从本版开始，发现新版本后可在应用内下载、取消、重试并启动安装。更新窗口跟随应用主题，安装交接失败时可打开对应发行页。使用 dev.6 或更早版本的用户请先从本页下载安装包。
- 修复鸿蒙设备在 HDC 重连后投屏重试可能仍使用旧连接的问题。Android Logcat 支持切换自动换行，复制或导出时保留原始堆栈。同步更新桌面端和 iOS 签名助手的依赖。
- 无线 AirPlay 接收仍暂停。USB iPhone 远程控制需要已签名且正在运行的 WDA。独立 CLI/MCP 需要 Node.js 22.12 或更高版本及同机运行的匹配桌面版。

### English

On Windows, quit the previous version first. If HDC is still using files in the installation folder, finish any active debugging sessions and stop that service before installing. The Windows in-place upgrade check passed after HDC was stopped on the test runner.

- Open Device → Files on Android or HarmonyOS to browse folders, transfer one file at a time, create folders, rename regular files, or delete files and empty folders. Transfers preserve existing files with the same name. HarmonyOS opens `/data/local/tmp` by default. Write access to Documents depends on the device.
- Starting with this build, you can download future updates in the app, cancel or retry a download, and start installation. The updater follows the app theme and offers the release page if installation fails to start. If you use dev.6 or earlier, download this installer from the release page.
- HarmonyOS mirroring retries now use the current connection after HDC reconnects. Android Logcat lets you toggle line wrapping and preserves stack traces when copying or exporting. This build also updates desktop and iOS signing dependencies.
- Wireless AirPlay reception remains disabled. USB iPhone control requires a signed, running WDA Runner. The standalone CLI/MCP client requires Node.js 22.12 or later and the matching desktop app running on the same computer.

### 构建与验证 / Build and verification

2026-12-11 12:53:13（UTC+8）公开为开发预发布。Release ID 为 `477691645`，标签、[准备 PR #329](https://github.com/MonsterXia/scrcpy-plus/pull/329) 合入提交与[发行构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352)均指向 `889245ceb737c34f9e80354acaf4fe686778d368`。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711288883)及两平台安装、启动、签名器离线重链接通过。Mac 应用及 DMG 通过 Developer ID 签名、公证及 Gatekeeper 检查。Windows 安装包未签名。Mac 手动安装使用 DMG，应用内更新使用 ZIP。

[草稿验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48716227344)核对两个原始构建压缩包、安装包与更新 ZIP 的大小和摘要、YAML、签名器配对及 CLI 版本。Linux 重建的三个 blockmap 与原文件的 gzip 编码不同，解压后逐字节相同。草稿下载核验 16 项附件，公开后按 ID、大小和 SHA-256 回读一致。稳定 Latest 保持 v1.0.4，dev.5 和 dev.6 均保留。

The Apple Silicon app and DMG passed Developer ID, notarization and Gatekeeper checks. The Windows installer is unsigned. Use the DMG for manual installation on Mac and the ZIP for in-app updates. All 16 draft assets were downloaded and hashed. Their IDs, sizes and hashes matched after publication. Stable Latest remains v1.0.4.

### 更新验收 / Installed update checks

[首次候选验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48714159583)中，Mac 通过，Windows 报 `NSIS failed: 1`，任务超时清理时仍有 HDC 进程。[候选复验](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48715337611)和[公开后复验](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48716577852)使用相同发行构建，Windows 在应用正常退出后停止托管机上的 HDC，两平台均通过从 dev.6 原位升级、设置保留、稳定与 Beta 通道、离线、取消、恢复和模拟下载失败重试。公开后 dev.6 在 Beta 通道打开本版发行页，dev.7 不提示降级。未验证 Windows 服务仍运行时的可靠升级、全机提权、未来版本自动重启或本版真机矩阵。

The initial Windows run reported NSIS exit code 1 and timed out with HDC still running. Both repeat runs stopped HDC on the Windows runner after the app exited. The same installers passed upgrades from dev.6, settings retention, channel selection, cancellation, offline recovery and simulated download failure and retry on both platforms. Upgrades with HDC running on Windows, elevation, automatic restart into a future release and physical devices remain unverified.

<details>
<summary>16 项附件及 SHA-256 / All 16 assets and SHA-256 digests</summary>

[校验清单](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5-dev.7/SHA256SUMS.txt) · [构建验证报告](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5-dev.7/release-validation.json)

| File | Asset ID | Bytes | SHA-256 |
| --- | ---: | ---: | --- |
| SHA256SUMS.txt | 863773299 | 1502 | `52491f15ae607b832cfa4b92929744af39886c5269ca42937c3dacd9fcafb6e1` |
| Scrcpy-Plus-1.0.5-dev.7-mac-arm64.dmg | 863772757 | 182001375 | `bd00d9c93545e6b85c65f691e88dd82809d9d0544eaf4b0bc9781cf9f234d376` |
| Scrcpy-Plus-1.0.5-dev.7-mac-arm64.dmg.blockmap | 863773243 | 191184 | `299b94c6cd1e29f14222644651160d76bf4e9022884718852847b70b2ee88cb6` |
| Scrcpy-Plus-1.0.5-dev.7-mac-arm64.zip | 863772752 | 186468234 | `d7fe7cd32a365a87f46f8bf39563d4867dbcef8c2571b514444148800eaa3469` |
| Scrcpy-Plus-1.0.5-dev.7-mac-arm64.zip.blockmap | 863773208 | 193913 | `745028c4fc51ef1516102ed8b10d30b60515f05b255e05dab0f5956c00783373` |
| Scrcpy-Plus-1.0.5-dev.7-win-x64.exe | 863772755 | 220750228 | `c0ee1d8e51b67cf6c90da8318ab35a9f3f815c1d4672ffae064cc9456fac5335` |
| Scrcpy-Plus-1.0.5-dev.7-win-x64.exe.blockmap | 863773116 | 228848 | `66f7efe70d8cfedc8d3e5ddb09a25e0861ae604bea0a25b33d4c46e802e545b3` |
| ios-sign-relink-aarch64-apple-darwin.tar.gz | 863773055 | 65659177 | `f19f54cc911b23c498304edec36759bda76ba0513bfcc25fe8dde0c6e246a56b` |
| ios-sign-relink-x86_64-pc-windows-msvc.tar.gz | 863773122 | 64987465 | `6da8fb7e3416f7a57a7a08304ae4e9d88fdde07c31a176b3eda73b373fc34429` |
| latest-mac.yml | 863773347 | 545 | `b350ca501d1f21929e8b82e003945680b18f4570062f670a9c816411020dab99` |
| latest.yml | 863773400 | 373 | `81811d65e7056866e85ec2a47df765484361699565e34024fef55dc295098246` |
| release-validation.json | 863773295 | 6678 | `efc877860df5bf8acf6d0ae8bbedd3ce2643e9606a1d5b70971937c15d9a1dd3` |
| scrcpy-plus-cli-1.0.5-dev.7.tgz | 863773262 | 158934 | `3d42ac0268c39a9568c95883215ddc4138e7fc56d4a4325cc4d32da8b153ba23` |
| verification-mac-arm64.json | 863773319 | 982 | `b161ee524c90458c06a3a67bce23491514137a4adb10ad84b0e1940def7e21a4` |
| verification-notary-mac-arm64.json | 863773421 | 111 | `77061d9019794ef6a2b0cef6ab7de4878421a5d0c031afdfbb604ba91cd13f83` |
| verification-win-x64.json | 863773352 | 470 | `f23e5e09a0477a9a38b87a81d3d3bbea88533cc23255135831c69f5ff385499f` |

</details>

## v1.0.5-dev.6

[源码标签 / Source tag](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.6)

### 中文

- USB iPhone 投屏改善了连续短滑和截图模式下滚轮后的刷新。投屏恢复时，空闲的恢复弹窗会自动收起，正在进行的准备操作会继续。设置中增加了 Apple ID 签名用途说明。拖动仍在松手后通过 XCTest 整段提交。
- 「工具 → 应用日志」支持按关键词和级别组合筛选、暂停跟随最新日志、复制选区，以及将筛选结果保存为纯文本。
- 本版暂时停用无线 AirPlay 接收。USB iPhone 投屏和设备工作区继续提供。远程控制需要已签名且正在运行的 WDA。
- Windows x64 与 Mac Apple Silicon 各附一个对应的 iOS 签名器离线重链接包。独立 CLI/MCP 客户端需要 Node.js 22.12 或更高版本和同机运行的匹配桌面版。

### English

- USB iPhone mirroring responds better to short swipes in succession and refreshes the screen sooner after scroll input in screenshot mode. Once mirroring recovers, an idle recovery dialog closes automatically, while setup already in progress continues. Settings now explain how the Apple ID is used for signing. XCTest still sends a drag as one gesture after release.
- Open Tools → Application Logs to filter by keyword and level, stop following new entries, copy a selection, or save filtered results as plain text.
- Wireless AirPlay reception is temporarily disabled. USB iPhone mirroring and the device workspace remain available. Remote control requires a signed, running WDA Runner.
- Windows x64 and Apple Silicon Mac each come with a matching offline relink kit for the iOS signing helper. The standalone CLI/MCP client requires Node.js 22.12 or later and the matching desktop app running on the same computer.

[Changes since dev.5](https://github.com/MonsterXia/scrcpy-plus/compare/v1.0.5-dev.5...v1.0.5-dev.6)

### 构建与验证 / Build and verification

Windows x64 与 macOS arm64 的安装、启动和 dev.5 原位升级已通过。macOS 安装包已通过 Developer ID 签名、公证与 Gatekeeper 检查。Windows 安装包未签名。CLI/MCP 两平台均通过 44 项工具检查。真机矩阵仍待补测。

Installation, startup and in-place upgrade from dev.5 passed on Windows x64 and Apple Silicon Mac. The Mac app and DMG passed Developer ID, notarization and Gatekeeper checks. The Windows installer is unsigned. The standalone CLI/MCP client verified all 44 tools on both platforms. Physical-device coverage remains pending.

[Release Build](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47850497091) · [dev.5 upgrade CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47850513636) · [SHA-256 checksums](1.0.5-dev.6-evidence.json)

| Installer | SHA-256 |
| --- | --- |
| Scrcpy-Plus-1.0.5-dev.6-win-x64.exe | ab4bd9bcd141fedf5f4d1c051db9ac09f386c053797af084c6001841a91a6cc0 |
| Scrcpy-Plus-1.0.5-dev.6-mac-arm64.dmg | 050015fb4da79493bccafbddc3e922c1089457b2d8e5cc6f8d528c81b4e19691 |

### 公开验收 / Published release verification

2026-12-08 01:15:13（UTC+8）公开为 GitHub Pre-release。Windows x64 与 macOS arm64 实际从公开 dev.5 原位升级到 dev.6，通过旧 AirPlay 资源清理、签名器附件配对、启动与更新提示检查。两平台各用 dev.5 和 dev.6 客户端检查 Beta 开关，dev.5 的 Beta 更新提示打开本版发行页，稳定 Latest 为 v1.0.4。14 个附件在草稿阶段重新下载并校验，公开后回读 ID、大小和摘要。

Published as a GitHub prerelease. Both Windows x64 and Apple Silicon Mac upgraded in place from the public dev.5 installer, removed the old AirPlay receiver, verified their signer kit and passed the installed updater checks. The dev.5 Beta update prompt opened this release page. Stable Latest is v1.0.4. All 14 assets were downloaded and hashed from the draft, then checked against the published release.

[候选制品验收 / Candidate verification](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47864058178) · [公开安装包验收 / Published installer verification](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47877154139) · [发行证据 / Release evidence](1.0.5-dev.6-evidence.json)

## v1.0.5-dev.5

[源码标签 / Source tag](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.5) · [SHA-256](1.0.5-dev.5-evidence.json)

### 中文

- USB iPhone 工作区支持应用、截屏、文件、日志、进程、布局和网页检查。可浏览媒体目录和已开放共享的应用文稿。独立截屏及 XCTest 布局需要运行已签名的 WDA。
- 多端对比时，用 `scrcpy-plus mirrors capture --output comparison.png` 将可见合并窗口的标题、设备栏头和画面保存为一张 PNG。MCP 的 `mirrors_capture` 直接返回图像。
- CLI 和 MCP 现有 44 项协议操作，覆盖三端目录、可检查网页的只读 HTML 和按平台支持的 USB TCP 映射。独立客户端包随附 Agent 指南和完整命令表，需要 Node.js 22.12 或更高版本，以及同机匹配的桌面应用。
- Windows 可通过已有的本机 ADB 服务发现 USB Android 手机。Android 拔线后会清理投屏会话。macOS 更新弹窗改善了拖动和圆角显示，工作区图标也已更新。

### English

- The USB iPhone workspace supports apps, screenshots, files, logs, processes, UI layout and web inspection. Browse media and documents from apps with file sharing enabled. Standalone screenshots and XCTest layouts require a signed, running WDA Runner.
- Use `scrcpy-plus mirrors capture --output comparison.png` to save the visible merged window with its title bar, device headers and live views in one PNG. The MCP tool `mirrors_capture` returns the image inline.
- CLI and MCP expose 44 protocol operations, including device directory listings, read-only HTML from inspectable pages and platform-specific USB TCP forwarding. The standalone package includes the agent guide and command reference. It requires Node.js 22.12 or later and a matching desktop app on the same computer.
- Windows can discover USB Android devices through an existing local ADB server. Unplugging an Android device cleans up its mirror session. The macOS update dialog has smoother dragging and corrected corners, and the workspace icons have been updated.

[Changes since dev.4](https://github.com/MonsterXia/scrcpy-plus/compare/v1.0.5-dev.4...v1.0.5-dev.5)

### 构建和验证 / Build verification

标签和[发行构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46350485773) 对应源码 `8101b7d1a5d6e30eabd98d773b46b95745bf01f7`。Windows x64 和 macOS arm64 安装、启动检查均通过。Mac 应用和 DMG 已通过 Developer ID 签名、公证、票据和 Gatekeeper 检查。Windows 安装包未签名。公开前已下载全部 12 个草稿附件，逐个计算并核验 SHA-256。公开后，通过 GitHub API 读取附件元数据，确认 12 项的 ID、大小和平台报告的 SHA-256 均与草稿记录一致。Windows 和 macOS 的稳定与 Beta 更新场景已核验，稳定版为 `v1.0.4`。[本版验证记录](1.0.5-dev.5-evidence.json)

| 安装包 | SHA-256 |
| --- | --- |
| Scrcpy-Plus-1.0.5-dev.5-win-x64.exe | `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46` |
| Scrcpy-Plus-1.0.5-dev.5-mac-arm64.dmg | `4af31579a0f94495e4522665b955ea058707407420b258831b6a1441cf786e14` |

## v1.0.5-dev.4

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.4) · 历史发行

本版曾公开提供 Windows x64 安装包、Mac Apple Silicon 安装包及独立 CLI/MCP 客户端。发布时稳定 Latest 为 v1.0.4。

### 中文

- 在概览中选择 USB Android 设备，可管理应用、截图、使用 Shell 或 Logcat、检查进程与界面布局，以及调试前台应用开放的 WebView。可将 APK 拖入目标投屏窗口安装。
- 合并投屏保留每台设备的画面、工具栏和原有输入能力。切回独立窗口可继续原会话。Android 工具栏提供返回、主界面和音量加减；在画布上按 Shift+Tab 可聚焦工具按钮。
- 改善 USB iPhone 的 WDA 和 ReplayKit 连接恢复。若普通 USB 挂载开发者镜像时设备要求 RSD，助手将复用启动 Runner 的隧道挂载镜像。
- CLI 和 MCP 现提供 40 项操作，新增独立截图、前台 WebView 枚举和三项窗口布局或聚焦操作。独立包需要 Node.js 22.12 或更高版本，设备操作需要同机运行匹配版本的桌面应用。

开启 Beta Update 后，更新器可提示前往发行页手动安装。稳定渠道为 v1.0.4。开发期间的 macOS 真机检查覆盖多台鸿蒙设备拆分、Mi 10 Ultra 工具按钮和已配置的 USB iPhone 再次启动。Windows 真机、新 iPhone 首次签名、实际经过七天的续签，以及多用户 Android 安装归属和中断恢复仍待验证。[设备记录](../../RUNBOOK.md)

### English

- Select a USB Android device in Overview to manage apps, take screenshots, use Shell and Logcat, inspect processes and UI layouts, or debug a WebView exposed by the foreground app. Drop APK files onto the target mirror to install them.
- Merged mirrors retain each device's live view, toolbar and supported input. Splitting restores the original sessions. Android mirror tools provide Back, Home and volume controls. Press Shift+Tab on the canvas to focus the tools button.
- USB iPhone recovery handles WDA and ReplayKit interruptions. Devices that require RSD for their developer image can now mount it through the same tunnel used to launch the Runner.
- The standalone CLI and MCP client expose 40 operations, including standalone screenshots, foreground WebViews and three window layout or focus operations. The client requires Node.js 22.12 or later and a matching running desktop app for device operations.

Enable Beta Update to discover development releases and open the release page for manual installation. Stable Latest is v1.0.4. Earlier macOS hardware checks covered splitting HarmonyOS mirrors, Android controls on a Mi 10 Ultra and restarting a configured USB iPhone. Windows device workflows, first-time iPhone signing, renewal after seven elapsed days and interrupted multi-user Android installs still need hardware coverage.

### 构建和验证 / Build verification

[版本准备 PR](https://github.com/MonsterXia/scrcpy-plus/pull/107) 通过独立审查和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/45565862194)。标签和[发行构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/45568243450) 指向同一源码 `5371b645cc589980a5859753053a73b9903a5137`。两个平台的安装、启动检查通过。已对下载的 Mac 应用与 DMG 验证 Developer ID、票据和 Gatekeeper；Windows 安装包的 Authenticode 状态为 NotSigned。下载的 CLI 包隔离安装后列出 40 项 MCP 操作。

12 个草稿附件逐一下载校验。公开后按相同附件 ID 回读大小和 SHA-256。生产更新提供器在公开前通过 4 个场景，公开后通过 8 个场景。已有桌面实例正在投屏 iPhone，本次保留其会话，候选版设备交互使用模拟设备验证。详细的构建、附件与验证边界见[本版证据](1.0.5-dev.4-evidence.json)。

| 安装包 | SHA-256 |
| --- | --- |
| Scrcpy-Plus-1.0.5-dev.4-win-x64.exe | `9b33d1442f67d9e6eb39864d8723692d9ff3a9a93b63c2b61e39dcdfa8bcb6e7` |
| Scrcpy-Plus-1.0.5-dev.4-mac-arm64.dmg | `6ec9645fa7c6b5c94470bcfd0bf4a9e8ed05cb5514152b66cbba53097e754fae` |

## v1.0.5-dev.3

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.3) · 历史发行

状态：**2026-11-18 18:14:43（UTC+8）公开为开发预发布。** Release ID `449800729`，稳定 Latest 保持 `v1.0.4`；本次发行保留了旧 tag 和附件。用户于 2026-11-18 授权发布下一开发版本，执行步骤见[发行计划](../superpowers/plans/2026-11-18-release-1.0.5-dev.3.md)。

准备 [PR #102](https://github.com/MonsterXia/scrcpy-plus/pull/102) 经独立审查和四项必需 CI 检查后正常合入。tag 与 [Release Build 44278457333](https://github.com/MonsterXia/scrcpy-plus/actions/runs/44278457333) 均固定源 `229c39bfa1b6bfd4a13d874823129875333265dc`；Windows x64 / Mac arm64 同源出包。冻结发布工具源 `36f7b2c11b2c8bcc0db4a5a72f47ab5af497e5c9` 单独保留在 operations 分支，不合入产品源码。

### 相对 dev.2 的变化

- macOS arm64 发行包自动完成 Developer ID 签名、app 与 DMG 公证、票据装订、Gatekeeper 和安装启动检查；装订后重新生成并校验更新 YAML/hash/blockmap。
- iPhone 设置支持应用内 Apple ID 登录、WDA 准备和续签；包含账号互斥、取消、资源预约、签名私钥保留和 WDA 编译缓存修复。
- 改善 iOS 重连、WDA 资源所有权与投屏加载状态；应用采用新的 Plus 自适应图标，统一公共弹窗和底部操作。
- 更新与反馈入口迁移到 `MonsterXia/scrcpy-plus`。本版支持 Windows x64 和 Mac Apple Silicon arm64，不提供 Intel Mac 安装包。

### 安装与边界

已有 Plus 用户手动安装本版，沿用原 Plus 配置；Harmony 与 Plus 的安装/配置身份不同，不自动迁移 Harmony 配置。更新器打开发行页供手动下载，不自动安装。开启 Beta Update 才发现开发预发布。

Windows 安装包仍未进行 Authenticode 签名。本版 Mac Developer ID 签名、公证、Gatekeeper 与安装启动检查均通过；独立下载后再次验证 app/DMG 签名及公证票据。独立 `scrcpy-plus-cli-1.0.5-dev.3.tgz` 包含 CLI/MCP 客户端，需要 Node >=22.12 及运行中的桌面应用。

iOS 功能仍为实验性：已有 macOS 登录、签名安装、启动、受控时钟触发真实续签及基础视频/输入证据，但最新 WDA 后台启动修复后的连续视频、干净主机/DDI、真实经过七天的续签、Windows 真机和长期连接矩阵未全部验收。不把构建与安装启动通过当作这些设备场景通过。详见[iOS 准备记录](../maintenance/ios-desktop-provisioning.md)及[独立审查](../maintenance/ios-provisioning-review-20261118.md)。

### 本版验证与证据

完整源 SHA、构建任务、ZIP 摘要、12 附件清单、公开前重下载与公开后固定附件 ID 回读、在线更新源结果见[发布证据](1.0.5-dev.3-evidence.json)。

- 准备：三处版本一致；21 项定向回归、lint/i18n、diff 检查通过；独立审查无阻断项。PR CI 的 test、lint、windows-package、macos-package-arm64 全绿。
- Release Build 的源码门禁、WDA、Windows 和 Mac 四任务全绿。两平台实际安装启动通过；Mac app 与 DMG 正式签名、公证和 Gatekeeper 通过。
- 两个 artifact ZIP 的 GitHub SHA-256 匹配，安全解压后核对本版版本、架构、源 SHA、文件摘要、YAML 大小/SHA-512 和最终 blockmap。Mac 下载后复制到临时目录验签验票据，未替换日常应用。
- 独立 CLI 包安装及 MCP stdio 检查通过，35 个工具协议、离线 CLI、服务不存在时的行为均符合预期；未连接真实设备。
- 12 个草稿附件全部重新下载，逐一核对大小、SHA-256 和资产 ID 后公开。公开后回读相同 ID/摘要、tag、Pre-release 及稳定 Latest；没有将公开后的元数据回读说成再次完整下载。
- 生产更新提供器的真实线上验证：公开前 4 场景，公开后 8 场景（Windows/macOS × Beta 开关 × dev.3/dev.2 当前版本参数）通过。dev.2 参数且开启 Beta 可发现 dev.3，dev.3 不提示自身更新，稳定源仍为 1.0.4。此为当前源码提供器测试，不是旧 dev.2 已安装二进制或 Electron UI 验收；旧版检查失败时直接访问发行页下载。

| 安装包 | SHA-256 |
| --- | --- |
| Windows x64 | `7eb54c56df6e9f47aef772a85e6dd2fe1ae77aea52663c87a16ca5c2637da710` |
| Mac arm64 | `ec7dd5cc7d47883ea5e3921a9170988786e4b9d93f40540d15ae884679bae8e5` |

本版签名/附件/线上更新源验收完成；较旧 macOS、iOS 真机连续视频、干净主机、实际七天续签与 Windows 真机矩阵仍按上文保留待办。发布记录归档 PR 的最终 CI/合入状态以对应 PR 为准。本轮没有替换本机日常安装或操作已连接设备。

## v1.0.5-dev.2

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.2) · 历史发行

状态：**2026-11-17 09:19:33（UTC+8）公开为开发预发布**，Release ID `447881258`。15 个附件逐一重新下载校验通过后公开，发布时稳定 Latest 保持 `v1.0.4`，旧版本和附件保留。本轮没有替换用户日常安装。[执行计划](../superpowers/plans/2026-11-16-release-1.0.5-dev.2.md)与[约束](../superpowers/specs/2026-11-16-release-1.0.5-dev.2.md)记录授权和范围。

### 来源与正常门禁

- 功能基线：[PR #90](https://github.com/MonsterXia/scrcpy-harmony/pull/90) 合入 `b3282465649a5c8ffb7fa8a07fc5f926582f7745`，包含 USB iPhone 概览、WDA/ReplayKit 及资源清理与监听安全修复。
- 发行准备：[PR #91](https://github.com/MonsterXia/scrcpy-harmony/pull/91)，最终源 `e26c06bf4846e91823ed76c788b71c7e10a4de0b`；[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43990840301) 全部成功，独立审查和 Sourcery 意见已解决，09:01:37 正常合入 `0aee49570f81c19ae5c2b075fed717c7dfd2f0ed`，没有绕过保护。
- tag 直接指向最终源 `e26c06b`，位于 master 历史中。[同源 Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43990873027) 三个原生平台实际安装/启动成功；后续证据提交不改变发行源码或附件。
- macOS arm64 的本次 Build 对固定 WDA 源及回环补丁执行未签名编译，结果 `TEST BUILD SUCCEEDED`，并验证独立 CLI/MCP 后生成通用 tgz。上游归档/补丁 SHA、构建和本地测试范围见[验证记录](1.0.5-dev.2-local-validation.json)。本机 Xcode 27.2 许可仍未接受，没有代用户修改许可状态。

本地应用测试 1157 pass / 2 skip、Licia 两模式各 606 pass / 4 pending、lint/i18n、完整 build、独立客户端 35 工具通过；真实 Electron 双语/双主题工作区和 iOS PNG/H.264 界面回归通过，但设备 IPC 为模拟。TypeScript 仍有 55 项既有诊断，输出与基线一致，不声称全仓类型检查通过。

### 变更与配置兼容

相对公开 Harmony dev.1，包含 PR #86–#90：多平台源码内置投屏、USB/会话恢复、设备工作区和即时中英文切换、共享自动化服务与独立 CLI/MCP、USB iPhone 概览，以及实验性 WDA 控制/ReplayKit。

Harmony 和 Plus 使用不同 appId、安装名和默认配置目录。保留原 Harmony 安装与配置，Plus 首次启动建立独立配置；不自动迁移或合并 Harmony 设置。已有 Plus 开发版继续使用 Plus 配置。更新器检查版本并打开对应发行页供手动安装，不自动安装。

### 发行工具与公开前验收

操作分支固定 `71ced32d07d19a621f5f99f57e2bc8639742fa56`，不合入产品。三轮独立审查及修复见[审查记录](1.0.5-dev.2-operations-review.md)。最终工具 19 项 Python、2 项 Node 检查通过；拒绝错源/错run、配置身份或附件摘要变化、缺项、ZIP 不安全路径、错误 YAML、Mac strict 签名失败、tag 漂移和已有附件覆盖。

[最终公开前验收 43993509192](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43993509192) 在 Windows x64、macOS arm64/x64 全部通过：每平台 9 次真实已安装应用启动、54 场景，共 **27 次启动、162 场景**。使用实际默认配置目录，无强制共享 profile：

- 源码构建的旧 Plus dev.1（`62a7e28727a8feb20848ba340af492516a444c5a`，[Build 43989343625](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43989343625)）→ dev.2 → 重启，保留语言、主题、Beta；安装前后 main/settings 文件字节一致。断连概览 fixture 先验证已持久化，再验证启动后清除不存在的设备选择、保留设置面板。这不是物理设备选择恢复的证明。
- 公开 Harmony 1.0.4 → Plus dev.2，以及公开 Harmony dev.1 → Plus dev.2，各自验证旧可执行文件和配置摘要保持、Plus 新配置独立、重启保留。源码构建的 Plus 对照包与公开 Harmony dev.1 明确区分。
- 每次启动实际运行稳定在线、离线失败、恢复，以及 Beta 在线、取消且无迟到窗口、恢复六场景。公开前稳定选 1.0.4、Beta 选 dev.1，dev.2 不降级；验证各架构元数据和手动下载页交接。arm64 另安装候选 CLI tgz，检查 CLI/MCP 版本、bin、完整 35 工具与许可证。

[发行任务 43994283423](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43994283423) 在一次性 hosted runner 下载最终 Build，校验 ZIP 摘要、版本、架构、来源、YAML URL/size/SHA512、签名报告与已验收安装包/CLI SHA256。固定 ID 草稿包含三安装包、三 blockmap、三 YAML、三平台报告、CLI tgz、SHA256SUMS 和 release-validation，共 **15 项**。所有上传附件按数字 ID 重新下载、逐项核验后才公开，并回读 tag/附件/Pre-release/Latest。见[产物清单](1.0.5-dev.2-artifacts.json)、[公开审计与全部附件摘要](1.0.5-dev.2-audit.json)。

### 公开后验收与运行记录

公开后运行 [43994813137](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43994813137) 三平台全部通过，同样 **27 次真实启动、162 场景**。本次直接重新下载公开 Release 安装包；稳定通道仍选 1.0.4、Beta 选 dev.2，dev.2 不更新自身或降级；配置保留、Harmony 共存、取消/失败恢复、架构与下载页交接均通过。公开 arm64 CLI/MCP 再安装验证通过。公开包的 SHA256 与发布前验收及审计一致，未替换任何已发布附件。逐场景结果见[公开前后验收](1.0.5-dev.2-update-acceptance.json)。

前序失败保持记录：

- [43991745629](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43991745629)：Windows 的 ZIP 反斜杠拒绝测试失败，已修复原始名称校验并增加跨平台回归；Intel Mac 54 场景通过。arm64 在旧 Plus 对照包首次在线更新得到 `error` 而非 `upToDate`，原报告未记录网络细节，根因不作推定。
- [43992620359](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/43992620359)：同一产品安装包三平台 162 场景全部通过。随后为 hosted 发布流程冻结新 operations SHA，重新执行最终 43993509192，全部通过。
- 本机下载构建附件缓慢且读取报告时有 TLS 超时；改用独立审查过的 hosted 执行，不放宽任何发布门禁。只读证据下载重试，不移动 tag、不覆盖附件。
- 较早候选 `a116aa0` 的 CI 43989496478 成功，但 Build 43989502610 已被最终源取代，不是本次上传来源。

### 签名与保留边界

实际报告：Windows `NotSigned`；双 Mac `Signature=adhoc`，details/strict 退出码均为 0，Gatekeeper 3、stapler 65，无 Developer ID/公证。没有改变系统安全策略。默认安装/启动成功不等同系统信任批准。

iPhone 概览已有[真机信息读取证据](../maintenance/ios-overview.md)。WDA PNG/点击/手势/文字及 ReplayKit 已完成代码、自动测试和本次补丁后的未签名编译；签名后的真机截图/点击/连续视频、物理旋转/拔插、多机/跨电脑、Windows 设备兼容及长期矩阵仍待验收。参见 [iOS USB 准备](../scrcpy-plus/ios-usb-wda.md)。Release 成功不自动关闭这些待办。本机日常应用替换属于另行明确的动作。

## v1.0.5-dev.1

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.1) · 历史发行

状态：**2026-11-03 20:05:46（UTC+8）公开为开发预发布，本机已替换并验证**。发布时稳定 Latest 保持 `v1.0.4`，dev.0 与旧版附件保留。[执行计划](../superpowers/plans/2026-11-03-release-1.0.5-dev.1.md)记录用户授权与各阶段状态。

### 来源与正常门禁

- 修复 [PR #83](https://github.com/MonsterXia/scrcpy-harmony/pull/83)：最终头 `a217ad4f902091eec00ea8cd33ce0cb738d18f98` 的[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41628713123)、Sourcery和独立复核通过，无未解决线程，正常合入 `be973db38ed1ec78ec6e664a8067c40dcf536663`。
- 发行准备 [PR #84](https://github.com/MonsterXia/scrcpy-harmony/pull/84)：最终头 `c4bf7cf697585184e5613eaf51c3288526d44f86` 的[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41630414498)与 Sourcery 通过；两份 README 的旧版证据链接意见已修复并解决，正常合入 `cd52be6d6505f7557db2503f4ee58162964634bb`。
- tag 与安装包源码固定为 PR84 最终头 `c4bf7cf`，位于 master 历史中。[同源三平台 Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41630447198)均完成真实安装启动；后续证据提交不改变安装包源码。

实际保护要求 test/lint/windows-package/macos-package-arm64/macos-package-x64、严格跟上 master、审查会话已解决，管理员同样受保护；required approval count为0。两次合入均使用 expected head SHA 的正常 API，没有绕过保护。较早候选 `d91443c` 的 CI41629805839 / Build41629807900 因文档修正而取消/废弃，不作为最终发行证据或上传来源。

### 修复与审查

修复商店未收录应用的空响应触发全局冷却，导致后续图标查询被抑制；支持 UITest 复合版本标记，按协议系列选择兼容代理，修复 Mate 80 初始化失败。独立复核发现异族活动 Unix daemon 会进入仅检查 TCP 的恢复路径；补充不可自动恢复的拒绝，有任何 UITest PID 且协议族不兼容时不终止进程、不上传或修改设备参数。

最终本地专项96/96、应用907/907、Licia两模式各606 passing / 4 pending、lint/i18n通过。早期安装补丁的实际图标/Mate 80出图证据分别见[图标记录](../maintenance/app-icon-missing.md)、[Mate 80记录](../maintenance/mate80-screencast-start.md)。并行工具保护通过真实驱动与模拟设备边界测试，不冒充外部工具真机并行验收。

### 发行和升级验证

一次性操作分支固定 `c5768f1d687fe5d29bdc3d67bc024bb680cdb6b0`，不合入产品。发行工具12项离线拒绝/恢复测试及[独立复核](1.0.5-dev.1-operations-review.md)通过；3份ZIP、YAML版本/文件名/size/SHA512、签名与来源检查通过。notes初次缺少完整源SHA，被静态审查发现并在执行前修正；操作分支曾误纳生成pyc，后续提交移除，最终树不含它。

[发布前验收41631209410](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41631209410)三个原生平台全部通过：各自执行1.0.4→dev.1和dev.0→dev.1，12次已安装应用启动、72场景。六次升级均保留播种的语言/主题/Beta=true，菜单与保存值一致；真实稳定通道选1.0.4、Beta选dev.0，覆盖网络失败/恢复及取消后无迟到窗口。隔离配置的这三项保留不等同全部设置迁移组合。

[草稿上传41631744645](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41631744645)成功；14项附件全部重新下载逐个校验后才公开，Release ID `432636418`。包含3安装包、3blockmap、3更新YAML、3平台报告、SHA256SUMS和release-validation；[产物来源](1.0.5-dev.1-artifacts.json)、[公开审计](1.0.5-dev.1-audit.json)。

公开后[41632891489](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41632891489)三个原生平台全部通过，重复两条升级路径、12次已安装应用启动、72场景；稳定选择1.0.4、Beta选择dev.1，dev.1不更新自身/不降级，正确架构元数据与下载页交接通过，六次升级的主题/语言/Beta均保留。公开前后各72场景，本轮未发生验收失败或重跑。[升级摘要](1.0.5-dev.1-update-acceptance.json)。

### 本机替换

从校验过的公开 arm64 DMG 替换 `/Applications/Scrcpy Harmony.app`。原安装为本地修复构建1.0.5-dev.0；正常原生菜单退出后完整备份旧.app与用户配置，93个常规文件逐一核对，app.asar/Info.plist备份一致。暂存包版本、arm64与deep/strict签名通过后替换，安装后再验签名。

实际关于窗口显示1.0.5-dev.1，5个既有设置均保持原值，Beta菜单仍开启。验证时用户当前连接设备已换为nova 15（PSN-AL00，OpenHarmony7.0.0.109/API26）；新包实际出图及关闭重开均通过。Mate 80证据仍属于此前本地补丁，不把nova 15结果写为最终包Mate 80重测。版本截图与[安装证据](1.0.5-dev.1-local-install.json)归档；原应用和配置备份保留本机ignored目录`release/1.0.5-dev.1-local-install/backup-before-install/`，手机画面、设备标识、原始配置不入库。

[已安装版本的历史截图](https://github.com/MonsterXia/scrcpy-plus/blob/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/releases/1.0.5-dev.1-local-about.png)

### 保留边界

Windows未签名；双Mac签名实际为adhoc，details/strict退出码0，Gatekeeper3/stapler65，无Developer ID/公证。本轮不改变系统安全策略。

完整本地离线图标、并行外部UITest工具真机、Windows/macOS x64真机、跨电脑/固件、触控/特定编码和长期运行矩阵未新增验收。此前固定1.0.1/1.0.2历史升级失败保持记录，不将其混同本次明确版本矩阵。发布不自动关闭这些待办。

### 变更日志补充

* 修复未收录应用的商店空响应触发全局冷却，导致后续应用图标缺失。完整本地离线图标仍待实现。
* 兼容 UITest 复合版本号，按协议系列选择配套代理，修复 Mate 80 投屏初始化失败。
* 发现不兼容协议的活动 UITest daemon 时保留其会话，不自动终止或替换，避免影响其他调试工具。

## v1.0.5-dev.0

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.0) · 历史发行

状态：**2026-11-03 18:34:24（UTC+8）公开为开发预发布**。用户于2026-11-03授权门禁通过后合入、发布为pre-release并替换本机安装。计划见[发布与安装计划](../superpowers/plans/2026-11-03-release-1.0.5-dev.0.md)。

### 来源与门禁

[PR #81](https://github.com/MonsterXia/scrcpy-harmony/pull/81)头提交 `2f5b84e56d1b0d2850e4004823187e044d3169ba` 已通过五项必需CI，无未解决审查线程或变更请求；实际保护规则要求严格跟上master、会话已解决、管理员也受保护，required approval count为0。通过正常merge API合入 `6026dfc0e7c66e0556f5be916778d9f76db9f388`，未绕过保护。

发行源码/tag固定为PR头提交2f5b84e，位于master历史中，与合入后生产源码一致。[五项CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41612972079)及同源[三平台Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41618002713)已通过。22次分阶段提交、独立整分支审查和三项P2修复复核的详情见[UI记录](../maintenance/v1.0.5-ui-completion.md)，应用886/886、本地lint/i18n与完整build通过。

### 更新范围

轻量桌面工作台覆盖八个设备页、应用级设置、三个独立工具窗口；应用详情抽屉、双语主题、键盘、虚拟列表和状态反馈统一。下拉箭头统一，预览原生标题栏随深色主题同步；补齐长名称确认框、部分元数据失败和探针兼容。投屏/升级界面设计及协议保留。

### 发布验证

- 三个平台均使用同一确定源码构建并实际安装启动，三份artifact ZIP及14项附件的本地来源/YAML/摘要检查通过；14项草稿附件逐个重新下载核验成功后公开，稳定Latest仍为v1.0.4，见[发布审计](1.0.5-dev.0-audit.json)。
- 发布工具基于已审查dev3工具，仅修改固定版本/稳定Latest约束；新身份测试先失败后通过，原有路径/摘要/签名/草稿恢复测试保留，12项通过。[独立发行操作审查](1.0.5-dev.0-operations-review.md)通过，无P1/P2；实际执行证据独立于审查。
- 固定1.0.1/1.0.2历史升级工作流失败仍保留。一次性操作分支另执行本轮1.0.4→dev0隔离安装/配置保留和实际更新窗口/网络验证，不改master历史验收目标或产品升级设计。
- 目标14附件：三安装包、三blockmap、三更新YAML、三平台验证报告、SHA256SUMS及release-validation。全部重新下载核验后公开。

### 安装与限制

开发预发布 `v1.0.5-dev.0`，稳定Latest保留 `v1.0.4`。需要开启Beta Update才会发现开发版；手动下载/安装和应用配置目录保持不变。

本机原应用实际为 `1.0.4-dev.2`；已从校验过的公开arm64包替换为 `1.0.5-dev.0`。替换前完整备份旧.app及配置，60份普通配置文件逐字节核对，app.asar和Info.plist与备份一致；新包deep/strict签名和arm64架构检查通过。本机dev.2→dev.0与托管环境1.0.4→dev.0路径分开记录。初次界面工具报告锁屏，重新连接后实际启动成功；关于窗口显示1.0.5-dev.0，深色原生标题栏、设置下拉箭头及设备概览读取正常。5个原有配置键均保持原值，Beta设置和菜单一致。见[本机安装证据](1.0.5-dev.0-local-install.json)和[版本截图](https://github.com/MonsterXia/scrcpy-plus/blob/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/releases/1.0.5-dev.0-local-about.png)。实际点击本机原生菜单检查更新，Beta开启时返回dev0已是最新版本，关闭结果窗口后回到设置页，见[更新检查截图](https://github.com/MonsterXia/scrcpy-plus/blob/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/releases/1.0.5-dev.0-local-update.png)。旧.app及完整配置备份保留在本机ignored发行目录，用户配置和设备标识不入库。

Windows未签名；Mac实际有效ad-hoc，无Developer ID或公证。实际签名报告已随附件记录，不改变系统安全策略。人工Windows/macOS x64视觉/DPI/IME、三平台真机写入/重连/长期运行及完整固件矩阵仍未验证。发布不等于这些后续项目完成。

[公开前升级预检](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41618959497)三个原生平台全部通过：各自安装1.0.4后在同一隔离profile覆盖dev0，共6次已安装应用启动、36场景；三次升级均保留播种的语言/主题及Beta=true并与菜单一致，覆盖网络失败/恢复和取消后无迟到窗口。它不是本机当前dev.2的验证，也不代表所有设置迁移组合。[摘要](1.0.5-dev.0-update-acceptance.json)。

[草稿上传](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41619296061)通过，Release ID432548731，14附件。双Mac实际Signature=adhoc，details/strict均0、Gatekeeper3、stapler65；WindowsNotSigned/nosigner。来源与字节清单见[产物记录](1.0.5-dev.0-artifacts.json)。

### 公开后在线复验

首轮[41620509822](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41620509822)Windows x64与macOS x64通过；macOS arm64在旧版1.0.4取消更新时等待窗口关闭30秒超时，发生于已显示Beta可更新到dev0之后，未进入该平台dev0安装阶段。原失败保留；同一操作提交9a85273和相同公开安装包的[重跑41621068593](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41621068593)已全部通过，未更改产品、预期断言或超时。首次超时未复现，具体原因未获证明，保留该次失败。

最终重跑三平台共6次已安装应用启动、36场景通过：稳定通道选择1.0.4，Beta选择dev0；dev0不更新自身、不降级，检查正确架构元数据与真实下载页交接；覆盖离线/恢复和取消后无迟到窗口。三次1.0.4→dev0均保留语言/主题及Beta=true，菜单与配置一致。发布前后各36场景摘要见[升级记录](1.0.5-dev.0-update-acceptance.json)。操作分支及其临时工作流不合入master；归档PR仅含文档、公开审计和无设备标识截图。

### 变更日志补充

* 主窗口采用轻量桌面工作台：分组导航、设备概览、应用详情抽屉和独立设置页。
* 统一截图、端口、遥控、进程、终端、日志、布局检查与网页调试的操作和状态反馈；改进键盘访问及异步会话清理。
* 布局检查支持紧凑属性抽屉；设置与 Beta 原生菜单双向同步。
* 关于、应用日志和 Electron 进程管理器统一局部视觉；应用/调试表格采用适配虚拟滚动的32/28px行高。
* 投屏与升级窗口保留现有设计。验证与剩余人工矩阵见[实施记录](../maintenance/v1.0.5-ui-completion.md)。

## v1.0.4-dev.3

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.3) · 历史发行

状态：**2026-10-30 13:24:32（UTC+8）发布**，Release ID `428678071`。本版为 Pre-release，当时稳定 Latest 为 v1.0.3，dev.0/dev.1/dev.2 及附件保留。

功能基线为 [PR #75](https://github.com/MonsterXia/scrcpy-harmony/pull/75) 合入后的 `0ff05a010ffba11749209e396c38c3677dba88a8`；[发布准备 PR #76](https://github.com/MonsterXia/scrcpy-harmony/pull/76) 已合入 `db02cb2e7336be13599e6ac82be58cf605cfaad7`。tag 与三平台构建源固定为 `7cd2f9528c481731a39b9a97f59fef07b2ee5771`，该提交位于 master 历史中。

### 本版修复

- 跨电脑无旧 journal 的投屏残留受限恢复，核验命令、已知库、进程身份和无活动连接；兼容 HarmonyOS socket 表头，设备端锁串行化恢复，已被另一恢复清理的候选不再阻断启动。
- 商店请求三秒截止并取消 HTTP/HTTPS CONNECT 底层连接；并发合并、串行查询、有限缓存和失败冷却避免逐包重复等待，失败返回本地应用字段，网络恢复后无需重启。
- macOS 无证书开发包显式重建 ad-hoc 签名；CI 和 Build 从 DMG 安装后执行 deep/strict 签名校验，失败阻止验收。仅无凭据的 PR Mac 打包步骤启用 `CSC_FOR_PULL_REQUEST`，显式 ad-hoc 模式禁用公证；配置 CSC_LINK 时保留原开发者签名路径。

### 审查与发布验证

- PR #75 远端指出并发恢复误报失败，修正设备锁和已移除分支后通过独立复审、129 项相关回归及[最终五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41005676278)。真实手机双 shell 互斥探针（含 here-doc）验证锁保持与退出释放；不冒充新一轮 H.264 矩阵，详见[合入复验](../maintenance/pr75-merge-review.json)。
- 发布准备独立审查修正 PR 环境跳过签名及 ad-hoc 误走公证两项问题。固定发行源的[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41006324383)全通过：应用 792/792、Licia 两模式各 606 passing / 4 pending、lint/i18n，以及三个平台打包安装启动。
- 同源 [Build 41006325645](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41006325645) 三平台最终均通过实际安装启动。Intel 首次因 DMG 卸载 `Resource busy` 未产生可用安装包，后续检查正确失败；保留成功平台，仅重跑相同源码的失败任务后通过，未放宽检查。
- 三个 artifact ZIP 摘要、安全路径及来源通过；安装包大小、SHA-512 与更新 YAML 一致。仅按 YAML 将安装包名的空格改为连字符，字节保持不变；blockmap 验证非空并受 ZIP/附件摘要覆盖，不声称解析内部结构。已知 builder 辅助 YAML 排除，范围及摘要列在 release-validation 附件。
- 发布工具 11 项离线测试和独立审查通过，包含两个 Mac 架构各两个签名失败负例。创建固定 tag/新草稿后，末次读取遇到 TLS 超时；保存的 Release ID 用于安全重试，未重复创建。历史大附件本地上传曾失败，本次经独立审查的[一次性上传任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/41007841112)重新下载同源 artifact、要求 14 项清单完全一致，再仅补齐固定草稿附件。上传分支提交 `96d59a5` 未合入 master，也不是发行构建源。
- 本地重新下载全部 14 个发布附件并核验字节摘要后才公开；公开后再次检查 tag 来源、全部附件大小/摘要、Pre-release 和 Latest。证据见[发布审计](1.0.4-dev.3-audit.json)。`downloadVerifiedAt` 表示公开前下载完成，`verifiedAt` 表示公开后独立回读完成。

### 签名与信任

| 平台 | 实际报告 |
| --- | --- |
| Windows x64 | Authenticode `NotSigned`，无发行者签名。 |
| macOS arm64 / x64 | `Signature=adhoc`，无 TeamIdentifier；签名详情和 deep/strict 校验均退出 0，Gatekeeper 退出 3，stapler 退出 65。 |

有效 ad-hoc 签名解决上版包的签名完整性问题，不等于 Developer ID、公证或系统分发信任；未改变全局安全策略。本轮未替换本机已安装应用。

### 公开后的在线更新检查

复用固定发行源的生产 ReleaseProvider、AppUpdater 和真实 HTTP executor，Windows x64、macOS arm64/x64 各检查稳定/Beta 两种设置，共六场景通过：稳定通道选择 1.0.3，Beta 选择 1.0.4-dev.3，三个 Beta YAML 摘要均与发布附件一致；dev.3 不更新自身或降级，dev.2 仅开启 Beta 时提示 dev.3。见[在线报告](1.0.4-dev.3-online-provider.json)。这是 Node 中生产更新逻辑的真实网络验证，不等同三个平台已安装 Electron 的 UI/IPC 更新验收。

### 验证边界与后续

此前 Mac 真机的无 journal 恢复、三轮 H.264、活跃流保护和商店受控断网/网络恢复证据见[独立审查](../maintenance/cross-host-store-review.md)。这些不冒充本版三个安装包的新真机矩阵；Windows 内网、两台物理电脑换线、其他固件和长期运行仍待验收。原生客户端不参与 advisory lock，最后连接检查与信号之间仍有短竞态；未知库或不可确认身份时不接管。离线真实图标和在线图片字节解码未验收。

开启设置中的 Beta Update 才会检查开发预发布；更新入口打开具体版本下载页，由用户安装。旧专项文档的“未发布”“待合入”保留其历史语境，当前交付状态以本记录为准。

### 变更日志补充

* 修复换电脑后无本机 journal 的空闲投屏残留恢复，串行化设备端回收，并兼容已被另一恢复清理的会话。
* 商店不可达时限制查询时间、取消底层连接并在冷却期返回本地应用信息；网络恢复后无需重启应用。
* macOS 无开发者证书的构建显式使用 ad-hoc 签名，安装验收要求完整签名校验通过；这不等同于 Developer ID 签名或公证。
* 继续保留跨固件、Windows 内网真机、两台物理电脑切换及离线真实图标的待验收边界。

## v1.0.4-dev.2

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.2) · 历史发行

状态：**2026-10-29 21:34:23（UTC+8）发布**。功能基线为 master `4f6e767`（PR #72 已合入），经[发布准备 PR #73](https://github.com/MonsterXia/scrcpy-harmony/pull/73) 合入 master `2e9d2d5`；tag/构建源固定为 `dc03b25363f2b6f42e2feeff873b661982679eab`。Release ID `427865203`。本版为 Pre-release，当时稳定 Latest 为 v1.0.3，dev.0/dev.1 及附件保留。

### 本版范围

- [PR #71](https://github.com/MonsterXia/scrcpy-harmony/pull/71)：HAP 拖入主/投屏窗口安装、覆盖安装成功反馈、跨窗口刷新、大写扩展名和打包探针修正；范围与真机证据见[安装审查](../maintenance/hap-install-review.md)。
- [PR #72](https://github.com/MonsterXia/scrcpy-harmony/pull/72)：桌面退出后 native 投屏会话归属记录和前台受限恢复；接受合法正/反向转发清单，隔离损坏记录，拒绝进程身份不确定的清理，并避免后台预热遮蔽旧记录。详见[投屏恢复记录](../maintenance/screencast-orphan-recovery.md)。
- 继续包含 dev.1 的 Beta Update、语言选择、键盘/粘贴、H.264 与 JPEG 回退；本轮没有新增手机到电脑剪贴板同步。

### 发布验证

- package.json 与锁文件两处版本统一为 `1.0.4-dev.2`，发布准备及一次性工具经独立复审。最终源 `dc03b253` 的[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40875222123)全部通过：test、lint、windows-package、macos-package-arm64、macos-package-x64。准备 PR #73 已合入，源提交位于 master 历史中。
- 同源[Build 40875259788](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40875259788)在 Windows x64、macOS arm64 和 macOS x64 全部打包、实际安装及启动通过；三份来源报告均与源 SHA、Build URL 和安装包 SHA-256 一致。
- 下载并核对三个 GitHub artifact ZIP SHA-256，拒绝不安全路径、符号链接及重复文件；核对三个安装包及 blockmap、更新 YAML 的版本、文件名、大小和 SHA-512。上传时仅按 YAML 文件名将 `Scrcpy Harmony` 改为 `Scrcpy-Harmony`，安装包字节不变。blockmap 验证为非空并受完整 ZIP/发布附件摘要覆盖，未单独解析其内部结构。
- 工作流的 `release/**/*.yml` 包含 electron-builder 辅助配置。首次准备因此安全中止，独立复审后仅允许已知完整相对路径的 `builder-debug.yml` 与 `app-update.yml`，不上传；三个平台共五个排除项的路径、大小及 SHA-256 保存在 `release-validation.json`。macOS arm64 artifact `12896814445` 首次下载遇到 `unexpected EOF`，未写入正式 ZIP 缓存；重试完整下载后 GitHub 摘要通过，未涉及公开附件覆盖。
- 本机安装包上传因 HTTP 408 中止后，改由一次性[上传任务 40880331639](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40880331639)传输原 Build `40875259788` 的相同 14 个附件；首轮严格校验发现此前列表查询漏掉的 `starter` 半成品 `688569795`，确认上传进程结束并核对固定草稿、名称、大小、创建时间和状态后，仅手动删除该未完成附件，再以未改动的脚本及摘要清单重跑 attempt 2 并成功补齐，未修改已完成附件或旧 Release。任务重新验证同源 artifact 与本地固定清单，不重新构建或公开发布；临时上传提交 `b3e7e9e` 未合入 master，发行构建源与 tag 仍为 `dc03b253`，最终在本机重新下载全部附件并验证后公开。
- 公开前回读一份 blockmap 时曾遇到 EOF，校验安全停止；增加仅下载操作的 1/2 秒退避、最多三次尝试后，重新校验完整 14 项，全部通过才公开。
- 创建与构建源相同的轻量 tag，按固定 Release ID 创建/读取草稿并上传 14 个附件；核对每项 GitHub digest 和大小后，全部重新下载并以 SHA-256 验证字节，再公开为 Pre-release。公开后复查 tag SHA、全部附件摘要及 Latest=v1.0.3；见[发布审计](1.0.4-dev.2-audit.json)。Release 附有 `SHA256SUMS.txt`、`release-validation.json` 及三平台 `verification-*` 报告。校验清单覆盖其余 13 个附件；验证报告列出 12 个原始附件，不自引用哈希。

发布审计中的 `downloadVerifiedAt` 记录公开前全部附件下载校验完成时间；`verifiedAt` 记录公开后重新读取并核对发布状态、tag、全部附件大小/摘要及稳定版 Latest 的完成时间。对应观测值保存在 `postPublicationVerification`，两次验证时间不混用。

### 签名与系统信任

| 平台 | 本版实际报告 |
| --- | --- |
| Windows x64 | Authenticode `NotSigned`，无签名者。 |
| macOS arm64 | `Signature=adhoc`、无 TeamIdentifier；严格 codesign 校验退出 1，Gatekeeper 退出 1，stapler 退出 65，无 stapled 公证票据。 |
| macOS x64 | 未签名；严格 codesign 校验退出 1，Gatekeeper 退出 3，stapler 验证未通过（退出 66）。 |

三平台安装启动通过不等于发行者签名、公证或系统信任校验通过。

### 公开后的在线更新检查

在 Node 中复用固定源 `dc03b253` 的生产 ReleaseProvider、AppUpdater 和真实 HTTP executor，以三平台参数分别检查 Beta 开关，共 6 个场景全部通过：稳定通道选择 `1.0.3`，Beta 选择 `1.0.4-dev.2`，三个 Beta YAML 摘要与发布附件一致；dev.2 不降级或更新自身，dev.1 仅开启 Beta 时发现 dev.2。本次匿名 REST 均返回 HTTP 403，生产 Provider 自动使用公共 Release 页面回退并成功读取 YAML，见[在线验证报告](1.0.4-dev.2-online-provider.json)。这是生产更新逻辑的真实网络验证，不代表三个平台已安装 Electron 的 UI/IPC 更新验收。

### 验证边界与下一步

功能基线已在 PR #72 通过 736 项应用测试、Licia 两模式各 606 passing / 4 pending、lint/构建、五项 CI 和独立复审。此前 macOS arm64 原设备的 HAP 双语矩阵、投屏连续重开和强制退出/恢复证据见上述专项；这些不是本版三个安装包的新真机验收。专项及 RUNBOOK 旧条目中的“未发布”“待合入”保留其当时语境，当前发布状态以本记录为准。

旧版没有归属记录、删除/切换 profile 或首次写入记录前崩溃时不能自动认领历史会话；数字 PID 的核验与 kill 之间仍存在现有 shell 接口无法消除的极短竞态。跨固件、长时间运行、物理拔插矩阵及 Windows/macOS x64 真机验收仍待补齐；本轮不扩大历史人工双语视觉或实际应用 UI 更新验收结论。

请下载对应安装包升级。设置中的 Beta Update 开启后才会检查开发预发布，更新功能打开具体版本下载页，由用户安装。macOS 13+；语言切换需重启。下一步继续上述真机、长期运行与跨平台验收。

### 变更日志补充

* 修复拖入主窗口/投屏窗口的 HAP 安装流程，支持大写扩展名，明确覆盖安装，并在完成后显示通知、刷新应用列表。
* 为桌面异常退出后遗留的投屏会话增加持久归属和受限回收，改善反复提示 Screen mirroring 无法启动的问题。
* 补齐合法反向转发兼容、损坏记录隔离、进程身份变化保护、后台预热和前台恢复衔接；未知归属不执行批量清理。
* 加强安装/投屏真实应用探针、跨进程回归及打包启动检查。旧版无记录残留、首次记录前崩溃和数字 PID 极短竞态仍有明确限制，详见发布记录。

## v1.0.4-dev.1

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.1) · 历史发行

状态：**2026-10-26 21:33（UTC+8）发布**。基于 master `fe1dfd9`，经 [PR #69](https://github.com/MonsterXia/scrcpy-harmony/pull/69) 合入发布准备；tag/构建源固定为 `1b8f4a98bbf1678f00643055c9ae0553dc482391`。本轮递增开发版本，保留 dev.0。发布时稳定 Latest 为 v1.0.3。

### 本版迭代

- [PR #65](https://github.com/MonsterXia/scrcpy-harmony/pull/65)：修复手动检查更新无反馈、Windows 菜单状态、结果被置顶投屏遮挡及下载页链接。
- [PR #66](https://github.com/MonsterXia/scrcpy-harmony/pull/66)：增加投屏控制超时后的受限恢复、连续失败上限及手动重试，保护 SDK 检查失败与其他控制客户端。
- [PR #67](https://github.com/MonsterXia/scrcpy-harmony/pull/67)：新增默认关闭的 Beta Update，开启后从正式与预发布版本中选择最高版本；即时更新窗口提供进度、取消和结果卡，跳转具体版本下载页。
- [PR #68](https://github.com/MonsterXia/scrcpy-harmony/pull/68)：补齐中英文翻译，提供系统/English/简体中文选择，重启后统一应用至菜单及窗口；开发流程加入词条完整性检查。

### 发布验证

- 干净 `npm ci`、lint/词条检查和完整本地 build 通过；Windows 本地应用回归 673 passing、1 项 POSIX shell 用例跳过、0 failed，Licia 生产/fallback 两模式各 606 passing / 4 pending。发布准备及一次性发布脚本均经独立只读复审。
- 同源[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40330048501)全部通过；[发行 Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40330050058)在 Windows x64 / macOS arm64 / macOS x64 实际打包、安装和启动通过。
- [发布任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40331527706)重新核对三个原始 artifact ZIP SHA-256、安装包及 YAML 版本/文件名/大小/SHA-512、报告源提交，再下载全部 14 个附件核对字节摘要后公开。见[发布审计](1.0.4-dev.1-audit.json)；Release 附有 SHA256SUMS.txt、release-validation.json 及三平台签名报告。本机另下载五个报告/清单文件复核。
- [首次任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40331040270)在上传后读取草稿时中止：GitHub 的 releases/tags 接口不返回草稿。确认原草稿 ID `424286821`、标签与全部附件后，改为按固定 ID 读取，保留原资产并重新完成下载校验；未覆盖 dev.0 或稳定版。一次性操作分支未合入 master。
- Windows 为 NotSigned；macOS ARM64 为 ad-hoc 签名但完整签名校验失败，Intel 未签名；两者 Gatekeeper 未通过，均无 stapled 公证票据。安装启动通过不等于系统信任通过。
- 发布后以本地 dist、隔离用户配置、真实 Electron 菜单/IPC 和在线元数据检查：Beta Update 关闭选中 1.0.3，开启选中 1.0.4-dev.1，当前 dev.1 两者均显示已是最新，不降级。见[脱敏结果](1.0.4-dev.1-online-update.json)。这不是三平台已安装包的完整更新矩阵；临时驱动首次因异步状态等待及关窗后的 IPC 拒绝处理不完整而中止，修正驱动后通过，未修改应用代码。

### 验收边界与下一步

本轮发布验证不替代真机测试。既有投屏恢复设备证据见[控制恢复记录](../maintenance/screencast-control-timeout.md)，语言与更新窗口的源码验收分别见[国际化记录](../maintenance/internationalization.md)和[Beta Update 记录](../maintenance/beta-update-ui.md)。跨固件、长期运行、物理断连矩阵及三平台人工双语视觉仍待验收；跨进程历史视频扩展残留的自动回收未实现。

从 dev.0 升级需下载本版安装包。安装本版后可在设置开启 Beta Update 检查后续预发布；更新功能打开下载页，由用户安装。语言切换需重启应用。macOS 最低版本为 13，签名、公证与 Gatekeeper 状态以本版实际报告为准。

### 变更日志补充

* 修复手动更新检查、Windows 菜单反馈与结果窗口可见性，下载链接指向具体版本。
* 增加 Beta Update 选项及即时、可取消的更新窗口；默认只检查正式版，开启后包含预发布版且不降级。
* 改善 USB 重连后投屏控制超时恢复，限制连续重试并提供手动重试入口。
* 补齐英文与简体中文，支持跟随系统或手动选择语言，重启后生效；加入国际化开发检查。

## v1.0.4-dev.0

[源码标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.0) · 历史发行

### 视频恢复覆盖（最后一次发布）

**2026-10-25 03:27（UTC+8）再次覆盖完成**，当时更新的安装包已包含 [PR #63](https://github.com/MonsterXia/scrcpy-harmony/pull/63)：JPEG 回退后检测到画面变化自动尝试一次 H.264，工具栏可手动“切换到视频”。尝试期间保留 JPEG 与输入，视频首帧真正解码绘制后才交接；失败保留 JPEG。

tag/构建源：`91dbb57839e4f400351817e30604179cff9bd213`。原 Release ID `422885887`、版本号和下载地址不变，仍为公开 Pre-release，Latest 保持 v1.0.3。**已下载此前安装包（含 02:52 启动修复包）的用户须再次下载并安装。**

- 同源[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40124913520)、[三平台 Build / 实际安装启动](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40124914239)全部通过。
- [覆盖任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40125319420)验证原 artifact、安装包/YAML/报告后上传，再下载全部 14 个附件核对 SHA-256；另在本地复核 14 个远端摘要及 5 个报告/清单文件。见[当前覆盖审计](1.0.4-dev.0-video-upgrade-audit.json)。
- 应用 595/595、Licia 两模式各 606 passing / 4 pending、lint 与构建通过。真机静止手动失败保持 JPEG、用户滑动后自动升档通过；受控 JPEG 起点及持续真实触摸下，自动/手动交接间隔 14/25 ms。非受控动作样本间隔 2952 ms，未宣称所有固件和场景都无卡顿。详见[实现与真机边界](../maintenance/screencast-video-upgrade.md)。
- 本次 Windows NotSigned；macOS ARM64 ad-hoc 但完整签名校验失败、Intel 未签名，均未通过 Gatekeeper 且无 stapled 公证票据。安装启动通过不等于系统信任通过。

下一步仍为跨固件、旋转、物理拔插和长期运行验收。以下记录保留此前两次发布历史。

### 首次同版本覆盖（02:52，历史）

2026-10-25 维护者明确要求覆盖本版本的原预览版及下载文件，不改为 dev.1。修复见 [PR #61](https://github.com/MonsterXia/scrcpy-harmony/pull/61)：静止时先显示实时 JPEG、H.264 首帧沉默不再反复试库，并补齐视频交接、解码恢复及清理。当前设备旧安装版首图 17.4 秒，修复版首次 4.9 秒、重开约 0.3 秒；详细边界见[真机记录](../maintenance/screencast-static-start.md)。

**2026-10-25 02:52（UTC+8）已覆盖原 Release 及全部 14 个附件**，原下载地址和 Release ID `422885887` 保持不变。tag 与构建源均为 `9b0da71bcbeefcfafac2f9cdd157c0d82bb7edbc`；仍为公开 Pre-release，Latest 保持 v1.0.3。**版本号相同，旧安装用户须重新下载安装**。

- [五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40121815862)与同源[三平台 Build、实际安装启动](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40121812642)全部通过。
- [覆盖及下载复核任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40122617460)通过：核对原始 artifact ZIP SHA-256、安装包及 YAML 的版本/文件名/大小/SHA-512、验证报告源提交；上传后重新下载全部 14 个附件，比对实际字节 SHA-256。摘要保存在[覆盖审计](1.0.4-dev.0-replacement-audit.json)，Release 同时提供 SHA256SUMS.txt 和 release-validation.json。
- 首次覆盖因草稿更新未显式保留 tag_name 导致临时标签关联变化、上传命令无法找到 Release 而中止。补齐每次更新的 tag_name、恢复关联后重试成功；最终现场复核公开状态、tag 提交、14 个资产摘要及 Latest。一次性上传工作流仅保留在操作分支，不合入 master。
- 本次签名检查：Windows NotSigned；macOS ARM64 为 ad-hoc 签名但完整签名校验失败，Intel 未签名；两者均未通过 Gatekeeper 且无 stapled 公证票据。三平台安装启动通过不代表系统信任通过。

覆盖前已保存原 Release 元数据与摘要，下方为原始发布历史。下一步继续跨固件、输入法和长期运行验收。

### 原始发布（覆盖前历史）

状态：**2026-10-25 01:49（UTC+8）已发布**为 GitHub **Pre-release**，不标记 Latest；现场确认 Latest 仍为 v1.0.3。版本元数据、实际 tag 和构建源一致：`0774a0b2d6402c447c362bd18f541e881472e16f`，通过 [PR #59](https://github.com/MonsterXia/scrcpy-harmony/pull/59) 合入。

### 本版内容

- 内置 hdckit、Licia、Luna 及共享源码，便于本仓维护；保留上游署名和许可。
- 原生 H.264 投屏、连接预热、流中断恢复、工具栏与画质/FPS 显示。
- 直接键盘/IME、文本选区、电脑到手机粘贴、手机内复制/剪切/粘贴及右键来源选择。

功能基线为已合入 PR #55、#56、#58 的 `cb288744d74d9038742f192b02bd082499ca22b8`；发布准备只追加说明，不修改应用代码。键盘功能已有全新上下文独立审查、578 项应用测试及 Windows 当前设备回归；安装包已通过本次同源 Build 验证，未复用先前构建的安装结论。

### 发行核验

运行手动 Build，固定同一源提交，在 Windows x64、macOS arm64/x64 打包、安装和启动后下载产物。核对三个 artifact 的来源、摘要及报告，逐项核对 YAML 版本、文件名、size 和 SHA-512，再以同源 tag 发布安装包、blockmap、元数据、验证报告与 SHA-256 清单。远端资产应与已验证字节一致；最终运行链接和校验结果保存在 Release 的发布说明与附件中。

macOS 最低要求为 13。签名、公证、Gatekeeper 结果以本次随包报告为准，安装启动成功不代表系统信任通过。手机到电脑复制需要设备接受的签名助手，当前未包含；实体手机直接复制与电脑重复复制相同文本无法自动辨识，可右键指定粘贴来源。人工中文候选窗、其他固件、多行长文本、物理拔插与长期运行仍需验收。

### 实际发布证据

- 源提交[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40117037070)全部通过；同源[发行 Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40117038066)三平台实际安装和启动成功。
- 本机大附件下载中断/无进展后，使用不合入 master 的一次性操作分支校验并上传同一批 artifact。首次检查因额外 builder-debug.yml、包内 app-update.yml 被计入更新元数据而中止，未上传附件；改为精确白名单并核对三平台覆盖后，[校验上传任务](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40117735439)通过。三个 artifact 摘要、YAML 版本/文件名/大小/SHA-512、报告来源均核验。
- 公开前核对全部 14 个远端附件的名称、大小、SHA-256，以及下载的元数据/报告；tag 实际解析到上述构建提交。附件包含三个安装包、blockmap、更新 YAML、三个验证报告、SHA256SUMS.txt 和 release-validation.json。
- Windows 为 NotSigned；macOS ARM64 为 ad-hoc 签名、Intel 未签名，均未通过 Gatekeeper、无 stapled 公证票据。未声称系统信任或本版应用内更新流程已验收。

下一步：保持 v1.0.3 稳定版，收集开发版上述设备与输入边界反馈，再评估稳定版发布。

### 变更日志补充

* 修复亮屏解锁但画面静止时，H.264 首帧沉默导致反复试库、长时间空白：先显示实时 JPEG，再交接到 H.264；补齐解码无输出回退及双通道清理。2026-10-25 按维护者要求以相同版本覆盖原预览附件，具体构建和完成状态见发布记录。
* 新增原生 H.264 投屏、连接预热和一次流中断恢复；当前设备原分辨率约 60 FPS，实际帧率依赖设备与画面。
* 投屏工具栏移至左上角，提供原画/流畅两档、实际格式与 FPS 显示、自动隐藏和全屏适配。
* 支持直接键盘/IME 输入、光标与选区操作、电脑文本粘贴、手机内 Ctrl/Cmd+C/X→Ctrl/Cmd+V；右键可明确选择电脑或手机粘贴来源，移除旧 T 输入弹窗。
* 修复输入排队与会话取消、触摸释放、剪贴板等待、右键焦点和原生编辑菜单边界；手机到电脑同步仍延期。
* 将锁定版本的 hdckit、Licia、16 个 Luna 包及共享 Electron/图标源码纳入本仓维护，统一编译本地 TS/样式，减少小众包及子模块下载需求。
* Licia 保留原始模块、内嵌依赖/类型定义、上游测试及生成规则参考；本地生成运行包，并验证生产与 fallback 两种 Node 实现。
* 按迁移后的目录更新中英文 README、构建与维护参考，新增[仓库结构指南](../repository-guide.md)，说明源码入口、生成产物和二次适配流程。
* 应用 author 发布元数据改为 MonsterXia；保留第三方作者与许可证，并将许可声明打入发行包。
* v1.0.3 保留为迁移前恢复版本，迁移验证进度见 [记录](../maintenance/dependency-sources.md)。
