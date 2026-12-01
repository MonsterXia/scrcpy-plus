# Scrcpy Plus 表格与菜单迁移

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
