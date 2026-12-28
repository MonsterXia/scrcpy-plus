# 从失败报告复现问题与验证修复

[#530](https://github.com/MonsterXia/scrcpy-plus/issues/530) 的[用户操作](../scrcpy-plus/automation/workflows.md#从问题报告生成复现脚本)复用工作流 JSON 文件和显式运行按钮。报告预览和文件读取不调用设备服务。

## 关联与限制

- [报告导出](../../src/main/automation/workflowExport.ts)为失败行提供随机 UUID。预览、保存、复制工单模板和复现脚本共用问题编号。复现再次失败时仍沿用此编号。原编号列表始终对应本次导出时直接选择的脚本。
- [版本 1 脚本](../../src/common/automation/workflow.ts)按白名单校验来源字段。它们不能恢复设备绑定、会话或重跑资格。手动修改文件可能改变关联。复现脚本可保留原文断言、平台条件、控件文字和应用标识，请在分享前逐项检查。
- 选择步骤时同时检查已执行步骤和平台跳过项，失败位置只从已执行步骤的原编号取值。输入变量改用空占位名，原脚本中复用同一变量的步骤仍共用一个占位名。选中的应用与控件保留各平台映射，其他映射及报告日志不进入脚本。导入和修改复现脚本都会清除设备选择和输入值。
- 环境差异提示以平台为准。系统和应用版本、屏幕和账号状态仍需手工核对。打开历史保留后，[本机摘要](../../src/main/automation/workflowHistory.ts)用问题编号关联失败和后续通过的结果，按既有保留上限清理。默认关闭。

## 无真机验收

在 Windows x64、Node 22.22.2 工作树中执行下列定向测试，128 项通过。覆盖不连续原编号、权限、导出文件跨配置读取、CLI 校验、错误字段、缺失绑定、重复输入名、控件映射、日志、模板和历史隐私边界。

```sh
node --test test/automation-workflow-reproduction.test.cjs test/automation-workflow-issue.test.cjs test/automation-workflow-history.test.cjs test/automation-workflow-files.test.cjs test/automation-workflow-export.test.cjs test/automation-workflow-project.test.cjs test/automation-workflow-retry.test.cjs test/issue-templates.test.cjs test/automation-workflow-platform.test.cjs test/automation-workflow-logs.test.cjs test/automation-control-mapping.test.cjs test/automation-cli-package.test.cjs test/report-logs.test.cjs
```

应用和 Vite 类型、lint、双语词条、main、preload、renderer 构建通过。Vite 报告大分块警告。首轮测试发现原脚本常量出现在折叠内容中，改为展开后才显示。跨配置用例为模拟输入补上确认所需的画面与层级。首轮 CI 检出独立 CLI 许可清单测试未列入新模块，补齐清单并验证两个入口均包含该模块。另以 `npm run verify:desktop -- workflows` 验证真实主窗口与模拟设备的工作流回归，通过后清理临时配置。

本机隔离 Electron 45 验收在英文浅色和中文深色各使用两份临时配置、模拟 Android 和 iOS 目标、文件对话框和剪贴板。首轮隐藏窗口每次交互都等待两帧，45 秒内未跑完。改为按条件推进、截图前等绘制，分语言运行，保留每轮 45 秒截止。两轮各核对 11 个画面和以下结果。

1. 模拟输入回执缺失，选择第 1、3 步。接收端出现执行结果未知、步骤缺失和跨平台提示。打开报告和替换草稿均未操作设备。
2. 选择全部三步导出，新配置确认导入后，原目标和变量值清空。重新选设备并填写变量，显式运行，第 3 步文字断言失败。模拟修复后重新绑定运行，同一断言通过。
3. 比较问题预览、JSON、两次匿名报告和历史。界面和本机历史文件中的问题编号一致，未带入原变量名、绑定值、设备标识、描述或截图。测试也检查对话框焦点、退出和窄窗口底部操作。

未验收实体手机或安装包。复现成功与否仍取决于所选断言和目标环境。
