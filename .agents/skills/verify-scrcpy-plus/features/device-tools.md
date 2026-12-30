# 设备工具

用户可以切换工具所用的设备，查看可用功能并进入概览，多端投屏的勾选保持不变。

## Sub-features

- 在 960 × 640 窗口用键盘打开设备工具，核对英文浅色与中文深色的标题、选择器和工具按钮。
- 检查无设备、鸿蒙、Android、已信任和未信任 USB iPhone 的入口状态。
- 确认浏览工具时没有发出工具命令。主动进入概览后，只读取对应设备的模拟资料。

## How to get to it (user POV)

在「多端投屏」勾选一台设备。从侧栏进入「设备工具」，在下拉框切换设备，查看可用的工具与限制。选择「概览」核对设备名称，返回「多端投屏」检查勾选。

## Driving it with Playwright

先完成[桌面构建和 Doctor 检查](../SKILL.md#launch)。使用临时空配置，模拟设备发现、设备概览及投屏会话。运行 `npm run verify:desktop -- tools`。

1. 切换英文浅色，在 `[data-navigation="tools"]` 按 Enter。在侧栏展开按钮上按空格收起工具列表。`tools-empty-en` 中的设备选择器和八个工具入口均应禁用。
2. 回到多端投屏，刷新出四台模拟设备并勾选已信任的 iPhone。再次进入设备工具，在 `#panel-tools[aria-hidden="false"] #tools-device` 依次选择 Android、鸿蒙、未信任及已信任的 iPhone。切换到中文深色，再逐一检查。对照 `tools-android-*`、`tools-harmony-*`、`tools-locked-*` 和 `tools-ios-*` 的截图与 `report.json`。
3. 核对应用、文件、截屏、终端、日志、进程、布局和网页八个入口。鸿蒙和 Android 都应启用。未信任的 iPhone 显示信任提示且全部禁用。已信任的 iPhone 保留文件入口，禁用终端。选择器和按钮不得横向溢出。切换时 `main.json` 的 `overviewTarget` 随之变化，`mirrorTarget` 保持初始鸿蒙设备，`audit.details` 与 `audit.commands` 为空。
4. 在 Android 下对 `[data-tool-link="overview"]` 按 Enter。`tools-overview-zh` 应显示 Pixel fixture，概览资料只读取一次，侧栏自动展开并选中概览。返回多端投屏，在 `tools-selection-zh` 中确认仍只勾选原 iPhone。
5. 将模拟清单置空并重新检测。`tools-empty-zh` 应重新禁用选择器和工具入口，且没有新增设备资料读取或工具命令。

## Gotchas

- 先限定可见面板，避免选到已挂载的其他设备选择器。设备发现次数包含定时刷新。
- 此场景只进入模拟概览，不执行应用、文件、截屏、终端等工具操作。入口可用性不能证明真机连接、授权或工具执行成功。
