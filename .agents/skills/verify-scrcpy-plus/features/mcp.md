# AI 与自动化

用户可以选择 AI 客户端、限制设备和工具，复制与当前安装路径匹配的配置并测试本地连接。

## Sub-features

- `mcp-light` 在英文浅色下核对默认的 Codex TOML、简化模式与 9 个工具。
- `mcp-view` 关闭输入和启动应用，确认配置只启用查看权限，连接测试列出 3 个工具。
- `mcp-automation` 和 `mcp-automation-view` 移除鸿蒙后校验 Claude Code JSON，核对多设备自动化可控制时 17 个工具、仅查看时 10 个工具。
- `mcp-permissions` 在完整模式打开管理和 Shell，核对 44 个工具。
- `mcp-dark` 切换为中文深色，检查 Cursor JSON 和连接测试。
- `mcp-activity` 通过 CLI 读取空会话列表，核对设置页最近操作的名称、结果和隐私边界。
- `mcp-preview` 返回简化模式，确认平台筛选和可复制的预览。
- `mcp-json` 从空概览再次进入设置，验证「其他客户端（JSON）」和 9 个简化工具。

## How to get to it (user POV)

从左侧「设置」或没有设备时「概览」里的「设置」进入「AI 与自动化」。先选客户端和模式，点「复制配置」或「测试连接」。在「设备与权限」里选择工具。简化和多设备自动化模式可限制平台，完整模式覆盖所有平台。可在「最近的自动化操作」查看会话读取结果，在「预览配置」核对复制的内容。

## Driving it with Playwright

Preconditions:

- 完成 [Launch](../SKILL.md#launch)，`npm run build:main` 已生成同一构建的 `dist/cli/index.cjs` 和 `dist/cli/mcp.cjs`。使用空设备列表，不需要外部 AI 客户端。

运行 `npm run verify:desktop -- mcp`。限定 `#panel-settings[aria-hidden="false"] [data-mcp]`。每次点击 `[data-action="mcp-copy"]` 都要比较本次复制和 `[data-mcp-config]` 的内容。点击 `[data-action="mcp-test"]` 后等 `[data-ready="true"]` 和连接成功状态，精确核对工具数量。

- **侧栏和默认配置**　点击 `aside [data-action="settings"]`，切为英文浅色。默认 `AI client` 为 Codex，`Tool mode` 为 Simple。复制的 TOML 以 `[mcp_servers.scrcpy-plus]` 开头，`mcp-light` 验证 9 个工具。随后脚本在当前配置执行只读的 `sessions list`。核对报告里 `action: cli` 的命令、退出码 0 和空会话数组。
- **查看权限**　展开 `Devices and permissions`，取消勾选输入和 `Open apps`。`mcp-view` 的配置仅允许 `view`，连接验证 3 个工具。再恢复两项权限，取消勾选 HarmonyOS。
- **多设备自动化**　选择 Claude Code 和多设备自动化。复制的 JSON 使用 `stdio`，平台只含 `android,ios`。`mcp-automation` 验证 17 个工具。关闭两项权限后，`mcp-automation-view` 只允许查看，验证 10 个工具。
- **完整模式**　恢复两项权限并切换到 Full，勾选应用管理和 Shell。此时隐藏平台筛选，复制的启动参数没有 `--platforms`。`mcp-permissions` 验证 44 个工具。切换到中文深色和 Cursor，`mcp-dark` 仍应验证 44 个工具。
- **最近操作和预览**　折叠「设备与权限」，切回简化模式。展开「最近的自动化操作」，`mcp-activity` 中有成功的 `sessions.list`，不含测试客户端名、设备键或会话标识。收起后展开「预览配置」并复制。`mcp-preview` 只允许 `view,input,launch`，恢复之前选择的 Android 和 iOS。
- **空概览入口**　点击 `[data-navigation="overview"]`，在 `mcp-overview` 确认没有连接设备。点该面板的「设置」，确认仍为 Cursor 和简化模式。在「AI 客户端」选择「其他客户端（JSON）」。`mcp-json` 的启动参数包含 `mcp-json` 和原平台筛选，连接验证 9 个工具。

- **脚本草稿**　同一临时配置重启进入设置。选择多设备自动化，用本机 stdio 模拟客户端提交只读草稿。中文深色在「多端投屏 → 自动化 → MCP 草稿」核对逐步权限警告、取消和拒绝，英文浅色核对修改脚本、命名另存和脚本库文件。查看 `draft-invalid`、`draft-review`、`draft-saved`。客户端无权代替桌面用户确认。
- **草稿焦点**　用 Esc 退出审核、用空格按「取消」或用 Enter 确认拒绝，焦点均应回到「MCP 草稿」。点击保存脚本或用 Enter 另存录制后，焦点应停在「脚本库」。检查按钮的 `:focus`，仅看到保存结果仍需核对键盘焦点。
- **录制交接**　`recorded-draft.cjs` 将模拟手机的操作限制在内存，仅向临时桌面递交已停止的录制。`recording-draft-zh` 核对控件类型、比例坐标警告和变量名后拒绝。`recording-draft-en` 核对重名保护，另存后从磁盘重新读取脚本，用新连接、新模拟设备和新输入值回放。`recording-draft-saved` 应同时保留两个脚本。

## Gotchas

- 第三次启动从多端投屏进入设置，先在 `explore-device-*` 核对模拟 USB 设备和指定包名后取消。使用新的本机 stdio 连接和离线示例商店。英文浅色下先取消并检查焦点恢复，再确认授权和单次导航。核对 `explore-steps` 的路径和步数上限。中文深色下在待批时直接接管，`explore-manual` 应无已完成的步骤。两次均不得查询真机。USB 调试应用另以模拟 ADB 和设备测试应用编译检查，不据此推断实际前台或广播行为。

- 首次打开可沿用内置默认值，`mcp-light` 的 `saved` 允许为 `null`。修改后核对从 `data/settings.json` 重读的 `saved` 字段。完整模式可能保留已勾选项，当前实际授权以复制出的 `--allow` 为准。
- 连接测试会启动真实的 Electron stdio 子进程。缺少 CLI、服务未就绪或握手失败均记录为失败。切勿改用日常配置或真实手机重试。
- 会话查询成功时，`stdout` 仅保留已校验的 `ok` 与空 `data`。异常输出和非空 `stderr` 只记录字节数，失败时另查 `exitCode`、`signal` 和可用的 `errorCode`。
- 临时窗口拦截剪贴板写入。预览包含本机路径，不要公开原始预览。此流程不安装客户端配置，不验证安装包自动启动或真机操作。Android 真机验证另见[专项指南](../../../../test/device-regression/README.md#android-简化-mcp-专项)。
