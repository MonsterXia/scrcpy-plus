# 质量分析

用户从质量分析页查看失败步骤，返回测试项目核对原始结果，重启后仍可查看主动留存的摘要。

## Sub-features

- 在 960 × 640 窗口检查英文浅色和中文深色页面、键盘导航与历史弹窗焦点。
- 从空配置手动开启历史，区分本次运行和本机留存，检查视觉、性能、日志与导出资料区域。
- 模拟设备离线后重启恢复质量分析页，核对本机摘要未变、临时运行已释放、日志入口已禁用。

## How to get to it (user POV)

从侧栏进入「质量分析」，打开「运行历史」，选择保留最近 20 次。进入「测试项目」，勾选 Pixel fixture，编辑 JSON 并运行包含两步文字断言的脚本。回到质量分析查看失败步骤，通过页面入口返回项目结果。再次进入质量分析后重启应用，检查历史。

## Driving it with Playwright

先完成[桌面构建和 Doctor 检查](../SKILL.md#launch)。使用空白临时配置和工作流模拟设备，运行 `npm run verify:desktop -- quality`。

1. 在 `[data-navigation="quality"]` 按 Enter。`quality-empty-off-en` 应显示临时运行为空、历史未开启。用键盘打开「视觉历史」和「对比版本」，在 `quality-visual-en` 和 `quality-performance-en` 检查两个弹窗的空状态、禁用的报告预览与保存按钮。
2. 用 Enter 打开历史，核对保留数量为零且磁盘无摘要。选择保留 20 次，按 Tab 检查焦点仍在弹窗内，按 Esc 返回原按钮。`quality-empty-empty-en` 应显示已开启但没有记录。
3. 在「测试项目」唯一的编辑器中运行两步 `assert_text`。第一步匹配 `Ready Android`，第二步查找不存在的 `Missing fixture text`。在 `quality-project-failure-en` 核对断言失败及临时配置 `data/phone-workflow-history.json` 中唯一一条记录的 `failed: 1` 和 `failures: [2]`。摘要不得保存设备键或断言文本。
4. 回到质量分析，核对 `quality-failed-saved-en` 中临时和留存记录的失败步骤均为 2。用空格键返回项目，检查 `quality-return-en` 的结果区及焦点。切换为中文深色，再次核对 `quality-failed-saved-zh`。查看结果不得增加设备命令或性能采样。
5. 仅模拟一条原位置已失效的投屏报告元数据，刷新后从报告来源返回「多端投屏」。`quality-mirror-source-zh` 必须显示设备列表。回到项目仍有同一次失败结果。全过程不实际保存或打开文件。
6. 用空设备列表和同一临时配置重启。检查 `quality-empty-saved-zh` 和 `quality-history-restored-zh`。临时运行为空，留存摘要与第 3 步完全一致，历史弹窗仍显示失败步骤 2。`quality-offline-zh` 中日志入口应禁用并提示连接设备。新实例的 `audit.commands` 应为空。

## Gotchas

- 此处的失败是脚本中预期的第二步断言结果。只有两个实例均正常退出、清理成功且报告为通过时才算验收成功。
- 此场景不打开外部文件、不实际导出报告、不连接设备，不覆盖真机日志和性能数据的采集。
