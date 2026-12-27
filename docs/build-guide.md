# Scrcpy Plus 构建指南

[返回中文 README](../README_ZH.md) · [仓库结构](repository-guide.md) · [用户指南](user-guide.md) · [维护者开发与验证参考](../.agents/skills/scrcpy-plus-project/references/development.md)

## 范围与准备

当前工作源码为 Scrcpy Plus，版本见 [package.json](../package.json)，基于 Scrcpy Harmony 改造；新增源码后端依赖及验证边界见[集成说明](scrcpy-plus/integration.md)。下列 Scrcpy Harmony 1.0.4 及迁移验收均为历史证据，公开状态见[发行记录](releases/1.0.4.md)。迁移前恢复版为 [v1.0.3](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.3)，其构建提交为 `417e78ff9a4f99bc0d3a68080b9ceb11810d1d09`。当前源码与迁移前恢复版的依赖布局不同，构建时应记录提交号。

Windows 打包还需 Python 3.11+、Git、Visual Studio 的 MSVC x86/x64 C++ 工具、Windows SDK 和 PATH 中的 7z 或 7zz。打包流程从仓内源码编译 x86 Unicode 解压插件，在安装包旁生成 `.nsis7z.sha256` 回执，安装验收会读取该文件。[插件重建说明](../vendor/nsis/README.md)

