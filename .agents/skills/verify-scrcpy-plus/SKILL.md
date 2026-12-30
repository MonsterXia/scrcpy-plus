---
name: verify-scrcpy-plus
description: "验证 Scrcpy Plus 的 Electron 桌面主窗口。改动外观与启动恢复、AI 助手、MCP 客户端配置、设备概览、多端投屏或自动化录制回放后，用 Playwright 复现用户操作，核对持久化并保留证据。"
---

# Scrcpy Plus 桌面验证

先读[功能索引](features/README.md)，选对应的完整流程。当前范围是本地构建的 Electron 主窗口、preload、React 和真实配置读写。设备数据和投屏会话由测试程序提供。真机、独立 CLI/MCP、安装包和更新分别验收，见[项目验证指南](../scrcpy-plus-project/references/development.md)。

## Launch

在仓库根目录和有图形桌面的会话中运行。先用 `node --version` 对照 `node -p "require('./package.json').engines.node"`。新检出先执行 `npm ci`、`npm run init` 和 `npm run runtime`。拉取后锁文件有变化时同步依赖。准备依赖、设备资源和 Electron 运行时可能需要联网，已有对应版本时可直接构建。

```sh
npm run build:main
npm run build:preload
npm run build:renderer
npm run verify:desktop -- doctor
npm run verify:desktop -- appearance
```

每条命令成功后再继续。修改源码后重建。构建会改写 `dist` 和本地依赖产物，同一检出不要并行运行 dev、build 或会重编译的测试。日常开发使用 `npm run dev` 与 `npm start`（8080、9229），这里直接加载本地 `dist/renderer/index.html`，无需另开这两个进程。

每条验证命令自行启动、检查、操作并关闭窗口。`Doctor OK` 表示当前实例可操作，等到 `PASS … after cleanup` 且退出码为 0 再认定通过。无需登录、数据库或连接手机。临时包加载 `dist/main/index.js`，`SCRCPY_PLUS_PROFILE` 指向新建的空目录。程序自行初始化配置。上面的 `appearance` 从两个入口修改偏好，再用同一临时配置重启，检查 `restored.png` 和 `report.json`。验证其他功能时将最后一条换成下方对应命令。

## Doctor

异常时先运行上面的 `doctor` 命令。每个流程也会在操作前对自己的实例执行相同的只读检查。检查本身不操作界面或写偏好，启动过程会在临时目录中初始化数据。

- 对照 `dist/desktop-audit` 清单核对三个构建的输出摘要。摘要只能确认构建产物一致，无法判断后来的源码修改是否已编译。
- 校验 Playwright 子进程、产品及 Electron 版本、临时包与配置路径、当前进程持有的 HDC 端口、页面 URL 和窗口可见性。
- 等待首次发现与 HDC 轮询、启用的设置按钮、当前导航、可见标题及 `data/main.json` 的 `panel`。报告中每个实例的 `panel` 必须与 `expectedPanel` 一致。首次打开还核对设备行、零会话和未选择时禁用的批量按钮。
- `appearance` 用原配置重启后须进入设置页并等到本地服务就绪。若首次读到服务尚未就绪，先保留 `service-starting` 快照，等待界面自行刷新。15 秒内仍未就绪则失败。
- `profiles` 和 `groups` 重启后回到多端投屏，先核对空设备列表，再刷新模拟设备并验证保存的偏好或组合。
- `first-mirror` 首次进入多端投屏时显示首次投屏引导。跳过后使用同一配置重启，引导保持关闭，可以用键盘重开。
- `quality` 重启后直接回到质量分析。临时运行应为空，本机历史保留上一次失败摘要。
- `mcp` 第二次重启回到多端投屏，核对独立 stdio 连接、示例应用逐步授权、预算和人工接管。使用桌面离线示例，不查询设备。
- `assistant` 重启后直接回到中文深色的 AI 助手，核对只读权限、模拟离线状态和三份待审草稿。
- `startup` 用同一份临时配置连续启动七次。每次先核对多端投屏的空列表，再模拟设备到达，检查自动投屏规则、会话和布局。
- 出错先看该次 `report.json` 的错误和最后动作。构建缺失或摘要不符时重建，窗口身份不符时停止。不要接管已有窗口。

