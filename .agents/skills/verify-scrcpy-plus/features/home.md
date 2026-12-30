# 首页

用户可以从首页回到设备概览，或在应用列表定位收藏的应用。

## Sub-features

- 在窄窗口用键盘进入首页，在英文浅色和中文深色下检查可用入口。
- 从最近设备进入概览，从收藏进入应用列表，保留多端投屏的勾选。
- 在设备离线时重启，检查跳转限制和清空最近记录的范围。

## How to get to it (user POV)

打开侧栏「首页」。从「概览」选择设备，在「应用」中选中应用并收藏。回到首页，按 Enter 打开最近使用的设备或收藏的应用。返回「多端投屏」检查勾选状态。

## Driving it with Playwright

先完成[桌面构建和 Doctor 检查](../SKILL.md#launch)。使用临时空配置，模拟设备发现、设备资料和 Android 应用目录。运行 `npm run verify:desktop -- home`。

1. 在 960 × 640 窗口中，通过设置切换英文浅色。在 `[data-navigation="home"]` 按 Enter，检查 `home-empty-en` 中没有最近设备、项目或收藏。
2. 回到多端投屏，刷新并勾选模拟 iPhone。在概览选择 iPhone，再选择 Pixel。在应用页单击 `org.example.notes` 并收藏。核对 `home-recents-en` 中的两个设备和一项收藏。
3. 在最近设备中选择 iPhone，检查 `home-overview-en` 的设备选择。返回首页，在 Pixel 的收藏上按 Enter。`home-filter-en` 应只显示对应的包，同名的 `.beta` 应用不匹配。检查 `audit.commands` 为空。
4. 切换中文深色，在 `home-recents-zh` 核对各入口，再回到多端投屏，在 `home-selection-zh` 核对原有勾选。
5. 使用原临时配置重启，在 `home-offline-zh` 核对设备和收藏入口均已禁用。清空最近记录，在 `home-cleared-zh` 核对磁盘上的最近设备为空，原收藏仍保留。第二次启动没有设备资料和应用目录请求。

## Gotchas

- 两次启动由同一条命令完成。另跑一条命令会使用新配置。
- 应用定位会读取模拟目录，首页本身只显示本机记录。此流程不验证实际手机、启动应用、投屏画面或项目编辑。
