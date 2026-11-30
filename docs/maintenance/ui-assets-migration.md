# 界面图标与 Windows 字体

基线 `11c9e42`，候选 `dd7ed2b`。公开接口为渲染器的 `icon-*` 类、跟随文字的图标颜色、设备应用缺图时的 144×144 回退图，以及 Windows 正文和表单字体。支线按界面动作独立绘制 SVG。本批保留原 CSS 的 44 个具名图标，并为 iOS 文件侧栏的动态 `icon-file` 调用补绘文件图标。

`src/renderer/icon/*.svg` 的文件名是生成器的输入。`npm run gen:icon` 用 Node 生成 CSS 掩模。应用列表、网格与详情共用独立的 `default-icon.svg`，Vite 将它作为文件输出，便于真机图标诊断按字节识别。Windows 在各缩放比例使用系统字体，取消了 150% 起加载 MiSans 的规则。

素材、生成器与图标 CSS 的范围见[组件许可](../../src/renderer/icon/README.md)。组件 MIT 文本随既有桌面 notices 分发。原 icon-share 快照记录在[历史清单](mit-migration.md)，Luna 组件图标及 Simple Icons 品牌图案沿用各自来源和许可。

## 验收与回退

- macOS 27.2.1 arm64、Node 22.22.3、Electron 45.0.0。重复执行生成命令后 CSS 的 SHA-256 相同。源码中的 45 个文件名与 45 个选择器对应；对比基线的 136 个 SVG 字节哈希，在新图标源及干净 renderer 构建产物中均无相同文件。
- 将生产样式载入真实 Electron，逐格检查明暗背景下的渲染。两种主题各有 45 个可见图标。执行 `npm run check:plus-ui -- <隔离输出目录>`，英语与简体中文均验证了 iOS 文件入口的掩模和当前文字颜色，及无图应用在网格、列表、详情中的 144×144 SVG 回退。设备数据使用夹具。
- `node --test test/application-{details,refresh,keyboard}.test.cjs test/workspace-navigation.test.cjs` 在本机通过 48 项。将本次干净构建目录封装到隔离 ASAR 并读回，检查到与源码逐字节一致的默认 SVG，旧默认位图、MiSans 与内嵌 WOFF 的指纹均未出现在 renderer 中。
- 普通安装检查从实际 NSIS、DMG 安装后的 `app.asar` 读取 renderer。Windows 上额外读取 Chromium 对“设置”的平台字体选择，并检查两个字的绘制结果可区分。独立提交 `e168296` 的[两端安装检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46386043677)已通过，Windows 托管环境报告 Microsoft YaHei UI。随后同步共享设置合入基线 `d4b4be2`；最新提交的 CI 见 [PR #122](https://github.com/MonsterXia/scrcpy-plus/pull/122/checks)。Windows 中文桌面真机仍待验收：在 100%、125%、150% 分别检查侧栏、设置与表单中文字形、裁切和明暗主题；记录 Windows 版本、缩放、所用字体及结果后再合入。
- 回退本 PR 可一起恢复原图标生成入口、样式、默认位图与字体。没有持久化数据迁移。旧版及其安装包继续沿用原有许可。
