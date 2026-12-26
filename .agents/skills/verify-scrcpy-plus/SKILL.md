---
name: verify-scrcpy-plus
description: "验证 Scrcpy Plus 的 Electron 桌面主窗口。改动设置、设备概览、多端投屏或启动恢复后，用 Playwright 复现用户操作，检查持久化并保留截图和操作记录。"
---

# Scrcpy Plus 桌面验证

先读[功能索引](features/README.md)，选对应的完整流程。当前范围是本地构建的 Electron 主窗口、preload、React 和真实配置读写。设备数据和投屏会话由测试程序提供。真机、独立 CLI/MCP、安装包和更新分别验收，见[项目验证指南](../scrcpy-plus-project/references/development.md)。

## Launch

在仓库根目录和有图形桌面的会话中运行。使用 `package.json` 的 Node 版本范围。新检出先执行 `npm ci` 和 `npm run init`，安装与资源准备可能下载依赖。若 `node -p "require('electron')"` 提示缺少运行时，执行 `npm run runtime`。已有准备好的依赖和资源时可直接构建。

```sh
npm run build:main
npm run build:preload
npm run build:renderer
npm run verify:desktop -- doctor
```

每条命令成功后再继续。修改源码后重建。构建会改写 `dist` 和本地依赖产物，同一检出不要并行运行 dev、build 或会重编译的测试。日常开发使用 `npm run dev` 与 `npm start`（8080、9229），这里直接加载本地 `dist/renderer/index.html`，无需另开这两个进程。

每条验证命令自行启动、检查、操作并关闭窗口。`Doctor OK` 表示当前实例可操作，等到 `PASS … after cleanup` 且退出码为 0 再认定通过。无需登录、数据库或连接手机。临时包加载 `dist/main/index.js`，`SCRCPY_PLUS_PROFILE` 指向新建的空目录。程序自行初始化配置，只有 `appearance` 的第二次启动复用本次配置。

## Doctor

异常时先运行上面的 `doctor` 命令。每个流程也会在操作前对自己的实例执行相同的只读检查。检查本身不操作界面或写偏好，启动过程会在临时目录中初始化数据。

- 对照 `dist/desktop-audit` 清单核对三个构建的输出摘要。摘要只能确认构建产物一致，无法判断后来的源码修改是否已编译。
- 校验 Playwright 子进程、产品及 Electron 版本、临时包与配置路径、当前进程持有的 HDC 端口、页面 URL 和窗口可见性。
- 等待首次发现与 HDC 轮询、启用的设置按钮、当前导航、可见标题及 `data/main.json` 的 `panel`。首次打开还核对设备行、零会话和未选择时禁用的批量按钮。重启恢复须进入设置页。
- 出错先看该次 `report.json` 的错误和最后动作。构建缺失或摘要不符时重建，窗口身份不符时停止。不要接管已有窗口。

## Drive

运行 `npm run verify:desktop` 依次检查 doctor、appearance、mcp、overview、mirrors 和 workflows，也可以只选一项。真机回归另见[测试应用和验证指南](../../../test/device-regression/README.md)。

```sh
npm run verify:desktop -- appearance
npm run verify:desktop -- mcp
npm run verify:desktop -- overview
npm run verify:desktop -- mirrors
npm run verify:desktop -- workflows
```

按[各功能入口](features/README.md)检查操作和断言。用 `playwright-core` 的 `_electron` 和真实控件执行 `click`、`selectOption`、`check`。优先使用可访问名称和 `data-*`。面板访问后会保留，限定 `[aria-hidden="false"]` 并等待新内容。扩展流程时用 `act` 记录动作、`capture` 保存结果，不调用 store、IPC setter 或测试接口代替点击。

沿用 `script/check-luna-grid.mjs` 的启动前设备隔离和 `script/check-plus-ui.mjs` 的会话边界。仅在临时进程中替换设备发现和概览读取，`mirrors` 另模拟启动、停止、会话及布局 IPC。`workflows` 使用模拟投屏窗口和设备操作，复用真实的编排、参数校验和脚本库。主进程 HDC 跟踪器连接本次监听的 `127.0.0.1` 随机端口，返回空列表。每个进程限时 45 秒，避免到达 60 秒的后台真机发现定时器。超时退出码 124 视为失败。不要延长时限来绕过隔离。

## Evidence

每次启动打印 `Evidence:` 后的绝对路径。证据位于仓库根目录的 `.device-regression/evidence/` 下，每次独占一个子目录，已在本地忽略。

- 将 `report.json` 的 `feature`、`instances`、`steps`、`exits` 与同名 `.png`、`.aria.txt` 对照。检查操作前、动作、结果及对应入口。截图应能看见应用和目标状态。
- 设置和概览须核对从磁盘重读的字段。会话须核对 `audit.commands` 与可见行和布局。`hdcPolls` 必须递增，`unexpectedHdcCommands` 必须为零。报告保留必要字段，不复制整个配置、自动化服务凭据或手机内容。
- 只在已有外部边界使用模拟数据。区分真实界面、模拟设备和真机结论。遇到其他 dry-run 或测试模式时，通过实际文件、网络或引用变化确认跳过了哪些操作。缺少前提、入口失败或清理失败时记录命令和原因，不降级断言。

## Cleanup

`verify.cjs` 在退出路径中调用仓库的 `closeOwnedApplication`，只关闭自己启动的实例，等待退出后关闭本次套接字和监听端口，删除打印的 `Scratch:` 临时包与配置。失败同样执行清理，强制关闭算失败。清理后复查临时目录消失、截图和无障碍快照仍非空，最后写报告。确认 `cleaned` 与 `passed` 均为 `true`、每次退出码为 0。

各轮的配置、证据目录和端口独立，始终使用本轮的 Playwright 句柄。若宿主被强行中断，先按本轮临时包绝对路径和 PID 确认归属，仅关闭匹配的子进程，确认退出后仅移除该次临时目录。不得按进程名批量结束或清理证据目录。

## Helpers

[verify.cjs](verify.cjs) 是唯一可执行入口，参数为 `doctor`、`appearance`、`mcp`、`overview`、`mirrors` 或 `workflows`。调用方式见上文。它加载仓库自身的 Electron 和 Playwright，无需额外安装浏览器。变更入口时一并更新脚本和[功能索引](features/README.md)，分别用单场景和完整入口复核。
