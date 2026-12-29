# 连接诊断与自助排查

在「多端投屏」点击「连接诊断」，选择平台。设备列表为空也可以检查。点击某条异常或未验证结果下的「查看排查步骤」。说明随应用提供，断网可读。可另查[连接兼容性](compatibility.md)。

- 按顺序检查后，点击「重新检查当前平台」。只重测原平台。逐行核对结果，某个阶段通过不能说明后续控制或画面已正常。「— 未验证」表示缺少证据。
- 点击「返回」或按 Esc 收起说明。检查中可点「取消」或按 Esc 关闭诊断。已经发出的只读探测可能继续到返回或超时，晚到的结果不会显示在下一次诊断中。
- 目标、连接代次或相关投屏会话变化时，旧说明收起，重新读取当前平台。请按新列表重新核对目标。设备编号只在当前结果中有效。
- 排查说明不会上传资料、替你启动投屏或处理授权。需要打开 iPhone 准备窗口、截图模式或现有投屏时，请先退出说明，再明确选择相应操作。

## Android

- **发现与占用**　用数据线直连，确认 USB 调试和驱动。若直连接口被占用，检查 Android Studio、ADB 或其他投屏工具，仅释放对应设备。已有的本机 ADB 服务可提供另一条发现路径，无需关闭共用服务。未检测到 5037 端口的服务时仍可尝试直连。
- **调试授权**　仅枚举到 USB 设备不能证明已授权。解锁手机并核实电脑后处理调试提示。直连占用和拒绝状态来自上一次打开接口的结果。处理后先重试原投屏，再回诊断检查。只读探测不会申请接口。

## HarmonyOS

- **HDC 与授权**　检查设置中的 HDC 路径和服务端口。修改路径后重启应用。确认 HDC 可以列出目标，设备解锁并已授权。服务握手通过后仍需检查设备资料是否可读。
- **控制与采集**　检查 UITest 是否可用、是否被其他任务使用。在同一台设备的投屏窗口重试。若 JPEG 正常但视频不可用，可继续查看或从工具栏重试视频。
- **首帧**　收到数据后仍需等到投屏窗口实际绘制首帧。窗口保持可见，确认画面更新后再尝试输入。没有投屏时，控制、采集和首帧可能均未验证。

## iPhone

- **发现与电脑信任**　检查 Apple USB 服务及 Windows 驱动，重新连接并解锁手机。仅对已核实的电脑确认信任。发现与概览不依赖 WDA。
- **WDA 与控制**　核对开发者模式、Runner 版本和签名。当前内置 Runner 安装至少需要 iOS 17.0，USB 自动启动至少需要 17.4。版本符合要求仍应检查 WDA 是否就绪。若会话被占用，请待任务结束后在原应用释放。
- **视频**　检查手机上的 ReplayKit 屏幕广播。视频失败时可尝试截图模式。两者都依赖运行中的 WDA。详见 [USB iPhone](ios-usb-wda.md)。

## 仍无法恢复

手动反馈时可提供应用版本、桌面与设备系统版本、连接方式、失败阶段、尝试过的步骤和重测结果。去掉序列号、UDID、网络地址、账号和输入内容。分享截图前遮盖私人画面。排查功能不会自动生成或上传报告。

## English

In **Multi-device mirroring**, open **Connection diagnostics**, select the platform and choose **Troubleshoot** beside a result. Instructions work offline. Check the connection and authorization before testing control, capture or the first frame. Choose **Check this platform again** to retest. Esc returns to the results. Cancel closes a pending check and discards its reply. If the connection changes, review the new results. If you report a problem manually, include versions, transport, stage, attempted checks and outcome. Remove identifiers and private data. No automatic upload occurs.
