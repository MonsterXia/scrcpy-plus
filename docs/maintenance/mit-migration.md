# Scrcpy Plus 的 MIT 迁移与安装包来源核对

**迁移进行中。** 本文保存历史来源与制品清单。项目目标是以 MIT 为主许可，保留第三方适用条款。公开源码和桌面产品分开验收，以[长期手册的当前进度](mit-runbook.md#当前进度)及[六项并行任务](mit-runbook.md#六项并行任务)为准。Windows x64 和 macOS arm64 的目标包仍须排除强 copyleft 组件，保留 Android、HarmonyOS 和 iOS USB 的应用内配置与连接流程。无线 AirPlay 可移除。项目维护方已说明没有 Echo 或 electron-share 的改许可权。历史制品沿用当时的条款。

下文用两个固定版本便于复核。源码清单对应 `61af91900d2e5c426c2e17db8affb406bd74b75b`，历史安装包按下方三份附件的 SHA-256 核验。当时的构建提交记录在[发行证据](../releases/1.0.5-dev.5-evidence.json)中。当前标签 `v1.0.5-dev.5` 指向 `8c6d9b5`，它与发行构建提交对应同一份源码树。可用 `git rev-parse 'v1.0.5-dev.5^{tree}'` 复核树 ID `9ea106e3ee33318a86ceec173fd27de7279644db`。工作区中的删除、替换、MIT 文件头和打包配置需在新的成品上另行验收。保留历史署名；贡献记录、公司字段以及单一提交作者都不能证明某人有权替所有相关权利人重新许可。[发行与校验记录](../releases/prereleases.md#v105-dev5)

## 组件支线的候选实现（2026-11-30）

下表描述本地支线 `codex/mit-component-candidates`。主干中的实际状态按[长期 Runbook](mit-runbook.md)登记。根 `LICENSE`、桌面包与独立 CLI/MCP 暂用原 AGPL 声明。候选实现的 MIT 文本在支线的 `LICENSES/MIT.txt`。调用这些模块的桌面应用仍包含 Echo 和共享窗口代码。

| 范围 | 新实现和用途 |
| --- | --- |
| 界面素材 | `src/renderer/icon` 的 44 个 SVG、`script/generate-ui-icons.mjs` 和生成的 CSS，另有 `src/renderer/assets/default-icon.svg`。Windows 文字使用系统字体。原 icon-share、内嵌 WOFF、上游默认应用位图和 MiSans 已从开发树移除。 |
| Electron 桥接 | `src/share/preload/{main,node,preload,util}.ts`。依据调用通道和黑盒验证重写。 |
| 共用逻辑 | `src/share/common/{i18n,log,util}.ts`、其英文及简体中文词表、`src/common/util.ts`、`src/share/main/lib/{language,theme}.ts`。其他共享源码仍按下方基线逐项追溯。 |
| 鸿蒙端口映射 | `src/main/lib/hdc/port.ts`。桌面 IPC 使用 hdckit 公开接口，自动化按请求绑定设备，分别处理正反向清单、建立与移除。 |
| iOS USB | `native/ios-device/usb_services.py`。独立实现 USB 选择、配对 TLS、plist 服务、安装代理、配置描述文件读取与 AFC 文件传输。接入现有助手的 WDA 探测、inspect、应用列表、IPA 安装/卸载、临时文件恢复、媒体目录和共享文稿浏览。原 `device.py`、`workspace.py` 仍有旧实现、GPL 导入和调用。 |
| 安装包 | `script/lib/installer-license.mjs` 在显式 MIT 候选或已声明 MIT 的桌面打包时检查暂存目录中的桌面包许可、后端清单、iOS 签名器的根包声明、已识别的 Python 组件和 x264/x265 DLL。来源核对仍需覆盖冻结应用内部、安装器外壳和嵌套原生依赖。 |

在候选支线上，无线 AirPlay 已离开设备发现、桌面界面、CLI/MCP 启动、原生构建及安装包资源路径。打包规则额外排除旧 AirPlay 文件和 node-usb 所附的 libusb 示例。USB 助手构建排除 PyAV。Linux、Windows 和 Electron 底层的其他 FFmpeg 组件须按各自构建继续核对。

macOS arm64 真机验证使用构建后的自包含助手，已配对 iPhone 返回 261 个应用、14 个媒体根目录条目和可用的 WDA 状态。源码助手还通过 House Arrest 读取了一个允许文件共享的应用文稿目录。IPA 写入、安装/卸载和清理通过模拟设备验证。此轮未在手机上变更应用、证书、开发者镜像和账号，也未执行 Windows 安装验收。

USB 余项包括开发者镜像获取与挂载、RSD/CoreDevice/DVT 启动和恢复，以及进程、日志、网页检查服务。需在两个桌面平台核验首次使用、受信任配对、签名、七天续签及 USB 投屏。Echo 和 electron-share 的剩余代码需要继续替换。独立 CLI/MCP 随包分发了 CLI、MCP 两个入口和第三方代码。切换该发行单元的许可前，按两个入口的实际打包输入核对自有实现和第三方声明。

## Echo 文件沿革

本仓 `git rev-parse 741a725^` 指向 Echo 的 `2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b`；之后的本仓 PR #1 合入了触摸坐标修改。`git show 2b1439f:package.json` 声明 AGPL-3.0，`git show 2b1439f:LICENSE` 留存原文。下面逐路径登记该提交的 109 个条目；96 个同名路径中，18 个 blob 完全相同，78 个内容发生变化。另有 11 个普通文件从该路径消失，2 个 gitlink 后来转成了跟踪目录。路径变化的文件和图片要查差异或创作记录；相同文件中的惯用配置、许可证本文等也要按实际内容判断。[Echo 上游提交](https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b) · [Echo 当时的许可](https://github.com/liriliri/echo/blob/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b/LICENSE)

以下表格中，目录与反引号中的每个文件名拼接即为完整路径。`相同`、`变动`、`移除` 均为两次 Git 树的比较结果。对变动文件优先检查上游行、历史重构和后续的独立替换证据。对已移除的旧文件查代码流向。

| 目录 | 相同 | 变动 | 移除或转成目录 |
| --- | --- | --- | --- |
| 根目录 | `.prettierrc.json`、`LICENSE`、`eslint.config.js`、`tsconfig.json`、`tsconfig.node.json` | `.gitignore`、`CHANGELOG.md`、`README.md`、`index.html`、`package.json`、`vite.config.ts`、`vite.main.ts`、`vite.preload.ts` | `.gitmodules` |
| `.github` | `FUNDING.yml` | — | — |
| `.github/workflows` | — | `build.yml` | — |
| `build` | — | `icon.ico`、`icon.png` | — |
| `script` | — | `build.mjs`、`pack.mjs`、`resources.mjs` | — |
| `src` | — | — | `share` |
| `src/common` | `theme.json`、`theme.ts` | `types.ts`、`util.ts` | — |
| `src/common/langs` | — | `zh-CN.json` | — |
| `src/main` | — | `index.ts` | — |
| `src/main/lib` | — | `hdc.ts`、`menu.ts`、`store.ts` | — |
| `src/main/lib/hdc` | — | `base.ts`、`bundle.ts`、`hilog.ts`、`port.ts`、`shell.ts`、`uitest.ts`、`webview.ts` | — |
| `src/main/window` | — | `main.ts`、`screencast.ts` | — |
| `src/preload` | `index.ts` | `main.ts` | — |
| `src/renderer` | `icon.json`、`luna.scss`、`theme.scss` | `icon.css`、`main.scss`、`main.tsx` | `icon` |
| `src/renderer/assets` | `default-icon.png` | `icon.png` | — |
| `src/renderer/lib` | — | `util.ts` | — |
| `src/renderer/main` | — | `App.tsx` | `App.module.scss` |
| `src/renderer/main/components/application` | — | `Application.module.scss`、`Application.tsx`、`BundleInfoModal.module.scss`、`BundleInfoModal.tsx` | — |
| `src/renderer/main/components/common` | `Copyable.module.scss`、`Copyable.tsx` | `loading.tsx` | — |
| `src/renderer/main/components/hilog` | — | `Hilog.tsx` | — |
| `src/renderer/main/components/layout` | — | `Detail.module.scss`、`Detail.tsx`、`Layout.module.scss`、`Layout.tsx`、`Screenshot.module.scss`、`Screenshot.tsx`、`Tree.module.scss`、`Tree.tsx` | — |
| `src/renderer/main/components/overview` | — | `Overview.module.scss`、`Overview.tsx`、`PortMappingModal.module.scss`、`PortMappingModal.tsx`、`RemoteControllerModal.module.scss`、`RemoteControllerModal.tsx` | — |
| `src/renderer/main/components/process` | — | `Process.module.scss`、`Process.tsx` | — |
| `src/renderer/main/components/screenshot` | — | `Screenshot.module.scss`、`Screenshot.tsx` | — |
| `src/renderer/main/components/shell` | — | `Shell.module.scss`、`Shell.tsx`、`Term.module.scss`、`Term.tsx` | — |
| `src/renderer/main/components/toolbar` | — | — | `Settings.tsx`、`SettingsModal.module.scss`、`SettingsModal.tsx`、`Tabs.module.scss`、`Tabs.tsx`、`Target.module.scss`、`Target.tsx`、`Toolbar.module.scss`、`Toolbar.tsx` |
| `src/renderer/main/components/webview` | — | `Webview.module.scss`、`Webview.tsx` | — |
| `src/renderer/main/lib` | — | `util.ts` | — |
| `src/renderer/main/store` | `application.ts`、`layout.ts`、`process.ts` | `index.ts`、`settings.ts` | — |
| `src/renderer/screencast` | — | `App.tsx`、`store.ts` | — |
| `src/renderer/screencast/components` | — | `Screencast.module.scss`、`Screencast.tsx`、`Toolbar.module.scss`、`Toolbar.tsx` | — |
| `src/renderer/screencast/lib` | — | `ScreencastClient.ts`、`util.ts` | — |

### 跨文件、资产与共享目录

- `eff5807` 同时调整了原 App、Overview 并引入 `src/renderer/main/components/workspace/{Workspace.tsx,Workspace.module.scss,DeviceSwitcher.tsx,Panel.tsx,Panel.module.scss}`。`db27331` 把设置迁入 `settings/SettingsContent.{tsx,module.scss}`。`f13c952` 删除旧工具栏九个文件及 `App.module.scss`，同时修改了 Workspace、DeviceSwitcher、终端及弹窗。迁移审查要查看上述新位置及调用者，按差异确定哪些内容需要独立实现。
- 对基线 `src`（共享与图标子树单列）、`script`、`.github` 及根构建配置的 297 个文本文件，逐文件执行下方的 blame 命令。新增路径也得到来自 Echo 边界的行归属，包括 `.github/workflows/update-acceptance.yml` ← `.github/workflows/build.yml`（2 行），`src/main/lib/hdc/onlineBundleInfo.ts` ← `bundle.ts`（1），`src/renderer/main/components/application/ApplicationActions.tsx` ← `BundleInfoModal.tsx`（2），`workspace/Workspace.module.scss` ← `overview/Overview.module.scss`（6），`src/renderer/native-mirror/App.tsx` ← `application/Application.tsx`（1），`src/renderer/native-mirror/Toolbar.tsx` 及 `src/renderer/screencast/components/ToolbarToggle.tsx` ← `screencast/components/Toolbar.tsx`（各 2）。短匹配常来自导入、配置或样式，须看原行。blame 会漏掉改名后重写、拆分和手工移植，也可能匹配独立生成的通用内容。任何未出现的文件都还需要独立来源依据。
- `src/renderer/assets/default-icon.png` 的 blob 与 Echo 相同，来源可追到 `7db88b5`。应用入口图标 `build/icon.{png,ico}`、渲染器 `assets/icon.png` 的替换有 `61e43b0` 和设计资产记录。默认应用图标需单独替换或确认其素材授权。`src/renderer/icon.css`、`src/renderer/icon.json` 及编译后的 CSS/字体与 SVG 一起核查，变更文件名仍可能保留原字形。[应用图标设计记录](../design/scrcpy-plus-icon/README.md)
- Echo 的两个子模块固定为 `liriliri/electron-share@f9898acb070bbadb7d9b9ea2b72ec2e40c26e943` 和 `liriliri/icon-share@b463613b5ad5829131ab73268cfdc8910869a1d5`。`3d0720b` 把源码导入工作树。仓库来源说明记录两个快照都没有独立 LICENSE。公开仓库和保留署名未提供改授 MIT 的依据。没有另行授权时，根据本项目公开的行为契约独立实现或使用条款明确的替代品；逐批记录规范、实现者、借用的第三方材料、来源及测试。[导入记录](dependency-sources.md) · [未附许可的开源托管项目](https://choosealicense.com/no-permission/)
- 在 `61af919`，`src/share` 有 68 个跟踪文件。其中 61 个路径已在导入提交出现（包含 MiSans 字体）；原 `renderer/components/loading.tsx` 后来移除。后加的 7 个为 `renderer/dialog/{ConfirmDialog.tsx,Dialog.module.scss,Dialog.tsx}` 与 `renderer/tool-window/{ToolConfirm.tsx,ToolWindow.module.scss,ToolWindow.tsx,tokens.scss}`。逐一核对这些新增文件及直接/间接消费者。四个 preload 桥接、主进程窗口/IPC、更新器、本地化、菜单、store、通用 renderer 和终端/进程/视频窗口均有实际调用；只替换入口会留下共享实现。导入的图标目录及基线目录各 137 个条目，逐一映射可用下列命令。`MiSans-Regular.ttf` 和品牌标记各有独立的资产权利，品牌图案登记在 `vendor/manifest.json` 的 Simple Icons 11.15.0 (CC0) 条目，商标使用另核。

在仓库根目录可复现清单、历史移动及指定文件的行来源：

```sh
git ls-tree -r 2b1439f
git diff --raw --no-abbrev --no-renames 2b1439f 61af919
git log --full-history -m -M -C --name-status 2b1439f..61af919 -- src script .github
git show --find-renames eff5807 db27331 f13c952 -- src/renderer/main
git blame -w -M -C -C --line-porcelain 2b1439f..61af919 -- src/renderer/main/components/workspace/Workspace.module.scss
git show 2b1439f:.gitmodules
git ls-tree -r 3d0720b -- src/share src/renderer/icon
git diff --name-status -M 3d0720b 61af919 -- src/share src/renderer/icon
git diff --name-status 61af919 -- src/share src/renderer/icon
```

## 已解包的制品

从本地留存的发行附件重新计算 SHA-256，与发行记录一致。使用 7-Zip 列出 DMG 和 NSIS 内层 `$PLUGINSDIR/app-64.7z`，读取实际 `app.asar` / `app.asar.unpacked`、iOS 助手 PYZ 目录、Python METADATA、Rust notices、WDA IPA、CLI tar 包。下面是识别到的来源及阻断项；无逐文件许可或编译映射的项目保留待核状态。

| 附件 | SHA-256 | 直接观察 |
| --- | --- | --- |
| macOS arm64 DMG | `4af31579a0f94495e4522665b955ea058707407420b258831b6a1441cf786e14` | app.asar 收录 13 个 USB `.node` 路径；iOS manifest 7299 项，90 份 `.dist-info/METADATA`，PYZ 3128 个模块条目。 |
| Windows x64 EXE | `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46` | app.asar 收录 12 个 USB `.node` 路径；iOS manifest 7371 项，89 份 METADATA，PYZ 3149 个模块条目。 |
| 独立 CLI/MCP tgz | `1057b6c194314a45a26153048c592cfc680bd97f58a5b08320c8ecb68a1ffe6e` | 7 个文件，含 `index.cjs`、`mcp.cjs`、AGPL-3.0 package.json/许可证和第三方声明。 |

### 各生态与随包资源

| 成分 | 固定来源与实际分发证据 | 迁移处理 |
| --- | --- | --- |
| 桌面和 CLI/MCP | 两端 app.asar 的根包均标 AGPL-3.0，并含打包后的 main/preload/renderer、MiSans、第三方声明。CLI 声明列出 `@modelcontextprotocol/{server,core}@2.4.0`（上游 Apache-2.0/MIT 分文件过渡）及 `zod@4.6.7`。 | 分别核对应用和 CLI 的源文件、共享类型与构建输入，保留 SDK 的实际条款和署名。用 Vite/Rollup、CLI 打包器的输入清单关联输出；已有 notices 未枚举每个 bundle 模块。 |
| npm、Luna 和 HDC JS 客户端 | 根锁文件基线共 761 个 package 条目（含根、链接、开发工具）。18 个本地包包括 hdckit 0.12.1、Licia 1.49.0 及 16 个各自锁版的 Luna 包；`vendor/manifest.json` 有 gitHead、原包 integrity 及文件哈希，各包附 MIT。 | 历史分发保留三库各自的许可、署名和修改记录。目标版本独立重写三库及 Echo 的派生实现，按[四项上游重写验收](mit-runbook.md#四项上游重写验收)关闭。其他 npm 输入按实际模块图核对来源与声明。 |
| Android USB | `vendor/tango/SOURCE.json` 记录 9 个 MIT 包。两端 app.asar 还含 `usb@2.19.1`、`node-addon-api@8.9.2`、`node-gyp-build@4.8.4`、`@types/w3c-web-usb@1.0.14`（均 MIT），以及 libusb 的源码、跨架构预构建和 LGPL-2.1 测试 shim。核心 libusb 头标 LGPL-2.1-or-later。 | **两端均收录 `node_modules/usb/libusb/examples/{ezusb.c,ezusb.h,fxload.c}`，三个文件头均为 GPL-2.0-or-later。** 裁去例程及多余测试/预构建，解包重查。保留目标平台 USB binding，确定 libusb 链接方式并履行相应 LGPL 源码、修改/重新链接等条件；保留直连和已有 ADB 服务兼容流程。 |
| Android 设备端 | `resources/android/scrcpy-server` 由 `vendor/scrcpy-server` 的 Genymobile 3.3.3 (`e5e58b1b`) 加仓库补丁构建，随附 Apache-2.0 与 SOURCE。 | 保留原许可、适用 notices 及修改记录，核对 DEX/JAR 实际输入。 |
| HarmonyOS | 两包均含 HDC、`libusb_shared`、Hypium `uitest_agent_v1.1.0.so` 和 6 个 HOScrcpy 设备库。`script/resources.mjs` 的 HDC 与 UITest 下载指向 `liriliri/electron-resources/master`；UITest README 指向华为 Hypium。hdckit 的导入表也列出 agent 哈希。HOScrcpy 清单固定 v1.0.16-beta 下 SDK 1.0.18-beta 的 JAR 和六个 ELF，仓库附有带占位署名的 MIT 文本，上游 JAR 未提供原生实现源码或各库单独条款。 | HDC/libusb、华为 agent、HOScrcpy 各自确认二进制与源码/再分发授权映射，固定供应链哈希，保留实际条款；避免以 hdckit 的 MIT 推断其携带的原生二进制。保留 HDC 控制、输入及投屏回退，无法证实授权的资源须先找到等效的内置实现。 |
| 无线 AirPlay | 两个 dev.5 安装包均有 `resources/airplay/plus_airplay.node`。基线 `native/airplay/CMakeLists.txt` 编入 `FDH2/UxPlay@b1be2bd2` 及 playfair（GPLv3），并链接 libplist、OpenSSL 等。llhttp 附 MIT。libplist 固定 `fe3dc34d`，随源有 COPYING 和 COPYING.LESSER，各文件适用范围按实际代码核对。 | 允许整条无线接收链退出目标包；删除入口和构建依赖后，从两个干净安装器检查陈旧资源和二进制。 |
| iOS USB 设备助手 | `native/ios-device/requirements.lock` 与 `script/build-ios-provisioning.mjs` 固定冻结规则；两端 PYZ 均实际含下表 11 个 GPL 家族模块及条款冲突的 remotezip2。应用内的发现、挂载、WDA 和设备服务调用依赖该助手。 | 以授权明确的实现替换设备服务；仍需随包，无需用户安装 Python、设备工具或手动启动代理。去掉无线模块无法解决此项。 |
| iOS 签名 | `native/ios-sign/Cargo.{toml,lock}` 固定根助手 0.1.0（声明 AGPL-3.0）、isideload 0.5.2 (`326e5622`，MIT) 和 idevice 0.1.68。两端 `ios-sign[.exe]` 在包内，Rust notices 各列 388 个元数据条目。 | 单独核对根助手各段授权。apple-codesign-quick 0.1.0 声明 LGPL-2.1-or-later，需按目标与实际静/动态链接方式落实源码/重新链接要求。r-efi 5.3.0 / 6.0.0 声明 MIT OR Apache-2.0 OR LGPL-2.1-or-later，可就实际使用选择 MIT 等分支。cargo metadata 会列出目标/构建依赖；应按平台 target、features、link map 和实际二进制核对。 |
| iOS Runner | 两端 `WDA.ipa` 同 SHA-256 `4572ef383e32b57e9a21cc3ff11fa5c6eaf202138b23e71bb3bfe41a5c33dc12`。来自 droidrun/WebDriverAgent `8ce9d6f5` 加补丁，附 Facebook BSD 三条款。包内可见 Runner、WebDriverAgentLib、广播扩展，以及 `Testing.framework`、`libXCTestSwiftSupport.dylib`。 | 单独核对 App 内 Xcode/Apple 组件的适用 SDK、版本和分发条款及其他源码内嵌依赖。保留用户通过应用完成签名、安装/续签、USB WDA 控制及 ReplayKit。 |
| Electron 与封装器 | 锁定 Electron 45.0.0。Windows 包含 FFmpeg、DXC、SwiftShader、Vulkan 等原生 DLL，macOS 包含 Electron Framework 和 libffmpeg.dylib。Windows 的 LICENSES.chromium.html 有 500 项标题，包括 FFmpeg 可选 GPL 构建、JSZip 的 MIT/GPLv3 双许可、ISimpleDOM 的 MPL/GPL/LGPL 多许可、DXC 的 autoconf 文件。NSIS 外层还含 System、UAC、StdUtils、nsDialogs、nsExec、nsis7z、WinShell 插件及卸载器。 | 索取对应 Electron 构建参数和各平台实际输入，确认 FFmpeg 的 GPL 可选部分是否编入、选定多许可分支、分别履行 LGPL/MPL 等条款。按精确版本审查 NSIS 插件、系统运行时、符号/打包脚本例外及原生库。仅存在许可文本也可能来自未编入的工具。 |

### Python 和原生库的逐项结果

下列标识取自已解包发行附件内的 `License-Expression`，或 wheel 的 `License`、分类器与随附文本。两个助手的内嵌 PYZ 均含下列 11 个模块，含 Windows 通常不会执行的 ioregistry；其版本/分类器可在 macOS METADATA 和锁文件核对。对应的版本都在 dev.5 的 requirements.lock 中。

| 发行名与版本 | 内嵌模块 / 授权证据 |
| --- | --- |
| pymobiledevice3 11.57.1 | `pymobiledevice3`，GPL-3.0-or-later 表达式 |
| pmd-net-addr 0.0.3 | `pmd_net_addr`，GPL-3.0-or-later 表达式 |
| pmd-net-proto 0.0.3 | `pmd_net_proto`，GPL-3.0-or-later 表达式 |
| pmd-pytcp 0.3.9 | `pmd_pytcp`，GPL-3.0-or-later 表达式 |
| developer_disk_image 0.3.0 | `developer_disk_image`，GPLv3+ 分类器；冻结目录还含该包的 Python 源文件 |
| ioregistry 0.0.6 | `ioregistry`，GPLv3+ 分类器与 GPLv3 文本 |
| ipsw-parser 1.9.1 | `ipsw_parser`，GPLv3+ 分类器与 GPLv3 文本 |
| opack2 0.2.0 | `opack2`，GPLv3+ 分类器与 GPLv3 文本 |
| pycrashreport 2.0.0 | `pycrashreport`，GPLv3+ 分类器与 GPLv3 文本 |
| pygnuutils 0.1.1 | `pygnuutils`，GPLv3+ 分类器与 GPLv3 文本 |
| pyiosbackup 0.2.4 | `pyiosbackup`，GPLv3+ 分类器与 GPLv3 文本 |

还须处理以下二进制和许可差异：

- **Windows 特有的编解码器。** Python 包 `av@19.0.2` 声明 BSD-3-Clause，实际 `device/_internal/av.libs/` 有 23 个 DLL，含 `libx264-165-0f71f37cf3f3ee0e2ecac2b06829e9ff.dll` 和 `libx265-ee9d492f3fb55d0a3b564bb1bf4f6822.dll`。对应 avcodec 的构建参数字符串含 `--enable-libx264 --enable-libx265 --enable-version3`，同时有自报 LGPL 的字符串。x264/x265 有 GPL 发行条款；没有适用于这些文件的其他许可凭据。应移除这两个库及依赖它们的构建，使用精简的内置编解码路径。这里的 FFmpeg 与 Electron 自带的另一份 `ffmpeg.dll` 应分别核对。[FFmpeg 的授权说明](https://ffmpeg.org/legal.html) · [x265 上游的授权选项](https://x265.readthedocs.io/en/master/introduction.html)
- Windows 还带有 `pywin32@312`、`colorama@0.4.6`、`lzfse@0.4.2.post1`；这些以及 av 没有在根 Python requirements.lock 中显式固定。macOS 则另有 `apple-compress`、`ioregistry`、`loguru`、`pexpect`、`ptyprocess` 的 dist-info。逐平台生成锁及真实文件清单才能覆盖可选依赖、加载器 DLL 与预构建库。
- `remotezip2@0.0.2` 的两个 PYZ 均有模块，METADATA 的 License 为 GPLv3 文本，Classifier 及随包 LICENSE 写 MIT。`pytun-pmd3@3.0.3` 的分类器为 GPLv3+，License 字段和文件为 MIT。两处冲突都需按固定版本追溯 fork、修改、原始文件与明确授权，或者随旧助手退出。矛盾字段不能当作可任选的双许可。
- `pylzss@0.3.9` 为 LGPL-3.0-only，`certifi@2026.10.23` 为 MPL-2.0。`cryptography@50.0.2` 声明 Apache-2.0 OR BSD-3-Clause。分别检查原生扩展、CA 数据与代码。Mac 的 `readline.cpython-313-darwin.so` 经 `otool -L` 显示链接系统 libedit，不能仅凭文件名判断为 GNU Readline。
- `PyInstaller@6.22.3` 有针对生成应用的 bootloader 分发例外和按文件适用的 Apache-2.0 部分；`pyinstaller-hooks-contrib@2026.10` 也要按其 LICENSE 中的普通 hook / runtime hook 范围核对。例外只涉及相应工具代码；Python 模块自身条款仍适用。Windows `av.libs` 内的 libgcc、libstdc++ 等应按精确构建和 GCC Runtime Library Exception 的适用条件单独记录。[PyInstaller 的许可说明](https://pyinstaller.org/en/stable/license.html)
- 私有/厂商资源还包括 Xcode 随 Runner 嵌入的测试运行时、Windows SDK 组件、系统 USB 服务、开发者磁盘映像的取得过程、字体与品牌标记。对每个实际随包文件留存来源、版本、哈希及具体再分发覆盖范围，区分用户设备上提供的运行时和安装器自身携带的副本。

### 重查任一候选安装包

在空目录解包，先校验附件哈希，再按如下路径枚举。命令里的 `WIN_EXE`、`MAC_DMG` 和 `CLI_TGZ` 指分别下载的三个文件的绝对路径。解析归档不运行安装器或助手。

```sh
shasum -a 256 "$WIN_EXE" "$MAC_DMG" "$CLI_TGZ"
7zz x "$WIN_EXE" '-owin-outer' '$PLUGINSDIR/app-64.7z'
7zz x 'win-outer/$PLUGINSDIR/app-64.7z' '-owin'
7zz x "$MAC_DMG" '-omac'
tar -tzf "$CLI_TGZ"
tar -xOzf "$CLI_TGZ" package/THIRD_PARTY_LICENSES.txt
```

使用与旧助手版本一致的 PyInstaller Python 环境，可输出两端的完整 dist-info、实际 PYZ 模块和 manifest 文件/哈希，逐项核对 notices 中的 Cargo 元数据及 WDA 嵌套库。macOS 代码签名会改变部分 Mach-O，清单中的资源哈希对应构建阶段；签名后仍需对最终归档取哈希。

```python
from email.parser import BytesParser
from pathlib import Path
from zipfile import ZipFile
import json
import re
from PyInstaller.archive.readers import CArchiveReader

for root in [Path("win"), Path("mac")]:
    ios = next(root.rglob("ios-provisioning/manifest.json")).parent
    helper = ios / "device" / ("ios-device.exe" if root.name == "win" else "ios-device")
    archive = CArchiveReader(str(helper)).open_embedded_archive("PYZ.pyz")
    print(root, "PYZ", sorted(archive.toc))
    for metadata in sorted((ios / "device/_internal").glob("*.dist-info/METADATA")):
        m = BytesParser().parsebytes(metadata.read_bytes())
        print(m["Name"], m["Version"], m["License-Expression"], m["License"],
              [s for s in m.get_all("Classifier", []) if s.startswith("License")])
    print(json.loads((ios / "manifest.json").read_text())["files"])
    notices = (ios / "THIRD_PARTY_NOTICES.txt").read_text()
    print(re.findall(r"^\S+ [\w.+-]+ — .+$", notices, re.M))
    with ZipFile(ios / "WDA.ipa") as ipa:
        print(ipa.namelist())
```

在仓库依赖环境中用 `@electron/asar.listPackage(path)` 列出每份 app.asar 的全部逻辑路径，`extractFile(path, 'package.json')` 和 `extractFile(path, 'THIRD_PARTY_NOTICES.txt')` 可查内置声明；保留旁边的 app.asar.unpacked 才能读取标记为 unpacked 的文件。用最终 EXE 外层以及两个完整应用的实际文件树补齐非 ASAR DLL、Mach-O、ELF、安装器插件、媒体/字体和嵌套归档。在这些输入上生成每平台可对比的组件名、精确版本、哈希、上游地址、许可选择、例外及 notices 清单。

### 安装包预检中的 iOS 签名器

在基线 `3580fe5a` 的 macOS arm64 工作树中，使用已准备的 dev.5 桌面暂存目录复验。其 `resources/ios-provisioning/THIRD_PARTY_NOTICES.txt` 明确登记 `scrcpy-plus-ios-sign 0.1.0 — AGPL-3.0`，原有候选检查只报告桌面和冻结 Python 等阻断。更新的预检会同时报告签名器，并保留原有诊断。预检读取暂存资源中 Cargo 生成的根包声明，适用于 Mac 的 `ios-sign` 和 Windows 的 `ios-sign.exe`。普通 AGPL 桌面打包沿用原流程。

运行 `node --test test/release-pack.test.cjs` 可复验两种文件名、CRLF、依赖和 WDA 声明隔离、缺少根包声明，以及暂存目录中留有签名器但清单没有登记的情形。这里的 Windows 路径由夹具覆盖。完整签名、安装包内的实际授权和替代条款仍按[签名器组件记录](ios-signing-migration.md)验收。

### 冻结助手清单漏项与实际打包输入

2026-12-02，在 macOS arm64 以 `6775a30d` 为基线，校验公开 dev.5 DMG、NSIS 及两份助手 manifest 的 SHA-256，分别与[发行记录](../releases/1.0.5-dev.5-evidence.json)和[原生清单](dev5-native.tsv)一致。从两端的 `ios-provisioning/device/_internal` 各取 `pymobiledevice3-11.57.1.dist-info/METADATA`、`pymobiledevice3/lockdown.py`、`remotezip2-0.0.2.dist-info/METADATA` 和 `pytun_pmd3-3.0.3.dist-info/METADATA`。Windows 另取清单所列的 libx264、libx265 两个 DLL。

| 输入 | 复验方法与结果 |
| --- | --- |
| 清单漏项 | 两个隔离的暂存目录仅放上述样本、MIT 测试包声明、空后端表及 `{"files":[]}` 助手清单。旧预检两端都放行。以 `script/pack.mjs` 的公共 `extraResources` 配置调用锁定的 electron-builder 的 `getFileMatchers`、`copyFiles`，Mac 4 件、Windows 6 件均与安装包内样本逐字节相同。新预检分别报出 3、5 个去重的阻断项。 |
| 本地 dev.5 完整桌面暂存目录 | 在原样目录对照两版预检，均报桌面、签名器、11 个受限 Python 包和 2 个声明冲突的 wheel。在隔离目录对其中 4 份样本重复漏项试验，新预检报出同样 3 项。 |
| 回归入口 | `node --test test/release-pack.test.cjs`。同时检查旧清单中的两种路径分隔符、大小写、原目录、精确 wheel 版本、两个 DLL、重复命中和目录链接环。扫描链接本身的名称，只递归普通目录。Windows junction 分支在 Windows 运行该命令时执行。 |

下一步在同一候选提交的 Windows x64 与 macOS arm64 成品中核对实际文件、PYZ 和随包 notices。本次 Windows 样本取自历史 NSIS，在 macOS 上解包与复验。

### 同一提交的已安装 iOS 助手清点

2026-12-03，从已合入的 `b4ad1c69` 取产品源码，`ab8915a5` 增加只读清点工具，`0288bcec` 在两端安装检查中调用它。Windows x64 的 NSIS 和 macOS arm64 的 ad-hoc DMG 均由最后这个提交构建。在托管 runner 上分别从 dev.5 升级，读取安装后的助手，两端安装与启动检查成功。两台 runner 各自通过全部 12 项安装包预检回归，Windows 原生覆盖 junction。两份原始清点及安装器、助手和随包材料的哈希见[成品记录](ios-helper-inventory-0288bcec.json)和[双平台运行](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46850923595/attempts/2)。

| 已安装助手 | Windows x64 | macOS arm64 |
| --- | --- | --- |
| PYZ 条目总数 | 3157 | 3147 |
| 已知 11 个受限导入根 | 全部命中。10 个有 METADATA，11 个有 notices 版本行 | 全部命中。11 个均有 METADATA 和 notices 版本行 |
| `ioregistry` | 7 个 PYZ 条目，缺少相邻的 METADATA，notices 中有 0.0.6 | 7 个 PYZ 条目，METADATA 和 notices 均为 0.0.6 |
| 两个声明冲突的 wheel | `remotezip2` 1 个、`pytun_pmd3` 5 个 PYZ 条目。METADATA 与 notices 分别为 0.0.2、3.0.3 | 与 Windows 相同 |
| PyAV（`av`） | 0 个 PYZ 条目，仍有 19.0.2 的 METADATA 和 notices 版本行 | 0 个 PYZ 条目，未匹配到 METADATA 或 notices 版本行 |

同一提交的两端安装包仍有受限冻结模块。后续替换验收可对照本表逐项检查 PYZ、松散文件、wheel 元数据和 notices；Windows 的 DLL 与导入另见[媒体依赖检查](windows-ios-media.md)。

用构建助手的 venv（含锁定的 PyInstaller）运行下列命令。`HELPER` 是从 DMG 复制或由 NSIS 安装后的 `ios-provisioning` 目录，`INSTALLER` 是生成该目录的安装器。传入要核对的 Python 导入根名；下面这些包的发行名称与导入根名经短横线、下划线归一化后一致。

```sh
"$PYTHON" script/inventory-ios-helper.py "$HELPER" "$INSTALLER" \
  developer_disk_image ioregistry ipsw_parser opack2 pmd_net_addr pmd_net_proto pmd_pytcp \
  pycrashreport pygnuutils pyiosbackup pymobiledevice3 pytun_pmd3 remotezip2 av
```

`pyzModules` 按导入根计数，包含其子模块。`metadata` 列出 `device/_internal/*.dist-info/METADATA` 中匹配的发行名称对应的路径、版本与 SHA-256。`noticeVersions` 是在 `THIRD_PARTY_NOTICES.txt` 的 Python 依赖节中匹配到的整行版本文本，原许可正文也在同一节内。版本文本命中只作为定位材料，许可冲突的处置另见[两包溯源](ios-helper-dependency-provenance.md)。报告同时记录安装器、助手二进制、内嵌 PYZ、manifest 和完整 notices 的 SHA-256。

## 剩余工作与验收

以下是历史基线提出的验收范围，已完成批次和仍待处理的工作见[当前任务表](mit-runbook.md#待处理的许可事项)。

1. 以表中旧路径、跨文件命中和两个共享快照为起点，按自有新增、明确第三方许可、独立替换、待溯源分别登记到具体文件/片段。优先处理直接随包的主进程、preload、renderer、图标与字体。保留原始提交与授权，独立实现的证明应覆盖代码、测试输入和资产。将确有权授权的自有文件纳入明确 MIT 范围。
2. USB 替换按能力逐步对齐。Android 需要直连、已有 ADB 服务发现及断线重连，鸿蒙需要 HDC、UITest、初次配置、投屏与控制。iOS 需要发现/信任、USB 配对、设备开发者服务、签名与续签、WDA/ReplayKit 和当前对外提供的应用/文件/日志/进程/网页/端口功能。先用模拟后端验证旧接口，再在两平台干净安装和对应设备上验收；确实需要的系统确认与设备开发者模式沿用现有流程。
3. 从干净输出分别构建 Windows x64、macOS arm64 和独立 CLI/MCP。核对安装器外壳、ASAR 两层、所有 extraResources、冻结助手和嵌套 IPA 的最终内容；对每一项许可冲突、未知来源、弱 copyleft 义务及双许可选项给出可追溯处置。**历史 dev.5 已确认含多处强 copyleft；当前迁移候选尚无双平台无强 copyleft 的成品验收。**
