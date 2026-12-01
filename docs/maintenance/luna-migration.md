# Luna 组件独立重写

2026-12-01，从 `origin/master` 的 `87e36e54` 开始按包替换全部 16 个 Luna 包。当前通知候选在 `codex/mit-rewrite-luna`。其余包在下表对应的独立检出并行开发，表中构建结果均指通知候选。总发行状态由 [MIT runbook](mit-runbook.md) 维护。

## 生产入口和分工

在新检出执行下列命令。第二条命令的 JSON 将各包自己的源文件、完整 gitHead、CJS/ESM/React/CSS 导出、组件与共享目录各自静态导入的 Licia 模块、跨包导入和生产 renderer 的实际输入放在一起。JS 栏只收录 Rollup 最终 chunk 中有输出的模块，CSS 栏记录 Vite 读取的包样式，字体栏检查生成 CSS 的 `@font-face`。Licia 源码扫描包括类型导入，传递依赖和进程内实际执行路径需要另行追踪。

```sh
npm run build:vendor
node script/check-luna-inputs.mjs
```

每行包名均省略 `luna-`。基线 16 个包各从自己的 gitHead 导入 `src/share/{Component.ts,util.ts,mixin.scss,theme.scss}`。有 React 入口的包还含各自的 `hooks.ts`，setting 和 toolbar 使用 `share/react.tsx`。所有包都构建 CJS、ESM、声明、包根 CSS；原始 UMD 已在此前 vendoring 时退出。生产 renderer 的 CSS 入口为 [main.tsx](../../src/renderer/main.tsx)。旧版各包共用的 Licia 能力包括 DOM 包装、Emitter、选项合并、主题和尺寸处理。共享文件的逐版本原件哈希在 [manifest](../../vendor/manifest.json)。

| 包、锁版、上游 gitHead | React 导出 | 本分支生产 renderer | 使用界面、下批边界 | 负责分支 |
|---|---|---|---|---|
| notification 0.3.3 `e6cce6bf` | 无 | 新 JS + CSS，系统字形 | 全窗口操作反馈、全屏宿主迁移、计时和堆叠，详见下节 | `mit-rewrite-luna` |
| data-grid 2.1.1 `f2f272b9` | 有 | React + JS + CSS + 字体 | 应用、进程、WebView、端口、工具窗。依赖 menu；保留虚拟行高度/焦点、排序、多语言表头和选择 | `luna-grid` |
| menu 0.2.0 `914e9018` | 无 | JS | DataGrid 与共享右键菜单桥接。应用将模板送到 Electron 的原生菜单。包内仍有旧字体 CSS，renderer 当前未引入 | `luna-grid` |
| icon-list 0.2.12 `5e63e419` | 有 | React + JS + CSS | 应用图标视图。依赖 drag-selector；覆盖图标布局、名称、选中、虚拟化和菜单 | `luna-icons` |
| drag-selector 0.1.0 `09cfb448` | 无 | JS | icon-list 的传递依赖。测试起拖、框选、滚动及销毁；包 CSS 单独构建 | `luna-icons` |
| logcat 0.6.3 `04ce457d` | 有 | React + JS + CSS | Hilog/Android 日志，依赖 virtual-list。保留 Android fatal 的 F 标签及颜色，验证清空、筛选、复制 | `luna-stream` |
| virtual-list 0.1.1 `620e8140` | 无 | JS + CSS | logcat 的传递依赖。核对连续追加、滚动锚点、隐藏页和取消调度 | `luna-stream` |
| performance-monitor 1.2.2 `6baffe8d` | 有 | React + JS + CSS | 独立进程窗口 Graph 的 CPU 和内存曲线。核对定时采样、绘图、主题、resize 与卸载 | `luna-stream` |
| image-viewer 1.1.0 `464a7209` | 有 | React + JS + CSS | 截图面板、布局截图和文件预览。保留切页即隐藏的本地修复及视图状态，检查缩放、旋转和加载 | `luna-layout` |
| dom-viewer 1.8.4 `12d06004` | 有 | React + JS + CSS + 字体 | 布局树，测试展开、属性/节点选择和截图联动 | `luna-layout` |
| split-pane 0.4.1 `beee34e5` | 有 | React + JS + CSS | 布局面板两栏/三栏，保留权重与 resize 契约、拖动清理 | `luna-layout` |
| toolbar 0.9.2 `9039ae6f` | 有 | React + CSS | 投屏工具区容器、留白、分隔线，生成物含共享 React 帮助函数；自有 ToolbarIcon 依赖外层样式类名 | `luna-controls` |
| modal 1.3.3 `cca7fef8` | 有 | JS + CSS + 字体 | 启动与切换语言时调用静态 i18n。包仍导出 React 及对话框 API；公共窗口层由桌面对话维护 | `luna-controls` |
| setting 2.0.2 `9d54d028` | 有 | CSS | SettingPath 源文件引用 React 包装；本次生产 chunk 无 setting JS。核对表单、Markdown/micromark 与生成入口 | `luna-styles` |
| tab 0.4.3 `e799d80a` | 有 | CSS + 字体 | 全局导入 CSS；生产 chunk 无组件 JS。单验标签/键盘和图标调用方 | `luna-styles` |
| command-palette 0.3.1 `5ba6ad66` | 有 | CSS | 全局 CSS 及应用端样式覆盖；生产 chunk 无组件 JS。单验 React 包装、查询、热键和焦点 | `luna-styles` |

