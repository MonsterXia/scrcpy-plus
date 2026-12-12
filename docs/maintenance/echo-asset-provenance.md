# Echo 历史素材与共享入口来源核查

2026-12-12，Windows x64。**工作区已重写 7 个共享文件并[清理四份非运行时文件](echo-shared-runtime.md#四份非运行时文件清理)，与两个快照完全相同的文件已清零。设备列表和投屏会话已换用[通用手机图标](#设备列表的第三方图案)。** 下文记录重写前的主干 `bd2aa676`。该基线的生产构建未检出旧图像和字体，两个来自 electron-share 的原始入口和 12 个第三方品牌图案当时仍参与打包。

## Echo 与两个外部快照

[Echo 源提交](https://github.com/liriliri/echo/tree/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b) 的 `package.json` 声明作者 surunzi、许可 AGPL-3.0。两个子模块有各自的来源。按[提交与目录树对照](echo-migration.md#两个外部-gitlink-的来源核对)，本次从本地 Git 重读 `3d0720b` 的导入树，逐个 blob 与 `bd2aa676` 全树匹配，包含改名和移动后的完整文件。两份快照的 README 仅描述用途，未找到独立许可文件或文本内的许可授予。保留[历史署名与声明](../../script/lib/vendor-notices.mjs)，不能以仓库公开或父仓许可推定子模块已获 MIT 授权，参见 [GitHub 的许可说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository#choosing-the-right-license)。

| 快照 | 导入内容 | 当前结果 |
| --- | --- | --- |
| [icon-share](https://github.com/liriliri/icon-share/tree/b463613b5ad5829131ab73268cfdc8910869a1d5) | 136 个 SVG 和 README，树 `9a5e2ef1` | 137 项均未在当前 Git 树找到相同 blob。 |
| [electron-share](https://github.com/liriliri/electron-share/tree/f9898acb070bbadb7d9b9ea2b72ec2e40c26e943) | 62 个文件，树 `f80d3edd` | 6 项完全相同，53 项同路径已变，3 项删除。另增 15 项。 |

在 6 项相同文件中，下列两项实际进入 JS。表中长度取自 Rollup 的 `renderedLength`，只用来确认模块有代码输出。文件名哈希随工具链和构建输入变化。

| 原始文件与 Git blob | 当前调用 | 生产构建 |
| --- | --- | --- |
| [main/index.ts](../../src/share/main/index.ts) · `beca549b3b1ac73ca7312109c93b931535930305` | [主入口](../../src/main/index.ts) 导入 `share/main`，负责单实例、硬件加速与 ready 初始化 | `main/index.js`，418 |
| [renderer/main.ts](../../src/share/renderer/main.ts) · `5465e3fd78df0fdf64392c05d035e9780298e476` | [渲染入口](../../src/renderer/main.tsx) 导入 `share/renderer/main`，生产保留平台类设置 | `renderer/assets/app-CVA8gh9M.js`，57 |

另 4 项是 `src/share/` 下的 `README.md`、`renderer/types/vite-env.d.ts`、`renderer/components/{SettingPath,setting}.module.scss`。本次未见其贡献 JS 模块。两个样式文件只由各自同名组件引入，应用没有导入这两个组件，见[控件使用核查](shared-toolbar-icon-migration.md)。源码分发仍应记录这四项。

## 改动过的共享文件

下表前五项为生产 JS 中未检测到 MIT 标记或同名许可文件的变更输入。另查三个共享样式和一个仅新增标记的入口。路径均相对 `src/share/`。「原行」按 `git blame --line-porcelain 3d0720b..bd2aa676 -- <路径>` 的边界提交计数，分母为当前总行数，含空行及标点。另以 `write: false, sourcemap: 'hidden'` 重跑主进程和渲染构建，用 `@jridgewell/trace-mapping` 的 `eachMapping` 按原文件名和行号去重，再与原行求交。只将命中用作定位证据，不用行数推断权利归属。

| 共享文件 | 原行 | Git 沿革及生产证据 |
| --- | ---: | --- |
| `main/lib/util.ts` | 27/54 | [#308](echo-migration.md#共享主进程更新器和发行工作流) 的 `fb48b8da` 改写路径与 IPC，`e2edcf8d` 调整资源根目录。原 `getTheme` 保留，35–37、40–41 行有映射。需单独处置。 |
| `main/lib/updater.ts` | 7/215 | `30857ba2` 移除重复的通道设置，`3ba07002`、`7fe0e246` 接入安装和续传。原行仅 39、210、215 被映射，对应两个函数入口与右括号。旧更新源和窗口通知逻辑已退出。 |
| `renderer/lib/hooks.ts` | 6/14 | [#309](echo-migration.md#工作区概览布局及-renderer-共享入口) 的 `346f1781` 重写 resize 监听，移除旧传感器。映射交集为函数签名、effect 外层与结束符。见[回归](../../test/shared-renderer-resize.test.cjs)。 |
| `renderer/lib/util.ts` | 57/71 | `ef00a638`、`6cc0f6dd` 修改通知宿主、写入错误和剪贴板返回值。旧通知及 `isFileDrop` 仍有映射，原 `getWindowHeight` 仍在源码但本次未见映射。须另核，[#296](echo-migration.md#renderer-包安装与设置写入) 只覆盖 `src/renderer/lib/util.ts`。 |
| `renderer/store/BaseStore.ts` | 18/37 | `a41e1b05` 增加语言监听，`6cc0f6dd` 增加版本检查和异常处理。旧 MobX 初始化、主题订阅仍有映射，未查到整文件独立替换记录。 |
| `renderer/luna.scss` | 54/82 | `5d8de4f5` 重写标题栏偏移和日志配色。原通知、性能监视器等样式仍在，生产主 CSS 命中 `.luna-performance-monitor-title`。 |
| `renderer/main.scss` | 134/165 | `970c9f0e` 移除 MiSans，`346f1781` 重写主题输出。原滚动条和工具栏样式仍在，主 CSS 命中 `::-webkit-scrollbar-track`、`.toolbar-icon`。 |
| `renderer/mixin.scss` | 9/19 | `346f1781` 重写变量发布，保留 Sass 导入和结构符。由 main.scss 间接引入，主 CSS 命中 `--luna-color-bg-container-darker`。 |
| `renderer/terminal/store.ts` | 3/4 | [#136](shared-log-terminal-migration.md#行为与来源) 记录了日志组件依据接口独立实现的过程。此入口从 `cd193f20` 到 `e47ae4d3` 的 `f8b671d0` 仅新增 MIT 注释，此后未变。唯一映射为第 4 行实例化 BaseStore。保留该批实现记录，另核上表的 BaseStore 本体。 |

两个原样入口和上述变更输入要分别核对。主进程及渲染入口各有 15 和 1 个原行映射，后者为设置平台类的第 24 行。组件记录可证明特定逻辑的替换范围，不能扩展为整个共享目录的许可。

## 图像与字体

| 历史材料 | 现在的来源与实测 |
| --- | --- |
| Echo 的 `build/icon.ico`、`build/icon.png` 和 `src/renderer/assets/icon.png` | `61e43b0a` 引入[品牌母版](../../script/lib/app-icon-design.mjs)。本次 17 项[原生与应用内资源](../../build/mac-icon/manifest.json)符合清单。三项旧图的摘要与[发行包取证](app-brand-icon.md#echo-来源与发行包读回)一致。品牌设计使用记录见[原稿](../design/scrcpy-plus-icon/README.md)，未见单独的 MIT 授权声明。 |
| icon-share 和 Echo 内嵌 WOFF | `970c9f0e` 换用独立绘制的 SVG。本次从生产 CSS 还原的 45 个掩模与当前 SVG 归一化后逐项相符。旧 WOFF 由 Echo 的 `src/renderer/icon.css` 解码，SHA-256 为 `e059ade12230a08e439b44466780d540a42b82917cf9b06179bc7cebb5d2b725`。 |
| Echo 的 `default-icon.png` | 旧文件 SHA-256 为 `567c7c0c7a321ca180e010ad880f0f7519f6d351ac2b9665e2ee710e7cfe7778`。当前生产文件与[新 SVG](../../src/renderer/assets/default-icon.svg)逐字节相同。该图与上行 45 个图标、样式和生成器有明确的[组件 MIT 声明](../../src/renderer/icon/README.md)。 |
| electron-share 的 MiSans-Regular.ttf | SHA-256 为 `6aa32ded55e110a95be10080e0c322f2382681cd581c5cbb24f4fd4ce96fbb08`。该字体已删除，Windows 改用系统字体。[既往多缩放实测](ui-assets-migration.md#验收与回退)记录了实际选用的字体。 |

三路 Vite 输出均未找到上述三项旧品牌图、旧默认图、MiSans 或 WOFF 的完整原始字节和完整 Base64。本次未覆盖变形、重新编码、截取片段、原生安装器内嵌帧或历史包授权。

## 设备列表的第三方图案

**现状。** [设备图标](../../src/renderer/main/components/devices/DeviceIcon.tsx) 对所有设备和会话统一使用项目的 [`phone.svg`](../../src/renderer/icon/phone.svg)，适用[图标目录的 MIT 声明](../../src/renderer/icon/README.md)。保留原有 42 × 42 像素容器、设备名、平台和选择控件。制造商与型号匹配只写入 `data-brand` 文本属性。已移除品牌路径表和专用配色、尺寸规则。

**历史来源。** `89a3b7425a9ab36bb07343f7444c249e1e513a91` 引入 `src/renderer/main/components/devices/brandArtwork.ts`（Git blob `8aa83727446c097b1464723633a219f60c047745`）。与 [Simple Icons 11.15.0 固定提交](https://github.com/simple-icons/simple-icons/tree/1b5de1079691ffd4b0f59376f8d02d30a96203b9/icons) 的原始 SVG 逐项比对，Apple、ASUS、Google、Honor、Huawei、Motorola、OnePlus、OPPO、Samsung、Sony、vivo 和 Xiaomi 共 12 个 `path d` 全部相同，在 `bd2aa676` 的生产输出中也全部检出。比对范围不包括颜色，例如 Huawei 的本地颜色是 `#cf0a2c`，上游记录是 `#FF0000`。

上游[数据文件](https://github.com/simple-icons/simple-icons/blob/1b5de1079691ffd4b0f59376f8d02d30a96203b9/_data/simple-icons.json) 的 Git blob 为 `ecf72d50ee5672bacaf0dede8ecb382cb4a5ebdc`。12 个条目均无单独的 `license` 字段。集合的 [CC0](https://github.com/simple-icons/simple-icons/blob/1b5de1079691ffd4b0f59376f8d02d30a96203b9/LICENSE.md) 与[逐图说明](https://github.com/simple-icons/simple-icons/blob/1b5de1079691ffd4b0f59376f8d02d30a96203b9/DISCLAIMER.md)应一起阅读。品牌许可需按具体用法确认，参见 [Apple](https://www.apple.com/legal/intellectual-property/guidelinesfor3rdparties.html)、[Google](https://about.google/brand-resource-center/brand-elements/) 和 [Samsung](https://www.samsung.com/us/about-us/brand-identity/logo/) 的说明。当前[清单](../../vendor/manifest.json)保留集合来源和品牌归属，未见覆盖这 12 项的单独许可证明。

[核查脚本](../../script/audit-echo-assets.mjs) 要求清单在原路径标记 `scope: "historical"`，拒绝恢复路径表。脚本从上述固定提交读取历史文件，用标题和路径重建 12 份 SVG，逐一校验上游 Git blob ID。在 main、preload 和 renderer 产物中检出任一完整旧路径即失败，检查原文、`encodeURIComponent` 编码和内嵌 Base64 SVG 数据 URL。生产 CSS 还须包含与源文件相符的手机掩模。检查不覆盖重新描绘、坐标变换或栅格化的标识。

**替代图形调查（2026-12-12）。** 下表是候选来源，均未引入项目。逐项比对完整的历史 `path d`，不据图标库的许可推定品牌方已授权使用商标。例如 [Apple 第三方指南](https://www.apple.com/legal/intellectual-property/guidelinesfor3rdparties.html)明确要求使用其图形标识需取得书面商标许可。

| 品牌 | 来源及比对结果 |
| --- | --- |
| [Apple](https://github.com/designmonks-llc/icon-monks/blob/main/svg/regular/apple-logo.svg)、[Google](https://github.com/designmonks-llc/icon-monks/blob/main/svg/regular/google-logo.svg)、[Motorola](https://github.com/designmonks-llc/icon-monks/blob/main/svg/regular/motorola-logo.svg)、[OnePlus](https://github.com/designmonks-llc/icon-monks/blob/main/svg/regular/oneplus-logo.svg)、[Xiaomi](https://github.com/designmonks-llc/icon-monks/blob/main/svg/regular/xiaomi-logo.svg) | [Icon Monks 品牌页](https://www.iconmonks.co/categories/brands/)明确列出 MIT 和商标限制。[许可](https://github.com/designmonks-llc/icon-monks/blob/main/LICENSE.md)要求保留相关声明。五份常规字重 SVG 均未检出对应的旧路径。 |
| [Huawei](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/huawei.svg) | Lobe Icons 的 SVG 路径不同。查到[仓库 MIT 声明](https://github.com/lobehub/lobe-icons/blob/master/LICENSE)，未查到华为针对这一图形的单独 MIT 授权。 |
| [ASUS](https://www.svgnexus.com/en/icons/3d-svg-icons/brand-asus)、[Samsung](https://www.svgnexus.com/en/icons/3d-svg-icons/brand-samsung)、[Sony](https://www.svgnexus.com/en/icons/3d-svg-icons/brand-sony) | SVG Nexus 的 3D Vector Icons 标为 MIT，三个页面所示 SVG 路径均与旧表完全相同。[网站许可页](https://www.svgnexus.com/en/licenses)也单列品牌限制。 |
| [Honor](https://www.svgnexus.com/en/icons/authentic-brand-logos/honor)、[OPPO](https://www.svgnexus.com/en/icons/authentic-brand-logos/oppo)、[vivo](https://www.svgnexus.com/en/icons/authentic-brand-logos/vivo) | SVG Nexus 收录的 theSVG 版本标注 CC0-1.0，路径均与旧表完全相同。本次未找到能核实的不同路径 MIT 版本。 |

**设备图标复验。** 在 `c1078a43` 工作区使用 Node 24.24.0，运行 `node script/audit-echo-assets.mjs --worktree`，45 个掩模匹配，12 个历史 SVG 校验通过，三路输出均未检出旧路径。另用内存夹具将每个路径分别作为原文、URL 编码和 Base64 SVG 注入三路模拟产物，36 例均触发拒绝。首轮本机 Vite 为 5.4.21。随后在 `git archive c1078a43` 的隔离副本叠加本轮改动，按锁文件安装 Vite 6.4.6 后重跑同一命令。199 个快照文件匹配数为零，45 个掩模、12 个排除路径和通用手机图标检查通过。三路导入的改写文件均检出许可标记。正式成品仍须复验。

运行 `node --test test/plus-mirror-workspace.test.cjs test/plus-mirror-modes.test.cjs test/i18n*.test.cjs`，18 项通过。类型、词条及定向 ESLint 检查通过。Chrome 158 无头模式加载实际组件、词典及样式，模拟设备和会话，按简中与英文、960 与 1280 像素宽、浅色与深色组合检查 8 种情形。设备行和会话行无横向溢出，手机掩模为 23 × 23 像素，切换语言保留选择。未验证真机、Electron 整窗或安装包。

## 复验与处置

在有上述历史对象、已安装依赖并构建本地 vendor 的干净检出中运行。脚本从 Git 读取历史原件，使用当前工作区在内存中运行三个生产构建，不写入 dist。清理后的脚本同时断言没有完全相同的快照文件。用新版断言复查清理前的基线会按预期失败，仍需单独核对未标记路径。

```sh
node script/audit-echo-assets.mjs
git diff --no-renames --numstat 3d0720b bd2aa676 -- src/share
git diff 3d0720b bd2aa676 -- src/share/renderer/lib/util.ts src/share/renderer/terminal/store.ts
```

**隔离复验。** 首轮本机 Node 22.21.1 低于支持范围，Vite 5.4.21 也与锁文件不符。上表采用第二轮结果。在 Windows x64 将 `git archive bd2aa676` 解至空目录，加入本次[核查脚本](../../script/audit-echo-assets.mjs)，用独立 Git 索引指向快照，复用主仓历史对象。锁文件原始字节 SHA-256 为 `aface71f7d787a5fd6eef0146bfa31e710c9fff1551a3b6e72b65eabb5a43d86`。使用 Node 24.24.0、npm 10.9.4 和独立缓存，运行 `npm ci --ignore-scripts --no-audit --no-fund` 安装 641 个包，再执行 `node script/build-vendor.mjs` 和 `node script/build-tango.mjs` 重建 18 个本地包及 Tango。

确认隔离目录实际解析到 Vite 6.4.6 后，三路生产构建、上述映射复核和脚本定向 ESLint 均通过。主入口的 `renderedLength` 由首轮 436 变为 418，渲染入口为 57，分块文件名变化。两轮原行映射交集、未标记输入、45 个掩模、17 项品牌资源、12 个品牌路径、新默认图和旧素材检查结果一致。正式候选仍须读回两平台成品。

工作区候选可用 `node script/audit-echo-assets.mjs --worktree` 重跑。对照[重写结果](echo-shared-runtime.md#后续与回退)，继续逐项核对剩余共享文件和品牌母版。保留 Echo、两个快照和设备品牌图案的历史记录。
