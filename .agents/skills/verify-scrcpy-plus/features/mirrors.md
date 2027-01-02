# 多端投屏

用户可以在多端投屏页单独启动一台设备或批量启动多台设备，切换布局、对比画面、同步点击并逐台停止。

## Sub-features

- `mirrors-authorization` 待授权设备不能勾选或启动。
- `mirrors-single` 在一行内启动、查看连接状态并停止。
- `mirrors-overview` 从概览启动所选的 iPhone，回到多端投屏查看和停止该会话。
- `mirrors-selected` 勾选两台可用设备，一次启动两台。
- `mirrors-layout` 在合并和独立窗口间切换，停止所有会话后禁用布局按钮。
- `mirrors-displays` 在合并和独立模式打开「显示器」，查看预览、移动并保存、模拟副屏移除与接回，核对过期申请、磁盘设置、取消分配与 Esc 焦点。用主显示器内的两个区域模拟双屏，移动的是隔离的隐藏 Electron 窗口。
- `profiles` 和 `groups` 验证设备别名、收藏以及组合与布局的重启恢复。
- `startup` 验证显式保存的自动投屏规则、迟到设备和每次桌面启动的单次尝试。
- `merged-video` 验证选中范围、录制指示、保存及掉线占位。
- `comparison` 验证当前画面对比、导出拼图和合并窗口的同步点击。

## How to get to it (user POV)

新配置默认打开「多端投屏」。可直接点击设备行的「开始投屏」，也可先勾选设备再用列表下方的「启动所选」。还可以在「概览」中选择设备，点右上角「开始投屏」，再从侧栏顶部的「多端投屏」返回查看会话。

点击设备或会话行的星标编辑别名和收藏，在「投屏组合」保存或预览并恢复组合。至少两台投屏运行时，点「对比画面」，按展示顺序勾选两到三台再采集。要录视频，切到合并布局，点「录制分栏」，勾选两至三栏，选择文件位置，完成后点「停止并保存视频」。要同步点击，切换到合并布局，在「同步点击」选择主设备和跟随设备，确认授权后在预览图上点选，每次单独确认。

## Driving it with Playwright

Preconditions:

- `Pixel fixture` 和 `iPhone fixture` 可用，`Locked fixture` 待授权。初始没有选中设备或活动会话。此流程使用模拟的会话服务。

运行 `npm run verify:desktop -- mirrors`，依次检查以下步骤。

- **默认页**　在 `#panel-devices[aria-hidden="false"]` 内检查 `[data-device-row="android:locked"]`，应显示「待授权」，行内复选框与启动按钮禁用。待授权设备即使有厂商信息也保留通用手机图标。Pixel 和 iPhone 行分别显示 Google 和 Apple 的 SVG，移入运行中的会话行后仍显示品牌图标。未勾选时 `[data-action="start-selected"]` 也应禁用。
- **单台启动和停止**　点击 `[data-device-row="android:pixel"] [data-action="start-device"]`。`single` 应显示 Pixel 从可用列表移到 `[data-session-row="android:pixel"]` 并显示已连接。在该行点击 `[data-action="stop"]`，`single-stopped` 中 Pixel 回到可用列表。
- **概览入口**　点击 `[data-navigation="overview"]`，在 `#workspace-device` 选择 `ios:0123456789abcdef`。`overview-selected` 应显示 iPhone。点击当前概览内的 `Start mirroring` 或「开始投屏」，通过 `[data-navigation="devices"]` 返回。`overview-started` 应只有 iPhone 会话，且 `audit.commands` 新增向该设备发出的启动请求。停止它并检查 `overview-stopped`。
- **批量启动**　在 `android:pixel` 和 `ios:0123456789abcdef` 两个设备行分别对 checkbox 执行 `check()`。`selected` 应显示选中 2 台。点击 `[data-action="start-selected"]`，`batch` 应只出现这两台已连接的会话。
- **切换布局**　依次点击 `[data-layout="merged"]` 和 `[data-layout="independent"]`。对应截图和无障碍快照应显示选中按钮切换，`aria-pressed` 为 `true`，`audit.commands` 记录相同的布局请求。
- **逐台停止**　在 iPhone 和 Pixel 会话行依次点击 `[data-action="stop"]`。`stopped` 中活动会话归零，两个布局按钮和批量按钮禁用。核对报告中的启动、布局和停止请求，没有向待授权设备发出启动请求。

