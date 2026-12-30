# Scrcpy Plus

[![Version](https://img.shields.io/github/v/release/MonsterXia/scrcpy-plus?color=blue&label=version)](https://github.com/MonsterXia/scrcpy-plus/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)](https://github.com/MonsterXia/scrcpy-plus/releases)
[![Downloads](https://img.shields.io/github/downloads/MonsterXia/scrcpy-plus/total)](https://github.com/MonsterXia/scrcpy-plus/releases/latest)

[English](README.md) | **中文**

**[MIT](LICENSE)** 覆盖 Scrcpy Plus 源码和 [1.0.5 桌面正式版](docs/releases/1.0.5.md)中的自有部分。第三方材料和历史版本沿用各自条款。详见[授权范围与第三方声明](NOTICE.md)。

**[Scrcpy Plus 1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) 已成为最新稳定版。** [发行说明](docs/releases/1.0.5.md) · [SHA-256 校验清单](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/SHA256SUMS.txt)

| 下载 | 安装方式 |
| --- | --- |
| [Windows x64 · EXE](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-win-x64.exe) | 安装前请先退出旧版。安装器未签名。 |
| [macOS 13 及以上 · Apple Silicon DMG](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.dmg) | 将应用拖入「应用程序」目录。应用与 DMG 均已通过 Developer ID 签名和公证。ZIP 用于应用内更新。 |
| [独立 CLI/MCP · TGZ](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/scrcpy-plus-cli-1.0.5.tgz) | 需要 Node.js 22.12 或更高版本，以及同机运行的匹配桌面应用。 |

**[中文使用手册](docs/scrcpy-plus/user-guide.zh-CN.md)** 对应主干 `afed1f80`，适用于 Windows x64 和运行 macOS 13 及以上系统的 Apple 芯片 Mac。1.0.5 稳定版可通过 USB 投屏，Android 和鸿蒙需允许调试，iPhone 需信任电脑并运行已签名的 WebDriverAgent。首次引导、订单页演示、测试项目和 AI 助手请使用手册对应的源码构建。

使用 1.0.5-dev.7 时，可在应用菜单中选择「检查更新」升级。只需稳定版时，关闭「接收预发布更新」即可。使用 dev.6 或更早版本时，请手动安装 1.0.5。Intel Mac 安装包仅在[历史发行](https://github.com/MonsterXia/scrcpy-plus/releases)中保留。

Scrcpy Plus 作为本项目的正式延续，仓库已迁移至 `MonsterXia/scrcpy-plus`，检查更新与问题反馈使用新地址。已有 Harmony 用户请手动安装 Plus，不提供自动配置迁移；已有 Plus 的配置与应用标识保持不变。保留全部发行历史，下方继承的鸿蒙文档描述历史版本。详见[迁移记录](docs/maintenance/scrcpy-plus-rename.md)。

Scrcpy Plus 是基于 Scrcpy Harmony 改造的安卓、鸿蒙与 iOS 投屏工作台。1.0.5 支持 USB iPhone 投屏，无线 AirPlay 接收仍停用。见[集成说明](docs/scrcpy-plus/integration.md)与[迁移清单](docs/maintenance/mit-runbook.md)。

合并窗口保留每台设备的实时画面和操作。将一个或多个 APK 拖到安卓投屏画面（包括合并窗口中的安卓分栏），即可依次安装到对应设备。如果安装期间切换了安卓用户，应用会停止这一批安装并列出跳过的文件。在概览中选中安卓手机后，可管理应用、截图、使用终端和 Logcat、查看进程和布局，以及调试前台应用已开放的 WebView。鸿蒙和 USB iPhone 共用紧凑工具栏，iPhone 可从模式下拉框切换 ReplayKit 视频与 WDA 截图。见[投屏说明](docs/scrcpy-plus/integration.md)。

把图片或视频拖到安卓 USB 或鸿蒙投屏画面，包括合并窗口中的分栏。核对设备、文件夹和清单后再开始传输。已有同名文件会跳过。要安装 APK 或 HAP，请单独拖入安装包。见[投屏拖放图片和视频](docs/scrcpy-plus/integration.md#投屏拖放图片和视频)。

在**应用 → 应用链接**预览链接并确认打开一次，分别核对前台应用和页面文本。安卓限定当前用户和目标包，鸿蒙由系统选择处理应用，其他应用也可能收到链接。USB iPhone 需信任电脑、启用开发者服务并运行 Scrcpy Plus WDA Runner。[链接收藏](docs/scrcpy-plus/app-links.md)会移除查询参数和片段。

**设置 → [Android 通知](docs/scrcpy-plus/android-notifications.md)** 可查看一台可信 USB 手机上的指定应用新通知。需要单独安装伴侣应用并保持前台，每次在手机上确认。默认隐藏正文且静音，真机验证待完成。

Windows 和 macOS 通过 USB 投屏 iPhone 时，共用 Xcode 27.2 构建的 WDA Runner。安装新版 Runner 需要 **iOS 17.0 或更高版本**，通过 USB 自动启动需要 **iOS 17.4 或更高版本**。ReplayKit 视频、截图和控制都需要运行中的 WDA。USB 设备发现和概览读取不依赖 WDA。更新桌面端前请阅读[升级说明](docs/scrcpy-plus/ios-usb-wda.md#系统要求与升级)。

Scrcpy Plus 支持在应用内使用 Apple ID 签名安装 WDA，并在应用运行且手机连接时自动续签。此前已验证 iPhone 13 的视频、输入、重连和 [macOS 应用内准备与续签](docs/maintenance/ios-desktop-provisioning.md)。新版 Runner 已在开发构建中通过[真机转屏和重连测试](docs/maintenance/device-regression-2026-12-17.md#iphone-投屏专项)。macOS 正式版已通过 [Android、iPhone、鸿蒙三机 USB 回归](docs/maintenance/release-1.0.5.md#三机真机回归)，其中 iPhone 验证了 WDA 覆盖安装、转屏和文字输入。

**当前分支构建的桌面版支持 AI 操作手机。** 打开「设置 → AI 与自动化」，选择 Codex、Claude Code 或 Cursor，测试连接，复制 [MCP 配置](docs/scrcpy-plus/automation/mcp.md)并合并到客户端，重启客户端即可使用。桌面版已内置运行环境，无需另装 Node.js。先让助手调用 `phone_observe` 查看编号截图，再用 `phone_tap` 按编号点击。上方旧版下载不含此设置入口。

[限时探索](docs/scrcpy-plus/automation/exploration.md)支持离线示例和接入受限导航的 USB Android 测试应用。每次访问均由你确认。

**本分支支持多设备自动化。** 打开「多端投屏 → 自动化」，录制一台设备的操作，添加断言后可在多台设备上并行回放。在 MCP 设置中选择「多设备自动化」，即可让助手运行同一份脚本。安装版也内置了[命令行运行入口与使用说明](docs/scrcpy-plus/automation/workflows.md)。

可用[工作流起始链接](docs/scrcpy-plus/automation/workflows.md#用应用链接启动场景)为各平台选择目标应用和链接，运行时填写查询值，确认后分别核对派发回执和落地页。

自动化功能提供共享本地服务、独立 Node CLI 与 [MCP stdio](docs/scrcpy-plus/automation/mcp.md)，支持会话、截图、输入、投屏窗口布局、Android 与 Harmony 工作区工具，以及 USB iOS 概览。参见[使用指南](docs/scrcpy-plus/automation/README.md)与 [Agent skill](.agents/skills/scrcpy-plus-automation/SKILL.md)。Windows 安装和升级在托管运行器上验收，真机测试只在 macOS 上执行。

## 三端测试演示

同一条步道，为什么只有两台设备显示「已离线保存」？在合并投屏中，最右侧的 iOS 样机仍在等待网络。这个差异是示例特意设置的。

<a href="docs/scrcpy-plus/showcase/zh-mirrors.png"><img src="docs/scrcpy-plus/showcase/zh-mirrors.png" width="680" alt="Android、HarmonyOS 和 iOS 并排显示云杉湖步道。前两栏底部为绿色的“已离线保存”，第三栏为黄色的“等待网络”。"></a>

Windows x64 · 主干 [`afed1f80`](https://github.com/MonsterXia/scrcpy-plus/tree/afed1f803c13bd8040855e0abc93aa1d7f7ae067) · 版本号 1.0.5 · 模拟设备。画面展示开发中的功能，下载版能力见[正式版说明](docs/releases/1.0.5.md)。点击截图查看原图。

<details>
<summary>从三端运行到导出复现脚本，查看四张截图</summary>

**三台设备同时执行。** 先确认步道名称，等 2.5 秒并采集检查点，再检查离线状态。

<a href="docs/scrcpy-plus/showcase/zh-running.png"><img src="docs/scrcpy-plus/showcase/zh-running.png" width="810" alt="自动化测试选中三台样机，三条进度条都显示已完成第一步。"></a>

**找到失败的步骤。** 展开 iOS 结果，核对第 3 步期望的文字。

<a href="docs/scrcpy-plus/showcase/zh-failure.png"><img src="docs/scrcpy-plus/showcase/zh-failure.png" width="810" alt="测试结果中 Android 与 HarmonyOS 通过，iOS 的第 3 步没有找到“已离线保存”。"></a>

**对比同一步的画面。** 打开第 2 步的检查点，看三个按钮显示了什么。

<a href="docs/scrcpy-plus/showcase/zh-comparison.png"><img src="docs/scrcpy-plus/showcase/zh-comparison.png" width="810" alt="对比画面按平台展示第二步结束时的三张截图，iOS 按钮仍为黄色。"></a>

**生成复现脚本。** 从失败行进入「记录问题」，在导出预览中核对文字、勾选三步并导出 JSON。

<a href="docs/scrcpy-plus/showcase/zh-reproduction.png"><img src="docs/scrcpy-plus/showcase/zh-reproduction.png" width="810" alt="导出预览中勾选了三个步骤，JSON 预览下方显示脚本已导出。"></a>

</details>

[观看 58 秒演示](docs/scrcpy-plus/showcase/walkthrough.webm) · [离线播放器、字幕与章节](docs/scrcpy-plus/showcase/README.md#演示视频) · [重拍步骤与素材来源](docs/scrcpy-plus/showcase/README.md#重拍步骤)

## 开发预发布

Windows x64 和 Apple Silicon Mac 的预发布安装包可在 [GitHub Releases](https://github.com/MonsterXia/scrcpy-plus/releases) 下载。下表列出近期版本的主要变更。

| 版本 | 主要变化 |
| --- | --- |
| [v1.0.5-dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) | 新增 Android 和鸿蒙文件管理及应用内更新，改善鸿蒙投屏重连和 Android 日志显示。 [发行说明](docs/releases/prereleases.md#v105-dev7) |
| [v1.0.5-dev.6](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.6) | 改善 USB iPhone 输入与恢复，应用日志支持筛选和纯文本导出，暂时停用无线 AirPlay 接收。[发行说明](docs/releases/prereleases.md#v105-dev6) |
| [v1.0.5-dev.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.5) | 新增 USB iPhone 工作区和合并窗口整窗 PNG 截图。独立 CLI/MCP 支持 44 项操作，并随包提供 Agent 命令参考。[发行说明](docs/releases/prereleases.md#v105-dev5) |

开启「接收预发布更新（Beta Update）」后可检查开发版。较早版本的变更和验证记录见[预发布归档](docs/releases/prereleases.md)。

**从 Harmony 切换到 Plus 时**，Plus 使用独立配置目录（macOS 为 `~/Library/Application Support/Scrcpy Plus`，Windows 为 `%APPDATA%\Scrcpy Plus`），需重新配置。已有 Plus 安装继续使用原 Plus 配置。

[1.0.5 应用工作区历史截图（模拟数据）](https://github.com/MonsterXia/scrcpy-plus/blob/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/design/1.0.5-evidence/applications-en-dark-compact-final.jpg)

---

## Scrcpy Harmony 历史版本

Scrcpy Harmony 是面向鸿蒙设备的 HDC 图形化桌面工具，集成投屏控制、应用管理、日志查看和调试功能。

[下载 Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) · [更新日志](CHANGELOG.md) · [问题反馈](https://github.com/MonsterXia/scrcpy-plus/issues)

### 功能

| 功能 | 说明 |
| --- | --- |
| 投屏与控制 | 查看设备画面，使用鼠标点击、拖动，输入文本、操作系统按键 |
| 设备概览 | 查看设备型号、系统版本和屏幕信息 |
| 截屏 | 捕获、查看并保存设备截图 |
| 应用管理 | 安装、卸载应用，查看应用信息，清理缓存或数据 |
| 进程与日志 | 查看进程、浏览和筛选 HiLog 日志、导出日志文件 |
| 调试工具 | 交互终端、[布局查看与遮挡检查](docs/scrcpy-plus/integration.md#检查布局)、端口转发与 WebView 调试 |
| 可选[虚拟摄像头](docs/scrcpy-plus/virtual-camera.md) | Windows 11 x64 需另行部署组件，macOS 13 起需另行部署签名的相机扩展。每次单选一台投屏并同意共享，含裁剪隐藏的区域。系统授权与会议软件兼容性待验。 |

### 下载安装

前往 [Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4)，按电脑系统和处理器选择安装包：

| 平台 | 安装包后缀 | 安装方式 |
| --- | --- | --- |
| Windows x64 | `win-x64.exe` | 运行安装程序，按提示完成安装 |
| macOS Apple Silicon | `mac-arm64.dmg` | 打开镜像，将应用拖入“应用程序”目录 |
| macOS Intel | `mac-x64.dmg` | 打开镜像，将应用拖入“应用程序”目录 |

macOS 需要 **13 或更新版本**。当前未提供 Linux 安装包。

安装包已包含 HDC 和所需设备资源，日常使用无需安装 Node.js。详细安装与连接步骤见[用户指南](docs/user-guide.md)。

**Scrcpy Harmony 1.0.4 的 Windows 安装包未签名，macOS 使用 ad-hoc 签名，无 Developer ID 或公证。** 系统仍可能提示安装限制，请核对下载来源和校验值。详见 [1.0.4 发布记录](docs/releases/1.0.4.md)。

[Scrcpy Harmony 1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) 是上一个稳定版。三平台安装与直接升级检查通过，签名限制和未测范围见发布记录。

**1.0.3** 保留为依赖源码迁移前的恢复版本。从 ECHO 切换时需要重新配置设置，其独立配置目录不会自动迁移。设备兼容和待验收范围见发布记录；反馈问题时请附版本和提交号。

### 快速上手

1.0.4会向兼容手机自动部署内置原生采集库，使用 H.264 投屏，无需手机预装该库，也不需要 Java。设备不兼容时回退 JPEG。

1.0.4支持 JPEG 回退后，在画面再次变化时自动尝试一次恢复视频；也可在投屏工具栏点击“切换到视频”。尝试期间保持 JPEG，视频首帧真正显示后再交接，失败时继续使用 JPEG。

1. 在鸿蒙设备上开启开发者选项和 USB 调试，通过 USB 数据线连接电脑，并在设备端允许调试连接。具体设置入口以设备系统版本为准。
2. 启动 Scrcpy Harmony，在顶部设备列表中选择设备；未出现时点击旁边的“刷新”。
3. 点击“投屏”打开设备画面，使用鼠标点击、拖动；选中手机输入框后可直接通过键盘输入或粘贴。
4. 在主窗口切换“应用”“终端”“日志”等面板使用对应工具。在 HiLog 或 Logcat 日志面板的工具栏中选择“保存筛选结果”或“保存全部”。

应用默认使用内置 HDC。需要使用其他版本时，可在设置中的“HDC 位置”指定可执行文件路径。

1.0.4已补齐简体中文和英文界面。在“设置 → 语言”选择“系统设置”“English”或“简体中文”，再重启应用，将语言应用到所有窗口和菜单。中文和英文的系统地区变体分别使用简体中文和英文，其他系统语言默认使用英文。开发界面时请遵循[国际化流程](.agents/skills/scrcpy-plus-project/references/internationalization.md)，并运行 `npm run check:i18n`。

#### 常见问题

- **设备列表为空**：确认数据线支持数据传输、设备已允许调试连接，再刷新列表。使用自定义 HDC 时，检查“HDC 位置”是否有效。
- **能看到设备，但无法投屏或查看布局**：这些功能还依赖设备系统与 uitestkit 的兼容性。反馈时请附上设备型号、系统版本和具体错误信息。
- **如何升级到 Scrcpy Plus？** Scrcpy Harmony 用户请手动安装 Plus。使用 Scrcpy Plus 1.0.5-dev.7 或更高版本时，在应用菜单选择「检查更新」，发现新版本后点击「下载更新」，下载完成后点击「重启并安装」。Scrcpy Plus 1.0.5 的更新窗口会显示已下载大小、总大小和实时速度。服务器支持分段下载时，取消或中断后再次下载同一更新包会自动续传。也可以前往发布页手动安装。macOS 应用内安装需要包含更新 ZIP 的签名发行版。

更多问题可通过 [Issues](https://github.com/MonsterXia/scrcpy-plus/issues) 或应用菜单“帮助 → 报告问题”反馈。请提供应用版本、电脑系统、设备型号、HarmonyOS/HDC 版本、复现步骤及预期与实际结果；上传日志或截图前请移除设备标识和个人信息。

## 仓库结构

| 路径 | 维护内容 |
| --- | --- |
| `src/main/`、`src/preload/` | Electron 主进程、设备操作与 IPC 桥接 |
| `src/renderer/`、`src/common/` | React 窗口、应用类型、国际化和主题 |
| `src/share/`、`src/renderer/icon/` | 共享 Electron 代码与图标源，均为普通跟踪目录 |
| `vendor/packages/hdc-client/src/` | HDC 客户端 TypeScript，含 Scrcpy Plus 的设备发现实现 |
| `vendor/packages/utilities/src/`、`vendor/packages/utilities/test/` | 456 个 TypeScript 工具模块及其测试 |
| `vendor/packages/ui-*/src/` | UI 组件、React 包装、样式与共享代码 |
| `script/`、`test/`、`.github/workflows/` | 本地生成器、应用回归、构建与 CI |
| `build/`、`docs/` | 已跟踪的应用图标和项目文档 |

`dist/`、`release/`、`resources/` 及依赖编译产物由构建或下载生成。应修改原始源码，不要修改 `node_modules` 或生成文件。源码与产物对应关系、构建流程见[仓库结构指南](docs/repository-guide.md)。

## 本地开发

项目使用 Electron、React 和 TypeScript。从源码构建需要 Git，以及 **Node.js 22.22.2 或更新的 22.x**、24.15.0 或更新的 24.x，或 26 及以上版本。设备资源准备使用 `curl` 和 npm 安装的 ZIP 解包器。

```sh
git clone https://github.com/MonsterXia/scrcpy-plus.git
cd scrcpy-plus
npm ci
npm run init
```

`npm ci` 安装工具链并编译本地 HDC 客户端、工具库和 UI 组件。上述源码、共享 Electron 代码及图标源已纳入本仓库，当前源码无需初始化子模块。`npm run init` 优先复用 `resources/hdc` 或 `resources/hdc-cache` 中校验通过的文件。缺件时自动下载当前平台的 [OpenHarmony 官方 SDK Toolchains](vendor/harmony-host/sdk.json)，校验归档并提取预编译 HDC 和配套 USB 库。UITest 代理单独准备。源码修改与重编译见[本地依赖维护](vendor/README.md)。已发布的 v1.0.3 恢复 tag 保留旧依赖及子模块结构。

在第一个终端启动开发构建：

```sh
npm run dev
```

等待本地依赖、主进程和 preload 首次编译完成且 Vite 就绪后，在第二个终端启动应用：

```sh
npm start
```

应用功能依赖 Electron 主进程，Vite 页面不能独立作为浏览器版使用。依赖源码改动会自动编译；等待编译和 Vite 重启就绪后手动刷新 renderer（HMR 已关闭）。修改主进程、preload 或它们使用的依赖后需重启 Electron。

### 修改本地依赖

应用通过 `file:` 依赖从本仓源码导入 `@scrcpy-plus/hdc-client`、`@scrcpy-plus/utilities/trim`、`@scrcpy-plus/ui-setting` 等模块。HDC 客户端沿用部分上游命令，客户端入口、设备发现、主机通道、目标 shell、端口映射、原生文件及应用包命令、连续 HiLog 与 UITest 主机 RPC 已接入 [Scrcpy Plus 实现](docs/maintenance/hdckit-migration.md)。

```sh
npm run build:vendor
npm run test:utilities -- cloneDeep
npm run test:utilities -- --fallback cloneDeep
```

第一条命令重建全部 18 个本地包，不下载它们的源码；后两条分别测试单个工具模块的生产实现和兼容分支。源码归属、生成文件与上游更新规则见[本地依赖维护](vendor/README.md)和[工具库工作流](vendor/packages/utilities/MAINTENANCE.md)。

常用验证与打包命令：

```sh
npm test
npm run lint
npm run build
npm run pack -- --no-publish
```

`npm test` 执行应用回归和工具库的两种 Node 测试模式；每种模式明确跳过 4 项依赖外部夹具的用例。上游浏览器/manual 测试、完整类型检查和真机验收分别处理。安装包输出到 `release/<version>/`，包含许可证声明；通用工具链和设备/打包原生资源仍需安装或下载。

构建后运行 `npm run verify:desktop`，用模拟设备验证 Electron 界面。按[三端测试指南](test/device-regression/README.md)运行 `npm run build:test-apps` 并配置本机签名。用 `npm run verify:devices -- --plan` 离线查看流程，`npm run verify:devices` 预检指定测试机，显式追加 `-- --run` 才会安装、交互和清理。

发行安装包使用 `master` 上独立的手动 **Release Build** 工作流。Mac arm64 任务强制完成应用和 DMG 的 Developer ID 签名、Apple 公证，再校验 Gatekeeper 和最终更新元数据后上传产物。普通 PR CI 保留 ad-hoc 打包，不执行公证。操作见 [CI 分发签名说明](docs/maintenance/macos-release-ci.md)。

干净检出准备、Windows Shell 配置和排错见[构建指南](docs/build-guide.md)，验证脚本和 CI 细节见[维护者参考](.agents/skills/scrcpy-plus-project/references/development.md)。

## 参与社区

[贡献指南](CONTRIBUTING.md) · [社区行为准则](CODE_OF_CONDUCT.md) · [报告安全问题](SECURITY.md) · [无障碍说明](ACCESSIBILITY.md)

## 项目来源与维护

本项目起源于 surunzi 的 [liriliri/echo](https://github.com/liriliri/echo)，上游采用 [AGPL-3.0](LICENSES/AGPL-3.0.txt)。MonsterXia 独立维护 Scrcpy Plus，保留原作者署名与上游提交历史。

[MIT 许可](LICENSE)覆盖本项目有权授权的代码、测试、构建脚本和文档，包括独立 CLI/MCP 实现、iOS 签名器主包及 [Zzzzzzzjk 在 #87 和 #109 中的原创贡献](docs/maintenance/external-contributions.md)。[图标母版、正式图标、预览和截图](docs/maintenance/image-provenance.md)中的自有部分也适用 MIT。该许可不授予商标权。

Echo 和其他第三方材料保留各自条款。[桌面包元数据](package.json)描述的是组合应用。再分发时请核对[组件索引](NOTICE.md)和相应版本的随包声明。

本地包保留以下上游项目的来源和署名信息，包括 [hdckit](https://github.com/liriliri/hdckit)（HDC 客户端）、[Luna](https://github.com/liriliri/luna)（UI 组件）和 [Licia](https://github.com/liriliri/licia)（工具库）。

- [Scrcpy Plus 中文使用手册](docs/scrcpy-plus/user-guide.zh-CN.md) · [1.0.5 安装与升级](docs/releases/1.0.5.md)
- 历史指南涵盖[早期 1.0.5 工作台](docs/user-guide-1.0.5.md)和 [Scrcpy Harmony 1.0.4](docs/user-guide.md)
- [构建指南](docs/build-guide.md)：从干净检出准备依赖，在 Windows/macOS 构建与启动 Electron。
- [仓库结构指南](docs/repository-guide.md)：源码布局、生成产物与本地构建流程。
- [本地依赖维护](vendor/README.md)：修改本地包、保留来源与更新上游快照。
- [维护计划](RUNBOOK.md)：当前进度、验收条件和后续工作。
- [维护来源记录](docs/maintenance/SOURCES.md)：上游 Issue、PR 与归档索引。
- [更新日志](CHANGELOG.md)：发行改动与历史版本。
