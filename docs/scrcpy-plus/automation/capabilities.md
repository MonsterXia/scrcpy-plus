# 自动化能力与平台矩阵

supported 表示当前构建已有实现且平台支持。available 依据发现状态和已运行的投屏会话计算。WDA、开发者服务、应用共享、Web Inspector 和端口占用等前提在实际调用时检查。原因字段可能是 platform-unsupported、not-implemented、session-required 或设备状态。不能用“具备 GUI 能力”推断 CLI 已支持。

| 需求 | 能力 | Android | Harmony | iOS | 实现/验证入口 |
| --- | --- | --- | --- | --- | --- |
| AUTO-01/02 | 服务状态、设备发现、能力查询 | 已实现 | 已实现 | 已实现，接收器保留独立身份 | service.ts；protocol/server/cli 专项；真实 Electron 服务记录 |
| AUTO-03 | 会话/lease 管理 | 已实现 | 已实现 | 已实现，USB UDID 与 receiver 分开 | sessions/controller/runtime；Electron 模拟双 lease/GUI 隐藏/清理通过 |
| AUTO-04 | 截图与观察 token | 已实现 | 已实现 | USB WDA 支持截图/token；AirPlay 只读截图 | 真实 Electron 模拟画布 PNG/after-action 通过；Harmony实际截图通过，锁屏after-action超时 |
| AUTO-05 | 点击/滑动/滚动/文字/按键 | 已实现，原生控制/粘贴 | 已实现，scroll 模拟滑动 | USB WDA 已实现；AirPlay 不支持 | 输入/适配器专项通过；iOS WDA 真机验收待办 |
| AUTO-06 | 概览 | 支持 | 支持 | USB 支持，AirPlay 无概览 | 复用桌面设备概览 |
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

iOS USB 条目和 AirPlay 接收器不是同一可信身份。USB 截图/控制需预先签名运行专用 WDA，概览读取成功不代表 WDA 可用；准备和验证边界见 [iOS USB 配置](../ios-usb-wda.md)。AirPlay 需手机主动发起镜像，接收器 waiting 不等于已连接手机或已有画面。USB iOS 的 CLI/MCP 概览复用桌面端的 lockdown 查询。
