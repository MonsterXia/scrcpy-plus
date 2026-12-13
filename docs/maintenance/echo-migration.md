# Echo 来源与鸿蒙 HiLog 会话迁移

2026-12-01，以 `87e36e54` 为起点替换鸿蒙交互式 HiLog 的主进程会话，首批由 [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159) 合入。本页追踪 Echo 上游提交 `2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b`，它是本仓 `741a725^`。README 沿用上游项目 Echo、作者 surunzi 及历史声明。本批给桌面 notices 补入同一署名与原提交地址，保留各供应方的 notices。桌面及 CLI 包继续按现有 AGPL 声明分发。[原始来源表](mit-migration.md#echo-文件沿革)

## 本批改动与回退

`a6c33a2` 引入交互日志。对基线的 `src/main/lib/hdc/hilog.ts` 运行范围 blame，120 行中 76 行归到 Echo 边界。独立实现由 Codex 根据桌面 IPC 类型、renderer 订阅者、hdckit reader 接口、基线黑盒应答和 [HiLog 在途记录回归](M3-3-hilog.md)编写。本批组件 MIT 适用于 [hilogSessions.ts](../../src/main/lib/hdc/hilogSessions.ts)，正文在 [LICENSES/MIT.txt](../../LICENSES/MIT.txt)。原路径继续导出 `init`，并保留本仓 `7927ac0` 的有限采集函数 `captureHilog`。自动化的 `logs.capture` 走这个函数。

工作区通过 preload 调用 `openHilog(key)`，主进程向当前目标请求 `openHilog({ clear: true })`，返回本次唯一的 `hilog<数字>` 句柄。每条有效记录发往主窗的 `hilogEntry(id, entry)`，保留原条目的身份及字段，补上 `bundleName`。PID 为零直接用 `pid-0`；命中设备缓存直接发出，缺项从进程快照补齐。未找到名称或查询失败用 `pid-<数字>`，活动会话的查询错误记警告。

每个句柄拥有自己的 reader 和接收期。暂停使已开始的名称查询失效，恢复后的新记录可以共享相同设备的在途查询；已失效的回调不能写缓存或发 IPC。重复恢复保留当前接收期。关闭先摘除句柄，再使接收期失效、解绑监听和结束 reader。迟到的控制 IPC 可安全完成。这覆盖 `86df07a` 的暂停与关闭修复。客户端通过 `hdc.ts` 注入，沿用 `247b793` 的活动 HDC 服务选择。

会话及句柄只在本次桌面进程内有效。回退实现提交 `9b6f2b3` 并重启即可恢复旧路径，无需迁移设备设置或磁盘数据。已在临时 Git 索引上反向应用 `87e36e54..9b6f2b3` 的完整补丁，`git write-tree` 与 `87e36e54^{tree}` 同为 `5c67b4d8d3383bfe8ca7a487d2f678db503e9f90`。打开真实设备交互日志仍执行 hdckit 的清理语义，设备回归使用合成日志。

## 三库与共享窗口交接

| 接手方 | 仍在调用的接口与构建证据 |
| --- | --- |
| hdckit | 主进程传入 `DeviceClient.getTarget(key)`，目标提供 `openHilog({ clear: true })`，reader 提供 `on('entry', fn)`、`off('entry', fn)` 和 `end()`。构建映射含 `vendor/packages/hdckit/dist/hdc/{Hilog,command/HilogCommand}.js`。继续验清理、日志解码、底层连接结束及错误。 |
| Licia | 新会话使用原生 Map 和自有句柄计数器。PID 缓存/进程解析仍经 `base.ts` 的 `getTargetStore`、`getPidNames`、`setTargetStore`；去重依赖 `licia/singleton`，reader 仍用 Licia Emitter。main 映射含 `vendor/packages/licia/singleton.js`。并发同目标合并、不同目标相同 PID 的隔离均有回归。 |
| Luna | renderer 的 `hilog/Hilog.tsx` 使用 `luna-logcat/react` 及组件 API，另用 Licia 进行复制、格式化与导出。renderer 映射含 `vendor/packages/luna-logcat/esm/logcat/{index,react}.js`。后续验筛选、淘汰、复制行和导出。 |
| 桌面 / 共享窗口 | HiLog 仍经 `src/preload/main.ts`、`share/main/lib/util.handleEvent`、`share/main/lib/window.sendTo` 和 `share/common/log`。日志面板菜单走 `src/share/renderer/lib/contextMenu.ts`，对应主进程 `src/share/main/lib/contextMenu.ts`。两个 contextMenu 分别出现在 renderer 和 main 的源映射，由桌面窗口对话负责。 |

2026-12-01 的目标包括 hdckit、Luna、Licia 三库的独立实现。三库当前的 MIT 声明、固定版本、署名和构建成功仅记录现有输入；三库仍各有尚待交付的重写工作。[历史快照与生成规则](dependency-sources.md)

## 桌面主题生成

2026-12-02 从 `bf584cf4` 对照 Echo / surunzi 的 `2b1439ff`，`src/common/theme.json`、`theme.ts` 和 `src/renderer/theme.scss` 三个原始 blob 均相同。实现提交 `5f37a8f4` 从桌面调用方和基线 Sass 输出取现用参数，重新编写主题清单和 Node 生成器。用于兼容的双主题颜色、尺寸、阴影、字体栈与 13 组日志色阶保留基线值。生成器及新生成模块采用[组件 MIT](../../LICENSES/MIT.txt)。原项目和上游的历史声明见本页开头。

- 浏览器窗口背景、preload 标题栏、布局截图描边、进程曲线及两个终端共使用五个 TS 导出。Sass 还使用布局尺寸、按名称读取的浅深配色，以及日志类别第 6 至 10 阶的 130 个值。生成输入不再携带未消费的通用设计词表。
- `npm run gen:theme` 从已提交 JSON 同时生成 TS 和 SCSS，常规 build 直接消费两份跟踪文件。`node --test test/generate-theme.test.cjs` 在空目录重建并逐字节比较。macOS arm64、Node 22.22.3，重建 vendor 后运行三套 Vite 生产构建。基线与实现的整个 renderer 目录（HTML 加 39 项资源）和 preload 相同。主进程包含变更后的 npm 脚本元数据，已另行构建。主 CSS 的 SHA-256 为 `cdd797bf8461953818f1360c38da696ac346276ebd3e82706fb0ee3cfb3445d6`。
- Electron 45 加载两版生产 preload 和 renderer 的 about 窗口，用进程内 IPC 夹具发送语言和主题切换。同一窗口逐一切换 en-US / zh-CN、light / dark，比较标题、正文、字体、背景、50 个颜色自定义属性和每种模式下 65 个日志类的计算色。四组结果一致，背景分别为 `rgb(242, 242, 242)` 和 `rgb(60, 63, 65)`。`npm run lint`（含 i18n）及生成器、偏好、preload、窗口、曲线、终端、截图相关 29 项定向测试通过。
- 回退 `5f37a8f4` 可同时恢复旧输入、两个生成文件和 npm 命令。用户设置无数据迁移。后续核对 HTML 启动节点和 renderer 路由；最终同源安装包另行验收。

[#225](https://github.com/MonsterXia/scrcpy-plus/pull/225) 已合入 `79682cea`。最终 head `5de6b9de` 的独立审查和 [CI test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46849028679) 通过。离线重装依赖后的本地应用测试 1,645/1,646 通过，HDC 聚合上限用例先达到时间限制，单独复跑通过。Licia 常规、fallback 各 606 通过、4 pending。

## HTML 与 renderer 启动入口

以 `79682cea` 的 HTML、主进程窗口 URL、preload 和运行中的页面为契约。Echo / surunzi 的 `2b1439ff` 含两个同名历史入口；本仓后续加入即时语言切换、合并镜像标题和视频窗口会话。在 `59f75dd4` 独立实现 HTML 启动节点及 renderer 页面选择。新入口和仅列出依赖 CSS 路径的 `src/renderer/window-controls.css` 采用[组件 MIT](../../LICENSES/MIT.txt)。控件、共享样式、字体及页面模块保留各自原有来源和许可。

- 本地 HTML 与 Vite 开发入口均使用 module script。preload 通过隐藏的 `h1#merged-mirror-label` 显示合并镜像标题，React 使用独立的 `div#app`。HTML 初始英文、关闭拼写检查、UTF-8 和设备宽度 viewport 沿用基线。
- 独立页面表维护七个工具页及默认工作区，未知页回到工作区。视频会话先订阅更新，语言就绪后为所选页面注册标题响应并懒加载。镜像、视频组件随后可覆盖空标题。更新窗口保留 `update-window` 类。15 个控件的公共 CSS 入口按原层叠顺序载入，随后载入共享、应用样式和图标。
- macOS arm64 / Node 22.22.3 以同一组 11 项路由测试分别运行基线和候选入口，覆盖八页、未知值、原型名、挂载点、更新页类、标题语言变更、语言初始化期间的视频更新和退出解绑。候选的路由、合并标题、Vite 生产/开发配置和语言测试共 29 项通过，`npm run lint`（含 i18n）通过。
- `npm run build:vendor` 后执行 `node_modules/.bin/vite build`。基线和候选间全部 14 个 CSS 文件和回退 SVG 路径及字节一致，HTML 相对资源引用与八个动态页面分块由 `test/desktop-vite.test.cjs` 核验。开发服务器转换新 CSS 入口成功。Electron 45 以生产 preload/renderer 和进程内 IPC 夹具重验 about 页的语言与主题切换，四组标题、正文、背景、字体及颜色记录与基线一致。全仓 TS 6 检查仍在设备与其他页面代码报错。
- 回退 `59f75dd4` 并重建 renderer 可恢复旧启动方式，设置与会话无需数据迁移。后续在最终同源安装包核对 HTML、页面块与组件 notices。

[#244](https://github.com/MonsterXia/scrcpy-plus/pull/244) 已合入 `58226997`，最终 head 为 `cbb024c0`。独立复审另行执行路由与合并标题 12/12，[最终提交的 CI test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46852340553/job/143360084727) 通过。同步主干后用 Electron 重测，关于窗口的四组记录与两批初始基线、实现相同，JSON 的 SHA-256 为 `963376068ab9973acfd87c9d7b5e1ddfce57eb8304a20fa4350b637c6aa4f893`。本地应用测试 1,677/1,679 通过，两项 HDC 内存时限相关用例所在文件单独复跑 23/23 通过，Licia 常规、fallback 各 606 通过、4 pending。最终发行包验收仍按上节所列范围跟踪。

## 桌面构建暂存

以 `7868a337` 的 `npm run build` 为契约，重写 Echo `2b1439ff` 中的发行清单、构建素材复制和 npm 调用目录。新模块 `script/lib/desktop-distribution.mjs` 采用 [组件 MIT](../../LICENSES/MIT.txt)。构建入口保留后续主干加入的设备资源校验和 notices，沿用原签名和打包流程。

- 发行清单保留应用和依赖元数据，启动入口为 `main/index.js`，开发依赖仅保留 Electron 版本。构建任务按原顺序完成，最后在 `dist` 对生产依赖执行 npm 安装。子进程显式指定工作目录。
- 从源 `build` 枚举顶层素材，排除 WDA 源码及签装缓存、Android 构建缓存、旧 AirPlay 和加载预览。后续 HDC、iOS、Android、原生画面和图标的完整性检查继续从既有入口执行。
- Windows 运行 `node --test test/build.test.cjs test/release-pack.test.cjs`，原基线 23 项、候选 24 项通过，涵盖生产清单、忽略项、路径权限及完整性失败、打包参数和许可预检。另在基线单独对照新用例，`dist` 为指回源 `build` 的目录联接时，两端均拒绝暂存及生产依赖安装。npm 和素材由夹具提供。实际 Windows、macOS 安装制品及发布配置另验。回退本批并重建即可恢复历史暂存，无需迁移用户数据。

## 109 项逐路径登记

在 `2b1439f` 和 `87e36e54` 两棵 Git 树中，11 个同名普通文件 blob 相同、81 个同名普通文件已变动、15 个旧文件路径已删除，另有 2 个 gitlink。下表“同 / 改 / 删”只表示 Git 树关系。每个文件名与第一列拼成完整路径；括号内列出本次实际 JS source map 收录该路径的构建。49 个历史路径有同名映射。样式、HTML、资源、编译时类型、构建脚本及源码拆分另按证据列核对。

| 目录 | Echo 文件与本批构建映射 | 基线树 | 已有证据与待处理行为 |
| --- | --- | --- | --- |
| `.` | `LICENSE` | 同 | 历史 AGPL 正文与现行桌面许可证，随包保留。许可证文件无需作为程序重写。 |
| `.` | `README.md`、`CHANGELOG.md` | 改 | README 的上游署名与历史变更记录保留 Echo、surunzi 和提交来源。两项均属仓库文档。 |
| `.github` | `FUNDING.yml` | 同 | 仓库赞助元数据，保留来源；发行核查可直接与 ASAR 文件清单比对。 |
| `.` | `.gitignore` | 改 | 重新核对忽略的生成目录与现行构建输入；属于仓库配置。 |
| `.` | `.gitmodules` | 删 | `3d0720b` 导入源码。两个 gitlink 的输入分别见下表末尾。 |
| `.` | `.prettierrc.json`、`eslint.config.js`、`tsconfig.json`、`tsconfig.node.json` | 同 | 历史四项同源。Vite 配置的 Node TS 工程已按生产导入重建并通过[声明构建](echo-vite.md)。[应用 TS 工程、lint 与格式配置](echo-source-tooling.md)已按源码导入与工具入口重建；应用类型检查尚余既有诊断。 |
| `.` | `package.json` | 改 | npm scripts、file 依赖、发布元数据同时参与构建。沿 `build:vendor`、三个 `build:*` 至 `dist/package.json` 复核。 |
| `.` | `vite.config.ts`、`vite.main.ts`、`vite.preload.ts` | 改 | 历史边界分别命中 47、24、24 行。三个生产入口已按现行调用方独立实现，各进程依赖、动态页面、Windows 路径验收与回退见 [Vite 构建记录](echo-vite.md)。 |
| `.` | `index.html` | 改 | [#244](https://github.com/MonsterXia/scrcpy-plus/pull/244) 已按现行挂载和窗口标签契约独立替换，见 [HTML 与 renderer 启动入口](#html-与-renderer-启动入口)。安装版继续复验。 |
| `.github/workflows` | `build.yml` | 改 | 发行编排保留上游行，另见 `update-acceptance.yml` 跨文件记录；待按平台及附件拆分。 |
| `script` | `build.mjs`、`pack.mjs`、`resources.mjs` | 改 | 设备资源准备、桌面暂存和封装配置分别见[资源准备](#设备资源准备)、[构建暂存](#桌面构建暂存)和[封装调度](#桌面封装配置与调度)。签装和最终制品待验。HDC/Hypium 镜像与 HOScrcpy 库另见 [dev.5 原生材料](dev5-native.md)。 |
| `build` | `icon.ico`、`icon.png` | 改 | `61e43b0` 的自有品牌素材；取代对应的 Echo blob。[#229](https://github.com/MonsterXia/scrcpy-plus/pull/229) 合入 `cbe9615d`，记录了[生成输入与双平台安装器图标](app-brand-icon.md#echo-来源与发行包读回)。 |
| `src/common` | `theme.json`、`theme.ts`（main、preload、renderer） | 同 | [#225](https://github.com/MonsterXia/scrcpy-plus/pull/225) 已重写 [主题输入及生成器](#桌面主题生成)，同时验证 `theme.ts` 和 renderer `theme.scss` 的生成结果。 |
| `src/common` | `types.ts` | 改 | [工作区和 renderer 批次](#工作区概览布局及-renderer-共享入口)以实际桌面 IPC 调用为契约重写类型，发行图继续检查实际桥接。 |
| `src/common` | `util.ts`（main、renderer） | 改 | 业务词典注册入口有 MIT 标记；`d4b4be2` 已验证共享翻译契约。词典内容单列。[语言与设置](shared-preferences-migration.md) |
| `src/common/langs` | `zh-CN.json` | 改 | [工作区和 renderer 批次](#工作区概览布局及-renderer-共享入口)重写业务中文及英文的操作文案，保留字典键和占位符。`src/common/util.ts` 与业务英文词典一起注册；#118 的两份共享词典位于 `src/share/common/langs/`。 |
| `src/main` | `index.ts`（main） | 改 | `2bc299b` 独立替换启动/退出编排，后续主干入口继续调用各窗口与设备模块。[分批验收](mit-runbook.md) |
| `src/main/lib` | `menu.ts`（main）、`store.ts`（main） | 改 | `bd33814` 菜单、`3d39ac6` 桌面配置注册表已有独立实现与 IPC 验收；`src/share/main/lib/store.ts` 等依赖由共享窗口对话核查。 |
| `src/main/lib` | `hdc.ts`（main） | 改 | 已分批替换[独立截图事务](#鸿蒙独立截图事务)和[鸿蒙主机、枚举与概览数据](#鸿蒙主机枚举与概览数据)。继续按 `247b793` 的活动服务契约复验真机与安装版。 |
| `src/main/lib/hdc` | `base.ts`（main）、`bundle.ts`（main） | 改 | `2a964a9` 已替换进程读取，`93d0797` 已替换包枚举，[#302](https://github.com/MonsterXia/scrcpy-plus/pull/302) 已替换[前台应用解析](#鸿蒙前台应用查询)。共享 Shell、PID 缓存、转发和应用详情及操作在 [鸿蒙工具批次](#鸿蒙命令应用日志和-webview) 重写。 |
| `src/main/lib/hdc` | `hilog.ts`（main） | 改 | [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159) 合入独立交互会话，`hilogSessions.ts` 注册四个 IPC；后续 hdckit reader 集成见 [#184](https://github.com/MonsterXia/scrcpy-plus/pull/184)。两台真机的断连、暂停和重开仍待复验。 |
| `src/main/lib/hdc` | `port.ts`（main） | 改 | `8e48309` 独立实现端口 IPC，记录含桌面、CLI 和 USB 回环。底层 hdckit 另行迁移。[端口记录](hdc-port-migration.md) |
| `src/main/lib/hdc` | `shell.ts`（main）、`uitest.ts`（main）、`webview.ts`（main） | 改 | [交互 Shell 与桌面 WebView](#鸿蒙交互-shell-与桌面-webview-枚举)记录会话、IPC 和请求去重的替换。UITest 部署、设备动作与采集有独立的 [hdckit 历史记录](hdckit-migration.md)。 |
| `src/main/window` | `main.ts`（main）、`screencast.ts`（main） | 改 | [主窗口与鸿蒙投屏窗口](echo-desktop-windows.md)已按调用方独立实现，旧设置、双窗生命周期与画面几何的实测范围见组件记录。`6299559` 迁移的是 `src/share/main/lib/window.ts` 的工厂。[工厂记录](shared-window-manager-migration.md) |
| `src/preload` | `index.ts`（preload） | 同 | [#222](https://github.com/MonsterXia/scrcpy-plus/pull/222) 已替换桌面 contextBridge 初始化，生产映射与三个公开桥见[桌面 preload 记录](desktop-preload-migration.md)。 |
| `src/preload` | `main.ts`（preload） | 改 | [#235](https://github.com/MonsterXia/scrcpy-plus/pull/235) 与 [#250](https://github.com/MonsterXia/scrcpy-plus/pull/250) 已替换设备分派和固定通道实现。契约及安装版待验项见[桌面 preload 记录](desktop-preload-migration.md)。 |
| `src/renderer` | `icon.css` | 改 | `64cfdda` 合入 #122，自绘 SVG 经 `script/generate-ui-icons.mjs` 生成掩模；另查 Luna 自带样式和字形。[图标验收](ui-assets-migration.md) |
| `src/renderer` | `icon.json` | 删 | #122 移除旧字形配置。当前 CSS 来自 `src/renderer/icon/*.svg`，已发布组件验证见图标记录，最终发行包还需复查。 |
| `src/renderer` | `luna.scss`、`theme.scss` | 同 | `theme.scss` 已按 [#225](https://github.com/MonsterXia/scrcpy-plus/pull/225) 重新生成。`luna.scss` 的标题栏偏移与日志色表按兼容值重写，见[工作区记录](#工作区概览布局及-renderer-共享入口)。 |
| `src/renderer` | `main.scss`、`main.tsx`（renderer） | 改 | [#244](https://github.com/MonsterXia/scrcpy-plus/pull/244) 已替换 renderer 启动入口。`main.scss` 与共享 renderer 的现用样式见[工作区记录](#工作区概览布局及-renderer-共享入口)。 |
| `src/renderer/assets` | `default-icon.png` | 删 | #122 用自绘 `default-icon.svg` 替换。旧资源/内嵌 WOFF/MiSans 在该批 renderer、ASAR/安装验收有记录；见下方本次产物范围。 |
| `src/renderer/assets` | `icon.png`（renderer） | 改 | `61e43b0` 更换应用品牌图标。与 `build/icon.*` 同属设计和图标清单。双平台 ASAR 的实际图像与旧素材排查见[发行包读回](app-brand-icon.md#echo-来源与发行包读回)。 |
| `src/renderer/lib` | `util.ts`（renderer） | 改 | [包安装与设置写入](#renderer-包安装与设置写入)记录原生拖放、选择器、通知及可观察配置写入的独立重写。 |
| `src/renderer/main` | `App.tsx`（renderer） | 改 | 主窗入口、工作区组合及 `eff5807`、`f13c952` 的后续转移见[工作区记录](#工作区概览布局及-renderer-共享入口)。 |
| `src/renderer/main` | `App.module.scss` | 删 | `f13c952` 移除旧布局；查 `workspace/{Workspace,Panel}.module.scss` 与当前生成 CSS。 |
| `src/renderer/main/components/application` | `Application.tsx`（renderer）、`Application.module.scss`、`BundleInfoModal.tsx`（renderer）、`BundleInfoModal.module.scss` | 改 | [#241](https://github.com/MonsterXia/scrcpy-plus/pull/241) 已合入[应用工作区](device-application-panel-migration.md)及拆出的 `ApplicationActions.tsx`。HDC 应用详情和实际设备操作另外验收。 |
| `src/renderer/main/components/common` | `Copyable.tsx`、`Copyable.module.scss` | 删 | `d3a43b9` 移除闲置组件。#132 比对两版 39 个 renderer 产物及两个现用复制按钮；最终包仍需核对。 |
| `src/renderer/main/components/common` | `loading.tsx`（renderer） | 改 | 当前工作区加载提示已独立重写，沿用共享状态图标，见[工作区记录](#工作区概览布局及-renderer-共享入口)。 |
| `src/renderer/main/components/hilog` | `Hilog.tsx`（renderer） | 改 | [#274](https://github.com/MonsterXia/scrcpy-plus/pull/274) 已合入[设备 HiLog 面板](device-hilog-panel-migration.md)。renderer 仍使用 Luna Logcat，设备日志连续性另验。 |
| `src/renderer/main/components/layout` | `Detail.tsx`（renderer）、`Detail.module.scss`、`Layout.tsx`（renderer）、`Layout.module.scss`、`Screenshot.tsx`（renderer）、`Screenshot.module.scss`、`Tree.tsx`（renderer）、`Tree.module.scss` | 改 | 已替换[布局树转换](#设备布局树转换)、[画布命中](#布局画布命中与绘制)、[截图预览](#布局截图预览)及 [#294 的树与属性](#布局树与属性)。布局编排与剪贴板见[工作区记录](#工作区概览布局及-renderer-共享入口)。UITest 实机链路另行复验。 |
| `src/renderer/main/components/overview` | `Overview.tsx`（renderer）、`Overview.module.scss`、`PortMappingModal.tsx`（renderer）、`PortMappingModal.module.scss`、`RemoteControllerModal.tsx`（renderer）、`RemoteControllerModal.module.scss` | 改 | [#298](https://github.com/MonsterXia/scrcpy-plus/pull/298) 已合入[端口映射弹窗](#桌面端口映射弹窗)和[鸿蒙遥控弹窗](#鸿蒙遥控弹窗)。设备概览主体与迁入 `workspace/Workspace.module.scss` 的样式随[工作区批次](#工作区概览布局及-renderer-共享入口)重写。端口后端的真机验收见 #115。 |
| `src/renderer/main/components/process` | `Process.tsx`（renderer）、`Process.module.scss` | 改 | [#227](https://github.com/MonsterXia/scrcpy-plus/pull/227) 已合入[设备进程面板](device-process-panel-migration.md)。HDC 枚举和 Electron 自身进程工具窗口各有独立登记。 |
| `src/renderer/main/components/screenshot` | `Screenshot.tsx`（renderer）、`Screenshot.module.scss` | 改 | [#297](https://github.com/MonsterXia/scrcpy-plus/pull/297) 已合入[独立截图面板](#独立截图面板)。 |
| `src/renderer/main/components/shell` | `Shell.tsx`（renderer）、`Shell.module.scss`、`Term.tsx`（renderer）、`Term.module.scss` | 改 | [#258](https://github.com/MonsterXia/scrcpy-plus/pull/258) 已合入[设备终端面板](device-shell-panel-migration.md)，覆盖 xterm 接线；真实设备行列数、输出和重连继续验收。 |
| `src/renderer/main/components/toolbar` | `Settings.tsx`、`SettingsModal.tsx`、`SettingsModal.module.scss` | 删 | `db27331` 设置迁入 `settings/SettingsContent.{tsx,module.scss}`，`f13c952` 删除旧工具栏；查新位置、生成 CSS 及安装包。 |
| `src/renderer/main/components/toolbar` | `Tabs.tsx`、`Tabs.module.scss`、`Target.tsx`、`Target.module.scss`、`Toolbar.tsx`、`Toolbar.module.scss` | 删 | `eff5807`、`f13c952` 重组设备选择与页面导航至 `workspace/{Workspace,DeviceSwitcher,Panel}`。查新调用、样式和最终包。 |
| `src/renderer/main/components/webview` | `Webview.tsx`（renderer）、`Webview.module.scss` | 改 | [#301](https://github.com/MonsterXia/scrcpy-plus/pull/301) 已合入[轮询、选择、检查器调用与表格改写](#webview-面板)。页头、搜索、状态、键盘与样式的后续替换以及主进程转发见 [鸿蒙工具批次](#鸿蒙命令应用日志和-webview)。 |
| `src/renderer/main/lib` | `util.ts`（renderer） | 改 | 截图转换见[截图面板 PNG 转换](#截图面板-png-转换)。[端口映射输入](#端口映射输入)已独立替换。布局 XML 入口见[设备布局树转换](#设备布局树转换)。剪贴板写入单独跟踪。 |
| `src/renderer/main/store` | `application.ts`（renderer）、`layout.ts`（renderer）、`process.ts`（renderer） | 改 | `10a2fb8` 已独立替换三组面板持久化偏好，并引入 `panelPreferences.ts`。该批验证包含旧布局权重的读取。 |
| `src/renderer/main/store` | `index.ts`（renderer）、`settings.ts`（renderer） | 改 | [#300](https://github.com/MonsterXia/scrcpy-plus/pull/300) 已合入 [Renderer 设置状态](#renderer-设置状态)。`index.ts` 的工作区设备状态见[工作区记录](#工作区概览布局及-renderer-共享入口)。共享偏好与三组面板状态另见 #118、#133。 |
| `src/renderer/screencast` | `App.tsx`（renderer）、`store.ts`（renderer） | 改 | 投屏渲染窗口装配和会话状态待核。保留本仓设备切换与恢复逻辑。 |
| `src/renderer/screencast/components` | `Screencast.tsx`（renderer）、`Screencast.module.scss`、`Toolbar.tsx`（renderer）、`Toolbar.module.scss` | 改 | 画布与工具栏仍有旧行，另查 `ToolbarToggle.tsx`、`native-mirror/Toolbar.tsx`。#145 覆盖共享 `ToolbarIcon.tsx`。 |
| `src/renderer/screencast/lib` | `ScreencastClient.ts`（renderer） | 改 | `5173f34` 合入 #138，取点独立拆至 `pointerPosition.ts`；连接、帧流、输入及会话资源仍需沿实际调用分批。 |
| `src/renderer/screencast/lib` | `util.ts`（renderer） | 改 | `9cb8605` 独立替换帧图像加载器，已在 Chromium 验证解码、失败与取消。 |
| `src` | `share` | gitlink | `electron-share@f9898acb070bbadb7d9b9ea2b72ec2e40c26e943`。`3d0720b` 导入 62 个文件，基线跟踪 70 个；已迁移与仍用快照的位置见下节。 |
| `src/renderer` | `icon` | gitlink | `icon-share@b463613b5ad5829131ab73268cfdc8910869a1d5`。`3d0720b` 导入 137 个文件；#122 替换为 45 个自绘 SVG 加 LICENSE、README，保留上游提交记录。 |

## 跨文件流向与历史 gitlink

- 对 `src`、`script`、`.github` 及根目录的 323 个受版本控制文本输入执行 `git blame -w -M -C -C --line-porcelain 2b1439f..87e36e54 -- <path>`。扫描扩展名为 ts、tsx、js、cjs、mjs、scss、css、yml、yaml、html、json、ps1、py，锁文件和两棵历史 gitlink 子树单独处理。以下为来源文件和当前路径不同、且指向 Echo 边界的全部命中。行数用于定位，既有独立实现的证据和转移历史另核。
- `.github/workflows/build.yml` → `update-acceptance.yml` 2 行。HDC `bundle.ts` → `onlineBundleInfo.ts` 1 行，→ `bundleList.ts` 5 行；后五行是设备包名字符串，#134 有独立枚举实现及过滤对照样例。
- 应用 `BundleInfoModal.tsx` → `ApplicationActions.tsx` 2 行，`application/Application.tsx` → `native-mirror/App.tsx` 1 行。概览 `Overview.module.scss` → `workspace/Workspace.module.scss` 6 行。投屏 `Toolbar.tsx` → `native-mirror/Toolbar.tsx` 和 `screencast/components/ToolbarToggle.tsx` 各 2 行。
- 对已删除的 App 样式、旧工具栏 9 项，另核 `eff5807`、`db27331`、`f13c952`。工作区导航、设置和设备选择在新位置运行，旧文件名退出后继续追踪这些功能和样式。
- `src/share` 在导入树与当前树保有 60 个同名路径，11 个当前 blob 与导入内容相同，包括 `main/lib/{autoLaunch,store}.ts`、`renderer/lib/{contextMenu,hooks}.ts`、`renderer/mixin.scss`、两份设置样式和入口/说明/类型文件。[共享 preload](shared-preload-migration.md)、[语言/日志/偏好](shared-preferences-migration.md)、[工厂](shared-window-manager-migration.md)、[弹窗](shared-dialog-migration.md)、[终端](shared-log-terminal-migration.md)、[预览](shared-preview-migration.md)、[关于](shared-about-migration.md)、[进程](shared-process-migration.md)、[工具窗](shared-tool-window-migration.md)、[投屏按钮](shared-toolbar-icon-migration.md)各自有组件记录。仍需核查的输入还包括主进程 IPC、更新器、两端 contextMenu、共享 renderer 工具与样式。
- `src/renderer/icon` 当前 47 个文件与 `3d0720b` 导入的 137 个条目没有相同 blob。#122 提供 SVG 来源、生成 CSS、两平台安装验证和字形结果。本批另核 Windows 构建的回退 SVG 及旧字体指纹。Luna 字形、Simple Icons 品牌图案和应用入口品牌图标按各自来源记录。

可用以下命令复核历史，两个 gitlink 的提交号由第一条命令列出。

```sh
git ls-tree -r 2b1439f
git diff --raw --no-abbrev --no-renames 2b1439f 87e36e54
git blame -w -M -C -C 2b1439f..87e36e54 -- src/main/lib/hdc/hilog.ts
git show --find-renames eff5807 db27331 f13c952 -- src/renderer/main
git diff --name-status 3d0720b 87e36e54 -- src/share src/renderer/icon
```

### 公开源码候选复查

2026-12-13，在 `f872aef9` 加工作区改动上运行[历史追踪脚本](evidence/check-echo-history.py)。按下节跨文件范围选择 445 个文件，包含根目录脚本与配置、`.github/`、`script/` 和 `src/` 下的指定文本类型，排除锁文件及单独复查的两个快照目录。补齐历史对象后，关闭 Git 自动获取，以 `2b1439ff` 为边界，逐文件读取工作区的 `git blame -w -M -C -C --line-porcelain`。下列匹配包括空行和标点，不按行数决定授权。

Echo 原树有 107 个普通文件和两个 gitlink。按原路径，88 个文件已改，18 个已移除，仅 `.github/FUNDING.yml` 原样保留，内容为 surunzi 的两条资助入口。原许可正文留在 [AGPL 文本](../../LICENSES/AGPL-3.0.txt)中。跨路径命中仍是[下表](#echo-历史对象复验)的 17 组、32 行，来源行与目标路径均相同。两处目标行号更新为 `audit-harmony-native.mjs` 153 行和 `uitestDriverPool.ts` 147 行。

同路径命中 79 个文件的 1,322 行。脚本列出每组的源行及当前行，可与 [109 项原始登记](#109-项逐路径登记)交叉核对。

| 范围 | 文件 / 行 | 复查内容和处置 |
| --- | ---: | --- |
| 根目录、脚本及 GitHub 配置 | 13 / 134 | 资助入口、工作流字段和环境变量名、npm 脚本及依赖、Vite 配置和 HTML 入口。保留资助归属及[桌面构建记录](#桌面构建暂存)。 |
| `src/common` | 4 / 116 | 中文设备和菜单短语、类型接口及主题字段。保留现有协议、键名与标签。 |
| 主进程和预加载 | 15 / 260 | 日志、就绪回调、HDC 导入、设备参数映射、调用与 IPC 注册、设置默认值。对照[主机与概览实现](#鸿蒙主机枚举与概览数据)和[预加载改写](desktop-preload-migration.md)。 |
| `src/renderer/theme.scss` | 1 / 170 | 最长连续 65 行为日志色阶。核对[主题生成器](#桌面主题生成)及其输入，沿用兼容值，生成测试通过。 |
| 其余 renderer | 46 / 642 | 导入、样式选择器、布局和设备字段、React 状态、错误提示、画布初始化、剪贴板调用及置顶按钮等。比对[工作区和布局](#工作区概览布局及-renderer-共享入口)及[投屏工具栏](#鸿蒙投屏画布客户端与工具栏)的改写记录。置顶保留标题、状态和切换调用，受当前会话和按下状态控制。 |

未发现需另行处置的新跨路径实现。保留 [Echo / surunzi 署名](../../script/lib/vendor-notices.mjs)及[来源说明](../../vendor/manifest.json)。原有 Echo 材料继续排除在本项目 MIT 授权之外。范围追踪可能漏掉重排、变名和拆分的内容。共享快照及成品输入另见[候选复验](mit-runbook.md#源码与声明复验)。

### Echo 历史对象复验

2026-12-12 在本机非浅克隆中复查。原审计（`898bca5b`）在 `4c0fdf97` 的 73 个同名文本路径中读到 38 个，另 35 个因缺少中间历史对象未能核对。本次对同一提交和 `fc0bd117` 分别执行 `git blame -w -M --line-porcelain`，两次均完整读到 73 个路径（`src/` 69、`script/` 3、工作流 1），分别为 9,545 行和 10,736 行。原 35 项中仍不可读的有 **0 项**。本地 `master`、`origin/master` 和标签 `v1.0.5-dev.6`、`v1.0.5-dev.7` 均包含 `4c0fdf97`。`git rev-list --objects --missing=print --all` 未列出缺失对象。

Echo 的 109 项中，107 个普通文件在 `fc0bd117` 有 2 个同路径同内容（`LICENSE`、`.github/FUNDING.yml`）、87 个同路径有变化、18 个原路径已移除。另 2 项是外部 gitlink，主仓只记录提交号。此次离线复验时本机主仓没有上表所列的 `electron-share@f9898acb` 和 `icon-share@b463613b` 提交对象。后续已用上游提交与 `3d0720b` 的导入快照完成[来源核对](#两个外部-gitlink-的来源核对)。

**跨文件匹配。** 按上节范围复跑 `87e36e54`，323 个文件均可读，重现 8 组、21 行。相同规则在 `fc0bd117` 读到 424 个文件，按来源和目标路径配对得到 **17 组、32 行**，涉及 16 个目标文件。表中应用路径相对 `src/`，工作流和脚本相对仓库根目录。行号按两个固定提交分别列出，空行也计入。

| Echo 来源（`2b1439ff`） | 目标（`fc0bd117`） | 行数 | 匹配内容 |
| --- | --- | ---: | --- |
| `.github/workflows/build.yml` 11–12 | `.github/workflows/update-acceptance.yml` 14、16 | 2 | 工作流的 `strategy`、`matrix` 键 |
| `.github/workflows/build.yml` 11–12 | `.github/workflows/plus-update-acceptance.yml` 35、37 | 2 | 同样的两个矩阵配置键 |
| `script/resources.mjs` 33 | `script/audit-harmony-native.mjs` 149 | 1 | 空行 |
| `main/lib/hdc/bundle.ts` 52–56 | `main/lib/hdc/bundleList.ts` 7–11 | 5 | 五个系统包名，枚举与过滤实现见 #134 |
| `main/lib/hdc/bundle.ts` 129 | `main/lib/hdc/onlineBundleInfo.ts` 5 | 1 | 应用信息服务的 URL 常量 |
| `main/lib/hdc/uitest.ts` 21 | `main/lib/hdc/uitestDriverPool.ts` 146 | 1 | 按连接键调用 `client.getTarget` |
| `main/lib/hdc/webview.ts` 9、26–27、31 | `main/lib/hdc/webviewTargets.ts` 2、13–14、22 | 4 | 两个空行和两个右花括号 |
| `renderer/main/components/application/BundleInfoModal.tsx` 4 | `renderer/main/components/application/ApplicationActions.tsx` 5 | 1 | 弹窗样式导入 |
| `renderer/main/components/application/Application.tsx` 8、28 | `renderer/main/components/application/ApplicationCollection.tsx` 3、10 | 2 | `observer` 和日期格式化函数导入 |
| `renderer/main/components/process/Process.tsx` 24、3 | `renderer/main/components/application/ApplicationCollection.tsx` 14–15 | 2 | 窗口尺寸钩子和 store 导入 |
| `renderer/main/components/shell/Term.tsx` 2 | `renderer/main/components/hilog/useLogStream.ts` 3 | 1 | store 导入 |
| `renderer/main/components/screenshot/Screenshot.tsx` 17 | `renderer/main/components/layout/LayoutPreview.tsx` 5 | 1 | Luna 图片查看器导入 |
| `renderer/main/components/overview/Overview.module.scss` 49–51 | `renderer/main/components/workspace/Workspace.module.scss` 108–110 | 3 | 单行文字溢出省略样式 |
| `renderer/main/store/settings.ts` 1 | `renderer/main/store/index.ts` 1 | 1 | MobX 导入 |
| `renderer/main/components/application/Application.tsx` 32 | `renderer/native-mirror/App.tsx` 7 | 1 | 文件拖放判断和通知函数导入 |
| `renderer/screencast/components/Toolbar.tsx` 1、8 | `renderer/native-mirror/Toolbar.tsx` 1、4 | 2 | `observer` 和工具栏图标导入 |
| `renderer/screencast/components/Toolbar.tsx` 9–10 | `renderer/screencast/components/ToolbarToggle.tsx` 3–4 | 2 | 翻译函数和工具栏样式导入 |

<details>
<summary>在仓库根目录离线复验（Git 2.54.0、Python 3）</summary>

前两行输出提交、同名路径数和行数。第三行输出提交、扫描文件数、跨文件组数和行数，随后列出每组的来源行与目标行。将单独赋值的 `ref` 改为 `87e36e54` 可复跑旧表。任一 Git 命令失败时脚本中止。

```sh
GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL='' python3 -B - <<'PY'
import collections, re, subprocess
def git(*args):
    return subprocess.check_output(['git', *args]).decode()
def paths(ref):
    return set(git('ls-tree', '-r', '--name-only', ref).splitlines())
start = git('rev-parse', '2b1439ff').strip()
for ref in ('4c0fdf97', 'fc0bd117'):
    same = sorted(p for p in paths(start) & paths(ref)
                  if p.startswith(('src/', 'script/', '.github/workflows/'))
                  and re.search(r'\.(tsx?|mjs|s?css|json|yml)$', p))
    lines = sum(git('blame', '-w', '-M', '--line-porcelain', ref, '--', p).count('\n\t') for p in same)
    print(ref, len(same), lines)

ref = 'fc0bd117'
files = sorted(p for p in paths(ref) if ('/' not in p or p.startswith(('src/', 'script/', '.github/')))
               and not p.startswith(('src/share/', 'src/renderer/icon/')) and p != 'package-lock.json'
               and re.search(r'\.(tsx?|js|cjs|mjs|s?css|ya?ml|html|json|ps1|py)$', p))
hits = collections.defaultdict(list)
for dst in files:
    data = git('blame', '-w', '-M', '-C', '-C', '--line-porcelain', start + '..' + ref, '--', dst)
    for line in data.split('\n'):
        if re.match(r'^[0-9a-f]{40} ', line):
            commit, old, new, *_ = line.split()
        elif line.startswith('filename ') and commit == start and line[9:] != dst:
            hits[line[9:], dst].append((int(old), int(new)))
print(ref, len(files), len(hits), sum(map(len, hits.values())))
for pair, rows in sorted(hits.items()):
    print(*pair, rows)
PY
```

</details>

上述行归属只用于定位。还需结合各批独立实现记录复核改名、拆分与复制，并对正式候选逐项核对素材来源和实际随包路径。[桌面输入审计](../../script/audit-desktop-inputs.mjs)的 25 个历史提交均可解析，按 `fc0bd117` 的路径清单复跑其 155 条历史 blame 查询均成功。该工具的历史基线固定为 `87e36e54`，完整运行会生成三份 Vite 构建和输入清单。本次只复验 Git 历史，未重建或验收安装包，未变更授权结论。

### 两个外部 gitlink 的来源核对

2026-12-12，以 `5046fe9e` 为基线。Echo `2b1439ff` 的 `.gitmodules` 给出下表 URL，两项 gitlink（模式 `160000`）在导入前的 `3d0720b^` 仍指向相同提交。分别读取这两个上游提交，返回的提交号均与 gitlink 一致，根树 ID 均与 `3d0720b` 将对应路径转为普通目录（模式 `040000`）后的子树 ID 一致。

| 导入路径与原始 URL | Gitlink 指向的上游提交 | 上游根树与导入子树共用的 Git ID | 文件数 |
| --- | --- | --- | ---: |
| `src/share` · `https://github.com/liriliri/electron-share.git` | [`f9898acb070bbadb7d9b9ea2b72ec2e40c26e943`](https://github.com/liriliri/electron-share/commit/f9898acb070bbadb7d9b9ea2b72ec2e40c26e943) | `f80d3edd705bd9666bb6c61e15a053c29a4ef64a` | 62 |
| `src/renderer/icon` · `https://github.com/liriliri/icon-share.git` | [`b463613b5ad5829131ab73268cfdc8910869a1d5`](https://github.com/liriliri/icon-share/commit/b463613b5ad5829131ab73268cfdc8910869a1d5) | `9a5e2ef11c2cc6bf68c676e41cd626bb93af8123` | 137 |

在仓库根目录运行以下命令。每个快照依次输出本地文件数、上游提交号及其根树 ID、上游递归清单的树 ID 和统计。两份清单均未截断（`false`），blob 数与本地一致，末列根目录 LICENSE 文件数均为 0。

```sh
git show 2b1439ff:.gitmodules
git ls-tree 2b1439ff -- src/share src/renderer/icon
git ls-tree 3d0720b^ -- src/share src/renderer/icon
git ls-tree 3d0720b -- src/share src/renderer/icon

check_echo_snapshot() {
  repo=$1
  dir=$2
  commit=$(git rev-parse "2b1439ff:$dir") || return 1
  tree=$(git rev-parse "3d0720b:$dir") || return 1
  git ls-tree -r "$tree" | awk '$2 == "blob" {n++} END {print n}'
  gh api "repos/liriliri/$repo/git/commits/$commit" --jq '[.sha, .tree.sha] | @tsv' || return 1
  gh api "repos/liriliri/$repo/git/trees/$tree?recursive=1" --jq '
    [.sha, .truncated, ([.tree[] | select(.type == "blob")] | length),
     ([.tree[] | select(.path | test("^LICENSE([.]|$)"; "i"))] | length)] | @tsv'
}
check_echo_snapshot electron-share src/share
check_echo_snapshot icon-share src/renderer/icon
```

本次确认的是两个固定提交与导入时的完整目录内容。两个快照根目录均无独立 LICENSE，树 ID 一致不能证明获得改授 MIT 的许可。继续保留原署名和历史声明，按实际使用的代码、图标、默认图和字体核对来源、授权及正式成品中的路径。

## Renderer 包安装与设置写入

以远端 `7868a337` 和 Echo `2b1439ff` 为来源与行为基线。新 `src/renderer/lib/util.ts` 按 [组件 MIT](../../LICENSES/MIT.txt) 登记。拖放逐文件经原生桥接解析路径，保留 HAP/APK 大小写不敏感匹配、部分失败反馈及原生选择器多选过滤。安装按输入顺序继续，至少一项成功返回真。通知转义译文，IPC 接收原始路径。设置写入将 MobX 可观察值转为快照并等待持久化请求。

Windows 基线原有 51 项定向测试通过，扩充的入口契约在基线 11 项通过。候选 56 项定向验证及改动文件 ESLint、i18n 通过。实窗文件选择、系统拖放与真实设备安装另验。回退本批并重建 renderer，无设置迁移。

## Renderer 设置状态

2026-12-04，Renderer 设置状态重写以 `58028670` 为基线。Echo / surunzi 的 `2b1439ff` 在同名文件维护主题、HDC 路径和退出行为。新 [Settings store](../../src/renderer/main/store/settings.ts) 依据现行工作区消费者、设置 IPC 和基线交互测试独立实现，按[组件 MIT](../../LICENSES/MIT.txt)登记于桌面 notices，保留 Echo 历史署名。

工作区仍构造公开的 `Settings`，默认值依次为 `language: system`、`theme: light`、空 HDC 路径、退出时保留 HDC 和关闭预发布更新。构造时先订阅 `changeSettingsStore` 再发起五项并行读取，失败保留当前值，调用 `init()` 可重新读取。写入等待现有 IPC，失败通过 Promise 返回给调用者，同键写入和外部通知的修订令牌阻止旧读写应答发布，其他键独立。五项继续由 MobX 观察，语言沿用共享 `resolveLocale` 的动态目录，并将无法解析的设置显示为 `system`。工作区编排、preload 和主进程设置处理沿用基线。

- Windows / Node 22.21.1 的干净基线原有 19 项定向测试通过。新增失败后显式重读、同键写入逆序回包、跨键隔离与 MobX 观察用例后，`node --test test/settings-sync.test.cjs test/i18n.test.cjs test/shared-preferences.test.cjs test/settings-page.test.cjs` 在基线和候选均为 20/20。仅在内存中移除基线旧写入检查时，新用例因旧值覆盖而失败。
- 基线和候选使用实际共享语言模块执行同一组 VM 操作，五项观察值、动态注册语言的规范化、IPC 原始写入值、未知键与拒绝写入的记录逐项一致。
- 候选 Vite 生产 renderer 在内存构建，source map 收录工作区实际使用的 `settings.ts`。该文件的 ESLint、TypeScript 定向诊断、Prettier、i18n 和 `git diff --check` 通过。桌面 notices 生成结果只增加本组件一行。

该批通过最终复审，由 [#300](https://github.com/MonsterXia/scrcpy-plus/pull/300) 合入 `45a80875`。Electron 实窗、真机及安装版留待相应批次。回退本文件和对应 notices 登记并重建 renderer 与桌面暂存目录即可恢复旧实现，无配置迁移。

## 候选验证

Windows x64，Node 22.21.1、npm 10.9.4。独立检出按锁文件安装并执行 `npm run build:vendor`，重建 18 个本地包和 Tango。设备传输和窗口发送在 HiLog 契约测试中由夹具提供，PID 解析、缓存、去重和四个 IPC 注册走生产模块。

| 命令 | 结果 |
| --- | --- |
| `node --test test/hilog-lifecycle.test.cjs` | 原有 11 项在基线上通过。追加“双设备同 PID 逆序应答”和“快照缺项后重试”后，基线和候选均为 13/13。含暂停→恢复、查询失败、双流共用查询、重复关闭与 reader 解绑。 |
| `node --test test/hilog-lifecycle.test.cjs test/debug-workspaces.test.cjs test/shared-preload.test.cjs test/automation-artifacts.test.cjs test/android-desktop-streams.test.cjs test/build.test.cjs` | 53/53。Windows 联接测试需要临时目录联接权限；在有该权限的环境通过。覆盖 renderer、preload、Android 分流和暂存包声明。 |
| `npm test` | 应用 1,510 通过，5 跳过，0 失败。Licia 常规和 fallback 各 606 通过、4 pending。 |
| `npm run lint` | ESLint、双语目录、插值和词条检查通过。 |
| `npm run build:main -- --sourcemap`、`npm run build:preload -- --sourcemap`、`npm run build:renderer -- --sourcemap` | 依次生产构建通过。main 的 823 个映射来源含新会话模块和保留的有限采集模块；二者的 `sourcesContent` 经换行归一化与工作树一致。preload 有 8 个映射来源，renderer 的 27 个 JS 映射共列出 361 个不同来源名。 |

从三个构建目录选取非 `.map` 文件，按 `script/build.mjs` 的顺序生成桌面 notices 并加入根 LICENSE，再用 `@electron/asar.createPackage` 封装本地核查用 ASAR。读回 main、preload、renderer 入口和 LICENSE，字节与暂存目录一致。随包 notices 可读回 Echo / surunzi、三库来源、新会话文件路径与 MIT 正文。运行 `script/lib/ui-asset-check.mjs` 的 `verifyRendererArchive(archive)` 检查了包含 43 个文件的 renderer，命中当前回退 SVG，旧默认 PNG、MiSans、旧 WOFF 指纹均未命中。15 个已删路径均未出现在 renderer 的 JS 源映射。样式的迁移仍需结合当前 CSS 内容验收。

本机带映射构建的 `main/index.js` SHA-256 为 `b1ffe96687957250d204a8f308b37dde2d9359e924604a2197d42861e16f04c2`，本机核查用归档位于 `dist/echo-hilog-audit.asar`，SHA-256 为 `5ccd418872ccaa7d23ef5b9e4ba618d96d949cb57289d1daa22b33675244e3df`。这个归档覆盖三个 JS/UI 输出与两份声明，未封装设备资源或安装器。

在独立检出中可直接复核这份本机归档的哈希、渲染资产和来源声明。

```powershell
Get-FileHash dist/echo-hilog-audit.asar -Algorithm SHA256
node --input-type=module -e "import {verifyRendererArchive} from './script/lib/ui-asset-check.mjs'; await verifyRendererArchive('dist/echo-hilog-audit.asar')"
node -e "const a=require('@electron/asar'); console.log(a.extractFile('dist/echo-hilog-audit.asar','THIRD_PARTY_NOTICES.txt').toString().split('\n').filter(s=>/Echo by surunzi|2b1439ff|hilogSessions/.test(s)).join('\n'))"
```

## 后续批次

Echo 本轮已启动的工作见[近期合入记录](#近期合入记录)。未启动的实现、待补来源、设备与正式发行验收见 [MIT 长期 Runbook](mit-runbook.md#echo-剩余范围与验收)。

## 鸿蒙独立截图事务

来源为 Echo `2b1439ff` 的 `hdc.ts/screencap`，余项审计固定在 `7868a337`，实现从 #293 合入后的 `78b3e86e` 开始。基线夹具复现了 HDC 切换后取回与清理走新端口，以及取消或设备上下文不匹配时已经开始暂存。改动位于混合来源的 `hdc.ts` 及已有的 `finiteShell.ts`，许可与 notices 沿用现有登记。

- `screencap` 继续返回 Base64，`screen.snapshot` 继续返回 JPEG 字节。事务先校验设备键与请求状态，再固定 HDC 主机、端口和可执行文件。固定 `snapshot_display` 与 `file recv` 共用该端点，桌面预算为 30 秒，自动化沿用调用方截止和取消信号。下载后校验 32 MiB 上限与 JPEG 首尾标记。读取最多再探测一字节，以识别检查大小后继续增长的文件。
- 仅在截图命令可能发出后尝试一次远端清理，握手和就绪探测不计入。清理使用原端点及独立 5 秒预算。本机目录每次调用独占，正常结束及已确认停止的失败路径均尝试清理。清理错误写入诊断，保留已验 JPEG 或原操作错误，自动化仍按调用方状态分类取消与超时。Android 截图、投屏帧和输入路径沿用原入口。
- Windows Node 22 定向测试 40 项通过，其中新增截图夹具 13 项。覆盖切换端点、并发隔离、取消前后、失败确认、大小与 JPEG 校验、清理失败和两个返回格式。另有 136 项有限 Shell、概览及目标枚举回环用例通过。默认沙盒拒绝回环连接并返回 `EACCES`，授权本机回环后复验通过。`build:main`、变更文件 ESLint 和 TypeScript 诊断检查、i18n 通过。未运行全量应用测试、Electron GUI 或真机。下一步在授权设备复验原图、下载中拔插及原端点的临时文件清理，再接共享有限命令批次。
- 独立复审核实 `7bee958c` 的 Windows 原生启动器对已配置的 `.cmd` HDC 包装脚本返回 `EINVAL`。`.cmd` 和 `.bat` 改用 hdckit 的 execa 已依赖的 `cross-spawn`，保持独立 argv 和输出上限。新增真实 `.cmd` 夹具在基线复现 `EINVAL`，修正后逐项核对端口、设备键及带空格和元字符的收发路径。复验 41 项定向测试和 `build:main` 通过。
- `cross-spawn` 沿用锁文件中的版本，其许可随桌面 notices。Windows 事务、有限 Shell、包装器与发行暂存夹具合计 72 项通过，生产 main 的 source map 收录此启动器。
- 最终复审在 `ae4b1da` 复现了取消返回后 `.cmd` 的前台子进程仍写入文件。包装器停止时对本次启动的 PID 使用 `taskkill /T /F`，最多等 5 秒确认树终止和包装器关闭。确认后保留 `CANCELLED` 或 `TIMEOUT`；无法确认则返回不可自动重试的 `OUTCOME_UNKNOWN`，保留本机 `scrcpy-plus-snapshot-*` 目录和设备端 `/data/local/tmp/scrcpy-plus-*.jpeg`。只有确认相关进程退出后才可清理这些文件。真实 `.cmd` 夹具确认返回后没有迟写，无关的兄弟进程继续运行。截图夹具确认取消信号存在时仍保留未知结果及两处暂存。Windows 定向复验 45 项通过。
- 在重置基线 `06626ab843f957476af83372c3c45cd72e25982e` 上复现 HTTP 与 CLI 在截止时早于清理返回可重试的 `TIMEOUT`。HTTP 在截图包装器仍可能运行时返回不可重试的 `OUTCOME_UNKNOWN`，后台沿用原有停止预算。已发出的截图请求若无有效响应，CLI 和 MCP 同样返回未知结果。Windows 定向复验共 11 项通过，覆盖 HTTP 与稍后调度结果一致、暂存保留、真实包装器确认停止后退出活跃状态、注入失败仍为活跃状态、CLI 输出与 MCP stdio，以及普通读写和发出前取消。该轮未接真机或启动 Electron。

## 截图面板 PNG 转换

实现提交为 `112cca6a`，基线为 `0a0c8667`。鸿蒙截图面板的复制按钮接收设备 JPEG，将其转换成 PNG，再交给剪贴板写入接口。已有 PNG 直接保留原字节。切换设备后，面板会丢弃旧设备的转换结果。保存按钮沿用捕获格式。

原实现位于 `src/renderer/main/lib/util.ts` 的 `toPng`。对 `2b1439f..0a0c8667` 的范围 blame 可见 Echo 的画布转换和本仓 `db27331d` 增加的解码失败处理。新[截图转换模块](../../src/renderer/main/lib/screenshotPng.ts)依据面板的复制契约、基线输出和错误编写，复用 [#135 的 MIT 图像加载器](../../src/renderer/screencast/lib/util.ts)。每次调用在独立画布按源图宽高绘制并编码。原导出路径继续提供 `toPng(source): Promise<string>`。该文件列入[随包声明](../../script/lib/vendor-notices.mjs)，许可正文见 [MIT](../../LICENSES/MIT.txt)。

在 macOS 27.2.1 arm64、Node 22.22.3、Electron 45.0.0（Chromium 156.0.8078.48）上验证。

| 检查 | 结果 |
| --- | --- |
| `node --test test/everyday-tools.test.cjs test/screenshot-clipboard.test.cjs` | 基线加本批契约与候选均为 12/12。覆盖并发图片尺寸、解码失败、缺少画布上下文、设备切换及原生 PNG 字节保留。候选连同 `test/build.test.cjs` 和 `test/port-mapping-lifecycle.test.cjs` 为 44/44。端口面板夹具沿用共享 TS 加载器，以便其真实 `normalizePort` 依赖能继续解析。 |
| `npm run build:renderer -- --sourcemap`、`npm run lint` | 本地 18 个依赖、Tango 与生产 renderer 构建通过。源映射收录的转换源码与工作树逐字一致，所在 `App-DqKoX1NV.js` 的 SHA-256 为 `c26a4d93d110251f7a1b2556ba328cbb9f6d1c5a42e29948d0a292341f99d356`。ESLint 与 i18n 通过。生成的 notices 含组件路径、MIT 原文和 Echo 署名。 |
| 全量回归 | 从当前锁文件重装后执行 `node --test --test-concurrency=3 test/*.test.cjs`，1,616/1,616 通过。默认并发的早期运行遇到一次 CLI HTTP 请求截止时间断言失败。在相同代码上重跑完整 `npm test`，应用 1,616/1,616、Licia 常规与 `--fallback` 各 606 通过、4 pending。 |
| 基线与候选在 Electron 中对照 | 在隔离 BrowserWindow 同时转换 3×9、13×4 各一份 JPEG 和含透明像素的 PNG。重新解码后，四组 RGBA 像素分别与源图一致，两版输出的 PNG 字节逐组相同。损坏输入均拒绝并报告 `Image decode failed`，2D 上下文不可用时均报告 `No ctx`。 |
| 中英文截图面板复制 | 用隔离的 `script/ui-preview` 预览加载本次生产 renderer，以对应预览图的 JPEG 作为设备应答。点击「复制」或 “Copy”，在浏览器剪贴板写入边界取得单个 `image/png`，解码尺寸均为 360×720。未写系统剪贴板。 |

独立审查在首版发现 `new Image()` 或设置 `src` 同步抛出异常时，外层 catch 改写了原异常。修订后仅浏览器 `onerror` 事件生成截图专用解码错误，两个同步异常均按原对象拒绝。投屏帧继续收到原始错误事件。新契约先在首版复现失败，修订后的截图、投屏、端口与构建六套测试 59/59；上述 Electron 像素对照和中英文实窗也已复验。

回退本批组件提交并重建 renderer 可恢复旧转换。该操作没有磁盘数据迁移。真实设备截图、系统剪贴板粘贴及 Windows 安装版仍待验收，截图面板其余来源继续在上表跟踪。

## 鸿蒙前台应用查询

以 `78b3e86e` 为行为基线。Echo `2b1439ff` 的 `bundle.ts#getTopBundle` 是原入口，现由独立的 [前台应用解析器](../../src/main/lib/hdc/foregroundBundle.ts) 消费 `aa dump -a` 的输出。沿用 IPC、可选设备上下文及 `bundleList.ts` 的系统应用判定。新模块单独登记为[组件 MIT](../../LICENSES/MIT.txt)。

以进程记录头和状态行限定记录范围，支持 PID 在进程名之前及 CRLF。首个具有自身有效正整数 PID 的非系统前台记录优先。仅有名称可确认时，`apps.top` 保留首个名称并返回 `pid: 0`。无符合条件的前台名称时返回空名称和零 PID。无记录头的输出也单独识别 `uiextension provider`，扩展 PID 不参与前台选择。遇到同级的进程名或明确退回上级的 PID 行时恢复主记录解析。

原有 WebView 与包枚举定向基线 9 项通过。加入子段保护的候选通过 69 项 WebView、包枚举、包 IPC 和 preload 用例，完善缩进边界后复验其中 61 项通过，两次均有 1 项 Windows 平台跳过。无记录头的扩展 PID 回归在 `11951fee` 复现错误归属；扩展段自身缺失 PID 时，退回上级的 PID 行仍属于下一条主记录。新增用例覆盖两种换行、记录分隔、子进程 PID、无效或重复 PID、上下文透传和原 IPC。改动 TypeScript 的 ESLint、新解析器的格式检查和 MIT notices 读回通过。真机 `aa` 输出与实时前台切换待验。

## 设备资源准备

2026-12-13，HDC 已切换到 [OpenHarmony SDK 官方预编译件](hdc-distribution-provenance.md#官方预编译-hdc)。[Hypium 1.1.3](harmony-device-provenance.md#当前供货路径) 和六个视频库共用固定的华为云 wheel。下表四份 ZIP 和对应测试记录保留作历史对照。

### 早期设备归档

基线 `21dbe0fe` 的 `script/resources.mjs`（Git blob `f350f0b9`）使用 zx、Licia 和外部 unzip 下载并展开两个设备归档，再调用本仓的 HOScrcpy 准备器。此次按 npm 入口、工作流、目录内容和调用方的契约独立编写[资源准备脚本](../../script/resources.mjs)，该脚本使用[组件 MIT 许可](../../LICENSES/MIT.txt)。运行 `npm run init` 或 `npm run resources` 会用 curl 下载下表的固定归档，核对 SHA-256 后解压至私有临时目录，在目标目录锁内准备并整组切换，保留原有附加文件。ZIP 解包器 `@electron-internal/extract-zip@1.0.5`（BSD-2-Clause）及进程间目录锁 `proper-lockfile@4.1.2`（MIT）均来自已有锁文件，由脚本直接声明为开发依赖。

| 归档 | 镜像提交 | 归档 SHA-256 |
| --- | --- | --- |
| hdc-mac-arm64.zip | `442ef860` | `be8538ac2f4982afb73517a0d2695916548df23db1fb8b75fa01385699deadcb` |
| hdc-mac-x64.zip | `442ef860` | `aac3ac6c735f3b26fb324f70f3835f91f1619306d9167c543520800b707d0df4` |
| hdc-win-x64.zip | `442ef860` | `9b24e90859062e9f0d4231785a70dcb9ddf0798da061278b52b2ed510d4335a3` |
| uitestkit_sdk-1.1.0.zip | `dfb80bfe` | `6788c9859eab844adc70b80368fc45639aa73d3d551728913bf570d16f4b6187` |

分别对下载文件执行 `git hash-object`，四个 blob 均与原脚本使用的镜像 master（检查时为 `ce9844f6`）中同名文件相同。当前两平台构建工作流从 `npm run init` 进入新脚本。升级工作流在 `previous` 检出目录中调用旧版 zx 脚本以准备历史基线。

macOS arm64、Node 22.22.3 验证结果：

- 在独立工作树运行旧入口并记录 `resources` 下各普通文件的路径、Unix 模式及 SHA-256，再运行候选 `npm run init`。HDC 的两个文件、SDK 的三个文件及 HOScrcpy 六个库和三份材料共 14 项逐项相同。macOS HDC 的模式为 0755，SHA-256 为 `b492a64a6d4ba8fc95f10d791b7a182d2c00b068763aa87b4fd0ae15dbdd05c1`。独立展开三种 HDC 选择及其配套 SDK，15 次成员读取与 ZIP 内原文逐字节一致。
- `node --test test/device-archive-preparation.test.cjs test/native-video-archive.test.cjs test/native-video-resources.test.cjs test/build.test.cjs` 通过 15/15。覆盖平台选择、HTTP 失败、摘要或 ZIP 无效、目录切换失败回滚、中断后重试和同一归档并发安装。构建暂存回归使用夹具。ESLint 和 i18n 通过。
- `npm run build:cli -- --metafile-dir <临时目录>` 的两个入口分别有 10 和 116 个输入，均未收录准备脚本及其解包器。桌面构建按目录将 HDC 与 SDK 复制至 `dist/resources`，打包时作为外部资源收集。新准备入口没有旧脚本对 zx 和 Licia 的导入；它们在其他构建步骤中的用途继续跟踪。

独立审查在首版逐文件安装中复现了第二次替换失败后 HDC 与 libusb 架构不匹配。修订后在锁内替换整组目录，切换失败时恢复原目录；下次运行会先恢复中断时留下的整组文件，再联系镜像。再审发现大小写不敏感的卷上旧文件名可能覆盖已验证成员。现用暂存目录实际查找路径别名，未命中的附加文件才会复制。大小写别名、注入 EPERM 和非直连代理的回环夹具均已通过。

[#207](https://github.com/MonsterXia/scrcpy-plus/pull/207) 已合入 `6775a30d`，最终 head 为 `187c55cc`。普通 PR 的 changes 和 test 通过；Sourcery 因额度跳过。两路并发执行全量应用测试 1,631/1,631 通过，Licia 两种模式各 606 通过、4 pending。单独回退该 PR 并重新运行 `npm run init` 即恢复旧准备流程。Windows 主机运行、同源安装版及设备连接验收待做。HDC、libusb、Hypium 与 HOScrcpy 的实际二进制继续进入桌面包，对应源码与再分发材料见[原生清单](dev5-native.md)。

## 桌面封装配置与调度

桌面封装配置以 `4a6448e3` 为基线，独立复审后由 [#299](https://github.com/MonsterXia/scrcpy-plus/pull/299) 合入。Echo `2b1439ff` 的同名入口将应用目录、平台目标与通用发布服务器串在一起。此次依据本仓 npm 入口、工作流、暂存目录和基线配置契约独立实现 [pack.mjs](../../script/pack.mjs)，按[组件 MIT](../../LICENSES/MIT.txt)登记。桌面 AGPL-3.0 声明与 Echo 历史署名继续保留。

入口用 `dist/package.json` 的应用和发布元数据合成 electron-builder 配置。默认输出为 `release/<version>/`，相对 `SCRCPY_PLUS_PACK_OUTPUT` 从调用目录解析。NSIS、DMG、应用 ID、制品名称、更新通道、资源与 USB 过滤沿用基线。上传需要显式 `--publish` 且未指定 `--no-publish`，正式 macOS 签名和 MIT 候选仍拒绝不兼容的发布参数。原签名、公证、DMG 元数据、Electron notices 和 macOS libusb 钩子由既有实现提供。

适用的 MIT 许可和 HarmonyOS 成员校验通过后才调用封装器。Windows 单次封装使用独立 NSIS 模板，模板准备或封装失败时也回收该目录。

- Windows 运行 `node --test test/release-pack.test.cjs test/macos-release.test.cjs test/device-archive-preparation.test.cjs`，改写通过 27 项。其中 17 项封装契约测试使用基线源码复验也全部通过。测试替换 builder 调用和 Apple 命令，检查传入配置、失败顺序、临时目录回收和发布开关。
- ESM 入口以模拟 Windows、封装器和文件系统的方式验证调度。桌面 notices 生成结果与基线相比仅新增本批 MIT 条目。脚本语法、ESLint 与 `git diff --check` 通过。

本批验证使用夹具，真实安装包、签名、公证和发布由正式发行流程验收。

## 鸿蒙遥控弹窗

以 `58028670` 的概览对话框、中文和英文翻译及 `main.inputKey` 为契约，重写 Echo `2b1439ff` 派生的 `RemoteControllerModal.tsx` 与样式，两份文件使用 [组件 MIT](../../LICENSES/MIT.txt)。电源、音量、方向和系统导航沿用原 11 个键码、顺序和可访问名称，方向键仍由真实按钮组成。每个可见设备会话一次只派发一个按键，旧设备或已关闭弹窗的应答不会写到当前界面。

Windows 基线的弹窗和工具用例 12/12。候选联同概览生命周期和刷新测试共 23/23，Prettier、i18n 和 Sass 编译通过。使用模拟设备 IPC；实机按键、实际屏幕尺寸和安装包仍待验收。回退并重建 renderer 可恢复旧弹窗，无需迁移设置。

## 端口映射输入

基线 `6775a30d`。设备概览的端口映射弹窗在新增正向、反向规则时，分别格式化本地和设备端输入。按调用者和基线观察到的字符串契约独立实现 [portEndpoint.ts](../../src/renderer/main/lib/portEndpoint.ts)，许可为[组件 MIT](../../LICENSES/MIT.txt)。原 `src/renderer/main/lib/util.ts` 导出保留。删除操作继续使用选中行的端点。自动化入口沿用独立的参数校验。

首尾空白会被去掉。可解析为有限数值的简写会补上 `tcp:`，保留用户键入的前导零、逗号、进制或指数拼写；空白和逗号组成的串按字面值返回。显式 `tcp:`、命名套接字等端点保留拼写。用包含 Unicode 空白、逗号、进制、指数溢出、已有前缀和非数字的 1,737 个不同字符串逐项对照，两版返回值全部相同。

macOS arm64、Electron 45.0.0 验证：

- 在基线加入兼容样例，端口面板 25/25 通过。候选连同 HDC IPC、正反向自动化和构建暂存回归 51/51。ESLint、i18n 通过，生成的桌面 notices 可读回组件路径与 Echo 署名。
- `npm run build:renderer -- --sourcemap` 的基线工作区块包含旧格式化函数及 `licia/isNumeric.js`。候选 `App-DqWjsg--.js`（SHA-256 `cac598c4b6cdee32b2f48e8d1d86fedc83d95b6aba6f2a1ef0bb934813dabbf9`）的映射收录新模块，内容与工作树逐字一致。遍历候选 renderer 的全部 JS 映射，已无 `licia/isNumeric.js`。Licia 其他模块继续按实际输入跟踪。两个 CLI 构建图都没有 `portEndpoint.ts`。
- 两版各在独立配置、隐藏的生产 renderer 窗口打开端口映射。英文浅色和中文深色下，在表单输入 ` 0x1F90 `、` localabstract:socket `，点「新增」后分别收到 `tcp:0x1F90`、`localabstract:socket`。切换反向后收到相反参数顺序。设备调用由 `script/ui-preview` 夹具接收。

[#216](https://github.com/MonsterXia/scrcpy-plus/pull/216) 已合入 `fdfe9284`，最终 head `9ac7d608` 的 changes 和 test 通过，Sourcery 因额度跳过。非实现者独立比对 69,957 组输入，返回值全部相同。单独回退本批提交并重建 renderer 可恢复原格式化。实机建立映射、Windows 安装版与弹窗其余历史实现继续分别跟踪。

## 桌面端口映射弹窗

2026-12-04，端口映射弹窗重写以 `7868a337` 为基线，由 [#298](https://github.com/MonsterXia/scrcpy-plus/pull/298) 合入。Echo / surunzi 的 `2b1439ff` 包含端口方向、反向参数顺序、可排序列和原弹窗样式。本批以现行概览入口、preload 类型、共享弹窗和基线交互回归为契约，独立实现 [PortMappingModal.tsx](../../src/renderer/main/components/overview/PortMappingModal.tsx) 和 [PortMappingModal.module.scss](../../src/renderer/main/components/overview/PortMappingModal.module.scss)。两份实现按[组件 MIT](../../LICENSES/MIT.txt)登记于桌面 notices，沿用 Echo 历史署名。

概览的端口映射工具继续使用共享 WorkspaceDialog、ConfirmDialog、Luna DataGrid 和 [portEndpoint.ts](../../src/renderer/main/lib/portEndpoint.ts)。正向 IPC 按本地、远程的次序传参，反向 IPC 按远程、本地的次序传参。新增使用既有输入格式化，删除使用选中行的原始端点。读取绑定当前设备、弹窗会话和列表代次。删除确认绑定选中行及其代次，关闭、换设备、换方向或刷新后旧确认失效。写入在当前会话内串行，成功后重新列出当前方向。概览绑定设备身份和就绪状态，端口映射与遥控弹窗在切换设备后的首帧即隐藏。store、preload、IPC 与端口后端沿用基线。

- Windows，`node --test test/port-mapping-lifecycle.test.cjs test/workspace-dialog.test.cjs` 通过 31/31。两个新增用例也在基线通过，覆盖两列排序后按键选择实际行、空白输入和同一写入中的重复提交。
- Vite 生产 renderer 在内存构建并核对工作区分块的 source map。无头 Chrome 通过真实概览工具入口加载该构建，设备 IPC 由夹具应答。英文、简体中文和深浅主题各验证 1100 与 420 像素视口。覆盖排序、正反向参数、键盘选行和提交、删除确认与取消、Esc 和焦点恢复、读失败后重试、重新打开保留输入和方向，以及即时切换语言保留排序和输入。
- 变更 TSX 的 ESLint 和 TypeScript 定向诊断、两份源码的 Prettier、i18n 和 `git diff --check` 通过。生成 notices 读回两份组件输入、MIT 文本及原 Echo 署名。
- 独立审查复现了换机时的额外读取，以及两项设备偏好不同步时弹窗可能调用另一个设备。概览现将打开时的设备键传给两个弹窗，每次派发或处理响应时复核当前概览仍指向该就绪设备。定向夹具覆盖独立保存的设备键、切换到 Android 和切换其他鸿蒙设备。

Electron 实窗、实际设备、安装版仍待验收。回退本批并重建 renderer 和桌面暂存目录可恢复原弹窗及声明。

## 设备布局树转换

基线 `79682cea`。布局面板从 Android 或鸿蒙设备读取截图和 XML。原 XML 入口在 `src/renderer/main/lib/util.ts`，坐标和叶节点变换在 `components/layout/Layout.tsx` 的 `transformHierarchy`。后续主干增加了负坐标、非元素子节点、解析错误、目标切换和过期应答处理。本批依据实际树、截图和属性面板读取的 DOM、原 XML 导出与黑盒结果，独立实现 [layoutHierarchy.ts](../../src/renderer/main/lib/layoutHierarchy.ts)，按[组件 MIT](../../LICENSES/MIT.txt)登记。

每次读取使用锁定的 `@xmldom/xmldom@0.9.12` 解析 XML；`xmlToDom` 旧导出可继续返回原始 DOM。面板先检查根与 parsererror，再为展示用的元素添加矩形和叶文本。坐标按设备上报的左右、上下边界计算差，接受带负号的十进制整数，格式无效时保留已有属性。叶节点的 `text` 属性可以生成文本子节点，已有空白、子元素、注释或 CDATA 的节点保留原内容。复制和保存继续使用设备原始 XML。

- 对 436 棵树比较基线和候选变换后的完整 XML 序列化，两版逐项相同。包括根及子节点边界、负值、逆序、极大整数、格式不匹配、已有坐标/子内容、实体和 Unicode。
- 基线增加契约后布局面板 10/10 通过。候选连同布局树键盘、属性、自动化 XML、暂存、截图剪贴板和端口映射共 52/52。新增回归同时核对展示树、复制的原文及保存的文件名、MIME 和原文。
- macOS arm64、Electron 45 的隔离生产窗口以夹具提供截图和布局。基线与候选分别在英文浅色和中文深色下，从 360×720 画布点击设备坐标对应的位置，选中 Text 子节点并在属性面板读回 “Example screen”。没有使用真实设备或系统前台输入。
- `npm run build:renderer -- --sourcemap` 输出 `App-gDV7_YAf.js`（SHA-256 `f7cfea1239b8946358abee16a6801b36e6d79c84149b9df0c25c50bbc5533ff8`）。映射中的布局面板、原工具路径和新模块与工作树逐字相同，旧递归变换已退出这三处源码。Licia 的其他调用者继续分别核对。ESLint、i18n 及桌面 notices 验证通过。

单独回退本批提交并重建 renderer 可恢复原解析和变换。布局采集 IPC、截图缩放与定位、树控件和属性详情各自继续跟踪。Android / 鸿蒙真机布局与同源安装版仍待验收。

[#245](https://github.com/MonsterXia/scrcpy-plus/pull/245) 合入 `34c194dc`。最终 head `ad73edcb` 的 changes 和 test 通过，独立复核与 1,808 项补充比对见 PR。Sourcery 因额度跳过。

## 布局画布命中与绘制

基线 `34c194dc`。布局面板将设备 XML 的展示 DOM 交给截图画布，点击结果供树和详情共用。按用户可见的选中元素和画布绘制调用独立实现 [layoutRegions.ts](../../src/renderer/main/lib/layoutRegions.ts)，许可为[组件 MIT](../../LICENSES/MIT.txt)。四个非空矩形属性按数值读取。按文档顺序描边，点击命中包含左上、排除右下边缘的最小矩形，等面积取后出现的节点。沿用初始面积上限 10¹² 和根元素兜底。选中叠色在描边之后绘制。

- 对嵌套、并列、空树内容，负值、重叠、边界、缺项、零宽、非十进制与非有限数值，以基线和候选分别执行 2,704 次坐标选择、四组完整绘制指令比对。结果相同，序列 SHA-256 为 `3b833f2f778e5b94e3de9558e31d2894c947025bda25aef3a67fecab7ea72d8b`。
- 新增经实际 React 组件的回归，覆盖缩放取整、拖动后释放、根兜底、重叠选中、描边和选中叠色。基线已通过该用例。候选布局套件 14/14、ESLint、i18n 通过，生成 notices 已读回。
- macOS arm64、Electron 45，基线和候选分别以隔离配置在隐藏生产窗口运行英文浅色、中文深色。360×720 画布点击选中 Text，属性显示 “Example screen”；从树选中 Button 后显示 “Continue”。高亮切换前后在三个坐标采样，两版两种配置的 RGBA 均逐项一致。
- 候选 renderer 的 `App-CxbebKEV.js` SHA-256 为 `e1e6636e5e71def2b60ede294a47ed134b803e967fc0ab2fa67a289c5fe8abf0`。映射收录新模块和当前画布调用者，两项源码与工作树逐字一致。旧递归命中和描边函数已从画布输入退出。

单独回退本批并重建 renderer 可恢复旧命中和绘制。画布图片装载、监听、样式和真实设备坐标继续跟踪。

## 独立截图面板

2026-12-04，在 `codex/echo-screenshot-panel` 上以 `scrcpy-plus/master` 的 `7868a337` 为起点。对照 Echo / surunzi 的 `2b1439ff`，按 `git blame -w --line-porcelain 2b1439ff..7868a337 -- <path>` 核对，基线 TSX 的 218 行有 35 行归到历史边界，SCSS 的 126 行有 4 行归到该边界。Codex 依据现行工作区入口、模拟 IPC 回包、导出与剪贴板回归及 Luna 查看器接口独立编写 [Screenshot.tsx](../../src/renderer/main/components/screenshot/Screenshot.tsx) 与[面板样式](../../src/renderer/main/components/screenshot/Screenshot.module.scss)。两文件采用[组件 MIT](../../LICENSES/MIT.txt)。桌面 notices 补入组件路径并保留 Echo 署名，桌面继续按现行 AGPL 声明分发。

- 每个设备键对应独立面板会话。首访自动采集，重拍期间保留上一张图像并禁止同一会话重复采集。设备切换、卸载和旧会话的迟到回包由会话与目标键检查处理。PNG 与兼容 JPEG 按原字节、MIME 和名称下载。复制时 PNG 直接写入，JPEG 经现有 PNG 转换，成功通知在实际剪贴板写入完成后显示。
- 工作区仍通过 `App.tsx` 与 `Panel.tsx` 加载。切换标签保留已访问面板、图像和 Luna 浏览状态。查看工具保留双向旋转、缩放、原始尺寸和复位；样式使用工作区主题变量及独立的网格布局。iOS 的工作区工具路由和布局面板的 [LayoutPreview](#布局截图预览) 各有自己的实现。
- Windows / Node 22.21.1 上，`node --test test/everyday-tools.test.cjs test/screenshot-clipboard.test.cjs test/workspace-navigation.test.cjs test/layout-screenshot.test.cjs` 通过 28 项，包括旧会话回包、异常图片字节、JPEG 下载与复制，以及工作区标签、双语和全部查看指令。`npm run lint`（含 i18n）通过，实测 notices 输出包含组件、MIT 正文及 Echo 历史署名。
- `npm run build:renderer -- --sourcemap` 通过。生产块 `App-CnUI31Yy.js` 的映射包含与工作树一致的面板 TSX，SHA-256 为 `2bfea2c7a000e1d2476665e0f77da67f46094700ea85c6da601a9387faad6519`。`App-BEnDgf3m.css` 含面板网格样式，SHA-256 为 `4812194b3159d2d1c2ec8b2641da2a53f11ef80d5414dc5fe4b9157e23f8c5c4`。构建输出包含既有 Vite、共享 Sass 语法与 Licia `randomBytes` 警告。
- Headless Chrome 158.0.8127.89 加载生产入口和实际 Luna 查看器，以模拟 IPC 和剪贴板检验 en-US / zh-CN、浅色 / 深色、960 / 1180 像素宽（共 8 种组合）。每种组合验证按钮可见性、全部查看工具、标签切换中隐藏及返回后保留图像和变换、PNG/JPEG 下载字节、JPEG 复制为 PNG、错误状态及重试。

回退本批并重建 renderer 可恢复原面板，无需迁移配置。实际设备采集、系统剪贴板、Electron 实窗及同源安装包留待设备与发行验收。

## 布局截图预览

[#257](https://github.com/MonsterXia/scrcpy-plus/pull/257) 合入 `fcc8e494` 后，布局面板仍由旧的 `layout/Screenshot.tsx` 管理画布并装入图片查看器。本批以该提交为基线，根据面板调用、图片生命周期测试和隔离 Electron 窗口中的行为独立实现 [LayoutPreview.tsx](../../src/renderer/main/components/layout/LayoutPreview.tsx) 与[预览样式](../../src/renderer/main/components/layout/LayoutPreview.module.scss)，已登记[组件 MIT](../../LICENSES/MIT.txt)。

每次采集按图片对象辨认。解码完成后绘制当前截图、边框和选中元素，再交给 Luna 查看器。更换图片、清空或卸载会使迟到的解码失效。预览按画布实际显示宽度换算设备坐标，拖动后释放跳过选中。切换边框或选择元素会重绘当前截图。Luna 的缩放、旋转和复位仍由面板工具栏调用。

- 基线增加同 URL 重新采集、清空及卸载后解码回调的检查后通过。候选额外覆盖旧截图迟到、释放事件监听、缩放取整、拖动过滤、叠色及重叠节点选择。原批布局测试 14/14、应用全量 1,735/1,735，ESLint 与 i18n 通过。
- 基线和候选在 macOS arm64、Electron 45 的独立配置和隐藏窗口中加载同一份 360×720 模拟截图。英文浅色和中文深色下，开关边框时像素分别为 RGBA (88,156,245,255) 和 (245,246,248,255)。缩放、复位和重新采集后尺寸与基线逐项相同。画布点选 Text、树中选中 Button 后，两个属性值及三个采样点均与基线一致。
- 原候选生产块 `App-DeyLyWga.js` 的 SHA-256 为 `478e11f7aca0691d187641d2804ef1c6538dad3fdaaf64b5c59d74eea115e681`。Vite 模块图中，布局截图的 TSX 和 SCSS 输入已换成 `layout/LayoutPreview.tsx` 和 `layout/LayoutPreview.module.scss`，生成的 CSS 使用工作区背景和查看器的满幅尺寸规则。独立截图面板在另一目录，继续沿用其现有实现。

从归档快照恢复到 `f4438afd` 后，重新运行上述双语窗口验证，缩放、复位、重新采集、选择与像素读数均与原基线一致。生产块 `App-Ck5-dqzp.js` 的 SHA-256 为 `ae411099f44a962872fd934f5291a8b59755848189f1b9d05e273cdb1caadec6`，两处 TSX 源码映射与工作树一致，模块图读回新 TSX 与 SCSS。`App-nd4jMT5o.css` 含预览容器和查看器规则。布局 14/14、ESLint、i18n 和 notices 通过。首次并发全量 1,853/1,854，设备概览的内存超时重试用例失败；其所在文件单跑 23/23，随后串行全量 1,854/1,854。Licia 两条路径各 606 通过、4 项既有 pending。

回退本批并重建 renderer 可恢复旧预览。验证使用模拟设备应答；实际 Android、鸿蒙设备采集和同源安装包的显示仍属于设备及发行验收。

## 布局树与属性

2026-12-03，布局树与属性重写以 `7868a337` 为基线。本批范围为 `src/renderer/main/components/layout/` 下的 [Tree](../../src/renderer/main/components/layout/Tree.tsx)、[Detail](../../src/renderer/main/components/layout/Detail.tsx) 及两份 SCSS。四个输入作为独立组件按 [MIT](../../LICENSES/MIT.txt) 登记在桌面 notices 中，Echo、surunzi 和上游提交的历史署名见本页开头。

树继续显示投影后的 XML，文本行映射回父元素，设备原始 XML 仍由面板负责复制和保存。Luna 提供方向键导航与节点展开，属性开关切换后保留选中节点与控件焦点。XPath 可单独复制。详情保留类名或标签名、矩形边界、布尔状态与独立的属性值复制。树的滚动区和 XPath 栏分行，属性表在宽屏面板与紧凑抽屉中独立滚动。

- Windows 上用工作树内的包 junction 构建本地依赖。运行 `node --test test/layout*.test.cjs test/luna-layout-runtime.test.cjs test/automation-layout.test.cjs`（PowerShell 展开布局测试路径）通过 27/27。Tree 与 Detail 的同一组 4 项组件用例同时对候选和基线源码运行，两版均通过。新增覆盖包括 XML 文本与属性过滤、切换焦点、XPath、负坐标与布尔值，以及标题和属性值复制。
- 基线和候选的生产 renderer 均在 Windows 无头 Chrome 中以现有模拟设备数据验证英文、简体中文以及深浅主题。四种组合各验证宽屏和紧凑布局，覆盖 Tab 进入树、方向键、画布点选、属性开关、XPath 与属性复制值、XPath 栏的位置和抽屉 Esc 后的焦点恢复。复制值通过模拟浏览器剪贴板调用读回。
- `npm run build:vendor`、`npm run --ignore-scripts build:renderer`、变更 TSX 的 ESLint、Prettier、`npm run check:i18n` 和 `git diff --check` 通过。通过 `vendorNotices()` 读回四个组件输入及原 Echo 署名。

[#294](https://github.com/MonsterXia/scrcpy-plus/pull/294) 已独立审查并合入。Electron 实窗、系统剪贴板、真机及安装版仍待验收。回退这四个输入并重建 renderer 可恢复原树与详情实现。

## 工作区、概览、布局及 renderer 共享入口

对照 `622e369d` 的现行入口及 Echo `2b1439ff` 的历史目录。旧 App、工具栏、布局样式和设备状态由工作区、选择器与分栏接手。原资源名、Luna 网格行为和兼容的持久化字段沿用。

- 主入口重写设备状态读回、选择、导航和共享加载提示。局部或全部发现失败保留已保存的设备偏好，列表只展示确认可用的目标。用户可明确确认暂时显示的候补设备。过期发现和设置读取无法覆盖最近一次用户动作。保留已访问面板的挂载状态以及隐藏区域的键盘隔离。
- 概览重写字段展示、复制和平台操作。剪贴板保证旧请求回退无法覆盖较新的复制。Layout 用工具面板自身选择的设备读取布局，选项与 Overview 不同时在界面明确显示设备。设备不再可用时停止发布迟到的 XML，并停用对其布局的操作和导出。树、属性、截图及 XML 则继续使用各自已迁移组件。
- 汇总桌面设备 IPC 的公开参数和返回值，保留实际 preload 通道及 wire 字段。改写应用操作与状态的中英文文案，保留字典键及占位符。共享窗口 resize 监听按订阅生命周期分配，回调更新无需重复绑定。共享样式保留预期 token、日志配色和标题栏偏移，仅退役无调用方的两条样式及旧 hook。
- 已在合成窗口、真实 React/Luna 组件和生产构建复验。物理设备、系统剪贴板、多屏焦点、真实窗口和安装版验收沿 [MIT Runbook](mit-runbook.md#echo-剩余范围与验收) 跟踪。

## WebView 面板

以桌面 `7868a337` 的主窗入口、preload 方法、Luna 表格接口和合成设备回归为契约，重新实现 renderer 的前台应用轮询、页面行和选中状态、鸿蒙检查器连接及表格布局。Echo / surunzi 的 `2b1439ff` 已包含两秒轮询、三个可排序的列及 14 像素图标。这些可见参数继续兼容。该批曾保留工作区页头、搜索、状态提示、键盘导航、焦点、部分布局样式和 Luna 接线。后续替换见 [鸿蒙工具批次](#鸿蒙命令应用日志和-webview)，桌面 AGPL-3.0 分发及 Echo 署名沿用。

- 主窗切入 WebView 后读取前台应用，有 PID 时再读取页面。每次读取完成后等待两秒。手动刷新会替代等候中的计时器。切页、换设备或卸载后，旧请求的应答无法发起下一次读取或提交结果。
- 同 PID 内仍唯一的页面 ID 保留选中状态，从新一轮的行读取浏览器和检查器地址。更换 PID、页面消失、ID 重复或读取失败会清除选中状态。缺少 ID 或在完整页面列表中共享 ID 的行保留文字和图标，跳过表格键盘焦点，无法选中或启用操作。筛选只改变展示，恢复为唯一 ID 后需重新选择。标题与图标仍分别使用 DOM 文本和图片属性。
- 鸿蒙检查器使用固定 DevTools 页面，并校验桌面 IPC 专用字段 `desktopWebSocketDebuggerUrl`。主进程要求设备通告来自 `ws://localhost` 或 `ws://127.0.0.1`，路径为当前行 ID 对应的 `/devtools/page/<ID>`，再用 `forwardTcp` 实际返回的端口构造本机地址。设备通告可以省略端口；通告端口不参与连接。远端、带查询或片段、路径 ID 不一致、格式无效及无检查地址的行禁用「检查」。renderer 再核对所选行 ID 与检查器路径。桌面结果保留原始 `webSocketDebuggerUrl` 和其它页面元数据；CLI/MCP 共享的 `readWebviewTargets` 继续返回原始结果。Android 维持设备、前台 PID 与页面 ID 的专用 IPC，并只对 HTTP(S) 页面启用浏览器按钮。该版本的鸿蒙浏览器仍使用选中行的原有页面地址，后续版本与 Android 一起限制为 HTTP(S)。
- Windows x64 / Node 22.21.1 下，原有两份 renderer 测试 27/27。扩展后，基线 27/28，复现缺少调试地址时检查按钮仍可用。候选使用实际 Luna DataGrid 的 `node --test test/webview-lifecycle.test.cjs test/webview-metadata.test.cjs` 通过 28/28，覆盖两秒调度、过期应答、同 PID 更新两种地址、跨 PID 重复 ID、Android 专用 IPC 和表格键盘操作。设备应答来自夹具。
- 首轮生产 renderer 构建使用父检出的依赖，`App-DviPhxGG.js` 的 SHA-256 为 `4da2f12d23966074f358088c3afdcb60fecfd74bd3c2efd852d40a7e2c5d65ef`。源映射中的 `Webview.tsx` 与当时源码一致，生成的 CSS 含无边框表格和图标尺寸。首轮 Electron 45 隐藏窗口以 960 × 640 运行中英文、浅深四组，核对三列标题、满高表格、14 × 14 图标、键盘选中和保留焦点，并读回夹具接收到的两个按钮调用。当时的定向 TypeScript 与 ESLint 检查、i18n 检查及 notices 生成内容读回通过。
- 对 `64c8f557` 复审新增实际 Workspace 与 Luna 表格回归，分别复现无 ID 行在点击前启用按钮，以及无端口通告无法检查。以 #293 合入 `78b3e86e` 的主进程为基线，工作区夹具将实际桌面 IPC 处理器的结果交给 renderer，检查无端口或错误通告端口的页面均使用分配的转发端口。主进程回环夹具同时核对原始字段、无效路径和共享读取器。Windows / Node 22.21.1 共 61 项通过，范围为 `webviews`、`automation-webviews`、`android-inspection`、`webview-lifecycle`、`webview-metadata` 和 `shared-preload` 六份测试。两处 TS 的定向 TypeScript、ESLint、i18n 和差异空白检查通过。本次复验使用 Node 夹具，未运行 Electron 或连接设备。
- 对 `ab613295` 复审的四项 renderer 回归在修复前失败，分别覆盖 Harmony 和 Android 的重复 ID、真实桌面 IPC 返回的错配路径、以及 renderer 收到错配路径。修复后用实际 Workspace 与 Luna 选中样式复验，完整列表中有重复 ID 的行不可操作，筛选后仍然如此，正常唯一 ID 的地址刷新保持兼容。主进程回环夹具核对路径必须匹配行 ID、使用实配端口、原始结果保留。上述六份测试 63/63，两处 TS 的定向 TypeScript、ESLint、i18n 和差异空白检查通过。未启动 GUI 或连接设备。
- 真实设备的检查器连接、主进程发现和转发、安装包及全量测试留待各自的验收。

## 鸿蒙投屏窗口的页面会话

Echo / surunzi 的 `2b1439ff` 包含 `src/renderer/screencast/App.tsx` 和 `store.ts`。本批在 `e1745292` 记录行为，再与 `23baf8da` 核对两条路径一致。依据窗口对目标的 IPC 绑定、存储值、现有捕获客户端和页面消费方独立编写页面与 store。实现提交 `014eaa12`。这两个文件采用[组件 MIT](../../LICENSES/MIT.txt)，历史署名见本页开头。画布和工具栏只调整会话接线及初始化期间的按钮可用性。

- 每个挂载的页面读取自己的目标和共享投屏偏好。没有目标时请求关闭，初始化失败时显示现有重试操作。离开页面使未完成的读取失效，释放当前捕获客户端及自动化帧订阅。恢复旧画质时不回写设置，0.5、0.6 使用半分辨率，0.7 至 1 的旧十分位档使用原分辨率。
- macOS arm64、Electron 45 使用生产 preload 和 renderer，同时打开英文明亮和中文深色两个窗口。受控传输提供 120 × 200 的 JPEG、960 × 1600 的设备显示尺寸。在实际解码并放大的 Canvas 上点中心，触摸 IPC 上报接近 (480, 800)。切换画质会持久化并重启捕获。关闭并重开一个设备窗口后，新租约忽略旧帧，另一个窗口仍可输入。首次无有效帧耗尽重试后，点击重试成功绘制；触发 pagehide 后画布卸载、捕获租约停止一次。
- 复验先运行 `npm run build:preload`、`npm run build:renderer`，再执行 `node script/check-harmony-mirror.mjs`。该检查在临时配置中启动真实 Electron，主进程为合成设备 IPC 夹具。路由与目标基础行为也在旧 renderer 上对照过。`node --test test/screencast-*.test.cjs test/text-input-toolbar.test.cjs test/automation-frame-source.test.cjs` 的 114 项及 lint/i18n 通过。独立工具栏探针通过中英文和浅深四组。全仓 TypeScript 检查仍报告设备、面板及既有 JPEG Blob 类型诊断。
- 回退该组件提交并重建 renderer 可恢复原页面，无存储迁移。真实鸿蒙设备、原生 H.264 传输与最终安装包的关闭/重开及物理输入尚未在本批验证。

## 鸿蒙投屏画布、客户端与工具栏

以 `622e369d` 的 preload 帧桥、捕获会话、工具栏入口及画布行为为契约，重新实现 `ScreencastClient.ts`、`Screencast.tsx`、`Toolbar.tsx` 和对应 SCSS。画布继续保留最近的有效预览；启动失败时撤回自动化预览，加载覆盖层仍可显示最近一帧。捕获会话和主进程的释放归属、H.264 提升握手、坐标投影和窗体生命周期继续沿用已经替换的组件。

工具栏保留五种系统按键、截图、质量切换、置顶、文本输入、焦点回返和快捷键。样式和组件保留共享面板与状态合约的现有来源登记。沿可读的 Git 历史核对 `ToolbarToggle.tsx` 和原生投屏 `Toolbar.tsx`，同源命中为通用导入，历史对象缺口仍按来源专项追踪。

Windows 定向 133 项与全量 2,294 项通过，15 项平台跳过。独立复核 191 项，并在无头 Chrome 对比本次和基线的画布几何、两路模拟画面、鸿蒙和原生投屏工具的颜色和像素、键盘和取消释放，实际 renderer 构建及 i18n 通过。真实 Electron 全屏、设备帧流、键鼠及系统剪贴板、拔插重开和安装版留在设备及发行验收。

## 鸿蒙命令、应用、日志和 WebView

以 `a2dd1825` 的设备 IPC、hdckit、浏览器检查及 CLI/MCP 工具为行为基线，以 Echo 的 `2b1439ff` 追踪来源。历史署名和桌面 AGPL-3.0 声明沿用。

- 共享 Shell 保留桌面单条与批量应答契约。CLI 有限命令继续通过各自的设备上下文执行。应用详情从设备应答逐字段提取并保留可选商店补全。启动、停止、清数据和清缓存验证应用标识和应答；CLI 继续保留失败、取消和结果未确认的差异。
- PID 名称缓存归设备连接。逐 reader 维护 HiLog 暂停与在途查询。连接失效时销毁对应 reader 和缓存；同一 HDC 服务上的其他设备保持活动。打开交互日志继续沿用 hdckit 的清理行为。
- 主进程将鸿蒙前台应用、页面发现、选中 ID 和本机转发端口绑定到设备代际。复用已确认的设备映射，写入结果未知时保留端口并禁止重复申请。重新连接后即使 PID 和页面 ID 相同也须重新选择。设备换代关闭已打开的旧检查器。桌面面板页头、搜索、状态、选中、焦点、键盘导航、样式及 Luna 网格接线已按当前使用契约重新实现。保留历史的三列表格、轮询间隔、图标尺寸及署名。外部浏览器只接收 HTTP(S)，Android 继续走自身检查器。自动化单独验证前台监听、页面 ID 和临时转发归属。
- 截图可在选择转到另一端口后继续使用原地址。明确观察到该地址换代或目标断开时，会中止传输并禁止向替换后的设备发送远端清理。保留主机进程停止未确认时的暂存处置。
- 实际 USB/无线拔插、真实系统截图及日志、DevTools 窗口和安装版待按 [MIT Runbook](mit-runbook.md#echo-剩余范围与验收) 补验。

## 鸿蒙 UITest 驱动与采集归属

以设备选取、hdckit 的连接和命令接口、现有投屏会话及布局消费方为行为契约重新实现桌面驱动获取。桌面尺寸与布局读取、自动化布局、冷启动预热、JPEG 与原生视频启动继续使用原公开入口。

- 当前 HDC 客户端和设备连接分别拥有驱动与在途初始化。同一连接上的并发请求共享初始化。目标拔插或服务切换时撤回普通请求，其他设备保留各自的驱动。
- 设备设置、守护进程启动、控制端口映射和 JPEG 启动都在实际写入前复核请求与服务状态。同键重连时等待旧启动写入的回执，结果未知时暂停该路由的新启动，其他键仍可工作。设备失效使普通输入和帧发布立即结束，已发操作仅保留原连接作确认、触点释放和捕获清理。
- 原生采集继续从原 gRPC 连接发送停止。重连后在同一 HDC 端点检查旧映射及原进程。在旧映射已消失而原进程仍存活时，设备端再次核对随机扩展名、PID 和启动时间后终止该进程并清理它的临时库；鸿蒙 shell 无权读取 `boot_id` 时仍可使用这些进程证据。能读取的启动 ID 有变化、旧映射仍在或归属无法确认时保留原记录。尚在预热的旧原生会话保留待清理记录，新会话可以先用 JPEG。本地记录在场时暂停跨主机回收，派发设备清理前重新核对是否有新记录。确认旧资源已退出后再允许原生采集。
- 使用实际注册 IPC、回环 HDC、模拟设备返回值和现有捕获回归核对边界。真机 USB/无线拔插、真实 UITest 代理冷启动、画面和正式安装版继续沿 [hdckit 记录](hdckit-migration.md) 和 [验收记录](mit-runbook.md#echo-剩余范围与验收) 补验。

## 鸿蒙交互 Shell 与桌面 WebView 枚举

以远端 `master` 的 `7868a337`、Echo 上游 `2b1439ff` 和现有 renderer/preload IPC 为契约。基线范围 blame 在 `src/main/lib/hdc/shell.ts` 的 73 行中命中 67 行；`webview.ts` 的 46 行中命中 12 行（含入口和空行）。blame 作为溯源，不当作全量重写比例。

- **交互 Shell**：以不透明句柄独占目标的 hdckit transport，保留不带空格的 `shell` 启动帧、原 IPC、主窗口 `shellData` 及二进制视图范围。读取按 4 字节大端长度逐帧消费，兼容 TCP 拆包/并包及分帧 UTF-8。渲染器接收并绑定会话后调用 `activateHarmonyShell`，主进程随后转发缓存的输出和断开事件；15 秒未认领则回收本地 socket。启动失败、坏帧及自然断开均释放 socket，自然终止通过原 `shellEnded` 通道通知，主动关闭幂等。Android 沿用写入空字符串后的缓冲释放流程。
- **桌面 WebView**：以设备键与 PID 分组，仅合并同一组在途请求，结果或错误都释放该组；无匹配项仍返回空列表。沿用已加固的 socket 行校验和 loopback HTTP 读取，保留 5 秒 HTTP 截止、禁代理与禁止重定向。GUI 转发仍归桌面检查器所有；CLI/MCP 仍由独立自动化模块管理临时转发、设备范围和清理。保留现有两项共享校验实现和许可，不变更整个应用的 AGPL-3.0 声明。独立 Shell 源码单列组件 MIT notice。
- **复验与待办**：Windows 运行 `node --test test/harmony-shell-ipc.test.cjs test/debug-workspaces.test.cjs test/shared-preload.test.cjs test/webviews.test.cjs`，54 项通过，覆盖主进程合成流、模拟 IPC 延迟返回前即到达的首段输出和 EOF、旧终端行为、固定 preload 通道和跨设备 WebView 请求。改写前的基线通过正常 Shell 启动与字节发送，以及桌面 WebView 的 14 项用例。真机终端初始提示、拔插及重开，以及实窗 WebView 另验。回退本批并重建桌面可恢复旧版，无需迁移磁盘数据。
- **Windows Electron 退出验证**：生产 preload 及带模拟设备的终端、HiLog 隐藏窗口分别通过 `node script/check-desktop-preload.cjs`、`node test/fixtures/device-shell-preview.cjs`、`node test/fixtures/device-hilog-preview.cjs`。两个工作区各通过中英文与浅深四组。Node 父进程在 Electron 退出后清理测试配置目录，避免 Chromium 尚持有文件时触发 `EPERM` 主进程错误弹窗。

## 鸿蒙主机、枚举与概览数据

以 `622e369d` 的桌面 IPC、自动化调用和有限 Shell 回环夹具为契约，实现 `src/main/lib/hdc.ts` 的剩余主机、枚举和概览数据逻辑。保留公开调用、设备键及状态、每条命令的截止、用户配置的 HDC 路径及原来的终端入口。延续该文件、原生 HDC 和既有截图事务的来源登记。

- 活动端点切换时先安装新客户端，再清空已知设备和发布换服通知。旧跟踪器及其迟到的 renderer 刷新通知不能越过切换。仍在同一客户端时，跟踪器故障后保留已排队的移除通知。自动探测认出的新 PID 即使复用端口也更新客户端。应用层枚举按原顺序保留可读设备，并按原调用参数选择是否返回不可用记录；旧端点尚在读取的结果拒绝交付，检测到目标移除时立刻移除该设备的访问入口，已经发起的枚举和多端设备列表汇总都会过滤该设备，同一客户端上的其余健康设备继续交付。
- 概览按原顺序读取五条固定命令。一次概览固定所选 HDC 端点。换服时已发命令仍受自己的截止约束，返回后结束旧读取路径。串号、处理器和内存按冒号前的完整字段名匹配，值内部的冒号保留。没有 `#` 的内核行返回完整文本。两种物理分辨率格式继续可读。
- 可选退出停用在应用的预退出清理完成后执行一次，只有当前默认端口与重新核实的本地 HDC 进程、该进程拥有的监听端口及 HDC 握手一致才发送停止信号。
- 在基线复现前缀字段错配、换服后旧列表交付、旧 tracker 迟发刷新、概览换服后仍发后续读取。Windows / Node 22.21.1 在干净依赖安装后运行 `test/{overview-deadline,memory-deadline,screen-deadline,targets,target-deadline,harmony-snapshot-transaction,plus-devices,automation-lifecycle}.test.cjs`，181 项通过。主进程生产构建、变更文件 ESLint、i18n 与空白检查通过。全仓 TypeScript 检查仍有既有诊断，变更的 `hdc.ts` 无诊断。外部 HDC 终端、真实服务切换、设备字段和安装版继续验收。

## 共享主进程、更新器和发行工作流

从 `a2dd1825` 对照桌面 IPC、平台窗口和发行工作流。共享 IPC 和窗口存储来自 `3d0720b` 导入的 electron-share 快照。桌面更新检查沿用已迁移的取消及进度协调器，保留历史署名。

- 独立重写原生弹窗调度、临时文件图标、窗口设置和内存存储。Window JSON 保留原名、旧字段和合并写入；macOS 文件打开事件优先于进程参数。浏览器 IPC 接受 HTTP(S) 地址，资源解析 IPC 接受资源目录下的相对名称。开发者工具只作用于开发模式下的活跃主 frame。移除无生产消费者的 `autoLaunch.ts`。原生上下文菜单已由 `1a64eb29` 和 `c5e517fe` 替换。
- 共享启动注册更新错误监听，由应用的 `ReleaseProvider` 配置仓库、通道及下载策略。Windows、macOS arm64 和 macOS x64 使用既有元数据名。独立复验以本地元数据夹具检查稳定版、Beta 和发布页目标。
- 发行工作流以受保护的 `master` 为输入，分平台完成既有 WDA、安装、签名与公证检查。两个仓库内复合步骤复用依赖及桌面准备。附件校验按当前版本和平台检查名称和非空文件，保留归档内版本目录。升级验收仍使用固定旧版、目标版本哈希和三类 runner。根包的本地 file 依赖由现有构建入口生成。
- 真实系统对话框、桌面安装版的在线检查、远端签名和公证、同源成品及发布后的更新验收按 [MIT Runbook](mit-runbook.md#mit-发行收口) 跟踪。

## 近期合入记录

以下批次已核对到 2026-12-04 拉取的远端 `master` `a8cbc7e9`。各批最终提交均经过独立审查，CI `changes` 与 `test` 成功。

| 批次 | PR 与合入提交 |
| --- | --- |
| [鸿蒙交互 Shell 与桌面 WebView 枚举](#鸿蒙交互-shell-与桌面-webview-枚举)，含 Electron 验证退出修复 | [#293](https://github.com/MonsterXia/scrcpy-plus/pull/293) · `78b3e86e` |
| [布局树与属性](#布局树与属性) | [#294](https://github.com/MonsterXia/scrcpy-plus/pull/294) · `4a6448e3` |
| [桌面构建暂存](#桌面构建暂存) | [#295](https://github.com/MonsterXia/scrcpy-plus/pull/295) · `a38382d2` |
| [Renderer 包安装与设置写入](#renderer-包安装与设置写入) | [#296](https://github.com/MonsterXia/scrcpy-plus/pull/296) · `58028670` |
| [独立截图面板](#独立截图面板) | [#297](https://github.com/MonsterXia/scrcpy-plus/pull/297) · `f4d2eac0` |
| [桌面端口映射](#桌面端口映射弹窗)与[鸿蒙遥控](#鸿蒙遥控弹窗) | [#298](https://github.com/MonsterXia/scrcpy-plus/pull/298) · `25d40833` |
| [桌面封装配置与调度](#桌面封装配置与调度) | [#299](https://github.com/MonsterXia/scrcpy-plus/pull/299) · `4c0fdf97` |
| [Renderer 设置状态](#renderer-设置状态) | [#300](https://github.com/MonsterXia/scrcpy-plus/pull/300) · `45a80875` |
| [WebView 面板](#webview-面板) | [#301](https://github.com/MonsterXia/scrcpy-plus/pull/301) · `53af424f` |
| [鸿蒙前台应用查询](#鸿蒙前台应用查询) | [#302](https://github.com/MonsterXia/scrcpy-plus/pull/302) · `0864c090` |
| [鸿蒙独立截图事务](#鸿蒙独立截图事务) | [#303](https://github.com/MonsterXia/scrcpy-plus/pull/303) · `a8cbc7e9` |
| [鸿蒙投屏画布、客户端与工具栏](#鸿蒙投屏画布客户端与工具栏) | [#306](https://github.com/MonsterXia/scrcpy-plus/pull/306) · `32932b80` |
| [鸿蒙主机、枚举与概览数据](#鸿蒙主机枚举与概览数据) | [#307](https://github.com/MonsterXia/scrcpy-plus/pull/307) · `a2dd1825` |
| [共享主进程、更新器和发行工作流](#共享主进程更新器和发行工作流) | [#308](https://github.com/MonsterXia/scrcpy-plus/pull/308) · `e8d2a26b` |
| [鸿蒙命令、应用、日志和 WebView](#鸿蒙命令应用日志和-webview) | [#310](https://github.com/MonsterXia/scrcpy-plus/pull/310) · `b249618c` |
| [工作区、概览、布局及 renderer 共享入口](#工作区概览布局及-renderer-共享入口) | [#309](https://github.com/MonsterXia/scrcpy-plus/pull/309) · `149524da` |
| [鸿蒙 UITest 驱动与采集归属](#鸿蒙-uitest-驱动与采集归属) | [#311](https://github.com/MonsterXia/scrcpy-plus/pull/311) · `ee69f693` |

后续任务及验收条件见 [Echo 剩余范围与验收](mit-runbook.md#echo-剩余范围与验收)。路径登记中的“同、改、删”表示与上游比较时的分类，当前处置以对应说明和合入记录为准。
