# 设备概览

用户可以在概览切换设备、复制可用资料、重新检测设备并刷新当前设备的资料。

## Sub-features

- `overview-default` 首次进入显示当前 Android 设备及系统版本。
- `overview-switch` 切换到 iPhone，再切回 Android，选中项、资料和保存的选择保持一致。
- `overview-copy` 点击系统版本复制具体值，缺失的 UDID 不可复制。
- `overview-detect` 重新检测设备后仍选中 iPhone。
- `overview-refresh` 刷新当前 iPhone 资料并保留选择。

## How to get to it (user POV)

点击左侧「概览」，在顶部下拉框选择设备。点击系统信息中的字段可以复制。下拉框旁边的「重新检测设备」重新获取设备列表，当前设备卡片右上方的「刷新」重新获取资料。右上角「开始投屏」见[多端投屏](mirrors.md)。

## Driving it with Playwright

Preconditions:

- 启动时有可用的模拟 Android 和 USB iPhone，另有一台待授权设备，默认选中 `Pixel fixture`。此流程验证设备资料的显示和选择保存。

运行 `npm run verify:desktop -- overview`，依次检查以下步骤。

- **进入概览**　点击 `[data-navigation="overview"]`，等待 `#panel-overview[aria-hidden="false"] #workspace-device`。`android` 应显示 `Pixel fixture` 和 `Android 16`。核对设备卡片的品牌 SVG 和硬件品牌字段，Pixel 按发现时的型号识别为 Google，切换到 iPhone 后按平台显示 Apple，刷新或切回后两处信息保持一致。
- **选择 iPhone**　在该选择器执行 `selectOption('ios:0123456789abcdef')`。等资料加载结束，`[data-overview-field="name"]` 与 `[data-overview-field="ohosVersion"]` 应分别为 `iPhone fixture` 和 `iOS 26`。`ios` 记录里的 `device` 必须等于从 `data/main.json` 重读的 `overviewTarget.key` 和选择器值。
- **复制系统版本**　点击含 `[data-overview-field="ohosVersion"]` 的按钮。等待 `Copied` 或「已复制」提示，`ios-copied` 的 `copied` 应恰好为 `iOS 26`，含 `[data-overview-field="udid"]` 的按钮应禁用。
- **重新检测设备**　点击 `[data-action="refresh-devices"]`，等待 `Device list updated` 或「设备列表已更新」。对比 `ios-copied` 与 `ios-detected`，`audit.discoveries` 应增加，设备选择及资料应保持一致。
- **刷新资料**　点击当前面板中名称为 `Refresh` 或「刷新」的可见按钮。对比 `ios-detected` 和 `ios-refreshed`，`audit.details` 应新增该 iPhone 的读取，资料和选中设备仍相同。
- **切回**　执行 `selectOption('android:pixel')`。`android-again` 应恢复 `Pixel fixture` 和 `Android 16`，最新持久化选择回到 `android:pixel`，面板仍是 `overview`。
- **检查布局**　在模拟 Android 上用英文浅色核对 `layout-inspect-en` 的六类提示，切换框选、人工确认越界并忽略重叠。Tab 留在对话框内，Esc 返回入口。`layout-located-en` 验证树节点和画面联动。中文深色的 `layout-inspect-zh` 保留原判断及标记，刷新后重置。`layout-changed-zh` 用不同截图验证拒绝混用。仅使用合成画面，布局阶段拦截 Chromium 外部请求并核对配置中无样例内容。
- **触点与名称**　`layout-access-unknown-en` 检查未上报密度时的六个交互目标。填 320 dpi 后 `layout-access-reviewed-en` 检查 30 × 30 dp 的菜单、显式空名与名称未知，分别标为已核对和预期例外。`layout-access-located-en` 选中原树节点，`layout-access-zh` 验证中文深色和标记。改为 160 dpi 后只剩两项名称提示，原文字与遮挡判断保持。
- **中英文对照**　合成同一订单页的两次采集。`layout-local-zh` 确认中文多行越界，`layout-local-en` 检查英文按钮截断、移动及重叠。验证普通长译文、无标识手选、忽略、定位、清除配对和配置无残留。
- **文字对比度**　`layout-contrast-en` 验证深色页面灰字的 3.72∶1、键盘单像素移动、5 × 5 取样边界和校正后的 8.22∶1。`layout-contrast-zh` 复核渐变取样的不确定提示，移动背景只清除该侧校正并重置复核。
- **离线帮助与子功能**　`search-stale-zh` 复核同名设备换连接后拒绝跳转。`search-guide-zh`、`search-results-zh` 和 `search-guide-en` 验证无设备时跨语言检索、前提与 Esc 返回。`search-focus-en` 验证从说明定位到语言控件。`test/fixtures/workspace-search.cjs` 最后恢复模拟清单，检查命令、外部请求和本地设置。

## Gotchas

- 后台轮询也会增加检测次数。必须同时看到手动检测的成功提示。检测设备列表不能证明当前设备的资料已重新读取。
- 复制结果取自本次临时窗口的写入。无需读取系统剪贴板，单看「已复制」提示无法判断内容。
- 仅用 `[data-action="refresh"]` 会匹配隐藏工具中的另一个按钮。按当前面板和可访问名称定位可见按钮。
- 设备消失、默认设备错误、资料未更新或选择未保存时报告失败。模拟数据只提供名称和系统版本，其他字段可能显示「未知」。
