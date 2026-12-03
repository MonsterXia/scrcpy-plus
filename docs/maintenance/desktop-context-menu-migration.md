# 桌面与共享窗口：原生右键菜单 IPC

2026-12-01，基线为 `MonsterXia/scrcpy-plus` 的 master [#152](https://github.com/MonsterXia/scrcpy-plus/pull/152)，提交 `87e36e54`。[PR #162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 的实现提交 `1a64eb2` 只替换 `showContextMenu` 的主进程处理器。主进程、preload 和 renderer 的 45 个生产构建文件逐个比较，仅 `dist/main/index.js` 变化。桌面组件继续开放，整包沿用 AGPL-3.0。

## 构建输入与沿革

[逐文件清单](evidence/desktop-context-menu/sources.tsv)将 [Echo 的文件及移动线索](mit-migration.md#echo-文件沿革)、[electron-share 导入记录](dependency-sources.md)与三个正式 Vite 入口相连。[45 个文件的 SHA-256](evidence/desktop-context-menu/sha256.txt)对应本次 Windows 构建。`script/pack.mjs` 的 `files` 选择暂存目录中的 `main`、`preload`、`renderer`、LICENSE 和 notices。表中 `dist/` 后的路径对应预期 ASAR 内路径。本次测到的是进入封装前的实际字节。

- 177 条路径包含 Echo 树 `2b1439f` 的 88 个应用输入、`3d0720b` 导入的 62 个共享路径、10 个后来新增的共享路径，以及 17 个历史移动、行匹配或独立替换位置。图标 gitlink 的独立素材清单见 [#122 记录](ui-assets-migration.md)。构建脚本、CI、原生资源和桌面三个入口以外的分发输入见[来源总表](mit-migration.md)。
- 145 条在 JS、HTML、生成 CSS 或独立资源中有输出。SCSS Modules 对应的 JS 还承载类名映射，Sass 的传递输入用编译器 `loadedUrls` 核对。另有 16 条旧路径消失、14 条在三个构建图外，2 个转导出由 renderer 解析但没有独立代码。日志页的 `terminal/App.tsx` 实际加载 `components/Terminal.tsx`，进程工具栏的 `ToolConfirm.tsx` 转向公共 `ConfirmDialog`。旧工具栏与主窗口样式的后续位置见清单中的 Workspace、Panel、DeviceSwitcher 和 SettingsContent。
- 每行标明来源、基线 `git blame -w -M -C -C` 归到边界提交的行数、所列组件 PR 中改过该路径的 PR，以及候选文件名。新旧文件的同名、短导入、接口、标点和样式会产生匹配。许可范围需结合下表的具体行为和组件记录判断。`src/common/theme.json` 是生成器输入，已生成的 `theme.ts` 和 `theme.scss` 有产物。`src/share/preload/LICENSE` 与词典的 `.license` 属于声明材料，桌面通过 notices 分发组件许可。

| 入口 | 仍进入产物的待处理位置 |
| --- | --- |
| main | Echo 的 `src/main/window/{main,screencast}.ts` 在基线上分别保留 67、34 行边界归属。HDC 的 `hdc.ts`、`base.ts`、`bundle.ts`、`hilog.ts`、`shell.ts`、`uitest.ts` 和 `webview.ts` 仍入同一 JS。共享的 `src/share/main/index.ts` 与导入 blob `beca549` 相同；`lib/{ipc,store,updater,util}.ts` 仍有独立的随包行为。 |
| preload | `src/preload/index.ts` 与 Echo blob `466a8e6` 相同。`src/preload/main.ts` 有 68 行边界归属，两者随 `dist/preload/index.js` 分发。#120 的四个共享桥接模块位于另一个目录。 |
| renderer | Echo 名下的主窗口和投屏页、应用/布局/概览/日志/进程/终端/网页检查等面板及样式逐条列于清单；缩小到单个行为后再核对移动和通用行。共享快照仍有 `renderer/main.ts`、`lib/{contextMenu,hooks,util}.ts`、`store/BaseStore.ts` 和 `{luna,main,mixin}.scss`。其中菜单桥与导入 blob `9dd9a7e` 相同，输出为 `contextMenu-CKZPRaXw.js`。后加的 `tool-window/tokens.scss` 进入两个 CSS 文件，#142 的组件许可范围只包含容器和布局文件。 |

根目录的 `package.json` 同时是配置输入。Vite 将 `productName` 和 `version` 注入 renderer 的 `PRODUCT_NAME` 和 `VERSION`。清单核对了源模块的引用与 Rollup 实际保留的字面量，列出入口（含视频标题）、关于页和更新页三个 JS 文件，以及直接导入它的 main。#95 和 #122 都修改过该文件。

共享的 `main/lib/autoLaunch.ts`、`CopyButton`、`SettingPath`、`components/setting` 及关联样式在本次输出图外。已删除的 Echo `Copyable`、旧默认 PNG、图标 JSON、共享 MiSans 和旧共享 loading 文件逐名列在清单中。#122 的 CSS 掩模和独立回退 SVG 已进入实际 renderer。

## 已合入组件的对应关系

下表给出 #152 第一父历史上的合入点。TSV 的 PR 列同时保留接线文件的交集，例如 #137 改过 `src/renderer/main.tsx`，其独立实现范围是文件与视频预览窗口。

| 已交付边界 | 合入点 | 对应生产输入 |
| --- | --- | --- |
| 品牌、界面图标与字体 | #95 `d1e93b0`、#122 `64cfdda` | 品牌 PNG 独立设计；CSS 掩模、`default-icon.svg` 及移除字体，详见[素材验收](ui-assets-migration.md)。 |
| 语言、日志、主题 | #118 `d4b4be2` | `src/common/util.ts`、共享 `common/{i18n,log,util}.ts`、两份共享词表、`main/lib/{language,theme}.ts`。[组件范围](shared-preferences-migration.md) |
| 桌面菜单、启动退出、配置入口 | #119 `bd33814`、#129 `2bc299b`、#131 `3d39ac6` | `src/main/lib/menu.ts`、`src/main/index.ts`、`src/main/lib/store.ts` → main。共享初始化、共享存储和原生右键菜单各有自己的实现。 |
| 共享 preload、窗口工厂 | #120 `60dea04`、#127 `6299559` | `src/share/preload/{main,node,preload,util}.ts` → preload；`src/share/main/lib/window.ts` → main。[桥接](shared-preload-migration.md)、[窗口](shared-window-manager-migration.md) |
| 公共弹窗、工具窗容器、投屏工具栏按钮 | #130 `edf077d`、#142 `45b1141`、#145 `8e4b259` | `renderer/dialog/`、`tool-window/ToolWindow.{tsx,module.scss}`、`components/ToolbarIcon.tsx` → renderer。[弹窗](shared-dialog-migration.md)、[容器](shared-tool-window-migration.md)、[按钮](shared-toolbar-icon-migration.md) |
| 日志、文件与视频预览、关于、进程工具窗 | #136 `ae55c78`、#137 `a9d4d7e`、#139 `e895698`、#140 `42cdccd` | `src/share/main/window/{terminal,video,about,process}.ts` → main；同名 renderer 子树、`components/FilePreview.{tsx,module.scss}` → 清单中的页面 JS/CSS。[日志](shared-log-terminal-migration.md)、[预览](shared-preview-migration.md)、[关于](shared-about-migration.md)、[进程](shared-process-migration.md) |
| 工作区复制与偏好 | #132 `d3a43b9`、#133 `10a2fb8` | 闲置 `Copyable.{tsx,module.scss}` 已移除；`main/store/{application,layout,process,panelPreferences}.ts` → 工作区 renderer。 |
| 鸿蒙端口、进程读取、包名称枚举 | #115 `8e48309`、#128 `2a964a9`、#134 `93d0797` | `src/main/lib/hdc/{port,processList,bundleList}.ts` → main；`base.ts`、`bundle.ts` 仍负责其他行为。 |
| 投屏帧加载与坐标 | #135 `9cb8605`、#138 `5173f34` | `screencast/lib/{util,pointerPosition}.ts` → 投屏 renderer；`ScreencastClient.ts` 仍随包。 |

## 本批契约与回退

调用方为应用列表、HiLog、Shell 终端、应用日志和鸿蒙投屏画布。renderer 保存点击函数，通过 preload 的 `main.showContextMenu(x, y, template)` 发送可序列化的菜单项及命令 ID。基线的主进程实现经历了 `3d0720b` 导入和 `5521612` 的合并镜像适配。新实现由 Codex 依据调用点、两端通道、窗口工厂和基线行为测试编写。

- IPC 完成值为 `undefined`。普通页面使用其 BrowserWindow；独立或已合并的镜像使用当前宿主，叠加视图偏移后将坐标取整。聚焦宿主后弹出菜单，没有可用窗口时结束。
- 主进程根据传入选项创建原生菜单，保留顺序、分隔项、禁用、勾选和嵌套项。嵌套验证直接向主进程传入模板。现有五类 renderer 调用均使用平铺菜单；旧 `transTpl` 将无返回值的递归结果赋给 `submenu`，下批需单独验证这条 renderer 路径。选择携带 ID 的命令时，只向发起请求且仍然存活的 webContents 发送 `clickContextMenu(id)`。关闭菜单不发送命令；两个窗口可以使用相同 ID。
- [新处理器](../../src/share/main/lib/contextMenu.ts)适用[组件 MIT 文本](../../LICENSES/MIT.txt)。共享 `ipc.ts` 只改这一条注册。分发 notices 增加该处理器的准确路径，保留 electron-share 快照来源、原作者和第三方声明。renderer 的 Luna 菜单适配及其回调表仍由原入口负责。
- 回退本地实现提交 `1a64eb2`，重建 main 并重新生成发行 notices，即恢复原通道处理器和相应声明。窗口数据与磁盘设置无需转换。

## 定向复验

从具备上述 Git 历史的副本运行，Node 22.21.1、Vite 5.4.21、Electron 45.0.0。锁文件安装完成并生成 18 个本地包和 Tango 模块。基线用 `npm run build:main`、`npm run build:preload`、`npm run build:renderer` 顺序构建；候选审计脚本按相同顺序加载三个正式配置。构建仍有项目既有的 Sass 弃用与 Licia 打包提示。

```sh
npm ci --no-audit --no-fund
node script/audit-desktop-inputs.mjs
npm run lint
node --test test/shared-context-menu.test.cjs test/shared-preload.test.cjs test/plus-merged-mirrors.test.cjs test/shared-log-stream.test.cjs test/tool-window-lifecycle.test.cjs test/application-keyboard.test.cjs test/application-refresh.test.cjs test/debug-workspaces.test.cjs test/build.test.cjs
```

审计产生 `.superpowers/desktop-inputs/{sources.tsv,sha256.txt}`。对提交后的候选再次重建，177 行清单和 45 个输出哈希均与归档相同。基线四项菜单契约均通过；候选增加已销毁合并宿主用例，以上九个文件共 **84/84 通过**。lint 与 i18n 通过。构建测试用夹具验证分发声明；另用真实 `vendorNotices(process.cwd())` 核对新处理器、快照来源与 MIT 正文。Windows 沙箱限制了构建用例的临时目录符号链接，在常规用户权限下通过了同一用例。

| 暂存产物 | 基线 SHA-256 | 候选 SHA-256 |
| --- | --- | --- |
| `dist/main/index.js` | `d6522f686fe1e696813dc1a3e188dd1b14107ad4cc899c825d09fa35725f1fa4` | `04e5088f305879bd856101f1290decfdd0838c67f58e49a5473871a67b19e26b` |
| `dist/preload/index.js` | `f7fb62d7ba4fa0caa254aab6a536c96980eb52130e148c51162dde54158c2425` | 相同 |
| `dist/renderer/` 43 个文件 | 按文件名与 SHA-256 比较 | 43/43 相同 |

表中哈希标识归档时的具体构建。同步仅改维护文档的 #157 后，另一次相同生产输入的构建生成了 `f6ac30bc90472e3b7600565cafd59bbb1c606fd349306b464233b8e2f922996a` 的 main，其余 44 个哈希相同。两份 main 的压缩标识符存在差异，确切原因待查。复验时一起核对输入清单、实际文件和 IPC 行为。

在已有本 PR 提交的检出中，可用下面的 PowerShell 命令从 #152 重做基线对照。选择一个全新的目标目录，两个探针取自固定的实现提交，所有生产源码和依赖锁定在旧版本。基线四项契约和英文日志窗口各用这份副本自己的 dist。第五项专门覆盖候选对已销毁宿主的处理。

```powershell
git clone --local --no-checkout . .superpowers/context-menu-baseline
cd .superpowers/context-menu-baseline
git switch --detach 87e36e54
git restore --source=1a64eb2 --worktree -- test/shared-context-menu.test.cjs script/check-window-context-menu.mjs
npm ci --no-audit --no-fund
npm run build:main
npm run build:preload
npm run build:renderer
node --test --test-skip-pattern='a closed merge host' test/shared-context-menu.test.cjs
node node_modules/electron/install.js
node script/check-window-context-menu.mjs en-US
```

上述四项测试、英文日志窗口与 45 个基线文件已在独立的 `87e36e54` 检出复验。归档的候选产物对应 `1a64eb2` 的生产源码。要重现归档，可在另一份干净检出切到该提交，执行 `git restore --source=e7d1607 --worktree -- script/audit-desktop-inputs.mjs`，再运行 `npm ci` 和审计脚本。后续主干构建按其实际输入重新计哈希，包括 [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159) 合入的 HiLog 会话实现和 Echo 来源声明；该批验收见[Echo 迁移记录](echo-migration.md)。

## Windows 窗口行为

Windows x64 10.0.26300。每次用独立配置启动普通桌面，打开应用日志，在实际 xterm 区域右键两次。探针转调真正的 Electron `Menu.popup`，记录原生显示、关闭事件和所属窗口。[平台观测值](evidence/desktop-context-menu/windows.json)

```sh
node node_modules/electron/install.js
node script/check-window-context-menu.mjs en-US
node script/check-window-context-menu.mjs zh-CN
node script/check-mirror-context-menu.mjs
```

| Windows 实测项 | 基线 | 候选 |
| --- | --- | --- |
| 日志窗口收到焦点，菜单挂在该窗口，可关闭后再次打开 | 英文 2/2 | 英文 2/2、中文 2/2 |
| 原生标签顺序 | Copy、Select All、分隔项、Clear | 英文相同；中文为复制、全选、分隔项、清空 |
| 调用 `closePopup` 关闭，日志页收到的命令数 | 0 | 两种语言均为 0 |
| 调用捕获的原生“全选”MenuItem，分别检查日志页和主窗口收到的事件 | 日志 1、主窗口 0 | 两种语言均为日志 1、主窗口 0 |

另用两个合成页面在真实 Windows BrowserWindow 和 WebContentsView 中调用同一 preload。探针使用候选的 IPC、窗口工厂与生产合并/拆分代码。右侧页面从 `(10.6, 20.2)` 请求菜单，独立窗口收到 `(11, 20)`；合并窗口中视图的 x 偏移为 598，宿主收到 `(609, 20)`；拆分后同一份 webContents 再次在原窗口的 `(11, 20)` 打开。三个菜单均发出原生显示与关闭事件。[镜像实窗观测值](evidence/desktop-context-menu/mirrors-windows.json)

物理鼠标选中菜单项、Esc 取消和多屏缩放仍待交互抽查。macOS 的本批原生菜单、真机投屏和同源安装包解包留待相应环境验收。

下一批可从实际保留的 `src/share/renderer/lib/contextMenu.ts` 拆出 renderer 菜单桥。先固定 Luna 构建入口与五类调用方的延迟弹出、回调替换、取消和子菜单契约，再验证与本批 IPC 的互通。在该桥和其余来源条目关闭前，桌面许可事项继续跟踪。

## macOS 日志窗口原生菜单验收（2026-12-02）

在 `0a0c8667` 重建 vendor、main、preload 和 renderer 后，使用 macOS 27.2.1（26B131）arm64、Electron 45.0.0、Node 22.22.3 启动开发构建。每种语言分别创建临时配置，打开实际桌面的应用日志窗口。原生菜单与生产 IPC 贯穿从日志页发起到该页处理选择的整个过程。[两种语言的原生观测](evidence/desktop-context-menu/macos.json)

| 输入与观察 | 英文和简体中文实测 |
| --- | --- |
| Playwright 向 xterm 区域发送右键，Electron 弹出系统菜单 | 每种语言各两次，发起的日志窗口均有焦点，原生菜单都发出显示、关闭事件。标签依次为复制、全选、分隔项、清空的相应译文。 |
| 首次弹出时，系统辅助功能命中该测试进程的菜单，向该 PID 投递 Esc | 两种语言均关闭菜单，日志窗口当时均收到 0 个命令。 |
| 再次弹出，通过 macOS 辅助功能在原生菜单项上执行 AXPress | 两种语言均找到对应的“全选”。日志窗口各收到 1 个回调，主窗口始终为 0；终端的复制按钮由禁用变为可用。 |

重做时在已安装依赖的检出中执行下列命令。执行原生输入模式需 Swift 编译器和允许辅助功能事件的 macOS 图形会话。系统事件按测试 PID 投递。

```sh
npm run build:vendor
node_modules/.bin/vite build --config vite.main.ts
node_modules/.bin/vite build --config vite.preload.ts
node_modules/.bin/vite build
node --test test/luna-menu-candidate.test.cjs test/shared-context-menu.test.cjs test/shared-preload.test.cjs
node script/check-window-context-menu.mjs en-US --macos-native-input
node script/check-window-context-menu.mjs zh-CN --macos-native-input
node script/check-luna-menu.mjs
```

三个定向套件共 14/14 通过。独立 Luna 菜单在 Chromium 实窗中通过两种语言、明暗主题、键盘选中、关闭后还焦、右缘子菜单、全屏与外部点击检查。探针等待 Cocoa 完成进入全屏的过渡后再退出。以上实窗运行使用程序输入，物理鼠标点选、实体键盘、多屏缩放、真机投屏和安装包仍待验收。

另行运行 `node script/check-mirror-context-menu.mjs` 时，macOS 合成镜像探针在 30 秒上限退出。临时观测确认独立窗口产生显示和关闭事件，合并后右侧视图已调用宿主的 `Menu.popup`，等待显示事件超时；拆分阶段未执行。下一步用实际合并镜像窗口复验，并比对夹具中的宿主就绪状态。

### macOS 合并右侧与拆分（2026-12-02）

基线 `21dbe0fe`，macOS 27.2.1（26B131）arm64，Electron 45.0.0。两个本地测试页面使用生产 preload、窗口工厂、原生菜单 IPC 和合并/拆分实现。原探针在第一次程序关闭菜单后立即请求第二个菜单，主进程收到请求，系统未发出第二次显示事件。跳过独立菜单后，右侧菜单可以显示，同样的超时转移到拆分后的第二次请求。把请求点移入可见区域、等待焦点或宿主绘制均不足以消除超时。

`node script/check-mirror-context-menu.mjs` 在 macOS 将程序关闭的三个场景分别置于新进程，三种布局都观测到菜单显示和关闭，后两种另经合并或拆分。`node script/check-mirror-context-menu.mjs --macos-native-input` 在同一进程连续执行三个场景。后者连续两轮通过。独立窗口系统合成 Esc 取消后，两页的回调数均为零。合并右侧视图原点为 (444, −28)，视图内 (10.6, 100.2) 定位到宿主 (455, 72)。辅助功能在屏幕对应位置命中原生菜单并执行 AXPress，只有右页收到一次命令。拆分后同一份 WebContents 仍在原窗口，原点恢复为 (0, 0)，在 (11, 100) 再次选中后右页累计两次、左页零次。[逐次观测](evidence/desktop-context-menu/mirrors-macos.json)

本批验证使用系统合成输入和合成页面。实体键鼠、多物理屏幕缩放、两路真机画面的交互仍待相应设备验收。

### macOS 镜像菜单跨屏缩放（2026-12-02）

在 `e1745292` 基线重建 preload 后，运行 `node script/check-mirror-context-menu.mjs --macos-all-displays`。该命令需至少两个缩放倍率不同的显示器和已授权辅助功能的 macOS 图形会话。探针逐次将宿主移入目标显示器，等到 Electron 确认显示器且镜像页的 `devicePixelRatio` 等于目标缩放值，再按测试进程 PID 命中系统菜单。

内置屏原点 (0, 0)、缩放 2×，外接屏原点 (1728, 0)、缩放 1×。两个独立菜单均经系统合成 Esc 取消，左右页回调数均为零。合并右侧菜单和拆分菜单在两屏均经 AXPress 选择，四次回调全部到达右页。拆分前后为同一个 WebContents。此次使用本地测试页面，实体键鼠与两路真机投屏仍待现场验收。[六次观测](evidence/desktop-context-menu/mirrors-macos-displays.json)
