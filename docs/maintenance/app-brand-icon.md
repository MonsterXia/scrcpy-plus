# Scrcpy Plus 品牌图标（2026-11-18）

2026-12-13，维护方已确认母版、正式图标和预览中的自有部分适用 [MIT](../../LICENSES/MIT.txt)，保留商标权。见[图像来源、摘要及跨平台复验边界](image-provenance.md)。

## 范围与实现

用户确认浅色、深色、单色方案并授权制作正式资源、替换旧图标及适配 macOS 系统外观。统一矢量母版保留双屏和加号，在所有外观使用相同的交叠留缝。静态 PNG/ICO、应用内 PNG 和原生 `.icon` 分层由 `script/generate-app-icons.mjs` 一起生成，无新增依赖。

关于窗口随 MobX 主题切换。更新窗口早期使用 picture，现随 preload 设置的主题类切换 CSS 背景图。关于窗口旧的“鸿蒙设备桌面工具”说明同步改为中英文三端投屏说明。

`node script/compile-mac-app-icon.mjs` 用 actool 编译分层源。已验证的 Assets.car 和 ICNS 存放在 `build/mac-icon/`。打包在签名前嵌入两份资源并设置 `CFBundleIconName=Icon`，编译后同时生成整套图标的哈希清单。构建前校验源文件，复制后校验 renderer 输入与 dist 中的打包资源，CI 从 DMG 安装后按字节比对两份原生资源。首次 PR CI 中 Xcode 26.3 的 AssetCatalogAgent 在编译时退出，因此改为在资源生成阶段编译。资源编译进程自动寻找 Xcode 26+；尊重显式 `DEVELOPER_DIR`，不修改全局 xcode-select。背景/前景原生外观由系统管理，没有用 `app.dock.setIcon` 覆盖系统图标，也不会因用户强制应用窗口深浅色而覆盖系统图标风格。

macOS 的系统窗口外观和“图标与小组件样式”是独立设置。支持系统默认、深色、透明与着色外观及相应自动策略，不强制把用户选定的默认图标改成深色。旧系统保留静态 ICNS；Windows 使用 16/24/32/48/64/128/256 多尺寸 ICO。

## 验证

[验证汇总与源码/产物哈希](../design/scrcpy-plus-icon/verification/summary.json)。

- 完整 `npm run build`、lint/i18n、macOS arm64 打包及签名完整性检查通过。
- [应用内与静态资源](../design/scrcpy-plus-icon/verification/ui-and-assets.json)：真实 Electron 45 加载生产 renderer；模拟主题/语言 IPC，不连接手机。中英文、关于/更新窗口、浅→深→浅共 12 项。验证 PNG 为 1024 × 1024、外部杂点为 0、三版 alpha 哈希一致；ICO 七种尺寸与 PNG 数据有效。
- [macOS 原生](../design/scrcpy-plus-icon/verification/macos.json)：包内含 Aqua、DarkAqua、Tintable 外观、IconImageStack、传统 ICNS；Icon Composer 原生渲染 macOS 26/27 各六种外观，分别保存实际输出。此项为 CLI 原生渲染；后续另完成下述已安装应用的真实系统外观切换。
- 本机候选 `release/app-icon-20261118/mac-arm64/Scrcpy Plus.app` 的隔离配置启动检查通过；本地 ad-hoc 签名，不代表本轮已完成 Developer ID 公证或公开分发。
- [正式图标与小尺寸预览](../design/scrcpy-plus-icon/verification/formal-icons.png)；本轮未做 Windows 安装、旧 macOS 运行、真机投屏矩阵。

## 本地安装与实际系统切换

用户后续明确要求更新本地安装，并授权使用 `screencapture` 保存 Dock 验证截图。已将候选安装到 `/Applications/Scrcpy Plus.app`，原应用保存在 `release/app-icon-20261118/local-install-backup/`。安装后 `codesign --verify --deep --strict` 与隔离启动 smoke 通过；安装资源 `Assets.car` SHA-256 与候选一致。已实际启动安装版，保留运行；其他工作区正在使用的投屏实例未退出。

在本机 macOS 27.2.1 上通过系统设置切换并观察：

- “图标与小组件样式 → 深色 → 自动”下，系统浅色 → 深色 → 浅色时，Dock 和 Finder 图标均同步切换，无需重启应用、Finder 或清理图标缓存。
- 退出安装版后，Finder 的深色 → 浅色切换仍有效，确认使用包内原生资源。
- 深色样式的“始终”显示深色；着色样式显示清晰的同色双屏与加号轮廓。系统着色颜色由用户的系统设置决定，并非固定使用石墨色 PNG。
- Finder 通过实际窗口检查，Dock 在外接显示器通过系统截图检查。[现场记录](../design/scrcpy-plus-icon/verification/live-system.json)列出结果和本地截图校验值。原始截图仅用于本地验收，验收结束后已清理。