分支名均以 `codex/` 开头。Luna 之间的三个运行依赖是 data-grid → menu、icon-list → drag-selector、logcat → virtual-list。13 个包有 JS 进入生产 renderer，14 个包的 CSS 进入依赖图。本候选的成品 CSS 仍包含 data-grid、dom-viewer、modal、tab 四套字体。menu 的字体仍在该包可独立生成的 CSS。当前检出其余 15 包仍编译各自的上游实现；某个入口在运行包中未被引用，也要追踪包级产物。

## 通知候选

契约来自包的使用说明、生成的公开声明、[通知宿主](../../src/share/renderer/lib/util.ts)、安装路径转义调用、现有工作区样式和对原版产物的黑盒观察。默认停留 2000 ms，在右下角显示；应用使用顶部居中。重复通知按调用顺序堆叠，各有独立计时，通知不占用键盘焦点。安装调用方传入 HTML 转义后的文件名，内容 API 延续原有 HTML 语义。README 约定 duration 为 0 时持续显示；基线实测逐条设置为 0 会立即消失，候选按公开约定保留到 dismissAll 或销毁。

- 自有 MIT 输入为 `vendor/packages/luna-notification/src/notification/{index.ts,style.scss}`。通过 DOM、窗口计时器、系统主题和系统字体显示四种符号。图标容器自行垂直居中，正文换行时与整段文字对齐。构造/getOption/setOption、notify/dismissAll/destroy 和公开选项类型由组件直接实现。应用实际构造实例并调用 notify；旧通用 Component 的 Emitter、子组件和 Licia DOM 包装接口无通知调用方，本批未作为私有包的扩展 API 提供。
- 移除该包的旧 `src/share`、内嵌字体 `icon.css`、编译时图标开关和 Licia 依赖。重建清理遗留的 `cjs/share`、`esm/share` 模块文件；原 JS、CSS、CJS 可构造入口以及项目现用 ESM 导入继续从同一包名解析。通知包没有 React 包装。保留应用全屏迁移、样式覆盖、已转义路径及语言选择入口。
- 原件 gitHead、原始 manifest、`upstream-package.json` 和 liriliri 的 LICENSE 保留。[发行 notices](../../script/lib/vendor-notices.mjs) 原有的上游记录继续生成，新实现和样式列入 Scrcpy Plus 的 MIT 段。回退本批提交后重建 vendor 和 renderer 即恢复原实现及字体。

### Windows x64 验证

```sh
npm run build:renderer
npm run check:i18n
node --test test/luna-notification.test.cjs test/hap-drop.test.cjs test/screenshot-clipboard.test.cjs test/vendor.test.cjs
node script/check-main-feedback.cjs release/luna-candidate
node script/check-luna-inputs.mjs
```

- Node 22.21.1，按锁文件安装并构建 18 个本地包和 Vite 生产 renderer。独立通知 TS 严格检查通过。上述定向 Node 测试 19/19 通过，覆盖 CJS/ESM、焦点、计时、清空/销毁、系统主题退订、全屏宿主及 16 包的实际导出；双语词条检查通过。
- Electron 45 使用生产 renderer 和模拟设备。基线四组刷新交互通过，新加的多行断言在基线复现：123.5 CSS px 高的卡片内，图标中心比正文中心高 38.75 px。候选四组分别核对鼠标/Enter 刷新、Tab 焦点、真实翻译、连续通知间距和超时。再从应用列表的“安装”按钮经模拟文件选择和安装桥接，触发带长路径和 `&` 的真实成功提示。两种语言 × 两种主题的三行正文实测均高 62.5 px，图标与正文中心偏移均为 0 px。五行样式用例的偏移也均为 0 px。实窗报告和截图在运行命令的输出目录中。
- 生成物 SHA-256：CJS `7f2a3f8e6a8df6297d95913e9c1ba306c07456dac841e1c8c4ab17dc969ba426`，ESM `361cf4fca73eb7e4acc1cdeff589f2d7b9271877217779cb35a563d8f4f1c92d`，包 CSS `c890169a328a22aa1143a2c2146eae7d431f30b121ca59284d3895d3268bc5c3`。实际输出 `dist/renderer/assets/app-BamaEpzG.css` 的 SHA-256 为 `2f9392e2ab56281a4b33d03d5c4d29d5a0904b897f413f1bafec1864ecc004bf`。旧通知字体为 1620 字节，SHA-256 `4dc3f74e87fc7d2ee27d8dba5c9dacfa94cee4d0a05819f48bd0c46b842f2ac7`；逐个检查 renderer 资产及 CSS 解码的 base64 后未命中。

## 成品验收与下一步

各独立分支先在自己的检出留下包级、调用方和真实窗口证据，再逐包合入。联合候选从干净检出按锁文件重建，复跑清单及各包专项，复查共享样式、锁文件和 notices 的合并结果。逐个解开同一提交的 Windows NSIS 与 macOS DMG，从资源目录提取 `app.asar`，检查 `renderer/assets`、`app.asar.unpacked`、`THIRD_PARTY_NOTICES.txt`。将渲染资产哈希与同平台新构建对照，检查散装与 CSS 内嵌字体、旧共享代码或遗留生成目录。保留历史作者和仍适用的第三方许可。此批没有生成安装包，也未执行 macOS 实窗或真机安装验证，整项 Luna 迁移仍在进行。
