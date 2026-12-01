# 投屏工具栏与 Luna Modal 迁移

## 工具栏

原始基线为 `87e36e54e0edb77322f0676ca93c0b98f7067712`，包内独立实现为 `9f1e5bfaa8dc8a396f279c45d877e0d023ef8495`。本批只切换 `luna-toolbar`。原包 0.9.2 的 Luna 提交为 `9039ae6f2c8cc67207dde9449f30eef8539f9ea7`。包自导入提交 `3d0720b` 到基线没有后续包内补丁。输入依据为包的公开 API、生成声明、调用方和两种实现的可观察结果。

鸿蒙和 Android/iOS 的投屏工具栏都通过 `MirrorToolsPanel` 使用 React 容器；鸿蒙使用三处分隔，鸿蒙和 iOS 的底部信息前保留弹性空白，Android 没有底部信息。原生按钮、图标、标题栏入口、Tab、Esc 和闲置收起逻辑仍由现有投屏组件负责。应用模块图中，`ToolbarToggle` 对应的渲染块包含本包的 React 入口与平台类；命令式工具栏和其控件类仅在独立包入口生成。CSS 由 `src/renderer/main.tsx` 的静态导入进入桌面。

命令式与 React 实现覆盖文字、HTML、按钮、选择、输入、数值、复选、分隔和空白。原生 DOM 的 change 传数值，React 的数值输入按基线传字符串并保留上一值。React 子控件先通知自身，再通知容器。禁用项保留原样式类，候选另以原生禁用或 inert 将其移出键盘交互。文字槽按文本渲染；命令式 HTML 槽接受调用方准备的 HTML 或节点。CJS 根入口可直接构造，ESM 保留默认及具名导出，两种模块均提供 React 入口和声明。组件名和两个 CSS 导入路径保持兼容。

### 工具栏输入与署名

- 锁版 `src/share` 的 Component、React 辅助、util、Sass 混入及主题均已退出本包的 CJS、ESM 与 CSS 生成。新写的包内源码适用 [Scrcpy Plus MIT 许可](../../LICENSES/MIT.txt)；包 LICENSE 同时保留 liriliri 原署名和新实现署名。`upstream-package.json`、原 README 和 `vendor/manifest.json` 继续保存历史。
- 包独立产物依赖本地 Licia 1.49.0 的 `$`（公开 DOM 句柄、按钮事件）、`Emitter`（订阅契约）和 `detectOs`（平台类）。实际生产工具栏的 React 路径只直接引入 `detectOs` 与 React/JSX runtime。Licia 的独立迁移继续按模块跟踪。
- 重写的 CSS 没有 `@font-face` 或资源 URL。投屏按钮使用应用的 SVG mask，Windows 字体来自共享样式的系统字体栈。原包元数据、组件名和编译配置仍供构建读取。包版本与 npm 依赖关系保持原值。

同步 master `5282d0a` 后，投屏路径的 `detectOs` 来自主干已合入的 Licia 平台重写。命令式包所用 `$` 和 `Emitter` 仍来自原 Licia 实现。合并 `735eb46` 时采用主干在 `test/vendor.test.cjs` 中新增的条件导出检查；本包的专项目录用例另以 `require` 和 `import` 加载实际包名。根锁文件与公共 notices 生成器沿用主干，生成器逐包收录本包含双署名的 LICENSE。

### 工具栏验证与回退

Windows x64 10.0.26300、Node 22.21.1、Electron 45.0.0。原基线和仅切换工具栏的入口分别通过 63 项初始应用回归。真实 Electron 使用生产语言初始化、React 工具栏、CSS 和合成设备回调。在 en-US、zh-CN 与明暗组合中验证 Tab 移入、空格触发、Esc 收起还焦、分隔/空白与卸载。三平台工具栏比较覆盖 12 组；鸿蒙另测图标 mask，且检查原模态组件的双语确认、取消、输入、更新及关闭。该探针可在旧包运行。

```sh
npm run build:vendor
node --test test/luna-toolbar-contract.test.cjs test/text-input-toolbar.test.cjs test/shared-toolbar-icon.test.cjs test/plus-native-renderer.test.cjs test/webview-metadata.test.cjs test/port-mapping-lifecycle.test.cjs test/i18n.test.cjs test/vendor.test.cjs
npm run check:i18n
node script/check-luna-controls.mjs
npm run build:renderer
```

回退工具栏 PR 并重建 vendor、renderer 即恢复原工具栏。此变更没有设备或用户数据迁移。此批本机实窗使用 Windows；macOS 原生实窗、物理设备按键、正式安装包与升级仍待对应批次验收。
