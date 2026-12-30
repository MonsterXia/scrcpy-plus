# Scrcpy Plus 桌面验证地图

先完成 [Launch](../SKILL.md#launch)。下表是已覆盖的用户入口和验收范围。从仓库根目录运行，每条命令覆盖所在行的场景。[多端投屏](mirrors.md)有六个场景。运行 `npm run verify:desktop` 可依次检查 Doctor 和表内通用场景。Windows 和 macOS 虚拟摄像头场景单独运行。

## Baseline preconditions

单独的[双语产品展示](../../../../docs/scrcpy-plus/showcase/README.md)用 `product-zh` 和 `product-en` 启动，自带语言和主题，其余配置从空白开始。该场景覆盖真实投屏窗口布局、三端检查、单端失败、检查点对比与复现脚本导出，三个设备均为模拟。
`product-film` 使用同一场景的中文界面，额外记录测试窗口帧与操作时间。[视频重录与播放检查](../../../../docs/scrcpy-plus/showcase/README.md#重录视频)单独执行。

- 使用当前构建和独立空配置。每次启动都须通过同实例的只读 Doctor 检查。
- `appearance` 和 `mcp` 使用空设备列表。`profiles` 和 `groups` 从空列表刷新出同名设备，`comparison` 和 `merged-video` 使用三台模拟投屏。`overview`、`mirrors`、`workflows` 和 `quality` 提供 Pixel fixture、iPhone fixture、Locked fixture，前两台可用，第三台待授权。`quality` 重启后清空模拟设备列表。
- `startup` 每次从空列表开始，分批发现模拟 USB 设备，覆盖迟到、未授权、身份冲突和重复发现。
- `first-mirror` 使用同一份临时配置启动两次。从空列表进入本地演示，再模拟 Android、USB iPhone 和鸿蒙的发现、授权、诊断和投屏进度。
- `home` 从空配置开始，刷新出模拟 Android 和 USB iPhone，使用模拟应用目录。重启后两台设备均离线。
- `assistant` 使用空设备列表、真实临时偏好和模拟连接结果。重启后提供离线状态、活动样本和待审草稿。
- `tools` 从空设备列表开始，模拟鸿蒙、Android 及已信任和未信任的 USB iPhone。仅主动进入一次设备概览，读取模拟资料。
- 无需账号或真机。`mirrors` 模拟投屏会话，`workflows` 使用模拟窗口和设备服务，录制与执行逻辑用项目实现。不得将这些结果外推到 USB、视频帧、控制或原生窗口排列。

## Features

| 功能 | 从哪里进入 | 命令 |
| --- | --- | --- |
| [外观和重启恢复](appearance.md) | 侧栏设置、概览空状态的设置按钮 | `npm run verify:desktop -- appearance` |
| [AI 与自动化](mcp.md) | 侧栏和空概览的设置入口、四种客户端、权限、连接测试、最近操作及预览 | `npm run verify:desktop -- mcp` |
| [AI 助手](assistant.md) | 侧栏 AI 助手和设置共享配置、手动测试、离线活动详情与草稿审核 | `npm run verify:desktop -- assistant` |
| [Android 通知](notifications.md) | 设置页单机通知、授权范围、静音、更新、移除、暂停、撤销与换机清空 | `npm run verify:desktop -- notifications` |
| [设备概览](overview.md) | 设备选择、字段复制、检测设备和刷新当前资料 | `npm run verify:desktop -- overview` |
| [首页](home.md) | 最近设备、收藏应用、键盘跳转、保留投屏勾选、重启与清空记录 | `npm run verify:desktop -- home` |
| [设备工具](device-tools.md) | 侧栏设备工具、平台能力、设备选择、概览和多端投屏勾选 | `npm run verify:desktop -- tools` |
| [多端投屏](mirrors.md) | 默认页、概览和侧栏多端投屏，单台启动、批量启动、布局与停止 | `npm run verify:desktop -- mirrors` |
| [首次投屏](first-mirror.md) | 演示与退出、平台选择、授权与诊断、首帧、首次操作、断线恢复、跳过和重开 | `npm run verify:desktop -- first-mirror` |
| [本机设备偏好](mirrors.md) | 同名手机、别名和收藏、换机和重启恢复 | `npm run verify:desktop -- profiles` |
| [投屏组合](mirrors.md) | 组合和布局跨重启、缺席、重连与部分失败 | `npm run verify:desktop -- groups` |
| [启动时自动投屏](mirrors.md) | 可信单机和组合、等待全员、部分失败、保留手动会话、停用和删除 | `npm run verify:desktop -- startup` |
| [三端页面对比](mirrors.md) | 两到三台投屏对比、叠加、拼图、单栏重试与同步点击 | `npm run verify:desktop -- comparison` |
| [合并分栏录制](mirrors.md) | 合并布局下选择两至三栏，取消或保存无声视频并解码核对 | `npm run verify:desktop -- merged-video` |
| [macOS 虚拟摄像头](virtual-camera.md) | 另行检查选源同意、权限撤销、断线、停止、启用与移除指引和会议软件提示。Windows 上模拟 Mac 页面标识 | `npm run verify:desktop -- virtual-camera-mac` |
| [Windows 虚拟摄像头](virtual-camera.md) | 另行检查独立和合并布局下的选源同意、权限撤销、断线与停止 | `npm run verify:desktop -- virtual-camera` |
| [多设备自动化](workflows.md) | 测试项目与多端投屏共享草稿、录制、脚本库、回放、检查点、只读示例、失败重跑和报告预览 | `npm run verify:desktop -- workflows` |
| [质量分析](quality.md) | 侧栏质量分析、手动开启运行历史、失败步骤、返回测试项目和重启恢复 | `npm run verify:desktop -- quality` |

## Driving conventions

通过窗口中的按钮、下拉框和复选框操作。先限定当前面板，再按可访问名称、设备键和动作定位。等待明确的可见状态与读取结果。复现时保留整条顺序，每次新命令都会创建新配置。

## Proof and skip reporting

记录命令、入口、证据目录、实际观察、退出码和模拟范围。逐步核对 `report.json`、截图和无障碍快照，写入操作另核对持久化字段或模拟端收到的请求。清理后再次确认文件可读。前提缺失或路径无法操作即报告该路径失败，将原因写入对应的 `Gotchas`。未执行的入口标为未验证。

## Feature entry contract

新增功能时保留 H1 和一句用户行为说明，依次写 `Sub-features`、`How to get to it (user POV)`、`Driving it with Playwright`、`Gotchas` 四个二级标题。驱动部分先列前提，再列可直接运行的命令、每个入口的操作和可观察结果。
