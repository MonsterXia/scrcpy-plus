# AI 与自动化

用户可以选择 AI 客户端、限制设备和工具，复制与当前安装路径匹配的配置并测试本地连接。

## Sub-features

- `mcp-light` 在英文浅色下核对默认的 Codex TOML、简化模式与 9 个工具。
- `mcp-view` 关闭输入和启动应用，确认配置只启用查看权限，连接测试列出 3 个工具。
- `mcp-automation` 移除鸿蒙后校验 Claude Code JSON，选择多设备自动化，核对可控制时 13 个工具、仅查看时 7 个工具。
- `mcp-permissions` 在完整模式打开管理和 Shell，核对 44 个工具。
- `mcp-dark` 切换为中文深色，检查 Cursor JSON 和连接测试。
- `mcp-activity` 通过 CLI 读取空会话列表，核对设置页最近操作的名称、结果和隐私边界。
- `mcp-preview` 返回简化模式，确认平台筛选和可复制的预览。

## How to get to it (user POV)

从左侧「设置」进入「AI 与自动化」。先选客户端和模式，点「复制配置」或「测试连接」。展开「设备与权限」限制平台和工具，展开「预览配置」查看实际内容。

## Driving it with Playwright

先完成 [Launch](../SKILL.md#launch)，包括本次构建生成的两个 CLI 入口。在仓库根目录运行 `npm run verify:desktop -- mcp`。限定 `#panel-settings[aria-hidden="false"] [data-mcp]` 后，按可访问名称切换下拉框和复选框。等 `settings.json` 中 `mcp` 字段写入再执行下一步。点击 `[data-action="mcp-copy"]` 后比较临时剪贴板和 `[data-mcp-config]`，点击 `[data-action="mcp-test"]` 后等待成功状态和工具数量。检查截图、无障碍快照、`report.json` 以及临时目录清理。

## Gotchas

仅在临时渲染进程替换系统剪贴板的写入边界。握手和服务探测会启动真实的 Electron stdio 子进程，设备发现仍为隔离环境。预览包含本机测试路径，不要公开整张预览。测试不写 AI 客户端配置，不代表安装包自动启动或真机操作已经验证。Android 真机验证另见[专项指南](../../../../test/device-regression/README.md#android-简化-mcp-专项)。