## Drive

[产品截图](../../../docs/scrcpy-plus/showcase/README.md)单独运行。用 `npm run verify:desktop -- product-zh` 或 `npm run verify:desktop -- product-en` 检查中文浅色与英文深色。场景只预置临时配置的语言和主题，显示真实合并分栏，使用虚构的步道页面和模拟设备响应。合并窗口截图复用应用的捕获逻辑。Electron 在内存中枚举窗口缩略图，按原生窗口 ID 选取目标。只保存测试窗口的画面。须人工复核画面和脱敏范围后再选入文档。

用 `node script/render-product-demo.cjs --check` 离线核对已入库的静音演示、双语字幕与章节。需[重新录制](../../../docs/scrcpy-plus/showcase/README.md#重录视频)时，在独立构建中运行 `npm run verify:desktop -- product-film`，再用上一条渲染命令将 `--check` 换成该次证据目录。逐一核对画面、来源和脱敏结果，原始帧只留本机。

运行 `npm run verify:desktop` 依次检查 doctor、appearance、mcp、assistant、notifications、overview、home、tools、mirrors、first-mirror、profiles、groups、startup、comparison、merged-video、workflows 和 quality，也可以只选一项。真机回归另见[测试应用和验证指南](../../../test/device-regression/README.md)。

[虚拟摄像头](features/virtual-camera.md)有两个单独运行的场景。在 Windows 上用 `npm run verify:desktop -- virtual-camera` 检查 Windows 界面。在 macOS 或 Windows 上用 `npm run verify:desktop -- virtual-camera-mac` 检查 macOS 界面，Windows 仅在临时测试页面模拟 Mac 平台标识。两者都复用输出控制器，模拟投屏和相机进程，不安装组件或访问系统摄像头。

```sh
npm run verify:desktop -- appearance
npm run verify:desktop -- mcp
npm run verify:desktop -- assistant
npm run verify:desktop -- notifications
npm run verify:desktop -- overview
npm run verify:desktop -- home
npm run verify:desktop -- tools
npm run verify:desktop -- mirrors
npm run verify:desktop -- first-mirror
npm run verify:desktop -- profiles
npm run verify:desktop -- groups
npm run verify:desktop -- startup
npm run verify:desktop -- comparison
npm run verify:desktop -- merged-video
npm run verify:desktop -- workflows
npm run verify:desktop -- quality
```

按[各功能入口](features/README.md)检查操作和断言。用 `playwright-core` 的 `_electron` 和真实控件执行 `click`、`selectOption`、`check`、`fill`。优先使用可访问名称和 `data-*`。面板访问后会保留，限定 `[aria-hidden="false"]` 并等待新内容。扩展流程时用 `act` 记录动作、`capture` 保存结果，不调用 store、IPC setter 或测试接口代替点击。复制操作通过 `isolatedCopy` 在渲染进程接收本次点击的新写入，保持系统剪贴板不变。

沿用 `script/check-ui-grid.mjs` 的启动前设备隔离和 `script/check-plus-ui.mjs` 的会话边界。仅在临时进程中替换设备发现和概览读取，`mirrors` 另模拟启动、停止、会话及布局 IPC。`workflows` 和 `quality` 使用模拟投屏窗口和设备操作，复用真实的编排、参数校验和本机存储。`quality` 另拦截外部文件、报告保存和设备工具请求。主进程 HDC 跟踪器连接本次监听的 `127.0.0.1` 随机端口，返回空列表。每个进程限时 45 秒，避免到达 60 秒的后台真机发现定时器。超时退出码 124 视为失败。不要延长时限来绕过隔离。

`assistant` 保留 MCP 配置生成和偏好存储，模拟连接测试结果。重启后在 IPC 边界提供离线状态、活动样本和内存草稿。核对 `audit.tests`、`audit.commands` 和 `audit.activity`，独立 stdio 和脚本落盘另跑 `mcp`。

`first-mirror` 在临时进程模拟三端发现、诊断和投屏会话。对照 `audit.diagnoses`、`audit.commands`、`audit.session` 与引导进度，核对跳过和完成后磁盘上的 `firstMirrorDismissed`。样例使用应用内的本地演示。首帧和操作回报均为模拟，真机显示和控制须另验。

`startup` 在临时进程内加载生产自动投屏控制器和 JSON 存储，复用组合编辑器的本机配置。模拟设备发现、投屏会话和窗口布局，记录启动和停止请求，拦截意外的脚本、同步和录制调用。重启后对照 `audit.commands`、`audit.unexpected`、可见成员状态和磁盘上的规则。

## Evidence

每个场景在 `Evidence:` 后打印绝对路径。证据位于仓库根目录的 `.device-regression/evidence/` 下，每个场景独占一个已忽略的子目录。同一场景重启时共用该目录，`capture` 名称必须唯一。`profiles` 和 `groups` 的首次启动与重启分别使用 `ready-devices` 和 `ready-devices-relaunch`。

- `report.json` 中的 `helperSha256` 对应换行统一为 LF 的 `verify.cjs`。依次查看 `instances`、`steps`、`exits`。按 `steps[].capture` 找同名 `.png` 和 `.aria.txt`，核对操作前、动作、结果及对应入口。截图应能看见应用和目标状态。命令行步骤另看 `command`、`stdout`、`stderr` 和 `exitCode`。
- 外观、MCP、概览和脚本库核对从磁盘重读的字段。会话核对 `audit.commands` 与可见行和布局。`hdcPolls` 必须递增，`unexpectedHdcCommands` 必须为零。只用测试值，操作记录和无障碍快照可能包括输入值，MCP 预览包含本机路径。不要录入真实凭据或公开原始证据。
- 只在已有外部边界使用模拟数据。区分真实界面、模拟设备和真机结论。遇到其他 dry-run 或测试模式时，通过实际文件、网络或引用变化确认跳过了哪些操作。缺少前提、入口失败或清理失败时记录命令和原因，不降级断言。

## Cleanup

`verify.cjs` 调用仓库的 `closeOwnedApplication` 关闭本次启动的实例，再关闭套接字和监听端口。Windows 下 Playwright 可能通过 `cmd.exe` 启动 Electron。超时只强制关闭本次启动的进程树，强制关闭算失败。若不能确认退出，报告保留 `retainedScratch`，不得删除仍可能在使用的临时包与配置。

正常退出后删除打印的 `Scratch:` 临时目录，复查目录消失、截图和无障碍快照仍非空，最后写报告。确认 `cleaned` 与 `passed` 均为 `true`，每次退出码为 0 且 `exits[].confirmed` 为 `true`。核对 `exits` 的 `pid`、`electronPid` 分别对应 `instances` 中的 `childPid`、`pid`。

各轮的配置、证据目录和端口独立，始终使用本轮的 Playwright 句柄。若宿主被强行中断，先按本轮临时包绝对路径和 PID 确认归属，仅关闭匹配的子进程，确认退出后仅移除该次临时目录。不得按进程名批量结束或清理证据目录。

## Helpers

单独执行一个工作流场景可运行 `npm run verify:desktop -- workflows project-environments`。只允许 `verify.cjs` 中列出的场景名，省略场景名时仍依次执行整个流程。

[verify.cjs](verify.cjs) 是唯一可执行入口，参数为 `doctor`、`appearance`、`mcp`、`assistant`、`notifications`、`overview`、`home`、`tools`、`mirrors`、`first-mirror`、`profiles`、`groups`、`startup`、`comparison`、`merged-video`、`workflows`、`quality`、`product-zh`、`product-en`、`product-film`、`virtual-camera` 或 `virtual-camera-mac`。调用方式见上文。它加载仓库自身的 Electron 和 Playwright，无需额外安装浏览器。变更入口时一并更新脚本和[功能索引](features/README.md)，分别用单场景和完整入口复核。
