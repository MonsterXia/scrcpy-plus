# 图像来源及授权范围

2026-12-13，维护方确认[品牌母版](../../script/lib/app-icon-design.mjs)、正式图标、自有预览以及截图、测试图和设计证据中本项目有权授权的部分可按 [MIT](../../LICENSES/MIT.txt) 公开分发。保留 Scrcpy Plus 贡献者署名和许可文本。该授权不授予商标权，不涵盖第三方图案、字体、操作系统界面和组件本身。桌面候选版和历史发行的许可范围见[声明](../../NOTICE.md)。

[逐文件清单](evidence/image-inventory.tsv)记录[清理前的固定版本](https://github.com/MonsterXia/scrcpy-plus/tree/f872aef9978f3f7086d2eefa9dbec2b15465a5dc)中的路径、Git blob、处置和画面分类。基线共 318 项，包括 315 个常规图片文件、`Assets.car`、`icon.json` 和母版脚本。清理后共 105 项，其中常规图片 102 个。内嵌测试字节另列。此清单覆盖 Git 树及候选工作区的独立文件，不展开依赖包、源码归档和本机生成的安装包。

2026-12-15，在上述固定版本之外新增 [WDA 的不透明图标](../../vendor/ios-wda/scrcpy-plus-1024.png)。它由同一品牌母版的浅色版本生成，源图摘要和两处编译输出见 [WDA 复验](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。

2026-12-17，复核 [#378](https://github.com/MonsterXia/scrcpy-plus/pull/378) 的[鸿蒙测试图标](../../test/device-apps/harmony/app_icon.svg)。该 SVG 只绘制圆角底和对勾，供 [SP Check 测试包](../../test/device-apps/build.py)使用。它和 [#379](https://github.com/MonsterXia/scrcpy-plus/pull/379) 的 WDA 图标按自有图像登记。[复查脚本](evidence/check-images.py)对这两项单独校验 Git blob，原基线和移除记录不变。共核对 107 项。

2026-12-30，新增[三端测试演示](../scrcpy-plus/showcase/README.md)的中英文桌面截图各 5 张。主窗口来自 Windows 本机 Electron 构建，合并窗口由应用的分栏捕获逻辑取得。步道图、图标和路线由[测试程序](../../test/fixtures/product/trail.cjs)在本地绘制，样机名称、页面状态和响应均为虚构。选用原始 PNG，不包含用户屏幕、账号、连接标识、文件路径或实际设备日志。仅项目自有内容沿用上述授权范围。新增 10 项逐一校验 Git blob，共核对 117 项。旧版截图及固定基线保持原样。

2026-12-30，[演示视频](../scrcpy-plus/showcase/README.md#演示视频)和[封面](../scrcpy-plus/showcase/cover.png)来自同一套本地步道示例。应用捕获合并窗口，Chromium 录制测试程序的桌面操作。保留模拟设备和开发构建标识，使用原创字幕与章节，无音频、外部视频、个人资料或真实设备画面。原始帧只在本机审核。项目自有内容沿用上述授权范围。新增 PNG 和 WebM 各 1 项，逐一核对 Git blob，现有文件共 119 项。

## 保留的 105 项

| 清单分类 | 数量 | 来源和复核 |
| --- | ---: | --- |
| `master` | 1 | `61e43b0a` 引入分层矢量母版。后屏、前屏和加号共用几何路径，使用浅色、深色和单色三套配色。无外部图像、字体或模块导入。按 LF 计算的 SHA-256 与[设计验证记录](../design/scrcpy-plus-icon/verification/summary.json)相同。 |
| `brand` | 17 | [清单](../../build/mac-icon/manifest.json)的每项 SHA-256 均匹配。15 项对应 `61e43b0a`，原生 CAR 和 ICNS 对应 `1145703e`。从母版生成的六份 SVG 和一份分层配置与仓内原件逐字节相同。 |
| `design` | 26 | [原设计与验证](../design/scrcpy-plus-icon/README.md)均来自 `61e43b0a`。含 5 张图像生成工具的概念和外观预览、1 张正式图标对照、12 张 macOS 26/27 外观输出、8 张模拟关于和更新窗口。正式图标取自矢量母版。 |
| `ui-svg` | 46 | [独立绘制的 45 个界面掩模和默认图](../../src/renderer/icon/README.md)，按[组件 MIT](../../src/renderer/icon/LICENSE)保留。已在生产 renderer 中核对。 |
| `fixture` | 2 | [示例画面](../../script/ui-preview/sample-screen.png)来自 `918e76dc`，[USB 测试图](../../test/fixtures/ios-screen.png)来自 `84afc596`，均为几何或文字测试画面。 |
| `simulated` | 9 | [投屏证据](../scrcpy-plus/evidence/)中 M3、M6 的四帧模拟图，11 月 16 日 USB 测试和两张语言截图，11 月 17 日两张状态卡设计。后两张的手机和刷新图案来自 `0b940200` 的 `StatusCard.tsx` 内联矢量。 |
| `app-ui` | 4 | [更新菜单](beta-update-feedback/)两张和[深色](main-feedback-dark.png)、[浅色](main-feedback-light.png)通知。分别含 custom-electron-titlebar 与 Luna 通知组件的渲染结果，组件保留各自的[来源与许可](desktop-notices.md)。 |

本轮在 Windows x64 用 Node 24.24.0 和 Chrome 158 另做内存渲染。合成黑白底比较时，三张 1024 像素 PNG 各有 21 个像素的通道差超过 4/255，128 像素三张均为 0。ICO 的 24 和 256 像素帧分别为 2 和 14，其他五帧均为 0。差异集中在边缘。保留已核验的原件，未在本机重编 macOS 原生资源。旧截图的字体回退无法单凭像素确定。

## 移除的 213 张历史截图

- `removed-earlier` 为[前批清理](external-contributions.md#旧版界面截图)的 82 张 PNG，来自 `bcadc50f`，对应 68 个不同 blob。
- `remove` 为本次经维护方确认移除的 131 张，含 97 张 PNG、34 张 JPEG，对应 120 个不同 blob。共 70 张来自[工作台记录](https://github.com/MonsterXia/scrcpy-plus/tree/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/scrcpy-plus/evidence)，34 张来自[设计记录](https://github.com/MonsterXia/scrcpy-plus/tree/f872aef9978f3f7086d2eefa9dbec2b15465a5dc/docs/design/1.0.5-evidence)，24 张来自维护记录，3 张来自发布记录。
- 按主因去重，7 张有 Echo 品牌图，12 张有 Echo 默认占位图，3 张有哔哩哔哩标志。另外 105 张有旧 icon-share 字形，4 张有系统屏幕共享指示器。清单以 `+` 保留重叠原因。工作台左上角图案由旧 `icon-screencast` 绘制，原 SVG 为 `91f8d2f9`。旧占位图和字体见[历史摘要](echo-asset-provenance.md#图像与字体)。三张更新对话框的背景模糊，结合 `b81c6563`、`v1.0.2` 与 `58c0eb96` 相同的图标 CSS 和工具栏组件判定。
- 删除前核对路径和 Git blob。两个批次的 188 个不同 blob 在基线其他路径均无副本。12 份文档的 42 处引用已指向固定提交。用清单路径在上述基线查阅原件，或运行 `git show f872aef9:<路径>`。清理范围只涉及当前文件，历史提交仍保留原图。
- 对照基线，`docs/` 中 234 份 JSON 均可解析，和 43 份日志一起逐文件核对，Git 内容均未变。原记录中的文件名、哈希和历史结论照存。[投屏证据目录](../scrcpy-plus/evidence/)现有 79 份 JSON、19 份日志、1 份 Markdown 和 9 张 PNG。

## 内嵌测试材料

[格式识别测试](../../vendor/packages/utilities/test/fileType.js)的 10 个 Base64 样本来自 [Mathias Bynens 的 small](https://github.com/mathiasbynens/small/tree/267b39f682598eebb0dafe7590b1504be79b5cad)。对应 `jpeg.jpg`、`png-truncated.png`、`gif.gif`、`webp.webp`、`bmp.bmp`、`gzip.gz`、`zip.zip`、`rar4.rar`、`pdf.pdf` 和 `dosexecutable.exe`。共 517 字节，逐项核对去空白的 Base64 和解码后的 Git blob，10 项均吻合，未执行样本。按[上游声明](https://github.com/mathiasbynens/small/blob/267b39f682598eebb0dafe7590b1504be79b5cad/README.md#L11-L13)，作者在法律允许范围内放弃版权和相关或邻接权。保留原出处，单独记录该声明。

另检索固定图片数据 URI 和 PNG 签名。六份脚本和测试中的七处 1×1 PNG 及一处 PNG 头用于测试。下拉控件内联同一折线的两种颜色，文件图标复用现有 SVG。动态设备截图由运行时提供。

## 离线复验

在仓库根目录运行 `python -X utf8 -B docs/maintenance/evidence/check-images.py`。脚本需要基线的 Git 树。它会核对清单和原树，检查跟踪和未忽略的新文件、保留项的内容及品牌摘要。历史授权与画面判断依据为上述逐项记录。新增或更换图片时需单独复查并登记，重新生成的位图另行核验。
