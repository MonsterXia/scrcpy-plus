# AI 助手

用户能从 AI 助手和设置修改同一份 MCP 配置，手动测试连接，在助手页查看最近操作和审核草稿。

## Sub-features

- 两个入口共享客户端、工具模式、权限、保存状态和进行中的测试。
- 助手预览按需展开。活动详情仅显示脱敏信息，草稿正文只在明确进入审核后显示。
- 重启恢复助手页，离线时仍可取消、保存或拒绝草稿，过期后禁止作出决定。

## How to get to it (user POV)

在侧栏「设置」选择 AI 客户端，进入「AI 助手」调整工具模式和权限。需要时点「测试连接」，展开「预览配置」或「最近的自动化操作」。点「审核草稿」后选择一份，检查内容并命名保存，或确认拒绝。按 Esc 取消。

## Driving it with Playwright

完成 [Launch](../SKILL.md#launch)，使用空设备列表和临时配置。无需安装 AI 客户端。

运行 `npm run verify:desktop -- assistant`。先按 `#panel-settings` 或 `#panel-assistant` 限定可见面板，再定位唯一的 `[data-mcp]`。

1. 英文浅色下在设置选 Claude Code，按 Enter 进入 AI 助手，切到多设备自动化，取消输入和启动应用。核对 `assistant-en`、`assistant-view` 和磁盘偏好。展开预览后确认 `--allow` 仅为 `view`，收起后配置原文离开 DOM。
2. 第一次手动测试模拟失败，见 `assistant-failed`。从设置再次手动测试，完成前切回助手。测试按钮应持续禁用，随后显示已验证 10 个工具，见 `assistant-shared-test`。改为中文深色后回到助手，`assistant-zh` 的 `audit.tests` 应为 2，`audit.activity` 应为 0。
3. 重启后检查 `assistant-offline` 的离线提示、已保存的权限和三份草稿。打开被拒绝的操作详情，`assistant-activity` 不应包含原始参数。此时尚未读取任何草稿正文。
4. 点 `[data-action="assistant-drafts"]` 进入审核，先取消再另存第一份，确认拒绝第二份，打开第三份时模拟过期。检查 `assistant-saved`、`assistant-rejected`、`assistant-expired` 和 `assistant-return`。每次关闭后焦点回到助手页的审核按钮，数量依次为 3、2、1、0。

## Gotchas

连接测试结果、离线状态、被拒绝的活动和草稿来自临时进程的模拟数据。第二次启动的 `audit.commands` 只允许四次读取草稿、一次保存和一次拒绝，脚本库和运行历史均应保持为空。真实 stdio 握手和另存到临时脚本库由 [MCP 场景](mcp.md) 验证。每个窗口仍限时 45 秒。