- **接入引导**　在设置中分别切换英文浅色和中文深色，回到多端投屏并刷新模拟清单。核对空列表三端指引，仅有未信任 iPhone 时可启动为零且要求信任，资料可读时可启动且提示 WDA。启动后空闲区提示全部投屏，停止后恢复。

- **连接诊断**　在空列表打开诊断并重试，分别选择三端，验证双语状态、HDC 重连时另一台的 JPEG 降级、iPhone 信任和截图入口，Esc 关闭后焦点回到入口。诊断 IPC 在进程启动前替换，仅展示模拟数据。在鸿蒙控制失败行打开「查看排查步骤」，核对 UITest 检查和脱敏提示。按 Esc 返回时焦点应留在原按钮。再次打开后重新检查，确认仍选择鸿蒙且显示更新后的结果。

同步点击的 `taps-setup`、`taps-preview`、`taps-paused`、`taps-result`、`taps-off` 在下述 comparison 场景里验证。使用真实同步组服务与模拟投屏读写，检查授权、拒绝拖动和右击、暂停、单台退出、逐次确认、停止后释放和再次打开默认关闭。`taps-controls` 和 `taps-duplicate` 核对在组内切换到按控件跟随、三种尺寸对应的实际触摸中心、重名时的歧义提示和停止后无新输入。最后一次只预览歧义，不确认派发。投屏标题入口与实际设备传输另验。

运行 `npm run verify:desktop -- merged-video`。使用模拟投屏和文件选择框，分别在英文浅色和中文深色界面检查两栏和三栏。先取消保存，再确认并停止，核对播放后的画面、时长和唯一的视频轨道，最后用不存在的目标目录检查错误。文件仅存于本轮临时目录，报告留存采样颜色和轨道信息。详见[合并录制](../../../../docs/scrcpy-plus/merged-video.md)。

验证投屏媒体拖放时，构建 preload 与 renderer 后运行 `node script/check-merged-panes.cjs --media`。脚本在独立临时目录启动英文浅色和中文深色 Electron，通过 Chromium 拖放事件把临时图片和短视频送到独立投屏及合并分栏。检查 `mirror-media-*/report.json` 的 `passed` 和 `cleaned`，逐项核对两台同名 Android、鸿蒙、iPhone 限制、混合安装包排除、冲突、取消、换代和无权限截图。每种语言应有五个模拟目标文件通过内容与最终路径摘要比对，安装与设备输入请求为零。文件系统和设备连接均为夹具，不能据此推断实体设备写入能力。

另运行 `npm run verify:desktop -- comparison`。在三台模拟投屏中依次选择 iPhone、鸿蒙和 Android，检查相同订单页的栏序、图像、采集时间与单栏重试。切换合并布局再选两台，检查中英文、深浅色、窄窗口和关闭时的请求清理。检查联动、独立缩放、叠加、别名与拼图预览，取消保存后检查文件不存在，再编辑并确认预览，核对实际写入临时目录的 PNG 与预览字节相同且可解码。该场景模拟投屏 IPC、PNG 帧和文件选择，帧桥由控制器单测覆盖。`audit.commands` 记录采集和取消，另查 `saves`、`taps`、`released`。当前画面支持重试，[脚本历史检查点](workflows.md)不支持。详见[页面对比](../../../../docs/scrcpy-plus/screen-comparison.md)。

另运行 `npm run verify:desktop -- profiles`，在两台同名 Android 模拟设备上编辑别名和收藏，确认选中目标、自动化与概览选项，替换同型号设备并重启，再取消收藏和清空别名。核对独立配置的 `deviceProfiles`。

另运行 `npm run verify:desktop -- groups`。使用同名模拟手机保存和重命名合并组合，核对本机仅写入名称、标识和布局。重启后保留组外窗口，核对已有、缺席、未授权与冲突成员，在重连时模拟单台启动失败。检查合并和独立布局范围提示、删除确认和会话保留。恢复逻辑用主进程实际实现，设备清单、窗口与布局调用使用模拟。

