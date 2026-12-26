# 多设备自动化

用户可以在多端投屏里录制操作，保存为测试脚本，再选多台设备并行回放并查看逐步结果。

## Sub-features

- `automation-ready` 继承已选择的设备，排除未授权设备，空脚本无法运行。
- `recording` 在模拟投屏窗口点击和键入，确认录制计数、停止、追加文字断言、保存与加载，核对文本变量。
- `script` 导入导出 JSON，拒绝错误版本，检查多台设备、并行数和运行变量。
- `passed`、`partial-failure`、`cancelled` 依次核对两台通过、仅一台未通过和同时停止。确认报告、变量清理和租约释放。
- `automation-zh-dark` 切换中文深色，确认所选目标不变。导入仓库的只读 SP Check 示例，确认默认窗口能同时展示页面标题、三个步骤和运行按钮。

## How to get to it (user POV)

在「多端投屏」页勾选一台设备，打开「自动化」，点「录制操作」。在新窗口操作，回到主窗口点「完成录制」。添加断言，在「脚本库」命名保存，再选两台设备，填写变量，点「运行 / 回放」。展开结果或复制报告。可在执行长步骤时点「停止运行」。通过「编辑 JSON」导入已有脚本。

## Driving it with Playwright

先完成 [Launch](../SKILL.md#launch)，需要当前构建、仓库中的 `test/fixtures/automation-electron` 和示例脚本。运行 `npm run verify:desktop -- workflows`。

1. 限定 `#panel-devices[aria-hidden="false"]`，勾选 Pixel 后点击 `[data-action="automation"]`，检查 `[data-flow-device]`。点击 `flow-record` 前等待新窗口事件，在新窗口点 Ready Android 并填写测试文字。
2. 等录制状态显示两步，再点 `flow-finish`。保存后读取临时配置中的 `data/phone-workflows.json`，确认包含 `input1`，没有输入原文、运行绑定和设备键。清空、载入、复制 JSON，导入错误版本再恢复。
3. 选择两台设备，设置并行数，填写变量并运行。对照 `[data-result]`、复制报告、清空后的变量和模拟端命令。加入仅一台满足的断言重跑。换为暂停步骤，两台都开始后取消。确认没有多余输入且每次释放两台设备。
4. 在脚本库确认删除。到设置切换语言和主题，返回后载入 `docs/scrcpy-plus/automation/sp-check.json`，核对三个步骤和运行按钮。检查截图、无障碍快照、`report.json` 和清理结果。

## Gotchas

仅在验证进程模拟设备、投屏窗口及系统剪贴板边界。脚本库走实际 IPC 和临时配置，编排使用生产实现及测试设备服务。测试不会写入用户的剪贴板、配置或手机。此流程不证明真机触摸、视频、WDA、跨设备坐标适配或真实并发延迟。
