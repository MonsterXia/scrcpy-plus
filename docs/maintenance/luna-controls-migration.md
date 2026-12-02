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

工具栏 [PR #167](https://github.com/MonsterXia/scrcpy-plus/pull/167) 已于 2026-12-02（香港时间）合入 `6aa443ce3f2aabbe857e250b589593237efa683f`。最终 head `7be32d1` 的[独立复审](https://github.com/MonsterXia/scrcpy-plus/pull/167#issuecomment-7316955933)与 [CI 实际单测](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46687179063/job/142784375537)均通过。

## 模态组件

`luna-modal` 1.3.3 的 Luna 提交为 `cca7fef8d5e85f78f2bb8b1afc13b21630b662d5`，原基线同上，独立实现为 `6ded92a14fc7bffe869093075a09ee6401bf18a9`。基线后本包没有本地补丁。生产顺序是 renderer 的 `main.tsx` 等待 `initLanguage()`，在读取语言前订阅 `updateLanguage`，`applyLanguage` 更新 `LunaModal.i18n.locale`、HTML lang 和业务词典，最后加载对应页面。模块图在 app 块中确实包含 modal 命令式入口；React modal 在独立包和测试使用。现用业务确认框走应用公共 Dialog。

- 标题按文本处理。内容和页脚的字符串按 HTML 渲染，传入节点则保持其身份，React 子节点直接进入内容区。确认和取消分别返回 true、false，alert 完成值为 undefined，prompt 接受 Enter 并返回原字符串或在取消时返回 null。React 关闭按钮通知当前回调，由调用方控制可见性。额外覆盖同一宿主上的并发 helper，候选按请求次序完成每个 Promise。
- CJS、ESM、React、声明和 CSS 来自新源码。锁版 Component、hooks、util、Sass 混入及主题已退出两个 JS 树。关闭图标改用两条 CSS 线段；本包生成 CSS 不含原 icon.css、内嵌字体、资源 URL 或 @font-face。生产 app 块仍包含本地 Licia 的 `$`、`Emitter`、`I18n` 和 `detectOs` 及其依赖；React 包入口依赖 React 和 React DOM。包元数据、原 README、原 manifest 哈希与 liriliri 署名保留。本包 LICENSE 也包含 Scrcpy Plus 新实现的署名。
- 原始基线与两包候选都通过 Windows Electron 45 中英文与明暗的组合。每组均操作真实确认、取消、Prompt 回车、Prompt 取消、alert、React 内容更新及关闭。探针比较弹窗表面计算色，并检查窄窗口内的边界。Node 分别加载 CJS、原生 ESM 验证标题转义、HTML/纯文本节点、页脚、宽度、外部宿主、事件、卸载及排队。完整命令使用上节实窗脚本，另运行 `node --test test/luna-modal-contract.test.cjs test/i18n.test.cjs test/port-mapping-lifecycle.test.cjs`。
- 两包候选在原基线运行 21 份定向测试文件，串行通过 204 项。首次高并发运行遇到 Windows 资源不足，沙箱内另有 20 个本机 TCP 夹具连接被拒；降低并发并允许回环后整组通过。组件四个 TS/TSX 入口的严格无输出类型检查、词条检查和生产 renderer 构建均通过。两个包的 CSS SHA-256 分别为 `71b9e1292a42278859ac53a13e8e3a28cc0e3613bd958878d97c0ca27083f4a7` 与 `939243bcc2b6021d12d9d1a7f605c3e293c5db0370ef214cc98e57e1a5c58afa`。

### 嵌入字体字节对照

在基线两个包的 `src/{modal,tab}/icon.css` 内分别读取 `@font-face` 的 data URL，Base64 解码后都是 1,072 字节，文件签名 `wOFF`，SHA-256 同为 `834f45ad9227a14795a260580f1c0ca2ca394c6c4dbf8fc552607ad23393526e`。原字体族分别叫 `luna-modal-icon`、`luna-tab-icon`。候选的两个局部包 CSS 均没有字体声明。`5282d0a` 同步点的 Tab 仍在生产样式中提供同一 WOFF；可用 `node script/check-luna-inputs.mjs` 检查各字体族的来源，再解码 renderer CSS 中的字体核对 SHA。全体 Luna 合并后的字节复验由总迁移记录跟踪。

在工具栏合入点 `6aa443c` 接回 modal 候选时，Tab 已经随 [PR #168](https://github.com/MonsterXia/scrcpy-plus/pull/168) 合入。运行 `node script/check-luna-style-inputs.mjs` 构建生产 renderer 并逐个解码所有 CSS 字体后，`tabWoffOwners` 是空数组；在旧 Tab 的同步点同一检查可命中 `luna-tab-icon`。这次记录对应本 modal 候选检出，合入后的全体字节复核仍由协调批次完成。

两个模块入口通过私有映射 `#modal-runtime` 使用同一份生成的 CJS 运行时，原生 ESM 导出及 React 两种入口均共用其构造器、语言、宿主和请求队列。基于未显示即销毁的实例、连续显示的 DocumentFragment、混用模块格式、1,600px 正文的新增用例验证了 DOM 所有权与固定页脚。审查修复后的 modal CSS SHA-256 为 `318bf9ebe341bb9ac924843f9eb2c9d61625a2220b93a42f348e025df4c1eebc`。

对生产 Rollup chunk 中实际有输出的本地模块，从两个公开入口沿导入关系核对源文件。两条路径均含已独立实现的 `detectOs`、`isBrowser`、`isNode`、`objToStr`。工具栏 React 路径没有其他 Licia 模块。Modal 的闭包仍含以下 67 个原 Licia JS 模块（按渲染字节归属统计，含与其他应用模块共用的依赖）。包 LICENSE 会被现有 notices 生成器逐包收录。

```text
$ $attr $class $css $data $event $insert $offset $property $remove $safeEls $show
Class Emitter I18n Select allKeys before camelCase castPath clone contain create
createAssigner delegate each extend extendOwn filter getProto has identity idxOf
inherits isArr isArrLike isFn isMatch isMiniProgram isNum isObj isStr isUndef
kebabCase keys last map matcher memoize mergeArr once optimizeCb partial prefix
property restArgs safeCb safeGet slice some splitCase strTpl toArr toStr unique
upperFirst values
```

单独回退 modal PR 并重建可恢复原 helper、React 门面和图标字体。macOS 原生窗口、物理设备操作、两平台发行制品解包与升级留待对应验收。
