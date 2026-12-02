# Scrcpy Plus 表格与菜单迁移

## 主干合入结果

| 包 | 已合并的 PR | 审查 head | master 合并提交 | 独立审查与实际 CI |
| --- | --- | --- | --- | --- |
| luna-menu | [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169) | `6ce911d` | `735eb461461c76a667c9510a8dbaf6ee6d7ef3e0` | [审查](https://github.com/MonsterXia/scrcpy-plus/pull/169#issuecomment-7316871116) · [test 通过](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46685630011/job/142778848086) |
| luna-data-grid | [#173](https://github.com/MonsterXia/scrcpy-plus/pull/173) | `c28e87f` | `3caf45c7814e4e692b9c117a7f0bf4765926e24e` | [审查](https://github.com/MonsterXia/scrcpy-plus/pull/173#issuecomment-7317666884) · [test 通过](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46691193103/job/142798858036) |

实际合并点 `3caf45c` 包含同期合入的弹窗和性能监视器。重新构建 vendor、main、preload、renderer，运行下文列出的 15 个测试文件，146/146 通过。Windows Electron 45.0.0 上重新运行 `node script/check-luna-grid.mjs`、`node script/check-luna-menu.mjs` 和 `node script/check-window-context-menu.mjs`（分别传入 `en-US`、`zh-CN`），五个表格界面、独立菜单和两个语言下的原生回调均通过。各语言打开并关闭两次原生菜单，每种语言各有一次回调到发起的终端窗口，主窗口收到零次。

在此合并点运行 `node script/check-luna-inputs.mjs`，生产 renderer 使用菜单主体 ESM、表格主体及 React ESM、表格 CSS。将这两个包历史共享 TS 模块的导入哈希与各 Luna 包实际写入 renderer 的对应模块交叉核对，匹配数为零。39 个 renderer assets 均未匹配两个旧字体的原始字节或 base64。React/JSX runtime 仍供表格使用，Electron 仍提供桌面菜单；应用调用方继续使用 Licia，例如独立进程窗的 `licia/fileSize`。历史作者、MIT 文本及来源清单保留。macOS 实窗、物理设备读写、原生菜单物理点选和同源安装包解包仍待验证。下文的输入清单注明了各次测量所用的较早提交。

## 菜单

本地基线为 `87e36e54`，首个菜单实现提交为 `c5e517feb43a2cf39dc8dd7c39078e1d34b32e22`。保留私有包地址 `luna-menu@0.2.0`。新实现依据包内 README、公开方法、项目菜单模板和已构建基线的 DOM、选择、主题及销毁事件编写。组件和 renderer 转接使用[项目 MIT 文本](../../LICENSES/MIT.txt)。

| 生产路径 | 行为与构建输入 |
| --- | --- |
| `luna-menu` | `exports.import`、`exports.require` 分别指向 `esm/menu/index.js`、`cjs/menu/index.js`。独立使用时提供 `build`、`append`、`insert`、`show`、`hide`、`hideAll`、`destroy`，支持嵌套、分隔、禁用、勾选、键盘选择及关闭还焦。 |
| `luna-menu/css`、`luna-menu/luna-menu.css` | 由 `src/menu/style.scss` 生成。菜单勾和展开箭头由 CSS 边框绘制，文字沿用系统字体。此包没有 React 入口。 |
| `src/share/renderer/lib/contextMenu.ts` | 应用、日志、终端、投屏及启用表头菜单的调用方使用同一个 presenter。显示菜单时将每一层的回调复制为临时 ID，保持原模板可再次使用。主进程的 `showContextMenu` 与返回发起页的 `clickContextMenu` 沿用既有协议。选择、替换菜单或关闭页面后释放对应回调。取消后至多保留最后一次弹出的模板回调，直到下次弹出或页面卸载。 |
| 上游输入 | 原菜单锁版共享 Component、util、mixin、theme、Licia 和内嵌字体均已退出本包的 JS/CSS，桌面其他模块仍使用 Licia 等本地包。独立菜单的运行输入为 DOM，桌面菜单另使用 Electron 的原生 Menu。原作者 liriliri 的 MIT LICENSE、上游元数据和原始导入清单仍保留，历史上游提交为 `914e9018e199a485fe834c48fec49fd8acd3ed1a`。 |

### 菜单验证与回退

- 基线运行 `node --test test/data-grid-height.test.cjs test/application-keyboard.test.cjs test/debug-workspaces.test.cjs test/port-mapping-lifecycle.test.cjs test/webview-lifecycle.test.cjs test/webview-metadata.test.cjs test/shared-process-window.test.cjs`，85/85 通过。
- Windows x64、Node 22.21.1、Electron 45.0.0。运行 `npm run build:vendor` 后执行 `node --test test/luna-menu-candidate.test.cjs`，验证独立 DOM 菜单的插入、禁用项、子菜单、重复弹出、外部关闭及焦点，另验证多层模板、延迟选中、过期 ID 和模板复用。
- `node script/check-luna-menu.mjs` 用真实 Chromium 窗口操作独立菜单，检查中英文、两种主题的计算背景色、方向键、Enter 和关闭后的焦点。桌面联验还在应用行上右键打开 Windows 原生菜单，调用实际 MenuItem 的 click 后，真实 IPC 打开了该行详情；设备行由夹具提供。物理点选原生菜单、macOS 窗口及安装包解包留待对应平台复验。
- 回退菜单 PR 并重新构建 vendor 和 renderer，可恢复原菜单包及同版本 renderer 转接；回退前先检查后续依赖此实现的改动。主进程转接由独立的 [PR #162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 维护。


[菜单 PR #169](https://github.com/MonsterXia/scrcpy-plus/pull/169) 同步主干 `dc32407` 后，保留了 #162 的主进程处理器和所有已合入的 notices。独立审查在首个 PR head `bb0b08f` 复现了全屏宿主、右缘子菜单及外部点击穿透三项问题。补充的真实 Electron 用例验证已打开菜单随元素进出全屏、右边缘向左展开，以及首次点外部按钮只关闭菜单，第二次点击才执行按钮操作。`node script/check-luna-inputs.mjs` 显示生产 renderer 仅写入菜单的 `esm/menu/index.js`，菜单包 CSS、字体和 Licia 输入均为空；独立 DOM 用户仍可显式加载包 CSS。旧通用 Component 的 Licia DOM 包装与子组件注册未作为此私有包的扩展接口提供。

菜单最终审查 head 为 `6ce911d`，GitHub 于 2026-12-02（香港时间）合入 `735eb461461c76a667c9510a8dbaf6ee6d7ef3e0`。#162 的生产日志窗口在中英文下各打开并关闭两个原生菜单，每种语言各有一次选项回调送达原窗口，主窗口收到零次。详情见[独立复审与双语复验](https://github.com/MonsterXia/scrcpy-plus/pull/169#issuecomment-7316871116)及[实际 CI 测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46685630011/job/142778848086)。

2026-12-02 在 macOS arm64 开发构建上复验了独立 Luna 菜单和桌面日志原生菜单。两种语言均完成原生 Esc 取消、AXPress 选择和窗口间回调隔离，物理鼠标点选与表格五处界面的 macOS 验收仍待执行。[macOS 实窗结果与复验命令](desktop-context-menu-migration.md#macos-日志窗口原生菜单验收2026-12-02)

## 表格

初始基线 `87e36e54`，独立实现提交 `ebfa7b821f91c37a5280b6209f06c196dac1cc0d`。接口依据 `luna-data-grid@2.1.1` 的 README、生成的声明、五个生产调用方以及基线的渲染与事件观测。原始导入来自 liriliri/luna 的 `f2f272b953c52a3d286be376b0ac3576516d9579`。保留包地址、原始 LICENSE、上游元数据和导入哈希。新实现、React 包装和样式加入 Scrcpy Plus MIT notices。

| 输入 | 在本批生产 renderer 的结果 |
| --- | --- |
| 表格组件 | `esm/data-grid/index.js`。公开的 CJS 构造器另由 `cjs/data-grid/index.js` 提供，同时导出 DataGridNode。按 ID 更新数据和表头，复用可见行，保留选择、筛选、自然排序、比较器、列宽及表头菜单。 |
| React 包装 | `esm/data-grid/react.js`，另生成 `cjs/data-grid/react.js` 和两个格式的声明。props 更新沿用现有实例，订阅当前回调，卸载时释放 ResizeObserver、事件监听、拖动和延迟点击。 |
| 样式、字体 | `luna-data-grid/css` 和 `luna-data-grid/luna-data-grid.css` 指向同一份 `luna-data-grid.css`。虚拟行偏移、占位高度与单元格 CSS 共同使用归一化行高。排序三角形由 CSS 绘制。 |
| 上游和跨包输入 | `node script/check-luna-inputs.mjs` 记录上述两个 ESM 模块、一份表格 CSS，表格和菜单的旧共享源码、两套图标字体、直接 Licia 导入均为零。表格依赖 #169 的菜单组件，React 与其 JSX runtime 仍进入 renderer。应用调用端和其他包仍使用 Licia，例如独立进程窗用 `licia/fileSize` 格式化内存，主窗口沿用现有主题样式。其他组件及桌面整体的许可状态见总清单。 |

### 五个桌面界面的验证

在 Windows x64、Node 22.21.1、Electron 45.0.0 上构建生产 main、preload 和 renderer，使用隔离配置。设备读取由固定数据应答；独立进程窗读取本次 Electron 自身的进程。以下五处均测量了真实 DOM 行高、明暗前景色和两种语言的挂载表头，断言语言与主题切换后仍是同一行元素。

| 界面 | 测量与操作 |
| --- | --- |
| 应用列表 | 32px。160 条应用数据，滚到 2560px 后焦点从离开 DOM 的行转入可见行，滚动位置稳定，渲染少于 60 行。右键弹出原生菜单，调用实际 MenuItem 后通过 IPC 打开对应的应用详情，Esc 关闭。 |
| 主窗口进程 | 28px。按 Enter 选择目标 PID。定向回归覆盖筛选、刷新保留选中和设备切换。 |
| WebView | 28px。键盘选择页面，回归检查 favicon 与不可信标题仍为 DOM 元素及文字。 |
| 端口弹窗 | 28px。已打开弹窗的 Local/Remote 两列即时翻译，Enter 选中映射，Esc 关闭。回归覆盖方向切换、关闭重开和过期响应。 |
| 独立进程窗 | 28px。按 Enter 切换 PID 排序，用 Playwright 鼠标事件拖动列宽，关闭后重开并读到新的进程列表。 |

在同一检出运行以下命令。生产构建也可分步执行 Vite 的 `vite.main.ts`、`vite.preload.ts` 和 renderer 配置，在首次构建前先运行 `npm run build:vendor`。

```sh
npm run build:main
npm run build:preload
npm run build:renderer
npm run lint
node script/check-luna-grid.mjs
node script/check-luna-menu.mjs
node script/check-luna-inputs.mjs
node --test test/data-grid-height.test.cjs test/application-keyboard.test.cjs test/application-refresh.test.cjs test/application-details.test.cjs test/debug-workspaces.test.cjs test/port-mapping-lifecycle.test.cjs test/webview-lifecycle.test.cjs test/webview-metadata.test.cjs test/shared-process-window.test.cjs test/shared-process-graph.test.cjs test/shared-process-store.test.cjs test/luna-menu-candidate.test.cjs test/luna-grid-candidate.test.cjs test/shared-context-menu.test.cjs test/vendor.test.cjs
```

上述定向测试在 `f43465f` 通过 135/135，lint 和 i18n 均通过。CJS/ESM 的包与 React 入口实际加载，esbuild 输入图和 CSS 检查涵盖两组生成物。Windows 实窗联验使用已合入 #162 的主进程菜单处理器。旧通用 Component 的 Licia DOM 包装与子组件注册没有应用调用方。macOS 实窗、物理设备操作、同源 Windows/macOS 安装包解包、原生菜单物理点击尚待验收。

回退表格 PR 并重建 vendor 和 renderer，可恢复原表格引擎、React 包装、字体及端口弹窗的原表头逻辑。菜单保留独立的 PR 边界。

### 表格独立审查和输入复核

[表格 PR #173](https://github.com/MonsterXia/scrcpy-plus/pull/173) 的首个远端 head 为 `0bf3790`，基线为已包含菜单的 `735eb46`。独立审查者分别运行基线和候选，复现后修复了以下可观察差异。

- WebView 的未设权重 URL 列在 600px 窗口恢复到 316px。拖动后的相邻权重可在 `changeColumn` 回调内读取，翻译表头后保留。fit 扣除父容器上下内边距、表头实高和边框。
- 点击视口空白清除选中，对多选组双击保留整组，单击在排除双击后收缩选择。滚动淘汰按钮所在行时，向最近的可见行或行内控件转移焦点；斑马纹沿用记录的奇偶序。
- 自定义比较器收到元素单元格的文字，字符串过滤去除首尾空白并搜索隐藏列。直接修改节点数据后调用 render 会刷新显示。

在 `735eb46` 加本批表格的生产输入图中，两包均没有旧共享模块路径。其他包仍有与历史 Component.ts 字节相同的输入，包括 dom-viewer、drag-selector、icon-list、image-viewer、logcat、modal、performance-monitor、split-pane 和 virtual-list。历史表格 hooks.ts 的相同副本也由其中六个 React 包编译；菜单 util.ts 的相同副本来自 drag-selector 和 split-pane，表格 util.ts 的相同副本来自 dom-viewer、icon-list 和 modal。这些路径归各自组件维护。对 `dist/renderer/assets` 逐文件搜索原字体字节及 base64 编码，菜单字体 1184 字节（SHA-256 `dfb7f781f4cec2146bda6810b40012a2e5daa73ca210862a28f32158f8f50a18`）和表格字体 1180 字节（`c2ad64d7c756f6a611c47585d74c3e2a510d797f6efb74297c5417b181311458`）均无匹配。

审查修复提交 `0091823`，与主干 `04793d7` 合并后的验证提交为 `bf29339`。重建本地包和三个 Vite 产物后，以上 15 个测试文件通过 144/144，ESLint、i18n 和表格模块严格类型检查通过。类型检查命令为 `node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target ES2022 --module node16 --moduleResolution node16 --esModuleInterop --types node --jsx react-jsx vendor/packages/luna-data-grid/src/data-grid/index.ts vendor/packages/luna-data-grid/src/data-grid/react.tsx`。五处生产界面重新通过中英文、明暗和行高验证；主进程表空白点击、WebView URL 宽度占比、独立窗的实际相邻列拖动和关闭重开均通过。

同一提交的生产输入图保留菜单 ESM、表格主体与 React ESM、一份表格 CSS。比较原锁版文件的 SHA-256 和 Vite 实际引用的路径，仍有五个其他包编译相同的 Component.ts，即 dom-viewer、image-viewer、modal、performance-monitor、split-pane；其中除 modal 外的四包还编译相同的表格 hooks.ts。菜单同版本 util.ts 来自 split-pane，表格同版本 util.ts 来自 dom-viewer、modal。扫描这次构建的 40 个 renderer assets，两个原字体的字节及其 base64 表示均未命中。

复审 `1894fbb` 时，审查者独立对照 Git 中的候选与同源基线 CJS，运行 92 个相关断言用例，并发现两处行事件差异。先运行新增的两个回归，两项均能复现，随后在 `3d21467` 修正。先单击 A 再双击 B 会依次发出 B 的双击和 A 的单击；多选中带修饰键右击新的 C 仅向菜单提供 C，右击已选行则保留原多选组。

与主干 `93e0d8f` 同步后的验证提交为 `118010f`。重建 vendor、main、preload、renderer 后，15 个定向测试文件通过 146/146，ESLint、i18n 和五个 Windows Electron 界面的中英文、明暗、交互与生命周期联验通过。相对该主干，锁文件只移除表格的 Licia 依赖，notices 只增加表格重写署名。

这版生产输入图仍为菜单单个 ESM 入口、表格主体和 React ESM 入口、一份表格 CSS。SHA-256 比对显示其他包中仍编入旧版 Component.ts 的是 luna-modal 和 luna-performance-monitor。前者还编入与历史表格 util.ts 相同的文件，后者还编入与历史表格 hooks.ts 相同的文件。新菜单、表格包各自的历史共享源码、Licia、字体输入仍为零；39 个最终 renderer assets 均未匹配原始两份字体的字节或 base64。

### macOS 五处生产表格（2026-12-02）

在主干 `0bd014c2` 重建本地包、main、preload 与 renderer 后，运行 `node script/check-luna-grid.mjs`。macOS 27.2.1 arm64、Electron 45.0.0、Node 22.22.3。每个表格均在原窗口内切换 en-US / zh-CN 和浅色 / 深色，共 20 处组合；表头译文、主题前景色和行元素身份均通过断言。设备侧数据来自合成应答，独立进程窗读取当前 Electron 的进程。

| 生产界面 | 行高 | 实窗操作 |
| --- | --- | --- |
| 应用列表 | 32 px | 160 行滚到 2560 px，旧焦点行离开 DOM，焦点转入当前视口，渲染少于 60 行。右键打开原生菜单；程序调用原生 MenuItem 后详情打开，Esc 可关闭。 |
| 主窗口进程 | 28 px | Enter 选择，点击视口空白后清除选择。 |
| WebView | 28 px | URL 占表头的 50% 至 56%，Enter 选中页面。 |
| 端口映射弹窗 | 28 px | 已挂载表头即时翻译，Enter 选择，Esc 关闭弹窗。 |
| 独立进程窗 | 28 px | 两次 Enter 后 PID 降序，拖动 CPU 列实际变宽超过 10 px，关闭重开后再次读到进程。 |

鼠标与键盘均由 Playwright 驱动。原生菜单的系统辅助功能选中另见[镜像验收](desktop-context-menu-migration.md#macos-合并右侧与拆分2026-12-02)。