Windows x64 新包使用系统提供的 `d3dcompiler_47.dll`。构建只移除 Electron 私有解包目录中摘要已知的副本。安装器与卸载器通过项目脚本处理参数、路径和启动，均不包含 StdUtils。成品检查会核对两层插件和内嵌应用包。复验方法见 [NSIS 无安装探针](maintenance/nsis-distribution.md#windows-候选包移除-stdutils)和 [Electron 图形探针](maintenance/electron-runtime.md#windows-候选包使用系统-d3dcompiler)。

当前布局的干净检出、完整测试、本地 Windows 打包启动和三平台 CI 证据见[依赖源码迁移记录](maintenance/dependency-sources.md)。当前 Plus 仅由原生 arm64 runner 验证 macOS 构建、DMG 安装与启动，Intel Mac 不再支持；没有新增 macOS 本机人工走读或真机验收。迁移前的 [M3-3](maintenance/M3-3.md)及[复核记录](maintenance/M3-3-release-guide.md)保留为历史记录，不作为当前目录和命令的操作入口。

准备 Git、npm，以及 Node.js **22.22.2 或更新的 22.x**、24.15.0 或更新的 24.x，或 26 及以上版本。CI 使用 Node 22。鸿蒙设备资源准备使用 PATH 中的 curl 和[仓内 ZIP 成员提取器](../script/lib/pinned-zip.mjs)。构建需要联网获取通用 npm 工具链、HDC/uitestkit 和打包所需 Electron 资源。资源脚本提供 Windows 和 macOS 两条流程。Linux CI 运行测试和 lint。

在独立目录执行以下操作，保留本仓库锁文件及 vendor 源码。不要共用其他任务的可写 `node_modules`、`dist` 或 `release`。

## 获取源码与锁定依赖

以下命令适用于 PowerShell 或 macOS 终端，每条成功后再继续：

```text
git clone https://github.com/MonsterXia/scrcpy-plus.git
cd scrcpy-plus
git rev-parse HEAD
node --version
npm --version
npm ci --no-audit --no-fund
```

`src/share` 和 `src/renderer/icon` 现在都是本仓普通目录，源码 ZIP 也包含它们。HDC、Licia 和 Luna 源码位于 `vendor/packages`，不再从 npm 下载这些包；`npm ci` 的 postinstall 会编译本地依赖。如果使用了 `--ignore-scripts`，先执行 `npm run build:vendor`。修改源码后可重新执行此命令，`npm run build`、`npm test` 和 `npm run dev` 也会准备本地编译产物，详见[本地依赖维护](../vendor/README.md)。

恢复公开 v1.0.3 时请在独立目录检出 `v1.0.3`，然后执行 `git submodule update --init --recursive` 与该 tag 的构建流程；该版本仍需要外部依赖。不要在有未保存修改的迁移目录直接切回旧 tag。

使用 `npm ci` 按 `package-lock.json` 安装；不要为了绕过安装错误删除锁文件或运行依赖升级命令。

## 准备设备资源

HOScrcpy 视频库默认取自华为云 xdevice-devicetest 26.0.0.500 wheel。只准备这组资源可运行 `node script/native-video-resources.mjs`。离线时追加 `--archive <路径>`，接受[清单](../vendor/native-video/manifest.json)固定的 wheel 或 HOScrcpy 1.0.18-beta SDK JAR。Node 校验归档及成员的长度和 SHA-256，仅提取六个设备库到 `resources/native-video/`，同时放入清单、说明和两份许可文本。不会执行或打包 Python、Java 或其他归档成员。旧缓存请重跑 `npm run init`。详见[来源和适用范围](maintenance/hoscrcpy-provenance.md)。

在 Windows PowerShell 或 macOS 终端执行：

```text
npm run init
```

`init` 先按 SHA-256 核对 `resources/hdc`。现有文件有效时直接复用，缺件时从 `resources/hdc-cache/<目标>` 读取官方原件。目标为 `win-x64`、`mac-arm64` 或 `mac-x64`。只有两处都不能满足清单时，脚本才通过 curl 自动获取[固定版本的 OpenHarmony 官方 SDK Toolchains](../vendor/harmony-host/sdk.json)（每个平台约 75–78 MB），校验 ZIP 及成员的大小和 SHA-256，只缓存预编译 HDC 和配套 libusb。缓存独立于 `node_modules` 和 `dist`，不会进入安装包。

Windows x64 的 `resources/hdc` 使用官方 `hdc.exe` 加项目重建的 DLL 及三份重建材料。macOS 初始化保留官方 `hdc` 和原配 dylib，在显式签名封装时换入重建库。见[主机来源与版本复验](maintenance/hdc-distribution-provenance.md#官方预编译-hdc)。

GitHub Actions 的[跨作业缓存](../.github/actions/hdc-cache/action.yml)默认关闭。[GitHub 缓存访问规则](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)允许来自 fork 的 PR 读取基分支缓存。确认共享范围后，维护者可设置仓库变量 `CACHE_OPENHARMONY_HDC=true`。缓存按系统、架构和锁定清单区分，恢复后仍逐文件校验。

`npm run init` 从[华为云 xdevice-devicetest 26.0.0.500 wheel](../vendor/native-video/manifest.json)准备 ARM64 代理 `uitest_agent_v1.1.3.so` 和 `xdevice-devicetest-LICENSE`，写入 `resources/uitestkit_sdk`。先核对归档长度和 SHA-256，再逐项核对路径、长度和摘要。首次初始化将同一份下载交给视频准备器独立核验。HOScrcpy SDK 中同版本号的另一份代理不会被采用。

已有完整 wheel 时，运行 `node script/verify-hypium-wheel.mjs <wheel> [resources]` 离线核验七个 ELF、元数据、许可和交付目录，默认检查仓库的 `resources`。视频说明等材料更新后重跑 `npm run init`，也可用 `node script/native-video-resources.mjs --archive <wheel>` 刷新视频目录。设备代理必须来自固定 wheel。更新 SDK 或设备归档时，按[项目方确认范围](maintenance/harmony-native-audit.md#项目方确认)重新核对分发依据。

旧检出更新后请重跑 `npm run init`，单独使用投屏探针前还需 `npm run build:vendor`。下载或核验失败会保留原缓存，构建拒绝缺失或过期的资源。升级时只清理与旧 ZIP 原件相符的三项遗留文件。其他本地文件不进入随包目录。代理及视频库的来源、声明和离线回放见[设备组件复验](maintenance/harmony-native-audit.md#任务-d-设备组件复验)。

## 编译、检查与打包

`npm run build:main` 和 `npm run dev` 的预处理会生成 `dist/cli/`。改动 `src/mcp/`、`src/cli/` 或共用的 `src/automation/` 模块后运行 `npm run build:cli` 刷新开发目录，重新连接 MCP。安装包将 `cli/index.cjs`、`cli/mcp.cjs` 和 `cli/THIRD_PARTY_LICENSES.txt` 纳入 ASAR，利用 Electron 内置运行环境。打包前在临时目录独立重建并逐字节比对这三个文件。内置命令行调用见[多设备测试与回放](scrcpy-plus/automation/workflows.md)。独立 CLI 的 npm 包仍需 Node.js。开发与打包检查见 [MCP 接入](scrcpy-plus/automation/mcp.md)。

独立 CLI/MCP 的验收先执行 `npm run build:cli`，再执行 `npm run check:automation-package`。后者打包一次，在干净目录重建两个入口，对照归档内的文件、许可和技能文档，然后用空缓存离线安装并测试 CLI 和 MCP。默认清理临时包。要保留交付文件，第二条命令使用 `npm run check:automation-package -- --keep-archive`，输出 `release/<版本>/scrcpy-plus-cli-<版本>.tgz` 及其 SHA-256。macOS 的 PR 打包检查不上传该文件。正式发行会在上传前复核文件摘要。

CI 和 Release Build 通过[共享作业](../.github/workflows/ios-wda-artifact.yml)用 Xcode 27.2 构建一次未签名的 `WDA.ipa`，供 Windows 和 macOS 打包使用。该版本的 Xcode 仅用于构建 WDA。新版 Runner 的[最低安装要求为 iOS 17.0](scrcpy-plus/ios-usb-wda.md#系统要求与升级)。

自行编译或通过 `IOS_WDA_IPA` 提供制品时，检查实际 IPA 中 `Payload/WebDriverAgentRunner-Runner.app/Info.plist` 的 `MinimumOSVersion`。本次构建的 WDA 插件和广播扩展仍标记为 15.0，但外层应用要求 17.0，因此整包无法安装在 iOS 15 或 16 上。静态检查命令和新旧制品对照见[构建复验](maintenance/wda-apple-materials.md#xcode-272-构建复验)。

`npm run build:ios` 对本地编译、`IOS_WDA_APP` 和 `IOS_WDA_IPA` 三种来源都检查应用、插件和广播扩展的显示名、主图标和构建号。三份 `CFBundleVersion` 均须符合[打包脚本](../native/ios-device/package_wda.py)指定的版本。要单独核对未签名 IPA，可运行 `python3 native/ios-device/validate_ipa.py build/ios-wda/WDA.ipa --require-branding`。请从当前源码重建或使用同一提交的 `unsigned-wda` 制品。更换 Xcode 或更新图标时，按 [WDA 构建说明](../vendor/ios-wda/README.md)复核编译后的资源。

在仓库根目录依次执行（Windows PowerShell、macOS 终端相同）：

```text
npm test
npm run lint
npm run build
npm run pack -- --no-publish
```

`npm test` 先编译本地依赖，再执行应用回归及 Licia 生产/fallback 两种 Node 测试模式。每种 Licia 模式有同样 4 项外部夹具用例明确 pending；上游浏览器/manual 测试不在此流程中。单模块可运行 `npm run test:licia -- cloneDeep`，或追加 `--fallback cloneDeep` 检查兼容实现；详见 [Licia 维护说明](../vendor/packages/licia/MAINTENANCE.md)。

[1.0.5](releases/1.0.5.md) 的 Windows 发行前预检运行 `npm run pack:mit -- --no-publish`，macOS arm64 追加 `--adhoc-sign`。普通打包也检查已知的许可阻断项。`pack:mit` 还会拒绝 `--publish`。两条构建路径共用[暂存步骤](../script/lib/desktop-distribution.mjs)，将 `LICENSES/MIT.txt` 复制到 `dist/LICENSE`，在 `THIRD_PARTY_NOTICES.txt` 保留 Echo 的 AGPL 正文和第三方声明。预检通过后仍需[正式成品验收](maintenance/mit-runbook.md#mit-发行收口)。

`build` 顺序执行 main、preload、renderer 构建；每个入口通过 prebuild 先生成本地依赖。随后复制设备资源、图标及许可证到 `dist`，写入发行包元数据，再在 `dist` 中执行 npm 安装；它不是纯离线编译。不要单独运行 `node script/build.mjs`，脚本需要 `npm run build` 提供的 npm 入口。三个 `build:*` 命令不完成资源复制和发行目录准备。依赖源码与生成目录的对应关系见[仓库结构指南](repository-guide.md)。

预期输出：

| 路径 | 用途 |
| --- | --- |
| `dist/main/index.js` | Electron 主进程 |
| `dist/preload/index.js`、`dist/renderer/index.html` | 桥接与 UI |
| `dist/resources/hdc/`、`dist/resources/uitestkit_sdk/` | 本机设备资源 |
| `dist/LICENSE`、`dist/THIRD_PARTY_NOTICES.txt` | 应用许可证与本地依赖来源/授权声明，随安装包分发 |
| `release/<版本>/Scrcpy Plus-<版本>-win-x64.exe` | Windows NSIS 安装包 |
| `release/<版本>/Scrcpy Plus-<版本>-mac-<架构>.dmg` | macOS 原生架构安装包 |
| `release/<版本>/Scrcpy Plus-<版本>-mac-<架构>.zip` | 签名 macOS 应用内更新包，由 `--release` 生成，`--adhoc-sign` 也可用于本地验证制品 |

发布 macOS 版本时同时上传 DMG、ZIP、两者的 `.blockmap` 及 `latest-mac.yml`。元数据记录两种制品的尺寸和 SHA-512，`path` 指向更新 ZIP。ZIP 中的应用与 DMG 中的应用使用相同签名。旧版仅含 DMG 的发布仍可通过发布页手动升级。

本地文件名含空格，公开 v1.0.3 的安装包名使用连字符；不要据此误判缺包。该 Release 的 `latest.yml`、`latest-mac.yml`、`latest-x64-mac.yml` 分别对应 Windows x64、macOS arm64、macOS x64；`release-validation.json` 与 `SHA256SUMS.txt` 记录已发布文件的名称、大小或校验值，不应拿它们校验不同提交生成的本地包。打包按当前系统/Node 架构生成，请在目标平台的原生架构环境执行。`--no-publish` 禁止发布，打包完成不等于已经签名、公证或通过真机验收。

未配置签名凭据的本地验证可先设置 `CSC_IDENTITY_AUTO_DISCOVERY=false`（PowerShell：`$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'`；macOS：`export CSC_IDENTITY_AUTO_DISCOVERY=false`）。不要把空字符串设为 `CSC_LINK`：它可能被解释为证书路径。正式签名、公证与发布步骤见 [1.0.5 验收记录](maintenance/release-1.0.5.md)。

## 开发启动

先完成本地依赖编译、共享源码和设备资源准备。**先正常退出已安装的 Scrcpy Plus 和其他使用同一配置的开发实例**，再在仓库根目录打开两个终端，避免同时写入相同配置文件；不需要为此终止共享 HDC 服务。

```text
# 终端 1：编译并监听本地依赖、main/preload，启动 renderer 服务
npm run dev
```

```text
# 终端 2：等 main/preload 首次编译完成、Vite 服务就绪后启动桌面程序
npm start
```

`dev` 不会启动 Electron。Vite 端口配置为 **8080**，主进程开发加载地址也固定使用 8080；若 Vite 因占用转到 8081，请先解决端口冲突，不能直接继续。`start` 加载 `dist/main/index.js` 并打开 9229 inspector。HMR 已关闭，renderer 改动后需重新加载页面；main/preload 改动后退出并重启 Electron。

Electron 45 的运行时按需下载；如提示缺少 Electron 二进制，可先执行 `node node_modules/electron/install.js`，完成后再启动。主进程诊断保留终端 2 的相关输出，页面错误可在“帮助 → 切换开发人员工具”的 Console 查看；分享前脱敏。开发构建仍可能使用与已安装 Scrcpy Plus 相同的配置目录，即使错开运行也可能改变该配置；启动会初始化真实 HDC。若当前禁止设备访问，不要运行 `npm start` 或设备验收脚本。

### 为什么不能直接在浏览器运行

React 页面使用 preload 注入的全局 `main`，经 Electron IPC 调用主进程，由主进程访问 HDC、文件系统和原生窗口。普通浏览器打开 `http://localhost:8080` 或 `dist/renderer/index.html` 没有这个桥接，不能单独作为 Web 版运行。`npm run dev:renderer` 也只启动 UI 开发服务。要支持真正浏览器客户端需要另行设计后端/通信与权限边界，当前仓库没有这一部署方式。

## 常见构建问题与验证边界

| 失败 | 检查方式 |
| --- | --- |
| Node engine 不符合要求 | 检查实际 `node --version` 与 npm 所在终端的 PATH，使用满足要求的 Node 22 环境 |
| 找不到 `share/*` | 检查当前源码是否完整，恢复 `src/share` 跟踪文件；只有 v1.0.3 及更早 tag 使用子模块初始化 |
| 找不到 hdckit/Luna/Licia 生成文件 | 确认 `vendor/packages` 原始文件完整，运行 `npm run build:vendor`；使用 `npm ci --ignore-scripts` 后尤其需要手动生成 |
| 本地依赖修改未生效 | 修改原始 `src`，不要修改生成文件；等 `build:vendor` 完成与 Vite 重启就绪，刷新 renderer 或重启 Electron，不要并行运行 build/test/dev |
| Windows 找不到 curl | 用 `Get-Command curl.exe` 检查 PATH，然后重试 `npm run init` |
| 资源复制失败或 EPERM | 停止重建，退出本检出启动的应用并确认资源是否被占用；共享 HDC 服务可能仍在使用文件，先协调占用方，不要批量杀 HDC 或其他任务进程 |
| `npm start` 缺少 main 文件 / 开发页面空白 | 等待 `npm run dev` 首次编译成功，检查 8080 端口、preload 编译和终端错误 |
| macOS 打包证书路径错误 | 检查是否遗留空 `CSC_LINK`；没有凭据的验证不要填写空证书路径，非空真实签名配置按自身发布流程保留 |

桌面构建完成后可运行 `npm run verify:desktop`，五个场景使用隔离配置与模拟设备，其中 `-- mcp` 使用内置命令测试真实 stdio 连接。三端测试程序的 SDK、签名和设备预检见[真机回归指南](../test/device-regression/README.md)。`npm run verify:devices -- --plan` 可在没有 SDK 和手机时查看计划。

`npm test` 无需真机：应用回归替换设备等外部边界，Licia 测试运行本地生成模块并使用临时目录夹具。lint 检查源码，Vite 成功只表示构建通过，均不能替代真机投屏、输入和连接验收；类型检查使用 `npm run check:types`。

PR 和 `master` push 的 CI 会检查整次变更。若只改根目录的项目说明、`docs/` 内的 Markdown 或截图、项目开发 skill 的 Markdown，只运行轻量文档检查（`git diff --check`，允许 Markdown 行尾换行空格）。具体路径见[分类脚本](../script/check-ci-docs.sh)。随 CLI 分发的自动化 skill、原生组件 README 和升级验收使用的 JSON 都走常规验证。

包含其他文件的普通 PR 运行 `npm test`，合入后的 `master` CI 也运行 `lint`。发包前，从同仓库的 `codex/release-<版本>` 分支向 `master` 提交版本变更，确认 Windows x64 和 macOS arm64 打包、安装与启动检查实际通过。`-evidence` 和 `-operations` 分支按普通 PR 处理。手动 CI 始终运行单测和 lint，并按所选输入执行安装包验收。

PR 修改 HDC 资源准备或校验脚本、缓存动作或[专项工作流](../.github/workflows/hdc-libusb.yml)时，会在 Windows 和 macOS 上验证 HDC 和 libusb。`vendor/harmony-host/` 下只有 `sdk.json`、`members.json` 和 `libusb/` 目录会触发这组检查。仅改许可声明或旧镜像清单时走常规 CI。`libusb/libusb-README.md` 参与摘要校验，仍会触发专项检查。

打包检查在临时 runner 中安装并启动应用。Windows 安装器可能替换已有安装，`script/check-windows-install.ps1` 仅在 GitHub 托管 runner 上运行。macOS 验收会启动设备层并清理 HDC，须在隔离环境运行。正式发行使用手动 **Release Build**，验收后上传产物。签名、公证、互联网下载后的信任提示和真机功能分别验收。更多脚本与 CI 说明见[维护者参考](../.agents/skills/scrcpy-plus-project/references/development.md)。

公开开发预发布时，按[预发布流程](../.agents/skills/scrcpy-plus-project/references/development.md#预发布流程)验证并发布 GitHub Release。版本说明及发布验收统一记录在[预发布归档](releases/prereleases.md)。

## 多平台源码后端

完整 build 需要 JDK 17+、Android SDK Platform 35／Build Tools 35.0.0、CMake、Node 头文件与 OpenSSL 静态库；Windows 使用 UCRT64 GCC/MinGW Makefiles 并提供 NODE_LIBRARY。打包 CI 与手动发行构建共用 platform-toolchain 复合动作准备这些依赖。详见[源码后端 CI](scrcpy-plus/integration.md#源码后端的-ci-工具链)。
