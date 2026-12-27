# MIT 迁移长期 Runbook

**目标是公开以 MIT 作为 Scrcpy Plus 主许可，合规的第三方材料保留各自条款。** 日常开发继续在 `master` 上进行。分两次验收[公开源码](#里程碑一-公开源码)和[桌面产品](#里程碑二-桌面产品)。项目仍要求 Windows x64、macOS arm64 的目标安装包排除强 copyleft 组件，保留免配置 USB iOS。历史版本沿用各自的声明，来源与解包方法见[制品清单](mit-migration.md)。

## 当前进度

**2026-12-13，源码主许可已在 [主干 `aa9a812d`](https://github.com/MonsterXia/scrcpy-plus/commit/aa9a812d923f109c5e4c3b2aed3bf63bb83222e8) 切换为 MIT。** [根许可](../../LICENSE)采用与 [MIT 副本](../../LICENSES/MIT.txt)一致的正文。[根目录声明](../../NOTICE.md)与中英文 README 明确原创代码、测试、文档、[外部贡献](external-contributions.md)和图像的适用范围，保留 Echo 及其他第三方条款，排除商标授权。当时桌面组合应用仍按 [AGPL-3.0](../../LICENSES/AGPL-3.0.txt) 分发。

- **公开源码已验收，8 项全部完成。** [#369](https://github.com/MonsterXia/scrcpy-plus/pull/369) 经独立复审和 CI 通过后合入。GitHub 已识别为 `MIT License` / `MIT`，见[提交树和许可复验](#源码与声明复验)。
- **2026-12-18，[1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) 成为首个对 Scrcpy Plus 自有部分采用 MIT 的桌面正式版。** [发行说明](../releases/1.0.5.md)列出适用范围与用户升级条件。公开历史版本沿用随包许可。[六项并行任务](#六项并行任务)均已有改动合入。[#374](https://github.com/MonsterXia/scrcpy-plus/pull/374) 改用 Xcode 27.2 后，未签 IPA 已移除两项随包测试库。项目方已确认保留的 [Apple XCTRunner 符合当前分发要求](wda-apple-materials.md#xctrunner-项目方确认)。[#379](https://github.com/MonsterXia/scrcpy-plus/pull/379) 的 [Runner 真机复验](device-regression-2026-12-17.md#iphone-投屏专项)覆盖转屏、重连和系统广播图标。本次核对范围见[发行清单](#mit-发行收口)。

### 1.0.5 正式包验收

2026-12-18，[#381](https://github.com/MonsterXia/scrcpy-plus/pull/381) 经 [Codex 审查](https://github.com/MonsterXia/scrcpy-plus/pull/381#issuecomment-7806194153)和[双平台 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50054708922) 通过后合入。候选提交 `c452a418` 与合并提交 `7c354bc6` 的 Git 树相同。[正式构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284)的 macOS 应用和 DMG 通过 Developer ID 签名、公证和 Gatekeeper 检查。Windows 安装器的 Authenticode 状态为 `NotSigned`。详见[正式包验收记录](release-1.0.5.md)。

- [#382](https://github.com/MonsterXia/scrcpy-plus/pull/382) 的[附加 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203901202)通过双平台 USB 重链接和 dev.5 升级检查。[原位升级验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203921269)使用该分支的验收脚本及 dev.7 和 `7c354bc6` 的正式构建产物，两平台均通过。
- 在首轮 macOS 签名版上，鸿蒙与 iPhone 从合并切回并排时曾误报为独立窗口。[#383](https://github.com/MonsterXia/scrcpy-plus/pull/383) 的临时签名版通过双机回归和三机并排专项。两个 PR 已先后合入主干。首轮签名包未包含布局修复。
- [主干 `eed06e2d` 重新验收](release-1.0.5.md#主干重新验收)已包含布局和鸿蒙重连修复。Mac 签名、公证、双平台升级及三机回归已完成。Windows 安装器未签名，安装及升级在托管运行器完成。见[公开附件与线上复核](release-1.0.5.md#正式发布与线上复核)。

### 1.0.5 候选核对

2026-12-17，基于 [`59eb7731`](https://github.com/MonsterXia/scrcpy-plus/commit/59eb7731b9ce9ca3663b82596d17dac3a1209a90) 准备独立分支 `codex/release-1.0.5`。桌面包和锁文件根条目标记为 MIT。[完整构建](../../script/build.mjs)和[隔离检查](../../script/check-desktop-delivery.mjs)共用暂存逻辑。随包 `LICENSE` 与根许可一致，`THIRD_PARTY_NOTICES.txt` 保留 #87、#109 署名及 MIT 正文，并单列 Echo 的作者、提交与 AGPL-3.0 原文。

- **来源核对。** [本地依赖](evidence/check-vendor-sources.mjs)通过 4 项改编、27 个包许可和 3 份补丁核对。[图像](image-provenance.md)保留原基线的 105 项，另核对 WDA 和鸿蒙测试图标。[共享源码检查](evidence/check-electron-share.py)的 70 条片段匹配与基线逐条一致。[生产输入检查](../../script/audit-echo-assets.mjs)核对 41 个输出、45 个蒙版与 12 个排除路径。片段匹配须结合[沿革](echo-migration.md)和[逐项复核](electron-share-review.md)判断。
- **本机测试。** macOS arm64、Node 22.22.3、Xcode 27.2。在独立副本运行 `npm ci`、`npm run init`、`npm run build`。修正更新测试中的版本顺序后，`npm test` 应用 3,139 项通过，6 项 Windows 或 PowerShell 用例跳过。一次 HDC 回环就绪超时，单文件 23 项和全量复跑通过，未放宽超时。Licia 两种模式各 606 项通过、4 项外部夹具待测。类型、lint、i18n 通过。`npm run check:desktop-notices` 两平台各核对 108 个包和 227 个 ASAR 条目。
- **本地临时签名包。** `npm run pack:mit -- --no-publish --adhoc-sign` 后只读挂载 DMG，复制应用并卸载镜像。与 ZIP 中的应用比对 419 个条目的内容、可执行位和链接目标。两者均通过 `codesign --verify --deep --strict`。更新元数据和 blockmap 校验通过。实际 ASAR 共 228 项，含 157 项解包文件。核对 Android USB、鸿蒙原生资源、主机 libusb、Luna、冻结 Python、WDA 图标与随包测试库。未在本机启动安装包或连接设备。
- **独立 CLI/MCP。** `npm run check:automation-package` 核对离线安装和 44 个工具。对 `npm pack ./dist/cli` 生成的 tgz 执行 `node script/check-cli-notices.mjs <tgz>`，复核两个入口、许可、声明和 skill 文件。

下表摘要仅用于区分本次本地预检样本和后续发布附件。它们均由工作区构建，未发布。

| 本地预检样本 | SHA-256 |
| --- | --- |
| DMG | `c509712e6f3ba78d536057b920e5e718130ec5adb5067b36ef4f3296edfe8292` |
| ZIP | `f1400ce3d3e1530c4daef4cd3a134e86dde3411347722fa3764266be08d21c1a` |
| app.asar | `8d96e9d4eac8a743d7c379a6cb9ff5d386849877e80397f4ef892317f3b0c199` |
| WDA.ipa | `17f533e79902b776d9a5dd80d697837f4261784929a7069501b3cfad68cc179f` |
| CLI tgz | `fecd25cb1352d408c37df7e6d77fa9a518fd385a8f388d55858cb55aac8d8851` |

### 主干复验

2026-12-15，`master` 与 `origin/master` 均为 [`3689c570`](https://github.com/MonsterXia/scrcpy-plus/commit/3689c570386048d8a48a0748fa268bc7cbfc9ef0)，文件树与 [#374](https://github.com/MonsterXia/scrcpy-plus/pull/374) 的最终提交 `688a44f2` 相同。[GitHub 许可接口](https://api.github.com/repos/MonsterXia/scrcpy-plus/license)仍识别为 MIT，返回的文件摘要与下方 12 月 14 日的记录一致。最新预发布仍为 [dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7)，早于此次 Xcode 升级。

- [最终 WDA 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200885123/job/151358104474)使用 Xcode 27.2 (27B52)。未签 IPA 共 812,599 字节、15 个文件，SHA-256 为 `c4dfa1ad051c5ab3b6eda6ab5bbc81742282298d122506ee68693c498fd31dd1`。未随包携带 `Testing.framework` 和 `libXCTestSwiftSupport.dylib`。插件仍需加载该动态库，见[构建对照](wda-apple-materials.md#xcode-272-构建复验)。
- [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200885123)通过 Windows x64 和 macOS arm64 开发包安装、启动与签名器源码离线验证，未运行 dev.5 升级用例。[合入后 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49203431091)通过类型检查、单测、lint 与双目标隔离 ASAR 检查，按配置跳过打包。正式签名成品、升级和新版 Runner 真机验收仍待完成。
- 本地用 `node script/build-cli.mjs --out <临时目录>` 验证独立 CLI/MCP 生成的包标记为 MIT，许可正文与仓库根文件一致。[桌面元数据](../../package.json)、[锁文件](../../package-lock.json)和[构建复制的许可](../../script/build.mjs)仍为 AGPL-3.0。`pack:mit` 的[预检](../../script/lib/installer-license.mjs)会拒绝该桌面元数据。
- Node 22.22.3 下，`node docs/maintenance/evidence/check-vendor-sources.mjs` 核对 4 项改编、27 个本地包许可和 3 份补丁。`node --test test/{build,desktop-notices,desktop-asar,release-pack,audit-harmony-native,electron-runtime,release-workflows,ios-wda-setup}.test.cjs` 通过 88 项，因缺少 PowerShell Core 跳过 1 项。下列两组 Python 清点与打包测试分别通过 12 项和 4 项。

#### 12 月 14 日基线

2026-12-14，`master` 与 `origin/master` 均为 [`fbc1de49`](https://github.com/MonsterXia/scrcpy-plus/commit/fbc1de496c528276183f3c9d0c35b0765358738e)。[GitHub 许可接口](https://api.github.com/repos/MonsterXia/scrcpy-plus/license)返回 `MIT`，文件的 Git blob 与 `LICENSE`、`LICENSES/MIT.txt` 均为 `93765c71aef308a8ccdaf6877dcc809c7cdfa393`。[桌面包](../../package.json)及锁文件根条目仍为 `AGPL-3.0`，[构建脚本](../../script/build.mjs)仍复制 AGPL 正文。

- [#371 的安装检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49118935998)通过，覆盖 Windows 未签名包和 macOS arm64 临时签名包，早于 [#372 的鸿蒙声明](harmony-native-audit.md#本轮交付复验)。[当时的主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49132423139)通过类型检查、单测、lint 和双目标隔离 ASAR 检查，跳过 WDA、Windows 和 macOS 打包。
- macOS arm64、Node 22.22.3。运行 `node docs/maintenance/evidence/check-vendor-sources.mjs`，核对 4 项改编、27 个本地包许可和 3 份补丁。重建本地依赖后，`node --test test/{build,desktop-notices,desktop-asar,release-pack,audit-harmony-native,electron-runtime}.test.cjs` 通过 75 项，因缺少 PowerShell Core 跳过 1 项。允许本地回环监听后，`node --test test/automation-cli-package.test.cjs` 通过 8 项。
- `python3 -B test/test_audit_wda_materials.py` 和 `python3 -B native/ios-device/test_package.py` 分别通过 11 项和 4 项合成测试。[WDA 声明](../../script/ios-wda-notices.mjs)明确排除 Mobilerun 标识和三个 Xcode 组件。本次未验证正式安装包、重链接附件或真机，[发行清单](#mit-发行收口)六项仍待验收。

### 工作区与已合入批次

2026-12-13，[#362 至 #367](#交接记录) 均通过独立审查及 CI。集成后在 Windows x64 [复查共享源码、生产输入、鸿蒙资源和桌面声明](#源码与声明复验)。隔离装配覆盖两种桌面目标，未生成正式安装包。

2026-12-12 至 13，以下为 `94cc7ae0` 前后的历史批次。维护方确认两批贡献的授权，后续由 [#362](https://github.com/MonsterXia/scrcpy-plus/pull/362) 同步根许可与随包署名。授权限于原创部分。桌面 `package.json` 和锁文件仍描述同一组合应用，随包 `LICENSE` 取自原版 AGPL。

- [签名器](ios-signing-migration.md)拆分七个模块，Linux x64 及 Windows x64 Release 各通过 20 项 Rust 测试。预制助手同时核对附件、工作区和构建信息。[独立 CLI/MCP](cli-mcp-migration.md)分开生成 MIT 元数据和声明，发行流程复核上传的 tgz。
- [原生材料](mit-source-audit.md#本次处置)补 HDC 对照声明、wheel 许可、WDA 编译来源、Android 固定版本许可及署名。[设备图标](echo-asset-provenance.md#设备列表的第三方图案)使用通用手机图标。识别到就绪设备时显示普通文字品牌名，运行中的会话按设备键匹配，断开时隐藏。
- 下一步补齐供应商交付授权或更换来源，按[发行验收](#mit-发行收口)重检两平台成品。

2026-12-12，已[清理剩余四份原样快照文件](echo-shared-runtime.md#四份非运行时文件清理)。工作区与 electron-share 和 icon-share 两个快照的整文件匹配数为 0。保留构建类型及目录选择验收，清理前后 41 个生产输出逐项一致。其他共享代码、标识和正式包仍须核对。

2026-12-12，在 `bd2aa676` 基础上完成[七份共享文件的独立重写与工作区验证](echo-shared-runtime.md)。三路生产构建没有原样共享快照贡献 JS。定向 152 项和 Windows Electron 双语、双主题布局对照通过。已随 [#358](https://github.com/MonsterXia/scrcpy-plus/pull/358) 合入，未验正式包。

2026-12-12，[#334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 已合入 `e0779695`，替换 USB iOS 日志解码、网页协议、进程命令与安装代理查询，[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48953881348) 通过。[该批冻结实物](ios-frozen-audit.md#集成候选)剩 7 个受限导入根和 1 个声明冲突包。

2026-12-12，已[核对原生文件来源](mit-source-audit.md)。HDC 镜像与重建 libusb 已逐项比对。六个 HOScrcpy 视频库均在华为云发行包中找到同字节成员，当时的 Hypium 1.1.0 缺匹配的原始华为包。已追到 WDA 编译输入、Mobilerun 图标和 Apple 预编译件。下一步核准保留材料与声明，继续保留现行许可。

[#335](https://github.com/MonsterXia/scrcpy-plus/pull/335) 的[配对 USB 隧道](ios-usb-rsd.md)已合入 `9c11adf8`，macOS arm64 实测，冻结助手剩 6 个受限导入根，原声明冲突包已退出该助手。[#337](https://github.com/MonsterXia/scrcpy-plus/pull/337) 的 [DTX 及 CoreDevice 启动](ios-dtx.md#接入与实物核对)已合入 `6c7f24cc`。[开发者连接与 RSD 目录](ios-developer-lockdown.md#集成复验)已接入。[#346](https://github.com/MonsterXia/scrcpy-plus/pull/346) 的[普通 RemoteXPC 与服务流](ios-xpc-route.md#组合与实物)已合入 `9d9e66d5`。[旧版 Instruments 握手](ios-developer-lockdown.md#旧版连接集成复验)已改用同一次 USB 配对会话，旧机待真机确认。[#348](https://github.com/MonsterXia/scrcpy-plus/pull/348) 已合入 `fc0bd117`。[#349](https://github.com/MonsterXia/scrcpy-plus/pull/349) 在 `73880b57` 合入[镜像路由和冻结](ios-ddi-images.md#接入与冻结复验)，替换旧设备库、镜像服务和异常引用。[USB 原生流库](ios-usb-stream.md#构建与实物)已接入两平台助手。[#354](https://github.com/MonsterXia/scrcpy-plus/pull/354) 和 [#355](https://github.com/MonsterXia/scrcpy-plus/pull/355) 已合入。双平台开发构建的[全新安装与 dev.5 升级](ios-frozen-inventory.md#两平台干净安装与升级结果)分别通过。该历史批次的桌面、CLI/MCP 和签名器根包均为 AGPL-3.0。真机矩阵及[同一提交发行验收](#mit-发行收口)尚未完成。

[#345](https://github.com/MonsterXia/scrcpy-plus/pull/345) 补齐 [CLI/MCP 声明](cli-mcp-migration.md)。[#336](https://github.com/MonsterXia/scrcpy-plus/pull/336) 补入[签名器材料](ios-sign-notices.md)并移除缺证依赖。[#344](https://github.com/MonsterXia/scrcpy-plus/pull/344) 排除 WDA 调试符号，需验证旧绑定的重新签装。此前已合入[鸿蒙原生审计](harmony-native-audit.md)、[助手清点](ios-frozen-inventory.md)、[Electron 对照](electron-runtime.md)、[WDA 材料](wda-apple-materials.md)及 [Android 服务端重建核验](android-delivery-audit.md)。继续按实际发行包复验 Windows 与 macOS，材料核对不代替来源与授权核准。

### 上次主干核查

2026-12-13，合入 #362 前核对远端与本地 `master`，均为 [#359](https://github.com/MonsterXia/scrcpy-plus/pull/359) 的 `94cc7ae0`。与 12 月 4 日相比，独立 CLI/MCP 和签名器主包已采用 MIT。下方为当时的核查记录。

2026-12-04 核对远端 `master` 的 `d2c80a8c`。Echo 已登记的应用源码重写全部合入，Licia 456/456 个公开模块已替换，Luna 16/16 个包的独立实现已合入，hdckit 的主要主机路径已迁移。桌面和独立 CLI/MCP 沿用 AGPL-3.0。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47357461856) 的单测与 lint 通过，双平台打包作业跳过。

历史同源联验采用 `09bc5924`。见[待处理的许可事项](#待处理的许可事项)和[历史同提交复验](#两平台安装包与-cli-的同提交复验)。

## 按功能核对

已重构栏记录源码合入、替换或移除的范围。仍沿用栏列出现有后端、第三方制品和兼容接口。待补栏记录剩余实现、真机、成品或授权证据。

### 桌面界面与基础组件

| 功能 | 已重构或已处置 | 仍沿用 | 待补工作与验收 |
| --- | --- | --- | --- |
| 启动、设置、语言、主题、更新 | 主进程生命周期、共享语言和偏好、设置状态、窗口状态写入、更新器已重写。见[共享偏好](shared-preferences-migration.md)和[共享主进程](echo-migration.md#共享主进程更新器和发行工作流)。 | 沿用旧配置格式和更新通道。 | 安装版在线更新、旧配置升级读回，并复核最终更新元数据。 |
| 窗口、菜单、弹窗与 IPC | 共享窗口管理、工具窗、预览、弹窗、原生菜单桥、三个 preload 桥及设备 IPC 分派已迁移。见[窗口及菜单](desktop-context-menu-migration.md)和[桌面 preload](desktop-preload-migration.md)。 | 保留历史窗口和菜单的调用契约。 | 对照正式包核实 electron-share 与 icon-share 历史来源，补物理键鼠和菜单、多屏焦点、系统文件选择及剪贴板。 |
| 工作区、设备概览与通用控件 | 设备选择、导航、概览及共享 renderer 入口已重写。Luna 16 个包均已替换，首个完整提交 `3caf45c7`。组件批的双平台干净安装及 dev.5 升级已核对 renderer、旧字体和 16 份声明。见[工作区](echo-migration.md#工作区概览布局及-renderer-共享入口)和[Luna 安装证据](luna-migration.md#安装后检查的入口)。 | Luna 某些入口保留对本仓 Licia 的兼容依赖。 | 物理触摸框选、控件跨屏缩放和真机交互；从最终包读回图标、字体、哈希和 notices。 |
| Licia 工具与公开入口 | [#292](https://github.com/MonsterXia/scrcpy-plus/pull/292) 合入 `7868a337`。运行 `node script/licia-migration-status.mjs --ref d2c80a8c` 确认 456 个 TypeScript 输入、0 个旧 JavaScript 输入。末批常规和 fallback 各通过 606 项。见[批次记录](licia-functions.md)。 | 保留公开深路径、类型、环境入口、上游原始用例和来源声明。 | 两种模式各 4 项外部夹具、浏览器手工项及最终包中的生成输出。 |

### 鸿蒙连接、设备工具与投屏

| 功能 | 已重构或已处置 | 仍沿用 | 待补工作与验收 |
| --- | --- | --- | --- |
| HDC 主机选择、发现与连接 | hdckit 的发现、握手、客户端和目标通道已迁移，桌面服务选择、跟踪器与设备概览已重写。较早批次已有 macOS USB 发现及只读 shell 实测。见[客户端](hdckit-migration.md)和[主机生命周期](echo-migration.md#鸿蒙主机枚举与概览数据)。 | 主机 HDC 来自 OpenHarmony 官方 Toolchains。hdckit 继续用本仓已重写的 Licia `Emitter`。 | 实测 DevEco 既有服务、外部 HDC 终端、服务切换与可选退出清理，采集设备字段样本并检查物理拔插后的目标隔离。 |
| Shell、端口映射、文件与应用 | 目标 shell、端口命令、文件收发和安装适配已迁移，交互终端、端口弹窗和应用操作已重写。桌面与 CLI 已有鸿蒙 USB 正反向端口回环证据。见[端口验收](hdc-port-migration.md)和[设备命令](echo-migration.md#鸿蒙命令应用日志和-webview)。 | 部分命令通过原生 HDC 执行。 | 真机终端首段输出、尺寸调整、断连重开；拖放安装、失败反馈、卸载后刷新及两台设备的端口隔离。 |
| 进程、前台应用、HiLog 与 WebView | 工作区命令和会话已分批重写；hdckit HiLog reader 已替换，macOS USB 验证过单机关闭重开。WebView 选择已绑定设备连接。见[工具批次](echo-migration.md#鸿蒙命令应用日志和-webview)和[真机证据](hdckit-migration.md#macos-鸿蒙-usb-只读验收2026-12-02)。 | 保留设备服务的原有协议和 DevTools 检查入口。 | 真机进程负载、前台应用和系统检查器窗口。用可清理日志的两台设备复验 HiLog 暂停恢复与重连，打开 HiLog 会清理设备日志。 |
| 布局、截图、遥控与投屏 | 布局树、命中、截图事务、画布及驱动/采集归属已重写；UITest RPC、端口、启停和代理暂存已迁移。[#311](https://github.com/MonsterXia/scrcpy-plus/pull/311) 合入 `ee69f693`，Windows 定向 625 项通过、9 项按平台跳过。见[投屏画布与客户端](echo-migration.md#鸿蒙投屏画布客户端与工具栏)和 [UITest 批次](echo-migration.md#鸿蒙-uitest-驱动与采集归属)。 | 设备端仍使用 Hypium 代理及 HOScrcpy 原生视频库。 | 真机代理冷启动、JPEG/H.264 切换、布局坐标与物理输入、USB/无线断连重连，并在 Electron 安装版复验全屏、快速关闭、重复启停及双机隔离。确认拔插或 HDC 服务切换后清理截图缓存及转发。 |
| 鸿蒙随包原生资源 | [HDC 官方 ZIP、二进制及 NOTICE](hdc-distribution-provenance.md#官方预编译-hdc)已核对，libusb 有重建材料。去除 hdckit 重复代理，[Hypium 1.1.3](hypium-provenance.md)已接入，历史模拟器记录对应同一份 ELF。六个 [HOScrcpy 视频库](hoscrcpy-provenance.md)可从 wheel 和 SDK 逐一核对。 | 代理和六库来自同一 wheel。HDC 沿用已登记的 SDK 二进制。 | [当前交付范围已确认](harmony-native-audit.md#项目方确认)。用正式签名安装包验证真机 USB、代理和原生视频。 |

### Android 与 USB iPhone

| 功能 | 已重构或已处置 | 仍沿用 | 待补工作与验收 |
| --- | --- | --- | --- |
| Android USB、ADB 与投屏 | 已裁去 libusb 示例、测试和非目标预构建；历史安装版的双平台重链接探针通过。macOS arm64 真机已验证直连、复用已有 ADB 和物理拔插。见[分发](android-usb-distribution.md)和[重链接](android-usb-relink.md)记录。 | Android 继续使用 Tango ADB/scrcpy、node-usb/libusb，以及由上游 3.3.3 源码加本仓补丁编译的设备端服务。见[后端集成](../scrcpy-plus/integration.md)。 | Windows x64 真机直连、ADB 复用和拔插；用任务 F 的新附件在两平台正式包上重做重链接，封存对应源码和补丁。 |
| iOS 已配对读取、文件与 IPA 安装 | USB 配对会话、应用与描述文件查询、文件浏览、上传、安装/卸载及暂存恢复已迁移。Windows 与 macOS 有已配对真机证据，Windows [#305](https://github.com/MonsterXia/scrcpy-plus/pull/305) 补齐用 `057121ad` 冻结助手安装有效签名 IPA、精确查询、卸载及清理。见[配对读取](ios-usb-paired-reads.md)、[应用写入](ios-usb-app-writes.md)和[Windows 补验](ios-usb-windows-acceptance.md#有效签名-ipa-2026-12-04)。 | 首次信任仍由系统完成，配对路径使用已有系统记录。 | 从最终安装版走一遍首次信任和免配置 USB 流程。 |
| iOS DDI 挂载与 Runner 启动 | 已接入仓内[镜像路由和服务](ios-ddi-images.md#接入与冻结复验)，iOS 17–26 快查与 Runner 就绪探测保留。 | 已配对 USB，按需读取镜像和请求 Apple 票据。 | 补验传统、个性化和 Cryptex 冷挂载，旧系统、iOS 26 和安装版 Runner 启动。 |
| iOS 工作区进程、日志与 Web Inspector | [#334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 已替换[进程命令](ios-frozen-device-services.md#工作区与-runner-进程命令)、[日志解码](ios-trace-record.md)和[网页协议](ios-wir.md)。macOS 已经 USB 真机验证进程、Safari 启动、日志和测试页 DOM。 | [DTX](ios-dtx.md) 和 [iOS 26 启动](ios-core-launch.md)已接入仓内实现，用户态 TCP 由仓内原生流库提供。 | 补测 Windows、真实 PID 降级、安全终止、WKWebView、拔插及 Runner 重启。 |
| iOS WDA、ReplayKit 与截图 | Windows 冻结助手已裁剪 PyAV 二进制。ReplayKit 在 Windows USB 真机有安装版基线及新版解包构建证据。见[媒体依赖](windows-ios-media.md)和[最新真机记录](ios-usb-wda.md#桌面拖动响应2026-12-04)。 | [新版 IPA](wda-apple-materials.md#xcode-272-构建复验)保留的 Apple `XCTRunner` 已获[项目方确认](wda-apple-materials.md#xctrunner-项目方确认)。本地新版已换用[项目名称和图标](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。旧包的标识和测试库按历史版本核对。 | 同一候选安装版实测动态库加载、首张 PNG、连续视频、视频回退和拔插重连，并核对助手 DLL 和 IPA。 |
| iOS 账号、签装与续签 | 根签名器的输入协议、账号、票据和签装业务已重写。已接入分平台重链接附件，Windows 有安装后离线验证，macOS arm64 有本地替换库演练。[预编译签名器](ios-sign-notices.md)在复用缓存前核对提交、目标平台和两项摘要，模拟构建 49 项通过。见[重链接验收](ios-signing-migration.md)。 | Cargo 主包现为 MIT，第三方签名库继续按各自许可分发。 | 验证正式包与公开重链接附件配对，实测 Apple 登录、签装、恢复和真实七天续签。 |
| iOS 冻结依赖 | [镜像服务](ios-ddi-images.md#接入与冻结复验)与 [USB 流库](ios-usb-stream.md#构建与实物)替换后，[两平台已安装助手](ios-frozen-inventory.md#两平台干净安装与升级结果)均未检出历史 11 个受限 Python 根与两份指定冲突版本。 | 仍由 PyInstaller 冻结 CPython，原生流组件依赖 8 个目标 crate。 | 在同一正式发行提交重验两平台安装包的 PYZ、动态库、声明、源码和 ABI。 |
| 无线 AirPlay | 接收功能已暂时下线，双平台已有干净安装及 dev.5 升级证据。见[退役记录](airplay-retirement.md)。 | 退役实现保留历史来源记录。 | 最终制品核验 UxPlay/PlayFair 和旧接收资源残留，并复验 USB iOS。 |

### CLI、打包与发行

| 功能 | 已重构或已处置 | 仍沿用 | 待补工作与验收 |
| --- | --- | --- | --- |
| 独立 CLI/MCP 与自动化协议 | 快速 email、emoji、Base64、URI 已完成来源或制品处置；[#255](https://github.com/MonsterXia/scrcpy-plus/pull/255)（`899d2560`）独立实现日期、时间与 datetime，macOS 定向 47/47，tgz 解包及离线安装通过。[本地 MIT 清单](cli-mcp-migration.md#2026-12-12-从两条入口生成本地-mit-清单)改由两个输出图去重生成。后续[MIT 改授](cli-mcp-migration.md)验证了 68 项测试和离线安装。 | 双入口仍服务现有桌面协议，MCP SDK 与 Zod 仍随 tgz 分发。Base64 已替换 JSON Schema 正则，运行时校验沿用 Zod。独立 tgz 使用 MIT。 | 复验旧客户端反向使用 Windows profile 的 ACL 和最终 tgz。 |
| 安装器与运行库 | NSIS 已替换 WinShell，Electron/FFmpeg 已登记配套来源及重建材料。见 [NSIS](nsis-distribution.md)和 [Electron](electron-runtime.md)。 | Electron、FFmpeg 和其余安装器插件仍随桌面包。 | 从新候选安装版读回运行库、插件、许可证和重建材料，复验升级及卸载。 |
| Windows、macOS 与 CLI 同源发行 | 桌面构建、封装和发行工作流已重写，MIT 打包预检已接入，历史同源开发包通过升级安装及 CLI 离线验收。见[桌面封装](echo-migration.md#桌面封装配置与调度)和[同提交验收](#两平台安装包与-cli-的同提交复验)。 | 候选桌面与独立 CLI/MCP 的自有部分采用 MIT。 | 按[正式包验收记录](release-1.0.5.md)复核最终提交的成品及重链接材料，发布后核对公开附件摘要和更新渠道。见[发行收口](#mit-发行收口)。 |

## 待处理的许可事项

### 里程碑一 公开源码

验收候选提交实际公开的整棵源码树，覆盖未参与构建的测试、脚本、文档、截图、`vendor/`、证书和预编译文件。仅在构建时取得的第三方二进制放到里程碑二核查，仓内已有的副本、补丁及声明仍在本阶段处理。

- [x] **任务 A 与外部贡献。** [共享源码](electron-share-review.md)的 62 项处置已登记，集成后复查片段和生产输入。维护方已确认 [#87、#109 的原创部分](external-contributions.md)获 MIT 改授授权，[源码声明](../../NOTICE.md)和随包声明已保留署名。
- [x] **旧版界面截图。** 已移除 `bcadc50f` 导入的 [82 张 PNG](external-contributions.md#旧版界面截图)，该批完成时其余 178 个文件均未改动。后续 70 张工作台截图计入下一项。
- [x] **历史源码与其余图像。** 在 `f872aef9` 加工作区改动的候选上完成[历史片段核对](echo-migration.md#公开源码候选复查)和[来源复验](#源码与声明复验)。保留 Echo / surunzi 署名。维护方确认[品牌母版、正式图标和预览等自有部分](image-provenance.md)按 MIT 分发，保留商标权。另移除 131 张历史截图，保留 JSON、日志与历史链接。
- [x] **仓内 libusb 与鸿蒙声明。** 已[核对源码归档、三份重建库摘要和三种目标的声明](harmony-native-audit.md#仓内文件核对)。[第三方索引](../../vendor/README.md#鸿蒙原生材料)注明 libusb 1.0.26 保留 LGPL-2.1-or-later。官方 HDC、SDK 原配库、设备代理和六库的分发、重签及设备部署归入里程碑二。
- [x] **Apple 公共证书的来源和声明。** 两个 fork 的四份文件与[固定上游及 Apple 原件](ios-signing-migration.md#apple-公共证书)一致。工作区已加入[独立声明](../../native/ios-sign/forks/APPLE-CERTIFICATES.txt)，构建时核对指纹。
- [x] **Apple 证书的再分发。** 2026-12-13，维护方已另行确认 [Apple Root CA 和 WWDR G3 的授权](ios-signing-migration.md#apple-公共证书)覆盖公开源码、签名器重链接附件和桌面成品。保留四份原件和独立声明，正式发行物按 E 复验。
- [x] **其他仓内第三方文件。** 已核对 [mz、VS Code、async-limiter、dd-plist](desktop-notices.md#许可原文和待核事项)、[仓内源码和 27 个本地包的许可](evidence/vendor-sources.md)及[三份补丁](evidence/source-patches.md)。已补入相关署名和修改标记，[两项目标的隔离 ASAR](desktop-notices.md#补充声明复验)均已读回核对。
- [x] **公开声明。** [根许可](../../LICENSE)、[中文 README](../../README_ZH.md)、[英文 README](../../README.md)及[第三方材料索引](../../NOTICE.md)已同步。[构建测试](../../test/build.test.cjs)分别核对源码 MIT 正文、贡献署名、商标例外及桌面 AGPL-3.0 元数据。[审查、CI、合入和 GitHub 许可识别](#源码与声明复验)均已核对。

### 里程碑二 桌面产品

核查安装包、独立 CLI 和更新附件实际携带或向设备复制的内容。首个正式采用该声明的版本为 [1.0.5](../releases/1.0.5.md)。按[发行清单](#mit-发行收口)记录成品核查结果。

### 六项并行任务

每项可以独立提交和回退。跨里程碑的任务分别登记仓库路径和成品路径。关闭时在[交接记录](#交接记录)写明提交、复验命令、结果和仍未验证的范围。

| 任务 | 已落实的范围 | 剩余核查与验收 |
| --- | --- | --- |
| A · 共享源码 [#360](https://github.com/MonsterXia/scrcpy-plus/issues/360) | [#364](https://github.com/MonsterXia/scrcpy-plus/pull/364) 已移除闲置控件与日志转接模块，按契约重写共享类型，清理失效替身、词条和日志内的旧样式。 | [62 项来源、跨文件片段、双语与三路生产验证](electron-share-review.md)已登记。已在 `5756b8b7` 复验。公开源码候选有变化时再跑，保留上游署名。 |
| B · 桌面依赖声明 [#361](https://github.com/MonsterXia/scrcpy-plus/issues/361) | [#367](https://github.com/MonsterXia/scrcpy-plus/pull/367) 已合入。[声明核查](desktop-notices.md)补齐 `fs-extra`、`plist`、`@xmldom/xmldom` 三项，按三路实际输出、外置依赖和静态资源核对。已替换随包 `lazy-val` 并独立重写 Tango 的 `modInverse`。缺件回归及双目标隔离 ASAR 通过。 | 已接入 CI 与安装检查。[四项补充来源](desktop-notices.md#许可原文和待核事项)已在工作区核对。待验同提交 Windows x64、macOS arm64 实际安装包。 |
| C · HDC | [#363](https://github.com/MonsterXia/scrcpy-plus/pull/363) 的 [HDC 3.2.0f](hdc-distribution-provenance.md#api-26-原件与源码对照) 三组 SDK 原件通过。项目方已确认当前 HDC 和静态组件拆分随包、替换 libusb、macOS 重签。已补署名并核对 Windows 重建库及源码。 | 供应方完整链接清单未公开。[安装基线](harmony-native-audit.md#本轮交付复验)有 Windows 未签名及 macOS arm64 临时签名记录。正式包还需签名、安装升级、双平台 USB 真机和端口转发。 |
| D · 鸿蒙代理与视频 | [Hypium 1.1.3](hypium-provenance.md#生产-wheel-与交付资源复验) 和[六库](hoscrcpy-provenance.md#启动代码与-protobuf-接口)均与华为云 wheel 匹配，补齐启动代码对照署名。项目方已确认拆出随包、改名、复制到设备和加载，含内嵌组件。 | [确认仅适用本批文件](harmony-native-audit.md#项目方确认)。未独立复原供应方完整构建。待验同提交正式包安装升级、真机控制、视频及断连恢复。 |
| E · iOS | [签名器主包](ios-signing-migration.md)已采用 MIT。维护方已确认 [Apple Root CA 和 WWDR G3](ios-signing-migration.md#apple-公共证书) 的三种再分发场景均获授权。模拟装配和重链接附件封装均通过声明检查。[新版 WDA](#主干复验) 的双平台开发包安装检查通过。2026-12-15，项目方确认 [XCTRunner 符合当前分发要求](wda-apple-materials.md#xctrunner-项目方确认)。本地未签名 IPA 已通过 [Scrcpy Plus 名称与图标检查](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。 | 核对两平台安装版的 IPA、随包声明和重链接附件中的证书。真机复验首次签装、旧绑定升级、图标、广播名称、启动和投屏。 |
| F · Android 和桌面运行库 | [#366](https://github.com/MonsterXia/scrcpy-plus/pull/366) 为 [scrcpy-server 3.3.3](android-delivery-audit.md#逐文件标记和重建) 补齐 6 处修改及 1 处新增标记，重建匹配 dev.7。已补 [Android USB 附件](android-usb-relink.md)并实测 Windows 重链接、[HDC libusb](harmony-native-audit.md) 和 FFmpeg 替换。[#371](https://github.com/MonsterXia/scrcpy-plus/pull/371) 已移除随包的 [StdUtils](nsis-distribution.md#windows-候选包移除-stdutils) 和 [D3DCompiler](electron-runtime.md#windows-候选包使用系统-d3dcompiler)，[开发构建安装检查](#主干复验)通过。 | 用完整 Windows 产品复验两种范围安装、dev.5 升级残留、提权重启、卸载与多显卡投屏。历史包授权待核。在同一提交的双平台正式安装版复验声明、源码及重链接，见[任务 F 交接](android-delivery-audit.md#任务-f-交接)。 |

### 源码与声明复验

**公开源码验收。** 2026-12-13，[#369](https://github.com/MonsterXia/scrcpy-plus/pull/369) 在[独立复审](https://github.com/MonsterXia/scrcpy-plus/pull/369#pullrequestreview-6319771681)及[同一提交 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49110711896) 通过后合入。核对 [`1be14562`](https://github.com/MonsterXia/scrcpy-plus/commit/1be145624eeca8ed62357bc39567c4899ee0ba1b) 与[主干 `aa9a812d`](https://github.com/MonsterXia/scrcpy-plus/commit/aa9a812d923f109c5e4c3b2aed3bf63bb83222e8) 的 Git 树，均为 `1c73f19501b34e8b1f8567fec7a6a652dca3f3f4`。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49111246873) 另行记录合入后的运行结果。

- **公开声明。** 切换前 GitHub 仓库元数据为 `Other` / `NOASSERTION`。合入后读取[仓库元数据](https://api.github.com/repos/MonsterXia/scrcpy-plus)和[许可文件接口](https://api.github.com/repos/MonsterXia/scrcpy-plus/license)，两者均返回 `MIT License` / `MIT`。后者给出的路径为 `LICENSE`，Git blob 为 `93765c71aef308a8ccdaf6877dcc809c7cdfa393`，与合入提交的根许可及 `LICENSES/MIT.txt` 相同。GitHub 识别仅作展示检查。授权范围见[源码声明](../../NOTICE.md)，桌面包与锁文件仍为 AGPL-3.0。
- **提交树复验。** 运行 `python -X utf8 -B docs/maintenance/evidence/check-electron-share.py 1be14562`，新增索引后共 3,979 个文件，含 3,915 个文本和 64 个二进制或非 UTF-8 文件。语言键及 70 条匹配与 `5756b8b7` 逐条相同。图像清单、445 个路径的历史追踪、三路生产构建及两平台隔离 ASAR 的结果与下方记录一致。
- **本机验证。** Windows x64、Node 24.24.0。类型、lint、i18n、文档链接和 `git diff --check` 均通过。`npm test` 应用测试 2,965 项通过、18 项跳过，Licia 两种模式各 606 项通过、4 项待外部夹具。本机忽略的 Gradle 缓存影响服务端目录摘要，另一次运行遇到 Windows 临时目录重命名失败。临时隔离缓存并缩短临时路径后全量重跑通过，缓存已原位恢复。此次验收不含桌面正式安装包、签名及真机。

**公开声明调整前的工作区复验。** 2026-12-13，在 Windows x64、Node 24.24.0 上以 `f872aef9` 加本地改动复验。工作区模式包含未忽略的新增文件和删除操作，未暂存任何文件。提交后用实际提交号代替共享片段检查的 `--worktree`，在干净检出中重跑。

```sh
python -X utf8 -B docs/maintenance/evidence/check-images.py
python -X utf8 -B docs/maintenance/evidence/check-echo-history.py
python -X utf8 -B docs/maintenance/evidence/check-electron-share.py --worktree
python -X utf8 -B docs/maintenance/evidence/check-electron-share.py 5756b8b7
node script/audit-echo-assets.mjs --worktree
node script/check-host-libusb.mjs resources/hdc
node script/audit-harmony-native.mjs resources win32-x64
npm run check:desktop-notices
node --test test/build.test.cjs test/desktop-notices.test.cjs test/generate-theme.test.cjs test/luna-icons.test.cjs test/shared-toolbar-icon.test.cjs
```

- [图像清单](image-provenance.md)覆盖基线 318 项，保留 105 项。17 项品牌资源符合摘要。[Echo 追踪](echo-migration.md#公开源码候选复查)覆盖 445 个文件，跨文件 17 组、32 行，已逐组复核。同路径的主题、数据字段和工具栏等见该页。
- 共享快照 62 个原路径中 51 个替换、11 个移除。在工作区扫描 3,978 个文件，其中 3,914 个文本和 64 个二进制或非 UTF-8 文件。与 `5756b8b7` 逐条对照，词典输出及 70 条匹配均相同，沿用[原处置](electron-share-review.md)。同路径 36 条、跨路径 34 条。将制表符分隔的匹配行按字典序排序，每行以 LF 结尾，UTF-8 的 SHA-256 为 `0c90bfe368e8e13e851d2f74ef4537312593a9a03ddfd468ae2afc4007c969ee`。
- electron-share 与 icon-share 的 199 个快照文件没有整文件命中。三路生产构建的共享输入分别为 21、4、43 项，41 个输出的汇总摘要与下方集成复验一致。45 个界面掩模和默认图通过，未检出 12 个旧设备品牌图案及历史字体、图标原件。Windows 主机 libusb 与鸿蒙资源检查均通过。
- 定向测试 27 项通过。两个隔离 ASAR 各 227 项，逐字节比对包内与暂存的声明，读回图标的 MIT 和商标例外、Echo / surunzi 署名、MIT 正文及桌面 AGPL-3.0 许可。Windows x64 和 macOS arm64 的声明 SHA-256 分别为 `9f570eb8a82dfd6f77cf9cabcc01119ce20e836e562b5472b61747f8c1c693e5`、`7b6e36385f0e9d12bedc989a6586fc8969980fc78a96787a1fb39a8759969187`。正式安装、签名和真机仍待验证。

**集成复验。** 2026-12-13，在 `5756b8b7` 的 Windows x64 工作区使用 Node 24.24.0 和锁定依赖。先按[构建指南](../build-guide.md)准备资源。以下命令在仓库根目录执行，第一条显式指定被核查的 Git 树，其余读取当前工作区及本机资源。

```sh
python -X utf8 -B docs/maintenance/evidence/check-electron-share.py 5756b8b7
node script/audit-echo-assets.mjs
node script/check-host-libusb.mjs resources/hdc
node script/audit-harmony-native.mjs resources win32-x64
npm run check:desktop-notices
```

- **共享源码与资源。** [62 个导入路径](evidence/electron-share.tsv)中 11 个已移除。扫描 4,177 个文件（3,900 个文本、277 个非文本），共 70 条片段匹配（同路径 36 条、跨路径 34 条），与 `42c084f1` 逐条一致，按[逐项记录](electron-share-review.md)解释。主进程、预加载、渲染进程的共享输入分别为 21、4、43 项。41 个生产输出的汇总摘要为 `979ce49725f217d66824d89f6e699a7c2fba84e6545ed4d0d44e993706b6804a`。
- **鸿蒙资源。** Windows x64 的 HDC 3.2.0f、重建 libusb 和配套源码通过检查。资源审计返回 `ok=true`，列出 13 项，另有 4 项由 libusb 专项核对。当时的 `redistribution` 为 `unverified`。后续范围与检查结果见[项目方确认](harmony-native-audit.md#项目方确认)。
- **桌面声明。** [双目标隔离 ASAR](desktop-notices.md#主干集成复验)均通过。正式安装版仍需按相同提交的暂存目录复验。

**修复前的对照。** 2026-12-13，用 `git diff 3d0720b 94cc7ae0 -- src/share/renderer/components/CopyButton.tsx src/share/common/types.ts` 对照 [electron-share 导入快照](echo-migration.md#两个外部-gitlink-的来源核对)。该快照无独立 LICENSE。

- 当时的 [CopyButton.tsx](https://github.com/MonsterXia/scrcpy-plus/blob/94cc7ae0da1fc5a1ece146b1acc3764e6ccf4c2d/src/share/renderer/components/CopyButton.tsx) 仅新增 MobX `observer` 包装，函数体仍在。`git grep -n CopyButton 94cc7ae0 -- src` 只命中定义。见[控件范围](shared-toolbar-icon-migration.md)。
- 当时的 `types.ts` 在原 60 行中保留 58 行，差异为新增 4 行、删除 2 行。[预加载入口](../../src/share/preload/main.ts)通过 `import type` 使用这些声明。两项在 `10fcf956` 仍存在，后续处置见[任务 A](electron-share-review.md)。

在 `94cc7ae0` 加本地改动的工作区，按[构建入口](../../script/build.mjs)组合 `vendorNotices` 和 `harmonyNativeNotices`，分别指定 `win32/x64`、`darwin/arm64`。核对 [package-lock.json](../../package-lock.json) 中的版本，合并空白后查找各包 `LICENSE` 全文和版权行。两平台生成文本均未检出以下三项的完整许可和对应版权行。

| 依赖 | 生产导入 |
| --- | --- |
| `fs-extra@11.4.1` | [SettingsStore.ts](https://github.com/MonsterXia/scrcpy-plus/blob/94cc7ae0da1fc5a1ece146b1acc3764e6ccf4c2d/src/main/lib/SettingsStore.ts) |
| `plist@5.0.0` | [ios-usbmux.ts](../../src/main/lib/devices/ios-usbmux.ts) |
| `@xmldom/xmldom@0.9.12` | [layoutHierarchy.ts](../../src/renderer/main/lib/layoutHierarchy.ts) |

早期 Vite 5.4.21 内存构建确认前两项进入主进程。后在 `10fcf956` 用锁定 Vite 6.4.6 证实三项均进入主进程，XML 解析器同时进入动态块。三项原文和另一个 `fs-extra@10.1.0` 已在[集成后的隔离 ASAR](desktop-notices.md#主干集成复验)逐项核对。正式安装包仍待验收。

### 历史交付物对照

- **iOS 冻结助手。** [两平台安装清点](ios-frozen-inventory.md#两平台干净安装与升级结果)已验证开发构建 `900b0ce9` 排除下述历史目标。[历史成品](mit-migration.md#同一提交的已安装-ios-助手清点)曾命中 11 个受限导入根。2026-12-12 的 `e0779695` 冻结实物剩余 `pymobiledevice3`、`developer_disk_image`、`ioregistry`、`opack2`、`pmd_net_addr`、`pmd_net_proto`、`pmd_pytcp` 和声明冲突的 `pytun-pmd3==3.0.3`。后续[USB 隧道候选](ios-usb-rsd.md)已退出 `opack2` 和 `pytun_pmd3`。后续镜像服务与原生流库替换了余下的调用。历史包的许可和声明保持原样，正式发行时按实际产物重新核验。见[两包溯源](ios-helper-dependency-provenance.md)。
- **原生材料。** 对照[本次处置](mit-source-audit.md#本次处置)和[按功能核对](#按功能核对)，逐项区分已补材料、候选验证和正式成品验收。
- **分发核对。** 对照 [dev.5 历史解包清单](mit-migration.md#已解包的制品)，用最终候选产物逐项记录替换、移除或保留的路径、哈希、许可证与 notices。

<details>
<summary>历史冻结助手的 11 个锁定发行包</summary>

| 许可证据 | 锁定的发行包 |
| --- | --- |
| `License-Expression` 为 `GPL-3.0-or-later` | `pymobiledevice3==11.57.1`、`pmd-net-addr==0.0.3`、`pmd-net-proto==0.0.3`、`pmd-pytcp==0.3.9` |
| 发行包标记 GPLv3+ | `developer_disk_image==0.3.0`、`ioregistry==0.0.6`、`ipsw-parser==1.9.1`、`opack2==0.2.0`、`pycrashreport==2.0.0`、`pygnuutils==0.1.1`、`pyiosbackup==0.2.4` |

</details>

## MIT 发行收口

2026-12-18，正式标签 [v1.0.5](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5) 对应 `eed06e2d`。本次按[主干验收记录](release-1.0.5.md#主干重新验收)登记。对超出本轮证据范围的长期项目保留未勾选状态。

- [本地依赖检查](evidence/check-vendor-sources.mjs)复核 4 项改编、27 个包的许可及 3 份补丁。[共享源码检查](evidence/check-electron-share.py)得到的 70 条匹配与首轮一致。
- 对两份成品运行[冻结助手清单检查](../../script/inventory-ios-helper.py)，Mac 和 Windows 的 PYZ 模块分别为 320 和 318 项，标准库归档各 154 项。未报告清单漂移或阻断项。两平台的重链接、署名及随包材料见[签名与本地验收](release-1.0.5.md#签名与本地验收)。
- [真机回归](release-1.0.5.md#三机真机回归)使用 Mac 主机，沿用原有 iPhone 绑定更新了 WDA。未使用全新账号，未在 Windows 上连接真机。
- [ ] **来源与授权。** 按[四项上游重写验收](#四项上游重写验收)逐项复核实际输入。对各分发文件登记版本、摘要、来源、许可、随包路径、署名和适用的源码或重链接材料。核对样例、旧缓存、编解码器和设备载荷。对未获核准的材料补证、替换或移出该发行单元。
- [x] **准备独立的桌面切换 PR。** 同步 [package.json](../../package.json)、[锁文件根条目](../../package-lock.json)、[共用暂存步骤中的 LICENSE](../../script/lib/desktop-distribution.mjs)、[隔离装配](../../script/check-desktop-delivery.mjs)、[ASAR 许可原文核对](../../script/lib/desktop-asar.mjs)、[ASAR 测试](../../test/desktop-asar.test.cjs)、[声明测试](../../test/desktop-notices.test.cjs)、[随包声明](../../script/lib/vendor-notices.mjs)、[构建断言](../../test/build.test.cjs)、[安装烟测](../../script/smoke-app.mjs)、双语 README 与发行说明。保留历史署名、第三方例外和旧版本许可。
- [x] **候选预检。** [#381 的 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50054708922) 在 `c452a418` 上干净构建 Windows x64 和 macOS arm64，执行 `npm run pack:mit -- --no-publish`（Mac 另传 `--adhoc-sign`）。两平台均通过打包、安装和启动检查。[预检](../../script/lib/installer-license.mjs)要求暂存桌面包已标为 MIT，残留的旧包会报告 `desktop (AGPL-3.0)`。普通 `pack` 也执行相同检查，`pack:mit` 另行禁止发布。两平台作业须实际成功，跳过无效。通过只表示未命中已知检查项。
- [ ] **同提交成品核验。** 解包核对 NSIS、DMG、ASAR 及其 unpacked 目录、原生库、冻结 Python 模块、IPA、CLI tgz 和更新附件。分别核对桌面与 CLI 的输入图、#87 和 #109 署名及 MIT 正文、第三方声明和实际可用的重链接材料。
- [ ] **安装与设备。** 用正式签名成品验证全新安装、升级、卸载、签名、macOS 公证与 Gatekeeper。对照[功能清单](#按功能核对)复验 Android、HarmonyOS 和免配置 USB iOS，记录真机及断连恢复结果。核对发布渠道、更新元数据和 blockmap 与最终签名成品一致。
- [x] **合入与登记。** [验收文档 #387](https://github.com/MonsterXia/scrcpy-plus/pull/387) 经独立审查和 CI 通过后合入。[公开记录](release-1.0.5.md#正式发布与线上复核)列出正式版 1.0.5 的构建来源、16 份附件的摘要和双平台更新检查。

### 四项上游重写验收

2026-12-01 用户将四项上游实现列为独立重写目标。基线 `87e36e54` 已合入部分 Echo 组件；[导入清单](../../vendor/manifest.json)保留 hdckit、Licia 和 16 个 Luna 包的历史来源。[根包依赖](../../package.json)中的 18 项使用 `file:vendor/packages/*`，由本仓构建生成。兼容包名和深路径继续供应用引用。各项最新合入范围和剩余验证见[按功能核对](#按功能核对)。

| 上游及负责人范围 | 关闭条件 |
| --- | --- |
| Echo 派生的应用代码、构建与素材 | 从[上游提交的 109 个条目及跨文件沿革](mit-migration.md#echo-文件沿革)逐项追踪改名、拆分、复制和旧子模块。覆盖 main、preload、renderer、鸿蒙工作区、构建脚本与配置、样式、图标和字体。对仍提供的行为记录独立实现、调用方、合入点及相应的桌面、设备或构建验证。素材记录新来源、生成输入和成品路径；已退役功能记录移除证据。 |
| hdckit 客户端 | 从 `Hdc`、`Client`、`UiDriver` 的公开入口及实际深路径导入梳理传输、目标选择、命令和 UITest。独立实现生产路径及本地超时、断连、并发与清理语义，替换旧 `dist/` 和 Licia 间接调用。在桌面 IPC、CLI、鸿蒙 USB 真机复验受影响行为。原生 HDC、Hypium 和 HOScrcpy 继续按[原生材料清单](dev5-native.md)核对。 |
| Luna 组件 | 按 16 个锁定包记录各自的调用者、组件间依赖和 Licia 导入。覆盖 React 包装、每包共享实现、SCSS、图标、CJS/ESM、类型及 CSS。独立实现现用控件与本地适配，按控件验证键盘、焦点、卸载、双语和主题；数据表另验行高与虚拟滚动。 |
| Licia 工具 | 从应用、hdckit、Luna 和构建/打包脚本追到具体模块及相互依赖，覆盖深路径导入、Node/browser 入口、类型与 fallback 实现。按使用方的行为契约分批替换，在生产构建和对应运行环境验证，检查 vendor 构建与 Vite 扫描生成的入口。 |

每批以公开接口、行为样例及本地回归确定契约，记录独立实现的来源。按[本地依赖构建说明](../../vendor/README.md)逐项核对上游源码、本地补丁和生成物。未使用的源码、备用实现或资源注明最后调用者及移除提交，结合干净安装后的依赖图、构建模块清单、安装包和 tgz 内容证明其已退出。仍需的实现和材料各自登记适用条款与 notices。

组件负责人回填基线、替换或移除提交、验证命令、平台、成品路径或哈希以及待补测项。保留 surunzi 的历史署名、上游提交、原版许可和现存第三方材料声明。在对应组件及发行单元通过验收后，再按实际内容更新中英文 README 的当前依赖说明与随包 notices。

### Echo 剩余范围与验收

在 `bd2aa676` 上复核了 [electron-share 和 icon-share 的实际生产输入](echo-asset-provenance.md)。其中两份入口、三份共享逻辑和两份样式已随 [#358](echo-shared-runtime.md) 重写，四份非运行时原件已清理。更新器、窗口监听和设备品牌图案也已有处置记录。闲置控件、编译期类型及其他历史片段见[任务 A](electron-share-review.md)。已在 `5756b8b7` 复验生产输入，最终随包声明仍待核对。下列历史完成记录仅指当时已登记的批次。

原 109 项登记中的最后一个应用源码批次为 [#311](https://github.com/MonsterXia/scrcpy-plus/pull/311)（`ee69f693`）。收尾记录 [#312](https://github.com/MonsterXia/scrcpy-plus/pull/312) 合入 `025d3b79`。各批实施和测试见[近期合入记录](echo-migration.md#近期合入记录)，桌面及鸿蒙真机待补项见[按功能核对](#按功能核对)。

历史源从 Echo 的 `2b1439ff` 起步，按 [109 项及跨文件沿革](echo-migration.md#109-项逐路径登记)核对。原审计在 `4c0fdf97` 的 73 个同名文本路径中读到 38 项，35 项缺少中间历史对象。2026-12-12 [本机复验](echo-migration.md#echo-历史对象复验)在该基线和 `fc0bd117` 均读到全部 73 项，原 35 项已可核对。`fc0bd117` 的 424 个文本输入中有 17 组跨文件匹配，共 32 行，逐组内容与复跑命令见复验记录。

2026-12-12 已[核对两个外部 gitlink 的来源](echo-migration.md#两个外部-gitlink-的来源核对)。在 `3d0720b` 中，`src/share`（62 个文件）和 `src/renderer/icon`（137 个文件）的目录树分别与 electron-share 和 icon-share 固定提交的根树一致。两个快照根目录均无独立 LICENSE。已按 `89405d87` 核对[图标、默认图和字体的生成输入](ui-assets-migration.md#echo-输入与生产输出复核)和[品牌图标的主题切换](app-brand-icon.md#更新窗口主题复验)，仍需核对保留材料的授权。对正式候选用 Vite source map、ASAR 和解包资源核对改名、复制、拆分及实际随包内容，保留 Echo / surunzi 署名和旧版许可。

## 分支与交付节奏

- 日常功能、修复、CI 和现有许可证下的开发构建继续走现有流程。涉及遗留模块的修复照常合入。该模块的迁移负责人在候选分支同步修复及其回归用例。
- 首批联合试验的候选提交见交接记录。已交付的组件可由对应 PR 和主干合入 SHA 定位。每个交付分支从最新 master 切出，例如 `codex/mit-hdc-ports`，只带入该组件的实现、必要声明、直接测试和说明。整条试验分支不作为合并单位。
- 一次 PR 解决一个可独立回退的行为边界。文件夹跨越多个功能时，按可调用接口切分。正常功能和迁移同时改到同一处，先保留主干最新行为，迁移分支更新契约和测试后再合入。
- 普通 PR 运行项目原有检查及受影响模块的验证。专门的 MIT 候选才做完整许可验收。最终切换前，根 LICENSE、桌面与 CLI 包元数据、发行页各自准确反映实际范围。组件状态独立更新，发布标签和旧制品保留原声明。
- 迁移 PR 出现回归，单独回退对应组件提交，恢复原调用路径与当时许可声明；后续主干功能继续交付。若涉及安装、配对、设置或缓存，先证明旧实现仍能读取新数据并完成中断清理。
- 每批合入后先保存复验证据和必要的制品哈希，再清理本批生成的重复安装包、解包目录、编译中间文件和临时测试配置。删除前确认归属及其他会话是否仍在使用，清理后核对可用空间。保留未合入改动、唯一真机记录和仍在使用的缓存；清理后从队列认领下一项可执行任务，优先复用现有工作树。结束使用后归档干净的独立工作树。

## 一个组件如何从候选到主干

1. **定范围。** 在 PR 写清入口、调用方、旧实现来源、替换文件、用户可见行为及回退方法。若涉及共享文件，列出需要保留的其他调用路径。
2. **固定契约。** 在当前 master 记录已公开的 API、协议响应、旧数据、失败/取消与并发结果。用行为样例或测试定义需求，独立编写实现。记录复用材料的来源、版本及实际条款，新写的文件列明适用范围。
3. **在主干基线接线。** 只替换该组件的入口。确认普通桌面、自动化和打包路径使用同一份预期实现。只有该组件的全部调用迁移并验证后，才清理它的旧依赖、打包资源与声明。
4. **验证。** 记录基线与候选 SHA、命令、平台及结果。按影响面选择定向测试、全量测试、Electron 验收、解包或真机操作。模拟输入、已配对设备和首次安装分别记录。更换平台后重新验证原生路径。
5. **回并并观察。** 同步最新主干，重放这段时间的功能改动和缺陷用例，检查 diff 中的旧实现清理范围。按项目既有 PR 流程合入，填入合入 SHA。后续设备或升级回归可以通过回退该组件恢复；在表中更新状态和复现用例。

## 历史合入与验收

各批按当时的基线记录。最新功能与验收状态见[按功能核对](#按功能核对)。

组合提交 `12feb188` 同时验证 Windows iOS 媒体裁剪 [#154](https://github.com/MonsterXia/scrcpy-plus/pull/154) 和 Android USB 示例裁剪 [#160](https://github.com/MonsterXia/scrcpy-plus/pull/160)。Windows 从 dev.5 升级后通过两项检查，macOS arm64 打包和安装烟测在运行器重试后通过。见[组合验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46690721362/attempts/2)。

### 2026-12-02 并行批次合入记录

本轮从 `0a0c8667` 拆分，各组件按独立 PR 审查与合入。下表给出主干合入点和可复验的组件记录。

| 组件 | PR 与合入提交 | 已验证范围和下一步 |
| --- | --- | --- |
| [hdckit JPEG 捕获](hdckit-uidriver-screen-capture.md) | [#187](https://github.com/MonsterXia/scrcpy-plus/pull/187) · `9c8a1ccf` | 开始、停止和监听交接已迁移。主机回归 112/112。待真机 JPEG、断连恢复和安装版。 |
| [iOS 签名器](ios-signing-migration.md) | [#188](https://github.com/MonsterXia/scrcpy-plus/pull/188) · `0ec40978` | macOS arm64 实测替换静态库后重新链接并验证协议应答。待 Windows MSVC、发行材料封存和根助手授权。 |
| [Licia 字符串与路径](licia-platform-migration.md) | [#189](https://github.com/MonsterXia/scrcpy-plus/pull/189) · `85a1b409` | 迁移 5 个模块，累计 11/456。应用 1,619 项通过，常规和 fallback 各 606 项通过、4 项既有 pending。 |
| [hdckit 真机读取](hdckit-migration.md) | [#190](https://github.com/MonsterXia/scrcpy-plus/pull/190) · `d8fd85f7` | 同一鸿蒙 USB 设备两次打开并关闭 HiLog，各收 50 条。两轮各并发查询两次尺寸，四个应答均与原生 RenderService 一致。待双机和物理拔插。 |
| [macOS 原生菜单](desktop-context-menu-migration.md) | [#191](https://github.com/MonsterXia/scrcpy-plus/pull/191) · `813fedcb` | 双语菜单均经系统事件取消、辅助功能点选并验证窗口间回调隔离。待物理点选、多屏及合并镜像右侧菜单。 |
| [iPhone DDI 和冻结助手](ios-frozen-device-services.md) | [#192](https://github.com/MonsterXia/scrcpy-plus/pull/192) · `357bc8a4` | iOS 27.2.1 上验证版本分流。安装版首次等待首帧超时，随后两次会话均取得首帧。待 iOS 17–26 已挂载快速路径、物理拔插及 Windows 真机。 |
| [Android USB 分发](android-usb-distribution.md) | [#193](https://github.com/MonsterXia/scrcpy-plus/pull/193) · `9901c2c0` | macOS arm64 组件 DMG 的两个 binding 均可加载，复用既有 ADB 服务验证通过。Android 实机直连和拔插待验。 |
| [CLI/MCP 快速 email](cli-mcp-migration.md) | [#194](https://github.com/MonsterXia/scrcpy-plus/pull/194) · `9775a213` | 已核对上游规范修订、实际构建输入和 tgz 声明。剩余完整 URI、emoji、Base64、datetime 及自有代码授权。 |
| [Echo 截图转 PNG](echo-migration.md) | [#195](https://github.com/MonsterXia/scrcpy-plus/pull/195) · `5b1ed8ac` | 四组图像与基线逐字节一致，双语截图面板和异常透传已验。应用 1,617 项通过。待真机、系统剪贴板粘贴和 Windows 安装版。 |

### 第二批并行合入记录

以下组件均可从对应合入提交独立复验。

| 组件 | PR 与合入提交 | 已验证范围和下一步 |
| --- | --- | --- |
| [iPhone 原会话重连](ios-frozen-device-services.md) | [#197](https://github.com/MonsterXia/scrcpy-plus/pull/197) · `3580fe5a` | iOS 27.2.1 物理拔插后原投屏会话恢复并导出 PNG，租约释放。待 17–26 已挂载 DDI 和 Windows 真机。 |
| [Android USB](android-usb-distribution.md) | [#198](https://github.com/MonsterXia/scrcpy-plus/pull/198) · `4dfc33fb` | macOS 小米真机直连、外部 ADB 复用和物理拔插均通过。待 Windows x64 真机。 |
| [签名器许可材料](ios-signing-migration.md) | [#199](https://github.com/MonsterXia/scrcpy-plus/pull/199) · `387701b9` | 构建时为签名器的传递依赖 apple-codesign-quick 0.1.0 收录 LGPL-2.1-or-later 的许可正文。根签名器授权及分平台重链接材料继续单列验收。 |
| [Licia 类型判断](licia-platform-migration.md) | [#200](https://github.com/MonsterXia/scrcpy-plus/pull/200) · `4ba18626` | 独立实现 21 个深路径，累计 32/456。接续数组、浏览器 DOM 等实际调用。 |
| [iOS 工作区实时日志](ios-frozen-device-services.md) | [#201](https://github.com/MonsterXia/scrcpy-plus/pull/201) · `8e62487c` | macOS 配对 USB 日志由仓内传输订阅，原冻结助手、候选源码和新冻结助手各读 10 行并验证取消。记录解码和 11 个冻结依赖仍在。 |
| [HOScrcpy 设备库](hoscrcpy-device-libraries.md) | [#202](https://github.com/MonsterXia/scrcpy-plus/pull/202) · `bf584cf4` | 六个 ELF 的哈希与上游发行 JAR 逐一一致，已解析内嵌证书。载荷签名、证书链和再分发授权待核。 |
| [MIT 安装包预检](mit-migration.md) | [#204](https://github.com/MonsterXia/scrcpy-plus/pull/204) · `509e7677` | 在 dev.5 暂存目录保留原 14 项阻断，同时单列根签名器 AGPL 声明。当前签名器已改授，需在新正式包内复核。 |
| [UiDriver 查询与输入](hdckit-migration.md) | [#205](https://github.com/MonsterXia/scrcpy-plus/pull/205) · `a776b2dc` | 候选回归 120/120。鸿蒙真机验证并发尺寸与布局读取；手势和文本经受控 RPC 验证。接续设备代理生命周期。 |
| [macOS 合并镜像菜单](desktop-context-menu-migration.md) | [#206](https://github.com/MonsterXia/scrcpy-plus/pull/206) · `0bd014c2` | 在合成页面上验证合并右侧及拆分后的原生菜单。实体键鼠、多屏和两路真机仍待验收。 |

### 两平台安装包与 CLI 的同提交复验

本次取桌面主干 `09bc59246a7e02761407a756165edc7da9e57489`，分别验证 Windows x64 安装器、macOS arm64 磁盘映像与平台无关的独立 CLI 包。源码包括以下已合入的组件。

| 组件 | 主干合入与证据 | 验证范围 |
| --- | --- | --- |
| Echo 资源与构建 | [#207](https://github.com/MonsterXia/scrcpy-plus/pull/207) · `6775a30d`，[#215](https://github.com/MonsterXia/scrcpy-plus/pull/215) · `ff70e6f6` | [设备归档准备](echo-migration.md)按固定哈希处理下载和中断恢复；[三个 Vite 入口](echo-vite.md)的 42 个生产输出与基线逐文件一致。 |
| Echo 端口映射输入 | [#216](https://github.com/MonsterXia/scrcpy-plus/pull/216) · `fdfe9284` | 新入口经[桌面弹窗](echo-migration.md)在英文浅色和中文深色下复验，设备应答来自夹具。 |
| Luna 表格 | [#217](https://github.com/MonsterXia/scrcpy-plus/pull/217) · `7c0f84ad` | [五处生产表格](luna-grid-migration.md)共验 20 个语言、主题和窗口组合。设备列表数据来自夹具，进程工具窗读取本机 Electron 进程。 |
| Electron 声明 | [#203](https://github.com/MonsterXia/scrcpy-plus/pull/203) · `09bc5924` | [安装验收](electron-runtime.md)比对两平台 Electron 及 Chromium 声明与各自分发原件。 |
| CLI/MCP | [#212](https://github.com/MonsterXia/scrcpy-plus/pull/212) · `4a4b2297` | [Zod emoji](cli-mcp-migration.md)已追到上游实现变更，并核对实际 tgz。 |
| 设备应用与运行库 | [#214](https://github.com/MonsterXia/scrcpy-plus/pull/214) · `131d2aed`，[#218](https://github.com/MonsterXia/scrcpy-plus/pull/218) · `e401c470` | [Hypium](hypium-device-agent.md) 1.1.0 的摘要与历史安装包相符，所查发行包列出的五个其他版本未与它匹配。[WDA IPA](wda-apple-materials.md) 内 Apple 模板和框架已对到 Xcode 16.4。这两项的再分发授权仍待核。 |

在该源码上执行 `npm run build:cli -- --metafile-dir <目录>`、`npm pack ./dist/cli` 和 `npm_config_offline=true npm run check:automation-package`。tgz 有 7 个文件，SHA-256 为 `c5e3bf765a5c85c2b0516dbb400e4fb8e97e2eb005a0daeaafe1c5f7e9023458`，与 #212 记录相同。离线安装后验证了 CLI schema、MCP 的 44 个工具及两入口的无服务应答。包内 LICENSE 与该提交根文件相同。

[联合 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574) 启用了 dev.5 升级检查和 Windows 中文界面测量。以下摘要来自安装后的 ASAR 和实际安装器。

| 平台 | 安装器 SHA-256 | 已安装 app.asar SHA-256 |
| --- | --- | --- |
| Windows x64 | `a97f5093cd5af831a84e6bc6f0513999e3928809f6ac5d997038285555f0b64d` | `b507151584dc531fcadb4ec3f5bae5c004d20771e2650de8c84ce2c3c4a86f1b` |
| macOS arm64 | `3c58a986bf19ad9caafa477300773c8a52ecbf653c75b0963a619c75727996d6` | `e5b1d00bf38b32f717562b338e892483aa2e244b9f08f5cb597f165821fef7b8` |

Windows 从 dev.5 升级后通过安装烟测。CI 附件含 100%、125%、150% 三档缩放的测量 JSON 及明暗主题的六张截图，三个 JSON 的提交号均与本轮源码一致。[Windows 安装作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574/job/143348006326)

macOS 首次打包时，node-gyp 重建 usb 模块遇到网络连接超时。相同源码重跑后，arm64 DMG 打包、dev.5 升级和安装应用启动均通过，联合 CI 最终成功。两平台使用现行许可的 CI 安装包；正式签名、公证、实体设备和 MIT 发行收口仍按各自验收项跟踪。[macOS 重跑作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574/job/143359598503)

### 首批端口映射验收

首批交付分支 `codex/mit-hdc-ports` 已单独拆出 HDC 端口映射（`a75fde2`）及 MIT 许可文本（`6953930`），初始差异为两个文件。验收提交 `922d889` 补齐应答兼容性、回归和记录，已通过 [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 合入。修订测试时同时覆盖直接通过桌面 IPC 的调用和带目标设备上下文的自动化调用。主干上的 iOS、AirPlay、图标、CLI 及打包入口均不属于这个批次。

```sh
node --test test/hdc-port-ipc.test.cjs test/automation-ports.test.cjs test/port-mapping-lifecycle.test.cjs test/automation-usb-ports.test.cjs
npm run build:main
```

桌面 IPC 和 CLI 已在同一台鸿蒙 USB 真机完成正反向回环，清理后原有映射保持一致。多设备隔离及断连由自动化测试覆盖。平台、命令和复验步骤见[组件验收记录](hdc-port-migration.md)。

<details>
<summary>早期组件队列与验收快照</summary>

| 组件与边界 | 支线起点 / 主干状态 | 单独合入所需证据 |
| --- | --- | --- |
| 鸿蒙端口映射，`src/main/lib/hdc/port.ts` | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入 `8e48309`，桌面 IPC 与 USB 真机已验收 | 桌面和自动化列出、建立、删除正反向映射；两台设备的结果隔离，断连、失败应答和清理行为与主干一致。只切换这一组 IPC。 |
| 共享 Electron preload | [PR #120](https://github.com/MonsterXia/scrcpy-plus/pull/120)，基线 `11c9e42`，候选 `4f0c36a`；[接口、回退与 macOS Electron 验收](shared-preload-migration.md)，已合入 `60dea04`（必需 CI 四项通过） | 从调用方列出完整桥接方法、参数与返回类型，核对事件退订、文件对话框、主题/标题栏和 F12 开发工具；覆盖已有窗口正常启动。 |
| 语言、日志、设置和主题 | 从 `11c9e42` 拆出候选 `d91fa1c`。[契约、验收与回退](shared-preferences-migration.md)，macOS 双语 Electron 与最终 CI 通过，[PR #118](https://github.com/MonsterXia/scrcpy-plus/pull/118) 已合入 `d4b4be2` | 旧语言设置仍可读，未知键、占位符、系统语言及手动切换可用。运行 i18n 检查和双语 Electron 验收。 |
| 图标与字体 | 从 `11c9e42` 拆出候选 `dd7ed2b`，[素材与解包验收](ui-assets-migration.md)。Windows x64 安装版在 100%、125%、150% 缩放和两种主题下通过字形与裁切检查，审查与合入记录见 [PR #122](https://github.com/MonsterXia/scrcpy-plus/pull/122) | 检查图标名与 CSS 的调用关系，复跑生成器；验证明暗主题、默认应用图标、Windows 中文回退字体。解包检查移除的 WOFF、TTF 及旧 SVG。 |
| 共享窗口、组件和样式 | 窗口管理器 [#127](https://github.com/MonsterXia/scrcpy-plus/pull/127) 合入 `6299559`，[窗口验收](shared-window-manager-migration.md)。公共弹窗 [#130](https://github.com/MonsterXia/scrcpy-plus/pull/130) 合入 `edf077d`，[交互验收](shared-dialog-migration.md)。应用日志终端 [#136](https://github.com/MonsterXia/scrcpy-plus/pull/136) 合入 `ae55c78`，[接口与验证](shared-log-terminal-migration.md)。文件与视频预览 [#137](https://github.com/MonsterXia/scrcpy-plus/pull/137) 合入 `a9d4d7e`，[实窗验收](shared-preview-migration.md)。“关于”窗口 [#139](https://github.com/MonsterXia/scrcpy-plus/pull/139) 合入 `e895698`，[实窗验收](shared-about-migration.md)。Electron 进程工具窗 [#140](https://github.com/MonsterXia/scrcpy-plus/pull/140) 合入 `42cdccd`，[接口与验收](shared-process-migration.md)。公共工具窗容器 [#142](https://github.com/MonsterXia/scrcpy-plus/pull/142) 合入 `45b1141`，[布局与许可](shared-tool-window-migration.md)。投屏工具栏按钮基线 `45b1141`，[调用边界、验收与回退](shared-toolbar-icon-migration.md)。[#145](https://github.com/MonsterXia/scrcpy-plus/pull/145) 已合入 `8e4b259`。macOS arm64 实窗已验，Windows 原生交互和物理设备按键待复验。 | 按窗口拆分管理器、终端、共用弹窗、文件预览等。用其各自调用方验证多窗口生命周期、焦点、取消、事件清理和两种语言。 |
| Echo 桌面与鸿蒙工具 | 桌面菜单 [#119](https://github.com/MonsterXia/scrcpy-plus/pull/119)：`11c9e42` → `bd33814`。macOS arm64 / Electron 45 双语菜单实测，两版 13 项契约通过。Windows 自绘标题栏交互待核。<br>桌面启动与退出 [#129](https://github.com/MonsterXia/scrcpy-plus/pull/129)：`bd33814` → `2bc299b`。macOS 验证重启、单实例、CLI 就绪及清理。<br>桌面配置入口 [#131](https://github.com/MonsterXia/scrcpy-plus/pull/131)：`2bc299b` → `3d39ac6`。macOS Electron 基线、候选、回退版共用同一隔离配置，真实 IPC 与磁盘读写通过。<br>闲置工作区 Copyable [#132](https://github.com/MonsterXia/scrcpy-plus/pull/132)：`3d39ac6` → `d3a43b9`。macOS 上两版的 39 个渲染产物哈希相同，两个现用复制按钮通过测试。<br>工作区面板偏好 [#133](https://github.com/MonsterXia/scrcpy-plus/pull/133)：`d3a43b9` → `10a2fb8`。macOS Electron 实测三组控件落盘并可回退读取。回退也恢复旧版布局权重 IPC 克隆限制。<br>HDC 进程读取 [#128](https://github.com/MonsterXia/scrcpy-plus/pull/128)，基线 `bd33814`。同步 `d3c7be6` 后，macOS arm64 的真实 Electron IPC 和 CLI 在同一台已授权 USB 鸿蒙设备上各读到 192 行，192 对 PID 与进程名吻合，两端均返回参数列。进程读取合入点为 `2a964a9`。<br>鸿蒙包名称枚举 [#134](https://github.com/MonsterXia/scrcpy-plus/pull/134) 以 `10a2fb8` 为基线，同步 `2a964a9` 后用同一台 USB 设备逐项比对，桌面 IPC 和 CLI 的全量 209 项、仅用户包 9 项均一致。960 组基线样例通过，合入点为 `93d0797`。<br>投屏帧图像加载器 [#135](https://github.com/MonsterXia/scrcpy-plus/pull/135)：`10a2fb8` → `9cb8605`。在 macOS Electron 45 通过 Chromium 验证 JPEG 解码、绘制、加载失败和取消。鸿蒙投屏取点 [#138](https://github.com/MonsterXia/scrcpy-plus/pull/138) 以 `ae55c78` 为基线。同步 `93d0797` 后，macOS arm64 用真实投屏画布操作同一台 USB 鸿蒙设备。竖屏两档均通过点按、跨标记拖动与释放，手机测试页确认落点，两档实测帧均为 542 × 1206。横屏及留白边界由基线对照覆盖，设备未切换横屏。12,900 组客户端观测及独立复核的 162,206 个等比半像素点与基线一致。各批单独回退对应 PR 即恢复原实现，详细证据见各 PR。 | 分开处理主进程生命周期/菜单、HDC 服务、工作区面板、投屏和输入。每次记录 IPC、设备上下文、并发/断连、会话释放和相应回归；采集、坐标与输入改动另用真机验证。 |
| USB iOS 配对与只读服务 | [PR #123](https://github.com/MonsterXia/scrcpy-plus/pull/123) 从 `c4ed44e` 拆出[已配对只读候选](ios-usb-paired-reads.md)，基线 `11c9e42`，已同步 `2a964a9`。macOS arm64 冻结助手已读应用、媒体和共享文稿；实物拔插后确认同一设备重连并复读成功。已合入 `55343a95`，Windows x64 已通过配对读取、物理拔插和同机复读，见 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 和[验收记录](ios-usb-windows-acceptance.md) | 验证设备选择、证书校验、拔插和重连、媒体与共享应用文稿路径。两平台已配对读取和同机拔插均有实测记录；首次信任、冷启动与续签另验。 |
| USB iOS 应用写入与清理 | [PR #125](https://github.com/MonsterXia/scrcpy-plus/pull/125) 从 `c4ed44e` 拆出[应用写入候选](ios-usb-app-writes.md)。macOS 真机安装/卸载、拒绝、取消及跨版本恢复通过；已接回只读组件合入提交 `55343a9`，同步主干 `93d0797`。已合入 `7ab82b2e`，Windows x64 已通过坏包拒绝、上传中断和双向暂存恢复，见 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148)；2026-12-04 补验的有效签名 IPA 安装、精确查询、卸载与清单比对均通过，见[验收记录](ios-usb-windows-acceptance.md#有效签名-ipa-2026-12-04) | 保留原恢复记录格式。首次信任、冷启动 Runner、签名与续签不属于本轮。 |
| USB iOS 首次配置、启动与工作区余项 | [#158](https://github.com/MonsterXia/scrcpy-plus/pull/158) 合入 `3a0738b9`。助手可通过已配对 USB 查询 iOS 17–26 上已挂载的个性化 DDI；首次挂载和未命中后的回退继续使用旧后端。[调用路径与验证记录](ios-frozen-device-services.md) | 在 Windows 和 macOS 真机复验已挂载、冷启动及拔插重连。继续分批迁移 DDI 挂载、RSD/CoreDevice/DVT、WDA、进程/日志/Web Inspector、签名与续签，保留首次信任、实际投屏和安装包自包含能力。 |
| 无线 AirPlay | [PR #126](https://github.com/MonsterXia/scrcpy-plus/pull/126) 已合入 `0ed39c72`，临时下线无线接收，基线 `d4b4be2`。114 项定向、双语桌面及 USB 基线证据见[组件记录](airplay-retirement.md)。该 PR 记录双平台干净安装及 dev.5 同目录升级结果。 | 独立确认产品入口、设备发现、自动化能力和构建资源一致；验证 USB iOS 仍可用。对干净安装和旧目录升级逐一检查原生接收器。 |
| 独立 CLI / MCP | macOS dev.4/dev.5 互通已测，依赖片段处置进度见[许可事项](#待处理的许可事项)。新构建 tgz 采用 MIT。 | 在最终候选提交上复验 CLI/MCP 协议、旧版 Windows 互通及 tgz 的两个入口和 notices。 |
| 原生资源与依赖 | [PR #124](https://github.com/MonsterXia/scrcpy-plus/pull/124) 已合入 `81d0c60`，基线 `ba77896`。已[复核 dev.5 原生材料](dev5-native.md)并记录双平台及 CLI 共 148 项。[Hypium 1.1.3 模拟器复验](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)已验证 TCP 控制、布局、拖动与 JPEG 重开；保留输入法首用页阻断样例，基本模式下两次文本读回通过。 | 查明 HDC、Hypium、HOScrcpy、Android USB/libusb、WDA/签名器、Electron/FFmpeg 和 Windows 安装器插件的版本、构建来源和随包条款。需要替换时按单个后端验收；已明确的第三方许可保留署名及对应材料。 |
| MIT 安装包 | [PR #117](https://github.com/MonsterXia/scrcpy-plus/pull/117) 已合入 `ba77896`，基线 `11c9e42`。macOS arm64 打包回归 10/10、现有 dist 负向检查、双平台日常封装 CI 和独立复核通过。最终三份同源制品待验。 | 用同一源码版本审查两平台成品和 CLI tgz，核对源码清单、二进制哈希、嵌套依赖、许可证和声明后，才切换对应发行单元。 |

</details>

## 交接记录

每个批次填写一行，链接到能重做验证的 PR 或维护记录。迁移负责人随该批次更新，无需日常功能 PR 重填整张表。

| 日期 | 组件 / 基线 | 已有证据 | 状态与下一步 |
| --- | --- | --- | --- |
| 2026-12-13 | 公开源码 MIT / `aa9a812d` | [#369 独立复审](https://github.com/MonsterXia/scrcpy-plus/pull/369#pullrequestreview-6319771681) · [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49110711896) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49111246873) | [源码主许可验收完成](#源码与声明复验)。下一步按里程碑二核对桌面产品。 |
| 2026-12-13 | B · 桌面声明 / `5756b8b7` | [#367 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/367#pullrequestreview-6314898477) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49016096266) | [三路产物和双目标隔离 ASAR](desktop-notices.md#主干集成复验)通过，待核补充来源与实际安装。 |
| 2026-12-13 | F · Android 与运行库 / `03175640` | [#366 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/366#pullrequestreview-6314874123) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49015544552) | [定向 88 项通过、2 项跳过](android-delivery-audit.md#任务-f-交接)，待核运行库与正式包。 |
| 2026-12-13 | D · 代理与视频 / `f99056f4` | [#365 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/365#pullrequestreview-6314851425) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49015077068) | [原件与离线回放](harmony-native-audit.md#任务-d-设备组件复验)通过，[现用文件的交付范围已确认](harmony-native-audit.md#项目方确认)，待验正式包与真机。 |
| 2026-12-13 | A · 共享源码 / `42c084f1` | [#364 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/364#pullrequestreview-6314815532) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49014165132) | [定向 177 项和界面 8 组](electron-share-review.md#复验与交接)通过，已在 `5756b8b7` 复查来源。 |
| 2026-12-13 | C · HDC 与设备来源 / `10fcf956` | [#363 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/363#pullrequestreview-6314501998) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49007396178) | [三平台官方包](hdc-distribution-provenance.md#官方预编译-hdc)已核验，[拆分和重签范围已确认](harmony-native-audit.md#项目方确认)，待验正式包与真机。 |
| 2026-12-13 | 贡献授权 / `775d7142` | [#362 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/362#pullrequestreview-6314459298) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49006365851) | [两批原创贡献](external-contributions.md)已登记，成品署名待验。 |
| 2026-12-13 | 公开源码与桌面产品 / `94cc7ae0` 加本地改动 | [源码逐行对照与两平台声明复验](#源码与声明复验)、[鸿蒙交付核对](harmony-native-audit.md#当前构建和安装) | 最初划分 A 至 F。#87、#109 的授权与署名见 [#362](https://github.com/MonsterXia/scrcpy-plus/pull/362)。 |
| 2026-12-12 | 共享目录非运行时文件 / `bd2aa676` 加七份重写 | [快照检查、41 项输出对照和目录选择验收](echo-shared-runtime.md#清理复验) | 工作区原样匹配已清零。仍需核准其他材料及正式包。 |
| 2026-12-12 | Echo 共享入口与样式 / `bd2aa676` | [7 份候选、双语界面与生产构建](echo-shared-runtime.md) | 工作区验证通过。合入后在正式包复查来源与声明。 |
| 2026-12-01 | Echo 鸿蒙 HiLog / `87e36e54` | [109 项来源、会话回归与 ASAR 署名](echo-migration.md) | [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159) 合入 `34bd4eb9`。待用两台授权设备验证断连、关闭与重开。 |
| 2026-12-01 | 桌面右键菜单 / `87e36e54` | [主进程 IPC、来源映射与 Windows 原生菜单验收](desktop-context-menu-migration.md) | [#162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 合入 `33995242`。renderer 菜单桥的后续合入与验证见 [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169)。 |
| 2026-12-12 | 跨平台来源核查 / `bd2aa676` | [18 份归档、双版本 WDA 和 Android 重放](mit-source-audit.md) | 来源差异已登记。按组件处理剩余授权和声明，尚未进行正式发行验收。 |
| 2026-12-01 | hdckit 设备发现 / `87e36e54` | [设备列表、跟踪事件与 Windows 验证](hdckit-migration.md) | [#153](https://github.com/MonsterXia/scrcpy-plus/pull/153) 合入 `dc324072`。握手与连接层后续由 [#172](https://github.com/MonsterXia/scrcpy-plus/pull/172) 合入，真机拔插待验。 |
| 2026-12-01 | Luna 通知组件 / `87e36e54` | [组件契约、图标与 Windows 实窗验证](luna-migration.md) | [#163](https://github.com/MonsterXia/scrcpy-plus/pull/163) 合入 `e196a843`。本批覆盖通知组件及其样式。 |
| 2026-12-01 | Licia 平台检测与类型标签 / `87e36e54` | [六个模块、生成入口与常规及 fallback 回归](licia-platform-migration.md) | [#164](https://github.com/MonsterXia/scrcpy-plus/pull/164) 合入 `5282d0a5`。其他模块按调用方继续拆批。 |
| 2026-11-30 | 首批联合候选，基线 `61af919` | macOS arm64 开发构建、中英文 Electron 模拟界面通过。候选应用测试 1,399 项通过，Licia 两模式各 606 项通过、4 项 pending。USB 助手 50 项单测通过，已配对 iPhone 返回 261 个应用、14 个媒体根目录条目及可用 WDA。随后恢复 F12 桥接、拆分打包入口后相关测试 53 项通过。 | 代码位于独立支线。按首个批次隔离验证 HDC，Windows、USB 写操作及首次配置仍待真机验收。 |
| 2026-11-30 | 端口映射单组件分支 `codex/mit-hdc-ports` | 从该分支单独导出的源码执行当时的三组端口测试，40/40 通过。 | 该阶段结果已由下方真机记录补齐。 |
| 2026-11-30 | 主干恢复核对，基线 `61af919` | macOS arm64 使用完整 Xcode 工具链和现有未签名 WDA IPA 执行 `npm run build` 成功。暂存目录包含原 AirPlay 接收器与 USB 助手；运行 `SCRCPY_PLUS_NATIVE_TEST=1 node --test test/release-pack.test.cjs test/plus-airplay-native.test.cjs`，10/10 通过。 | 主干仅增加维护文档。未生成或发布新安装包，本轮未做 Windows 构建。 |
| 2026-11-30 | 鸿蒙端口映射 `922d889` | macOS 27.2.1 arm64、HDC 3.1.0b、HarmonyOS 7.0.0.111。六个桌面 IPC 和 CLI 各完成 32 字节正反向回环；两次清理后原有两条映射逐条一致。定向 42/42，全量应用 1,397 通过、2 跳过。 | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入 `8e48309`。 |
| 2026-11-30 | 鸿蒙端口映射复审 `db9aa9b` | 独立审查确认六个通道、方向、错误及清理契约。注入重复派发时，新断言按预期失败。42 项定向通过，全量应用 1,397 通过、2 跳过。 | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 的四项必需 CI、WDA 构建和 Sourcery 复审全部通过。合入 `8e48309`。 |
