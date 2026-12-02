# 设备交互终端工作区

2026-12-02。基线 `38e99a4f`，实现 `932cdb26`。历史入口为 [Echo 来源清单](echo-migration.md#109-项逐路径登记)中的 surunzi / `2b1439ff`，涉及 Shell、Term 及其两份样式；既有工作区改造见 `e7258c8d`，Android 会话契约见 `89a3b742`、`669c1fb8`。根据主窗按设备重建、设备 IPC、xterm 的公开输入与渲染 API、快捷命令集及基线行为夹具，独立编写 `src/renderer/main/components/shell/` 的五个文件，适用[组件 MIT 许可](../../LICENSES/MIT.txt)。xterm 和现有插件、Licia 复制、公共弹窗、词典、设备服务保留各自的来源。

同设备的每个标签拥有一个 xterm 和一个远端句柄，隐藏仍接收自己的输出；激活后重新 fit。回到原标签保留缓冲区和已发送的未提交输入。关闭仅释放对应会话，设备切换或卸载移除订阅、观察器和输入处理器。迟到的创建结果立即释放。重置打开新句柄，未完成的粘贴不能写到新会话。Android 先绑定并发送行列，再以空写入领取初始输出；文本、二进制及后续行列变化使用原有 IPC。鸿蒙只调整本地 xterm 尺寸。原有两套快捷命令保留，查看列表和搜索均不发送命令。此工作区没有独立磁盘配置。

基线 Shell 样式通过 Sass 引入 Process 模块，`#227` 改名后部分布局类缺失。候选在 Shell 样式内定义容器、工具栏及可伸缩的终端区域。

| 验证 | macOS arm64，Node 22.22.3，Electron 45 |
| --- | --- |
| 定向回归 | 在基线放入相同的扩展夹具。`node --test --test-name-pattern='shell\|terminal\|shortcut' test/debug-workspaces.test.cjs`，基线 8/8。候选完整 `node --test test/debug-workspaces.test.cjs` 21/21。覆盖迟到的创建、重试、隐藏输出和草稿、切机、卸载、延迟粘贴、安卓字节和行列及 EOF。 |
| 隐藏桌面窗口 | 构建 renderer 后运行 `node_modules/.bin/electron test/fixtures/device-shell-preview.cjs`。使用实际 xterm 和模拟设备 preload，窗口为 960×640。基线英文浅色中终端面板高 1696 px，页脚越界。候选四种中英/明暗组合均通过，英文 313 px、中文 302 px，页脚完整可见。另核对新建标签、切换工作区后相同 xterm 输入节点、快捷弹窗搜索焦点和 Esc 恢复。 |
| 静态与构建 | `npm run build:vendor`、`node_modules/.bin/vite build --sourcemap hidden`、`npm run check:i18n`、Shell 目录 ESLint 和 `git diff --check`。主窗 `App-lPxMGLnz.js.map` 包含会话绑定器与两个组件，SHA-256 为 `8336146d8d0a04472f52e64b00a02b1fe61d5af9705c4afafdca082039074f67`。全仓 tsc 仍有 16 条本面板外的诊断。 |
| 回退 | 临时 Git 索引反向应用实现提交后与父树相同。回退并重启桌面即可恢复原入口；现有终端仅在窗口生命周期内有效。 |

本批未连接手机、执行真机快捷命令或构建安装包。Windows、真实设备的 PTY 输入/尺寸、断开与长时间输出待专用设备验收。独立的应用日志终端、Luna 和设备后端由对应组件跟踪。
