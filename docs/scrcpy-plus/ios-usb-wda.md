# iOS USB：WDA 控制与 ReplayKit 视频

> **安装新版内置 WDA Runner 需要 iOS 17.0 或更高版本，通过 USB 自动启动则需要 iOS 17.4 或更高版本。** 更新桌面端前请先查看[系统要求与升级](#系统要求与升级)。

本开发版已接入 USB iPhone 的 PNG 截图预览、点击/拖动/滚动、文字、Home/音量键，以及默认开启的 ReplayKit H.264 视频。截图与输入通过 WDA；连续视频通过 ReplayKit Broadcast Upload Extension。两条链路都绑定所选 UDID，经系统 usbmux 传输，不使用 Wi-Fi 地址或运行时 iproxy。

## 系统要求与升级

在 iPhone「设置 → 通用 → 关于本机」查看 iOS 版本。Windows 和 macOS 开发版共用 [Xcode 27.2 构建的 WDA.ipa](../maintenance/wda-apple-materials.md#xcode-272-构建复验)。iOS 17.0 是这份 Runner 的最低安装版本。已发布安装包仍以各自内置的 Runner 为准。

| 操作 | 要求与限制 |
| --- | --- |
| USB 设备发现、概览读取 | 两项均无需 WDA。读取概览时请解锁 iPhone 并信任电脑。Windows 还需可用的 Apple 移动设备驱动和服务。 |
| 由桌面端自动启动或重启新版 Runner | iOS 17.0–17.3 缺少当前 USB 启动方式所需的开发者服务。要使用自动启动，请准备 iOS 17.4 或更高版本的设备。 |
| ReplayKit 连续视频、截图模式、输入控制 | 两种投屏模式都需要已签名且正在运行的 WDA。iOS 16 及更早版本无法安装新版 Runner，重新签名或切换模式都无法降低系统要求。 |
| 独立截图、UI 层级、查询前台应用 | 同样需要运行中的 WDA，桌面端和 CLI/MCP 中对应的功能受相同限制。 |
| 启动应用、结束用户应用进程 | 这两项受 USB 开发者服务限制。在 iOS 17.0–17.3 上，[设备工具](integration.md#usb-iphone-工具)可以列出进程，但无法启动应用或结束进程。 |

**升级前请留意已绑定的 iPhone。** 桌面端检测到内置 IPA 变化后，下次自动准备时可能重新签名并安装新版 Runner。如果仍在 iOS 15 或 16 上使用投屏，建议暂时保留已验证可用的桌面端和 Runner 组合。

只更新电脑上的 Scrcpy Plus 不会立即更换手机上的图标和名称。旧版 Runner 可能仍显示为 **Mobilerun**，屏幕广播可能仍显示为 **WebDriverAgent Broadcast**。安装新版 Runner 后，应用和广播分别显示为 **Scrcpy Plus** 和 **Scrcpy Plus Broadcast**。这次更名不改变 Bundle ID 规则和 WDA 协议。

新版 Runner 与广播扩展共用浅色底、蓝绿双框和加号图标。若 iPhone 主屏幕已经更新，而「屏幕共享」面板的 **Scrcpy Plus Broadcast** 仍显示旧图标，可在结束投屏并保存手机上的工作后手动重启 iPhone，首次解锁后再通过 USB 投屏。[本次真机复验](../maintenance/device-regression-2026-12-17.md#持续投屏和广播图标)使用同一安装包恢复了面板图标，没有卸载 Runner 或更换开发团队。

## 准备 Runner

解锁 iPhone，信任电脑并在「设置 → 隐私与安全性」中启用开发者模式。在 USB 投屏窗口的工具栏打开「iPhone 设置」，按提示登录 Apple ID 并完成验证。已登录时可点「检查并自动准备」。使用内置 Runner 无需在电脑上安装 Xcode。

安装后，iPhone 主屏幕上的 **Scrcpy Plus** 图标就是投屏组件。若 iPhone 提示「不受信任的开发者」，打开「设置 → 通用 → VPN 与设备管理」，确认开发者与签名时使用的 Apple ID 或开发团队一致后，再点「信任」或「验证 App」。如果无法确认，请勿仅凭应用名称信任开发者。

桌面端[启动 Runner](../../native/ios-device/device.py) 时通过[配对的 USB 连接](../../native/ios-device/usb_rsd.py)使用 `CoreDeviceProxy`。该服务[从 iOS 17.4 起提供](https://github.com/doronz88/pymobiledevice3/blob/master/docs/guides/ios17-tunnels.md)。iOS 17.0–17.3 满足新版 IPA 的安装下限，但桌面端无法通过这条路径启动 Runner。在这些版本上通过 Xcode 手动启动仍待真机验证。应用内签装和续签的验证范围见[维护记录](../maintenance/ios-desktop-provisioning.md)。

### 手动构建（仅限 macOS）

自行编译和签名需要完整的 Xcode 和可用于签名的 Apple 开发团队。下列命令构建的 Runner 与桌面端内置版本使用相同的 Scrcpy Plus 图标、应用名称和广播名称。使用桌面端自动准备时可跳过本节。

```sh
# 下载并核验固定提交，应用本地补丁。缓存位于 build/ios-wda（不跟踪）
npm run ios:wda -- fetch
# 无需账户：仅验证 iOS arm64 编译，不能安装到手机
npm run ios:wda -- build --unsigned
# 配置签名后，在连接的手机上构建、安装并运行专用 WDA
npm run ios:wda -- run --udid <UDID> --team <TEAM_ID>
```

保持最后一条命令运行，再在 Scrcpy Plus 中启动对应 USB iPhone。`--allow-provisioning` 可显式允许 Xcode 更新签名配置，并把 `--udid` 指定的设备注册到所选团队；默认不允许。可指定 `--bundle-id io.example.WebDriverAgentRunner`、`--xcode /Applications/Xcode.app/Contents/Developer`。脚本不修改全局 `xcode-select`，不保存账户密钥。默认 Bundle ID 根据 Team ID 区分。不要与 Appium 或其他客户端共用这个 Runner；已存在 WDA session 时应用拒绝覆盖。启动响应丢失而无法确认 session ID 时，重启专用 Runner 后重连。

当前客户端需要带会话归属保护的专用 Runner。如果手动启动的旧 Runner 提示更新，先结束此前的 Runner 命令，再重新执行上面的 `run` 命令完成编译、签名、安装和启动。构建脚本校验补丁及目标源码的 SHA-256，重复执行不会重复打补丁。源码不匹配时停止，避免覆盖本地修改。

如果创建 session 或 capture 的响应丢失，客户端会显示“清理未确认”，保留原后端并暂停新建。此时重新启动专用 Runner，再重试；只有确认进程已变化才解除未知归属，不会尝试删除其他客户端资源。

首次签名时，macOS 可能要求允许 `codesign` 使用钥匙串中的开发密钥，请在系统弹窗中完成。若 Xcode 报 `Developer App Certificate is not trusted` 且 iPhone 提示「不受信任的开发者」，按[准备 Runner](#准备-runner) 中的步骤核对并信任 `--team` 指定的开发团队。若系统要求重启，完成后解锁并重新运行命令。

若「VPN 与设备管理」没有开发者条目，而在 iPhone 上打开 **Scrcpy Plus** 提示“无法验证／需要互联网连接”，先确认 iPhone 自身能联网，再重试运行。部分团队的开发 profile 要求首次联系 Apple PPQ 服务（`https://ppq.apple.com`）；USB 信任电脑不能代替这一步。不要仅凭 Xcode 的通用“证书不受信任”提示断定需要手动信任。见 [Apple 首次联网验证说明](https://developer.apple.com/help/account/provisioning-profiles/provisioning-profile-updates)。

如果新开发证书仍不被识别为有效身份，先检查 Apple WWDR 中间证书链；不要把开发证书改成“始终信任”来绕过链校验。Xcode 随附 `AppleWWDRCA-2030.cer`（G3），可在验证其系统信任链后补入登录钥匙串。

## 投屏与重连

连续旋转时，iOS 返回的截图可能还在上一个方向。桌面端丢弃与当前屏幕不符的帧，每隔 120 毫秒重新取样，最多追加两次。检测到转屏时，桌面会取消未完成的手势和排队中的输入，等投屏窗口绘制新画面后再接受操作。自动化调用若收到 `UNAVAILABLE` 和 `not-started`，请先重新取帧再决定如何操作。已经发出的操作继续等待回执，不会重放。持续的方向异常或 USB 读写失败仍会触发连接检查。

长时间投屏还需要更新手机上的 WDA。旧版在客户端断开后可能一直占用连接，表现为 USB 设备仍在线、WDA 不再响应。使用内置准备流程的设备会在下次准备时检查安装包版本。自行运行 WDA 时，请从更新后的源码重新构建并安装，保留原团队与签名配置。

横屏操作按当前画面的方向定位。自动化输入使用导出图片的像素坐标，不要再次旋转。转屏后如果画面切回截图模式，请先确认新方向，再继续操作。旧截图或旧观察令牌失效时，按[会话契约](automation/protocol.md#截图与会话契约)重新取帧。文字、退格、回车和 Tab 需要先聚焦手机上的输入框。

首次启动会创建自己的 WDA session，设置 `screenshotQuality: 0` 取得 PNG，随后自动开启 ReplayKit 连续视频；首张 PNG 用于尽快显示画面并确认控制坐标。视频启动失败且自有 capture 已清理时，保留约 700 ms 间隔的串行截图作为回退。连接成功后画面贴边显示，与 Android 一致；Home、视频切换和录屏提示收在标题栏右上角的调节图标工具栏中，展开不占用画面布局高度。截图显示后可以点击；浏览器像素映射到 WDA 逻辑点，提交前检查屏幕方向与尺寸。拖动在松开时一次提交，取消/窗口失焦会丢弃手势，不会补发点击。USB 未连接、Runner 未启动、签名/开发者模式未就绪时，窗口以紧凑状态卡片显示连接提示，可展开「查看连接准备」，不挤压画面；已成功出图后再中断则提示检查连接，旧帧变暗。短暂读取错误会有限重试，输入操作不重放。 USB 拔出后保留窗口，接回同一台已解锁 iPhone 且 WDA 可用时自动重建会话，并恢复此前的视频模式；不会重放断开前的输入。对通过桌面端准备并绑定的专用 WDA，应用会在投屏重连时再次探测状态端口。若设备端口持续拒绝连接，或 USB 连接已建立但 WDA 持续没有返回首字节，应用可重新启动该设备绑定的 Runner，在原窗口恢复投屏。如果 iPhone 仍在线、旧投屏却一直无法关闭，窗口会说明原因。点击「重启服务并投屏」并确认后，应用复核设备、服务和旧连接，重启匹配的服务，先用截图模式恢复画面。可在工具栏重新开启连续视频。外部配置的 WDA 仍由其启动工具管理。GUI 滚轮和移动事件会合并后串行发送，前一个手势结束前不开始新手势。若出现“操作未完成”，底部“重连控制”可清理并重建当前会话；不会补发失败的操作。

准备脚本在固定上游源码上应用 `manifest.json` 登记的小补丁：`FBTCPSocket` 媒体监听默认绑定 `127.0.0.1`，覆盖 ReplayKit、MJPEG 和音频端口；HTTP 通过 scheme 的 `USE_IP=127.0.0.1` 绑定。补丁前后整文件 SHA-256 均核验，缓存漂移会拒绝构建。请使用本项目准备的 Runner，原始上游 Runner 的媒体端口默认可从局域网访问。源码及签名缓存不进入桌面发行包。

## 连续视频

每次新建 USB iPhone 投屏窗口默认开启连续视频，无需点击开关。应用创建自己的 H.264 capture，连接返回端口，并请求启动 ReplayKit 广播。如果 iPhone 要求选择屏幕广播，请选择 **Scrcpy Plus Broadcast**，按手机提示完成录屏授权。已连接的广播可复用。

标题栏右上角调节图标可切换为截图模式；同一窗口断线或手动重连保留用户的模式选择，关闭后新开窗口仍默认视频。WDA 重启后，iOS 可能仍在结束上一次录屏。此时窗口先显示截图，随后最多自动重试三次以恢复 ReplayKit 连续视频。手动选择截图模式会取消后续视频重试。

视频走 scrcpy 12 字节帧头 + Annex B H.264，复用 Electron WebCodecs 解码与背压。首个配置帧会缓存，丢帧后等关键帧恢复。视频断开、10 秒无视频包或检测到屏幕旋转时停止当前 capture，回到截图；再次点击可重启视频。切换期间可能有短暂停顿。自动化截图来自实际解码后的 canvas，不包含按钮和窗口边框。

浮动工具栏中的「切换截图模式」只关闭本会话的视频流并切回截图。**要关闭手机上的录屏指示，请在 iPhone 上结束屏幕广播。** 上游没有原子化的广播所有权停止接口，所以客户端不发送全局 `broadcast/stop` 或 stop-all，以免停止别的 capture；只停止自己创建的 capture ID。关闭投屏时清理自有视频 socket、capture 和 WDA session。

## 限制与验证

- 当前开发版已停用无线 AirPlay，鸿蒙专用工具不适用于 iOS。不绕过系统权限，不支持音频播放、DRM 视频和多指手势。
- iOS 支持 Home、音量、Enter、Backspace、Tab；Android 的 Back、Power、方向键不是 iOS 操作。
- GUI、CLI/MCP 共享会话与输入互斥；CLI/MCP 的坐标操作必须引用当前截图帧。视频开关当前在 GUI 提供。状态不明的写请求不会重试，后续输入被阻断，需重开会话。
- WDA 使用已核验公开 fork：[固定源提交](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571)，归档 SHA-256 与许可证见 `vendor/ios-wda/`；不依赖闭源 `mobilerun-ios` 二进制。
- 自动测试包含真实回环 USB/HTTP 模拟端点、JSON/分帧、目标 UDID、超时/取消、输入坐标与时长、资源清理；Electron 测试运行生产 React 组件、PNG 解码及真实 H.264 编解码，设备 IPC 为模拟。
- 未签名 Xcode 构建成功，包含 Broadcast 扩展；上游仍有编译/静态分析警告，不能把编译成功视为设备兼容性结论。

2026-11-17 在 iPhone 13（iOS 26.4.2）上通过的签名安装、截图、点击/Home、连续视频和模式切换属于[此前的真机验证](../maintenance/ios-usb-wda.md)。更名前的 Xcode 27.2 构建已在本机和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200049519/job/151355336196) 完成未签名打包和静态检查。更名后的[本地未签名构建和桌面资源检查](../maintenance/wda-distribution-provenance.md#scrcpy-plus-名称与图标)已通过，仍需在真机复验首次安装、已绑定设备升级、主屏幕图标、应用和广播名称、启动和投屏，再覆盖长时间播放、旋转与锁屏、USB 拔插、双设备隔离及 GUI/MCP 并发。
