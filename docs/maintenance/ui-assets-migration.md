# 界面图标与 Windows 字体

基线 `11c9e42`，候选 `dd7ed2b`。公开接口为渲染器的 `icon-*` 类、跟随文字的图标颜色、设备应用缺图时的 144×144 回退图，以及 Windows 正文和表单字体。支线按界面动作独立绘制 SVG。本批保留原 CSS 的 44 个具名图标，并为 iOS 文件侧栏的动态 `icon-file` 调用补绘文件图标。

`src/renderer/icon/*.svg` 的文件名是生成器的输入。`npm run gen:icon` 用 Node 生成 CSS 掩模。应用列表、网格与详情共用独立的 `default-icon.svg`，Vite 将它作为文件输出，便于真机图标诊断按字节识别。Windows 在各缩放比例使用系统字体，取消了 150% 起加载 MiSans 的规则。

素材、生成器与图标 CSS 的范围见[组件许可](../../src/renderer/icon/README.md)。组件 MIT 文本随既有桌面 notices 分发。原 icon-share 快照记录在[历史清单](mit-migration.md)，Luna 组件图标及 Simple Icons 品牌图案沿用各自来源和许可。

## 验收与回退

- macOS 27.2.1 arm64、Node 22.22.3、Electron 45.0.0。重复执行生成命令后 CSS 的 SHA-256 相同。源码中的 45 个文件名与 45 个选择器对应；对比基线的 136 个 SVG 字节哈希，在新图标源及干净 renderer 构建产物中均无相同文件。
- 将生产样式载入真实 Electron，逐格检查明暗背景下的渲染。两种主题各有 45 个可见图标。执行 `npm run check:plus-ui -- <隔离输出目录>`，英语与简体中文均验证了 iOS 文件入口的掩模和当前文字颜色，及无图应用在网格、列表、详情中的 144×144 SVG 回退。设备数据使用夹具。
- `node --test test/application-{details,refresh,keyboard}.test.cjs test/workspace-navigation.test.cjs` 在本机通过 48 项。将本次干净构建目录封装到隔离 ASAR 并读回，检查到与源码逐字节一致的默认 SVG，旧默认位图、MiSans 与内嵌 WOFF 的指纹均未出现在 renderer 中。
- Windows x64 托管桌面与 macOS arm64 在实际 NSIS、DMG 安装后读回 `app.asar`。提交 `8375917` 的[双平台安装检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46390292687)通过，Windows 的 Chromium 报告 Microsoft YaHei UI，两个中文字符的绘制结果可区分。
- 同步主干 `d3c7be6` 后，在 CI 的 Run workflow 选择组件分支并勾选 `verify_ui_assets`。Windows 作业安装同一份 NSIS，在三个隔离 profile 以 1、1.25、1.5 的 Electron 设备缩放因子启动中文设置页。每次读取实际 DPR，切换浅色和深色，在侧栏、标题及表单上核对平台字体、字形和文字裁切边界。运行记录中的 `windows-chinese-ui` 附件提供截图和 JSON，可核对源码提交、系统版本、缩放、实际字体及文字矩形。此验收使用 Windows 自带的中文字体，无设备后端依赖。最终证据见 [PR #122](https://github.com/MonsterXia/scrcpy-plus/pull/122)。
- `251ca2d` 的 Windows x64 安装版已在 Windows 10.0.26100 核对六种组合。三个缩放比例下，浅色及深色设置页的“概览”使用 Microsoft YaHei UI，“设置”和“语言”使用 Microsoft YaHei。每个词均测到两个不同字形，文本矩形均位于可见范围内。截图包含原生表单控件；1200 CSS 像素宽的工作区分别输出 1200、1500、1800 像素宽的图像。[Windows 安装作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46547545576/job/142303716917) · [六张截图与三份测量记录](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46547545576/artifacts/15440566449)
- 回退本 PR 可一起恢复原图标生成入口、样式、默认位图与字体。没有持久化数据迁移。旧版及其安装包继续沿用原有许可。
