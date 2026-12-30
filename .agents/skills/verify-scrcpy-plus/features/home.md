# 首页

用户可以切换首页布局、指定启动页，从首页回到设备概览，或在应用列表定位收藏的应用。

## Sub-features

- 在窄窗口用键盘切换日常投屏和开发测试布局，在英文浅色和中文深色下检查分组顺序与快捷入口。
- 从最近设备进入概览，从收藏进入应用列表。切换布局后保持投屏会话和勾选。
- 在设备离线时重启，检查启动页、跳转限制、清空最近记录和恢复默认设置。

## How to get to it (user POV)

打开侧栏「首页」。从「概览」选择设备，在「应用」中选中应用并收藏。回到首页，按 Enter 打开最近使用的设备或收藏的应用。在首页上方切换布局并选择启动页。返回「多端投屏」检查会话和勾选状态。

## Driving it with Playwright

先完成[桌面构建和 Doctor 检查](../SKILL.md#launch)。使用临时空配置，模拟设备发现、设备资料、投屏会话和 Android 应用目录。运行 `npm run verify:desktop -- home`。

1. 在 960 × 640 窗口中，通过设置切换英文浅色。在 `[data-navigation="home"]` 按 Enter，检查 `home-empty-en` 中没有最近设备、项目或收藏。默认使用日常投屏布局，启动时恢复上次页面。
2. 通过首页投屏快捷入口回到多端投屏，刷新并勾选模拟 iPhone。在概览选择 iPhone，再选择 Pixel。在应用页单击 `org.example.notes` 并收藏。核对 `home-recents-en` 中的两个设备和一项收藏。在开发测试按钮上按 Enter，`home-testing-en` 应优先显示最近项目并提供工作流快捷入口。
3. 在最近设备中选择 iPhone，检查 `home-overview-en` 的设备选择。返回首页，在 Pixel 的收藏上按 Enter。`home-filter-en` 应只显示对应的包，同名的 `.beta` 应用不匹配。检查 `audit.commands` 为空。
4. 切换中文深色，手动开始 Pixel 模拟投屏，返回首页。用空格切到日常投屏，在 `home-recents-zh` 核对设备和应用优先。用 Enter 切回开发测试，将启动页设为首页，在 `home-testing-zh` 核对从 `main.json` 重读的 `homePreferences`。
5. 返回多端投屏，在 `home-selection-zh` 核对 iPhone 勾选未变，Pixel 仍已连接，只有一次启动请求。手动停止后，退出前保存的当前页面应为 `devices`。
6. 使用原临时配置重启。Doctor 应直接进入首页，`ready-home-relaunch` 和 `home-offline-zh` 应显示开发测试布局，设备和收藏入口均已禁用。清空最近记录，在 `home-cleared-zh` 核对磁盘上的最近设备为空，原收藏与首页偏好仍保留。
7. 在恢复默认设置按钮上按 Enter。`home-reset-zh` 中的布局和启动页应恢复为 `daily` 与 `last`，原收藏保持。第二次启动没有设备资料和应用目录请求。

## Gotchas

- 两次启动由同一条命令完成。另跑一条命令会使用新配置。
- 应用定位会读取模拟目录，首页本身只显示本机记录。此流程不验证实际手机、启动应用、投屏画面或项目编辑。