验证结束已恢复原设置：系统外观“自动”、图标样式“默认”，深色样式的原“始终”选项也已还原；Dock 底部/不自动隐藏设置未改动。若日常希望图标跟随系统深浅色，应在系统设置 → 外观 → 图标与小组件样式选“深色 → 自动”。“默认”图标样式不会因为窗口进入深色而自动变为深色图标。

## 验证程序修复

首轮临时 Electron 验证入口缺少对象闭合括号，产生用户截图中的 `plus-icon-ui-*/main.cjs` 主进程 SyntaxError。已修复，并增加启动前 `vm.Script` 语法校验与 30 秒启动超时。失败测试进程已退出，随后重新运行通过。这不是正式应用入口的业务崩溃。

另修复验证工具两个假失败：Playwright 默认强制浅色导致 CSS 不响应 `nativeTheme`，已用 `colorScheme: null` 验证真实传播；自定义打包目录启动检查误对照旧签名库，已让 pack 与 smoke 共用 `SCRCPY_PLUS_PACK_OUTPUT`。

## 更新窗口主题复验

2026-12-12，在 `89405d87` 使用 macOS arm64、Electron 45.0.0 和[生产 renderer](ui-assets-migration.md#echo-输入与生产输出复核)。[母版](../../script/lib/app-icon-design.mjs)对应的[资源清单](../../build/mac-icon/manifest.json)共 17 项，`verifyIconSet` 全部通过。JS 与 CSS 各找到浅、深两张 PNG 的完整 Base64，与源码字节一致。单色 PNG 未进入这两组输出。

从 `3ba07002` 起，[更新窗口](../../src/renderer/update/App.module.scss)用 CSS 设置品牌背景图。旧验收仍等待 img，首轮浅色检查在 15 秒后超时。[验收脚本](../../script/check-app-icon-ui.mjs)现用独立 Electron 配置目录和模拟 IPC，按真实 nativeTheme 的变化模拟 preload 设置主题类。关于窗口读取 img 的 currentSrc，更新窗口读取图标元素的计算背景图。原有验证目录保留历史结果，复验时指定独立输出目录。

```sh
npm run build:renderer
node script/check-app-icon-ui.mjs "$(mktemp -d)" dist/renderer/index.html
```

英文及简体中文各执行浅色、深色、切回浅色。关于窗口 62 px、检查更新 56 px、更新结果 64 px，18 项全部通过，分别核对实际尺寸、128×128 原图解码和 PNG 字节。三个大图的透明度通道相同，ICO 七种尺寸通过。在临时副本里把更新窗口 CSS 的深色 PNG 换为浅色，验收按预期报告字节不一致。未改应用界面，未访问设备或更新服务。正式安装版仍须独立复验。

## 复现与下一步

```sh
npm run gen:app-icons # 作者机器需 Chrome，或设置 BROWSER_EXECUTABLE
node script/compile-mac-app-icon.mjs # 更改图标分层后在 Mac 上重新编译
npm run build
npm run lint
node script/check-app-icon-ui.mjs "$(mktemp -d)" dist/renderer/index.html
SCRCPY_PLUS_PACK_OUTPUT="$PWD/release/app-icon-20261118" npm run pack -- --no-publish --adhoc-sign
node script/check-macos-app-icon.mjs 'release/app-icon-20261118/mac-arm64/Scrcpy Plus.app'
SCRCPY_PLUS_PACK_OUTPUT="$PWD/release/app-icon-20261118" node script/smoke-app.mjs "$PWD/release/app-icon-20261118/mac-arm64/Scrcpy Plus.app/Contents/MacOS/Scrcpy Plus"
```

生成资源已跟踪，普通构建无需 Chrome；重新编译原生图标需要完整 Xcode 26+，单独导出 26/27 两代渲染图的检查使用 Xcode 27 Icon Composer。当前源码、候选包和日常安装均已替换图标，Dock/Finder 实际切换已验证；其他工作区运行中的试用包保持原状。Windows 安装、旧系统回退及全局透明样式仍需另验。对外分发仍重新签名、公证；历史公证票据不适用于新包。

## Echo 来源与发行包读回

Echo 来源表中的 `build/icon.ico`、`build/icon.png` 和 `src/renderer/assets/icon.png` 三项在 `61e43b0a^` 仍与 Echo 的 `2b1439ff` 逐文件同 blob。`61e43b0a` 引入[矢量母版](../../script/lib/app-icon-design.mjs)和[生成器](../../script/generate-app-icons.mjs)，经 [#95](https://github.com/MonsterXia/scrcpy-plus/pull/95) 合入 `d1e93b07`。生成器从形状与调色板开始绘制，将浅色外观输出为打包 PNG 和七帧 Windows ICO，另外生成应用内 128 像素 PNG 和 macOS 分层。选定的概念图与设计来历见[设计原稿](../design/scrcpy-plus-icon/README.md)。从该合入点到核查基线 `fdfe9284`，这三项、矢量母版、生成器及[17 项清单](../../build/mac-icon/manifest.json)均未变化。

| 路径 | Echo SHA-256 | 当前 SHA-256 |
| --- | --- | --- |
| `build/icon.ico` | `827d8b943c2dbe303afb4faf080cfb44fb89417600cee74e9e82e5558c196869` | `511ab09257711dfe8c3faf522443c0d9f7e7a072d87deca0790981608029bff8` |
| `build/icon.png` | `500bcd879959dd779490357689de762ab9ffbc24787880a040fb42c31925bded` | `2cb5808289f8e084d64cab7dfd9b967c1f2cf32926914b01945976cb44b6665e` |
| `src/renderer/assets/icon.png` | `d4b1d795632a8763f4c8ec9f69b9e294b82f845f15ccadc3aa1f3a89ef82ad63` | `19b6b8a0fcf40e2b72ced1f846f9caaa81117ba7f006f4a7526f0450e667994b` |

**源码与生产 renderer。** 在基线上运行 `verifyIconSet`，17 项均符合清单。运行 `npm run build:renderer -- --sourcemap`，在 24 个生产 JS 中读回浅色和深色 PNG 的完整 Base64，二者位于 `renderer/assets/icon-dark-DR1Z-Vzt.js`。工作区、关于和更新窗口均导入这两幅图。单色 PNG 在这次 JS 输出中未命中。

**独立目录重建。** 在 macOS arm64 使用 Chrome 158.0.8127.89 的无头模式运行生成器，再用 Xcode 27.2（27B52）运行 `script/compile-mac-app-icon.mjs`。17 项中有 11 项与清单逐字节相同，包括 3 个单层外观 SVG、3 个 Icon Composer 分层 SVG、分层配置、3 个 renderer PNG 和 ICNS。三个 1024×1024 PNG 各有 24 个像素在 Chromium 画布解码后存在通道差异，`build/icon.png` 是浅色 PNG 的副本。ICO 的前六档与原帧字节相同，256 像素档有 10 个像素不同。`assetutil --info` 读出的两个 CAR 均有一条表头和 27 条资源记录，表头的时间戳及 7 条记录的 RenditionName 和摘要不同。发行包对照使用仓库清单中对应版本的原件。

**发行包。** 在 macOS 上静态解开 dev.4（构建 `5371b645`）和 dev.5（构建 `8101b7d1`）的 Windows x64 EXE、macOS arm64 DMG。四个附件的大小和 SHA-256 均按对应[dev.4 发行记录](../releases/1.0.5-dev.4-evidence.json)及[dev.5 发行记录](../releases/1.0.5-dev.5-evidence.json)核对。

- Windows 使用 7-Zip 读取外层 NSIS 的 PE 资源组 `.rsrc/GROUP_ICON/103`，再从 `$PLUGINSDIR/app-64.7z` 解出 `Scrcpy Plus.exe`，读取其 `.rsrc/1033/GROUP_ICON/1`。分别按组内记录的资源 ID 提取 `ICON/<id>`。两个版本的外层和内层各有 16、24、32、48、64、128、256 七档，28 次帧内容比较全部与仓库 ICO 中相应尺寸的 PNG 字节一致。
- macOS 从应用的 `Contents/Info.plist` 读回 `CFBundleIconName=Icon` 和 `CFBundleIconFile=icon.icns`。两个版本安装映像中的 `Contents/Resources/{Assets.car,icon.icns}` 均与仓库原件逐字节相同。
- 四个 `app.asar` 各有 39 个 renderer 文件。逐文件查找原始字节和完整 Base64，均在 `renderer/assets/icon-dark-CwUhkZ65.js` 找到当前浅、深色 PNG，三项 Echo 旧文件的两种形式均未命中。

在独立解包目录中可用以下命令重做 Windows 两层取证。ICO 目录从偏移 6 起每项 16 字节，末 8 字节依次是小端帧长度和偏移。PE 图标组从偏移 6 起每项 14 字节，末 2 字节为同组语言下的资源 ID。

```sh
7zz l -tPE "$installer"
7zz x -tPE -so "$installer" .rsrc/GROUP_ICON/103 > installer-group.bin
7zz x "$installer" '$PLUGINSDIR/app-64.7z'
7zz x '$PLUGINSDIR/app-64.7z' 'Scrcpy Plus.exe' resources/app.asar
7zz x -tPE -so 'Scrcpy Plus.exe' .rsrc/1033/GROUP_ICON/1 > application-group.bin
```

本次没有启动或安装历史制品。最终 MIT 候选仍须针对同一提交构建的两平台成品复查对应资源。设备应用列表的缺图回退、界面 SVG、Luna 字形和系统字体沿各自的[素材记录](ui-assets-migration.md)验收。
