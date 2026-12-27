# 外观和重启恢复

用户能从两个入口进入设置，即时切换工作区语言和主题，下次打开应用时沿用上次选择。

## Sub-features

- `appearance-sidebar` 从侧栏进入，选择英文和浅色。
- `appearance-empty` 从概览的空状态进入，选择简体中文和深色。
- `appearance-restore` 关闭应用并再次打开，确认设置页、语言和主题都恢复。

## How to get to it (user POV)

- 点击左侧底部的「设置」齿轮。
- 在没有连接设备时点击「概览」，再点空状态中的「设置」。

## Driving it with Playwright

Preconditions:

- 首次启动为空配置和空设备列表。两个偏好初始为「跟随系统」。同一轮的第二次启动须复用该临时配置。

运行 `npm run verify:desktop -- appearance`，依次检查以下步骤。

- **侧栏入口**　点击 `aside [data-action="settings"]`。`sidebar-before` 应显示语言和主题下拉框，报告的 `controls.language` 和 `controls.theme` 均为 `system`。
- **英文浅色**　在 `#panel-settings[aria-hidden="false"] [data-settings]` 中，按名称 `Language` 或「语言」定位 combobox 并执行 `selectOption('en-US')`。接着对 `Theme` 执行 `selectOption('light')`。`sidebar-light` 中标题为 `Settings`，主题为浅色，出现 `Settings saved.`。
- **概览入口**　点击 `[data-navigation="overview"]`，在 `overview-empty` 中确认 `No connected device`。点击该面板内名称精确为 `Settings` 的按钮。`overview-before` 应保留 `en-US` 和 `light`。
- **中文深色**　依次对语言和主题执行 `selectOption('zh-CN')` 和 `selectOption('dark')`。检查 `html[lang="zh-CN"]`、标题「设置」、`[data-workspace][data-theme="dark"]` 和「设置已保存。」。每次保存都应在 `report.json` 中看到从 `data/settings.json` 重读的对应值。
- **重开**　脚本正常关窗退出后启动第二个进程。两次实例的配置路径相同。`restored.png` 和 `restored.aria.txt` 须显示「设置」「简体中文」「深色」和「本地服务已就绪」，`data/main.json` 的 `panel` 为 `settings`。

## Gotchas

- 概览已有当前设备时没有这个设置入口。若看不到空状态，记录失败，不能重复使用侧栏代替。
- 语言切换后控件名称立即变化。每次定位用当前语言，等控件恢复可用并核对保存值。
- 重启时设置页可能先于本地服务出现。若第二个实例的 `serviceInitiallyReady` 为 `false`，对照 `service-starting` 和 `ready-settings`，最终 `serviceReady` 必须是 `true`。
- 第二轮由脚本使用同一配置启动。另跑一次命令会得到全新配置，无法证明恢复。不要点页面底部的应用重启按钮。
