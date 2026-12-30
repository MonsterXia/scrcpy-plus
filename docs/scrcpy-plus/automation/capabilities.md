# 自动化能力与平台矩阵

[桌面内置 MCP](mcp.md) 默认提供九个简化工具。切换到[多设备自动化模式](workflows.md)后可用 17 个工具，关闭输入和应用启动后保留 10 个。`phone_explore` 仅可访问[获准的测试应用](exploration.md)。`phone_analyze_failure` 仅分析问题草稿中授权给当前连接的[失败步骤与脱敏日志](workflows.md#用-ai-分析失败)。`phone_review` 仅接收用户向当前连接确认分享的[检查点画面](workflows.md#复核跨平台页面)。`phone_draft` 只将脚本交给桌面复核，无需设备。录制回放、等待和断言依赖每台目标设备的相应底层能力。Android 和鸿蒙按 XML 控件编号，USB iPhone 使用运行中的 WDA 和 XCTest 层级，返回操作需点击实际界面按钮。控件或显示尺寸不可用时只能参考原截图。应用显示名依赖可获取的本机元数据，优先使用唯一的包标识。下表覆盖底层接口，实际对 AI 开放的工具由模式和权限决定。

supported 表示当前构建已有实现且平台支持。available 依据发现状态和已运行的投屏会话计算。WDA、开发者服务、应用共享、Web Inspector 和端口占用等前提在实际调用时检查。原因字段可能是 platform-unsupported、not-implemented、session-required 或设备状态。不能用“具备 GUI 能力”推断 CLI 已支持。

| 需求 | 能力 | Android | Harmony | iOS | 实现/验证入口 |
| --- | --- | --- | --- | --- | --- |
| AUTO-01/02 | 服务状态、设备发现、能力查询 | 已实现 | 已实现 | USB 已实现 | service.ts；protocol/server/cli 专项；真实 Electron 服务记录 |
| AUTO-03 | 会话/lease 管理 | 已实现 | 已实现 | USB UDID | sessions/controller/runtime；Electron 模拟双 lease/GUI 隐藏/清理通过 |
| AUTO-04 | 截图与观察 token | 已实现 | 已实现 | USB WDA 支持截图/token | 真实 Electron 模拟画布 PNG/after-action 通过；Harmony实际截图通过，锁屏after-action超时 |
| AUTO-05 | 点击/滑动/滚动/文字/按键 | 已实现，原生控制/粘贴 | 已实现，scroll 模拟滑动 | USB WDA 已实现 | 输入/适配器专项通过；iOS WDA 真机验收待办 |
| AUTO-06 | 概览 | 支持 | 支持 | USB 支持 | 复用桌面设备概览 |
| AUTO-06 | 应用列表、详情、前台、启动、停止、安装、卸载 | 当前用户、APK | HAP、ability | USB，签名 IPA。前台查询需 WDA，结束进程需确认用户应用归属 | `apps.*` |
| AUTO-06 | 清理数据或缓存 | 清缓存取决于设备 | 支持 | 无通用系统接口 | `apps.clear-data/clear-cache` |
| AUTO-06 | 进程列表、有限日志、UI 层级 | ps、Logcat、UI Automator XML | 进程、HiLog、UITest XML | USB 进程、设备日志、WDA XCTest JSON。可用 PID 与 bundle 精确结束用户应用进程 | `processes.list/stop`、`logs.capture`、`layout.dump` |
| AUTO-06 | 单次 shell | ADB | HDC | 无 | `shell.run` |
| AUTO-06 | 独立截图 | PNG | JPEG | USB，运行中的 WDA，PNG | `screen.snapshot` |
| AUTO-06 | 可检查页面、只读 DOM | 前台 WebView | 前台 WebView | Safari 及可检查 WKWebView | `webviews.list/dom` |
| AUTO-06 | 目录列表 | 设备 shell 可读范围 | 设备 shell 可读范围 | AFC 媒体及已开放共享的应用文稿 | `files.list` |
| AUTO-06 | 端口映射 | USB TCP 正向、反向（取决于 adbd） | HDC 正向、反向 | USB TCP 正向 | `ports.list/add/remove` |
| 桌面 | 投屏窗口布局与聚焦 | 跨平台 | 跨平台 | 跨平台 | `mirrors.layout/arrange/focus/capture` 操作已有窗口 |
| AUTO-09 | MCP | 已实现适配 | 已实现适配 | 已实现，USB WDA 支持控制 | SDK stdio 新旧协议、取消、图片/文件与安装包通过；iOS WDA 真机验收待办 |

USB iPhone 的 CLI/MCP 设备发现和概览读取不需要 WDA。投屏、截图、输入、UI 层级和前台应用查询需要已签名且正在运行的 WDA。新版内置 Runner 的最低安装版本为 **iOS 17.0**，桌面端通过 USB 自动启动的最低版本为 **iOS 17.4**，详见[系统要求与升级](../ios-usb-wda.md#系统要求与升级)。