在 `groups` 同一重启流程里，从无预设的旧组合创建两套布局，拒绝读取缺员或混入组外设备的当前窗口，验证键盘排序、改名、预览后再应用。逆序接入同名设备后核对身份冲突、预览后才出现的设备、启动失败编号和组外会话。检查删除取消、最终删除后预设字段移除，档案与原组合保留。

另运行 `npm run verify:desktop -- startup`。在多端投屏点「自动投屏」或用键盘打开 `[data-action="mirror-startup"]`。核对默认关闭，先预览再保存指定设备，重启后逐次刷新，核对缺席、临时身份、未授权和迟到。验证 Enter 打开、Esc 取消和焦点恢复。模拟 iOS 资料可读但未信任或 WDA 不可用时继续等待。检查重复发现、手动停止、停用、换成已有组合、部分启动失败、手动会话与身份冲突。取消删除后确认规则仍在，再删除并重启。检查独立的 `mirror-startup.json` 和模拟调用清单，确认没有额外启动、脚本或录制。该场景在临时配置里复用启动控制器和存储实现，设备发现、iOS 信任与服务检查、投屏和布局使用模拟。

合并分栏的真实窗口交互另用 `node script/check-merged-panes.cjs` 检查。先构建 preload 和 renderer，在两台同型号 Android、鸿蒙、iOS 的模拟会话上拖动栏头和使用 Alt + 左右键。核对栏号、文档、焦点、旋转和移除中间栏后的点击归属。在两至四台横竖屏混合时，通过工具栏依次选择网格、竖排和横排，检查缩小、放大、留白与画面中心的输入记录。检查中英文实例退出后打印的证据目录及清理结果。

同一脚本的 `display-power` 步骤检查 Android 的「仅电脑显示」和「恢复手机显示」。核对两台同名设备各自的按钮、请求方向、等待时重复点击、未确认提示及 Esc 焦点。收到熄屏回执后仍应能点击第一台的画面。iPhone 和鸿蒙无此开关。脚本使用合成帧和模拟回执。对获授权的 USB Android 真机另查实际屏幕、桌面画面与触控，记录正常停止、拔线和退出后显示及原充电亮屏策略的恢复情况。

同一夹具还要从工具放大画面，检查其余实时缩略图更新、点按和 Alt + 上下方向键切换、还原和 Esc、主画面转屏、断线、移除与重新选择。切换时应只有分栏请求，原同步与录制设置不变。确认焦点落在新主栏头，显式点击画面后才由该设备接收 Enter。

`node script/check-merged-panes.cjs` 也用三端合成色块在真实分栏内拖选、微调、放大和还原。核对窗口截图的色块与原始画布像素、裁剪后的留白和拖动、支持滚动的输入落点、方向和尺寸变化后的重选提示。确认应用前和取消后没有设备输入，截图和录屏隐私说明在编辑时可读。

## Gotchas

- 设备有相同操作按钮，用设备键限定行。启动后从 `data-session-row` 定位，停止后回到 `data-device-row`。
- 两台启动的正向用例必须全部成功。连接诊断、组合和对比中的预设失败须匹配指定设备和原因。
- 偏好与组合的存盘字段、拼图字节和停止后的输入与释放次数在运行时断言。快照仅记录对应时刻，临时目录清理后不能从报告还原文件。
- 独立投屏窗口的「记录问题」另用[鸿蒙投屏模拟验收](../../../../script/check-harmony-mirror.mjs)检查。设置 `MIRROR_TEST_EVIDENCE` 为本轮证据目录，运行 `node script/check-harmony-mirror.mjs`。在两个窗口核对[画面回溯](../../../../docs/scrcpy-plus/report-rewind.md)的开关、状态、裁剪后重新勾选、解码颜色、音轨和离线报告中的视频字节。用 `node script/check-ui-controls.mjs` 补查模拟 Android 和 iOS 工具栏的双语键盘操作。
- 此流程只证明主窗口和会话请求。真机连接、首帧、触控、真实投屏窗口的合并与拆分仍需单独验证。
