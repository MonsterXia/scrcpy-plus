# 设备连接、投屏与工具审查 Runbook

基线 `428f31e9`。审查发现和原验收条件保留在各编号下。HarmonyOS 卡旧帧已有独立真机调查，继续沿用[卡帧记录](../../../RUNBOOK.md#harmonyos-投屏停在旧帧2026-12-08)。USB iPhone 平台矩阵见 [WDA 专项](../ios-usb-wda.md)。

## DEV-01 同一 HarmonyOS 连接键重用后沿用旧设备弹窗和上下文

- **P1 · 模拟渲染复现旧状态，误操作范围来自调用链。** HDC 移除和重新发现可在 UI 刷新间隔内完成。新目标可沿用同一连接键，桌面概览和文件面板用平台、键和值相同的状态判断是否为同一次连接。模拟将 A 换为同键的 B 后，A 的迟到概览仍能显示，遥控器仍打开且校验为当前设备。文件删除确认和端口映射操作在各自 IPC 发出时查询当前同键目标，因此旧界面的确认可能作用于新连接。未对设备执行这些操作。[HDC 事件](../../../src/main/lib/hdc.ts#L82-L93)、[合并设备列表](../../../src/main/lib/devices/index.ts#L36-L39)、[概览身份和读取](../../../src/renderer/main/components/overview/Overview.tsx#L146-L205)、[文件面板确认](../../../src/renderer/main/components/files/DeviceFiles.tsx#L223-L251)、[文件 IPC 当前目标](../../../src/main/lib/devices/deviceFiles.ts#L59-L75)
- **处理与验收。** 将现有 HDC 路由代际从发现结果传到工作区和相关 IPC。代际失效时撤销旧对话框、读回、复制授权和待发操作。敏感 IPC 在首次派发前校验传入代际。合成测试用两个同键不同连接，确认旧响应丢弃、旧确认无设备调用、同代刷新不重载。随后在隔离设备环境验证重连。[现有路由代际](../../../src/main/lib/hdc/base.ts#L66-L124)、[WebView 已有用法](../../../src/main/lib/hdc/webview.ts#L68-L95)

## DEV-02 打开 HarmonyOS HiLog 会清空设备日志

- **P1 · 静态调用链与现有协议测试确认。** 首次访问日志面板和重启读取都会打开流，桌面入口固定传 `clear: true`。hdckit 在建立读取通道前运行设备侧 `hilog -r`，导致设备日志缓冲丢失。界面提示只提到重启。首次访问、重新挂载和更换设备也走此入口。[面板挂载](../../../src/renderer/main/components/workspace/Panel.tsx#L9-L22)、[打开日志流](../../../src/renderer/main/components/deviceLogs/useLogStream.ts#L42-L63)、[旧缓冲清除请求](../../../src/main/lib/hdc/hilogSessions.ts#L16-L23)、[设备命令](../../../vendor/packages/hdc-client/src/hdc/Target.ts#L95-L103)、[日志专项](../M3-3-hilog.md)
- **处理与验收。** 启动读取保持设备缓冲。界面清空本地行，设备缓冲重置如需保留则单独明确确认。用假设备断言打开和重启都未调用清除，再在允许写日志的测试设备用合成标记验证读前读后都能查到标记。

## DEV-03 HarmonyOS HiLog 延迟或丢失最后一条记录并截断多行消息

- **P2 · 合成数据流复现。** 解析器需要下一条头部才发送前一条，关闭时直接清空尾部。最后一条完整记录在设备静默时一直不可见，正常结束也会丢失。使用合成 UTF-8 流输入两条记录，首条附续行，收到的只有首条的第一行。现有回归把保留尾部并在结束时丢弃作为预期。[头部解析和消息](../../../vendor/packages/hdc-client/src/hdc/Hilog.ts#L7-L25)、[读取和收尾](../../../vendor/packages/hdc-client/src/hdc/Hilog.ts#L43-L77)、[既有帧边界测试](../../../test/hdc-client-hilog.test.cjs#L104-L131)
- **处理与验收。** 用真实 HiLog 样本确认行边界、续行和正常 EOF 的语义，保留多行消息并交付已完成记录。测试独立最后一条、安静期间、正常结束、断连、部分头部及 UTF-8 跨包。

## DEV-04 HarmonyOS Shell 和 HiLog 未在丢失发起文档时回收

- **P2 · 静态调用链确认。** Shell 的 15 秒回收仅在未认领期间生效。认领后，主进程只保存 ID 和连接，Renderer 的 effect 清理负责关闭。主文档重载、崩溃或 HDC 路由退役时，后台没有对应的 Shell 主动回收。HiLog 有设备连接失效回收，但缺少文档生命周期回收。如果设备连接仍活跃，旧流可继续运行并向当前主窗口推送旧会话的输出。[Shell 创建与认领](../../../src/main/lib/hdc/shell.ts#L86-L114)、[Shell IPC](../../../src/main/lib/hdc/shell.ts#L129-L140)、[HiLog 会话](../../../src/main/lib/hdc/hilogSessions.ts#L81-L108)、[Android 所有权清理参考](../../../src/main/lib/devices/androidTools.ts#L67-L70)
- **处理与验收。** 将打开中的请求、认领和读写都绑定主文档及 HDC 路由代际，在销毁、导航和路由退役时回收其连接。测试活动空闲的 Shell 和 HiLog、打开期间断连、同键重连和 Renderer 崩溃，确认旧输出停止且新会话正常。

## DEV-05 Android USB 读失败时抛出失去作用域的变量异常

- **P2 · 合成 USB 复现。** Tango 的 `#transferIn` 收到 `NetworkError` 后延迟检查 `closed`，变量只声明在构造函数的局部作用域中。用编译后连接类和合成 USB 传输复现 `ReferenceError: closed is not defined`。当 Windows USB 拔出先报读错误、随后才收到断开事件时，这条分支会掩盖真实错误并破坏正常结束语义。[连接状态写入](../../../vendor/tango/adb-daemon-webusb/src/device.ts#L88-L114)、[错误分支](../../../vendor/tango/adb-daemon-webusb/src/device.ts#L212-L229)、[桌面 Android 直连](../../../src/main/lib/devices/android.ts#L291-L304)
- **处理与验收。** 由类字段贯通读、关闭和断开状态。测试先报错后断开、只报瞬时错误、显式关闭与再次连接，最后用 Windows 安装版执行物理拔插。

## DEV-06 Android 投屏触摸未携带实际呈现的尺寸

- **P2 · 静态调用链确认。** 普通 Android 投屏的触摸和滚轮仅发送归一化坐标，Renderer 只给 iOS 附上实际画面几何。Android 后端在收到较新的帧尺寸后，用新的尺寸派发缺少几何信息的 GUI 输入。在旋转或解析尺寸变化、界面尚未绘出新帧时，操作可能落在不同位置。[Renderer 输入](../../../src/renderer/native-mirror/App.tsx#L67-L73)、[IPC 派发](../../../src/main/window/nativeMirror.ts#L487-L493)、[Android 尺寸和输入](../../../src/main/lib/devices/android.ts#L475-L521)
- **处理与验收。** 在 Android 输入上附已呈现几何和可用的帧代际，派发前核对并保留旧手势释放语义。受控地延迟新尺寸的绘制，确认旧帧点击和滚轮不会被映射到新尺寸，新帧渲染后恢复控制，再补 USB 真机旋转。

## DEV-07 iPhone 旋转会让 ReplayKit 升档中止可用投屏

- **P2 · 合成 WDA 后端复现。** 初始截图成功后，若设备在启动 ReplayKit 之前转向，几何检查在视频回退分支之外抛出。驱动模拟先取得 PNG 再切换到 90°，升档返回 `iOS display changed; capture again` 且未报告 `video-error`。上层把该错误交给整窗启动失败处理，会关闭已可用的截图会话。[初始几何核对和视频回退](../../../src/main/lib/devices/ios.ts#L174-L213)、[窗口升档处理](../../../src/main/window/nativeMirror.ts#L191-L201)、[整窗失败清理](../../../src/main/window/nativeMirror.ts#L258-L281)
- **处理与验收。** 对视频启动前的几何变化保留截图模式，使用重新验证的几何再尝试升档。区分未启动抓流与已启动却无法确认停止。覆盖 90°、180°、连续旋转和关闭并发，并补 USB 真机验收。

## DEV-08 一个原生投屏清理失败会提前释放退出屏障

- **P2 · 合成后端复现。** 原生镜像及独立截图清理在同一 `Promise.all` 中。一个后端拒绝就使聚合提前失败，外层等待该聚合后即可推进退出。用两个合成后端验证，首个清理失败时，第二个清理回调仍挂起，但聚合已拒绝。正常用户退出可能中止其他设备的 WDA 会话删除或视频停止，下一次连接可能需要额外恢复。[原生停机聚合](../../../src/main/window/nativeMirror.ts#L341-L360)、[应用退出屏障](../../../src/main/lib/devices/index.ts#L113-L124)
- **处理与验收。** 跟踪每个拥有的镜像和截图清理，等待结算后报告失败。测试一个后端拒绝、另一个延时及独立截图在途的组合，记录各任务最终结果。

## DEV-09 HarmonyOS 退出看门狗会中断其他模块的清理

- **P2 · 静态调用链确认。** HarmonyOS 预热或捕获清理卡住时，十秒定时器执行全局 `app.exit(0)`，其他退出钩子可能尚在等待 iOS 清理、自动化服务关闭或正在发布的文件操作。捕获队列内部也使用会提前拒绝的聚合。单一 HDC 故障因此可以掩盖其他未确认的操作结果。[HDC 退出定时器](../../../src/main/lib/screencastPreparation.ts#L33-L58)、[捕获清理](../../../src/main/lib/hdc/captureSessions.ts#L127-L132)、[自动化退出等待](../../../src/main/automation/lifecycle.ts#L5-L12)、[文件和设备退出清理](../../../src/main/index.ts#L46-L60)
- **处理与验收。** 统一退出协调，在 HDC 超时后结束或报告所属任务，给独立的清理流程自己的有界等待；如果最终必须强制退出，记录仍不确定的任务。覆盖 HDC 挂起与 iOS、文件发布和发现文件清理同时在途的情况。

## DEV-10 HarmonyOS 正常停止原生投屏时缺少终止前进程身份核对

- **P2 · 静态调用链确认。** 初始化可记录设备进程 PID 和启动时间。停止恢复来的会话时使用记录，并在设备上复核扩展名和启动时间。正常会话只用先前进程表里的 PID 发起终止。如果进程退出并在派发之前发生 PID 重用，停止请求有可能终止无关的设备进程。[启动身份记录](../../../src/main/lib/hdc/nativeVideo.ts#L398-L405)、[设备内复核](../../../src/main/lib/hdc/nativeVideo.ts#L547-L571)、[正常停止](../../../src/main/lib/hdc/nativeVideo.ts#L605-L618)
- **处理与验收。** 普通会话沿用进程身份核对，在无法确认时将停止结果保留为未知。复用恢复路径的合成进程表用例，在提取 PID 和设备端复核之间模拟换进程，确认无关进程保留。另补正常关闭、重开和断连现场。

## DEV-11 iOS 安装确认丢失时仍删除暂存 IPA 与恢复记录

- **P1 · 合成 Python 服务复现。** 安装代理已派发 `Install`、仍等最终回执时取消，AFC 文件传输连接可以保持同步。安装清理只检查 AFC，仍删除设备端 IPA 和持久标记。用合成代理暂停在派发后并取消，观察到远端移除调用及零恢复记录。继续处理中的安装可能失去输入，桌面也可能在安装已发生时只显示取消。[安装请求与完成回执](../../../native/ios-device/usb_services.py#L272-L282)、[暂存及清理](../../../native/ios-device/workspace.py#L157-L210)、[桌面取消映射](../../../src/main/lib/devices/ios-workspace.ts#L126-L137)、[原有写操作验收](../ios-usb-app-writes.md)
- **处理与验收。** 持久化派发状态，区分上传中取消、明确拒绝、确认完成和派发后未知。未知时保留安装所需文件和记录，设备重新连接后安全核对再清理。补取消和掉线后的确认、同一请求避免重发、次次清理的幂等性及 USB iPhone 实机验收。

## DEV-12 主窗口将所有 HarmonyOS 投屏会话显示为运行中

- **P2 · 静态调用链确认。** 会话列表给已创建窗口固定填 `running`，包括等首帧、有限重试失败和 Renderer 崩溃仍留窗口的情况。投屏窗口本身知道失败，主工作区显示已连接，并只在 `error` 或 `disconnected` 时提供重试。[固定状态](../../../src/main/window/screencast.ts#L76-L81)、[捕获文档失效](../../../src/main/lib/hdc/captureSessions.ts#L223-L239)、[投屏客户端状态](../../../src/renderer/screencast/lib/ScreencastClient.ts#L168-L222)、[主面板会话操作](../../../src/renderer/main/components/devices/Devices.tsx#L100-L106)
- **处理与验收。** 按会话代际传播启动、首帧、错误和恢复状态，保证工作区的重试能在当前所有者下重新捕获。覆盖首帧超时、崩溃、断连与恢复，核对两个窗口的显示一致。

## DEV-13 签名器已经改写账号会话，取消后界面仍显示旧状态

- **P2 · 模拟签名器提交复现。** Rust 助手先保存或删除钥匙串会话，再发送结果。在提交与结果之间取消或关闭窗口时，桌面保留旧内存状态。使用生产管理器和合成注销结果复现，存储模型已没有会话，UI 仍显示已登录且阶段为取消。登录后回执丢失存在反向的不一致。[钥匙串更新](../../../native/ios-sign/src/main.rs#L195-L199)、[注销和回执](../../../native/ios-sign/src/main.rs#L485-L495)、[管理器取消](../../../src/main/lib/ios-provisioning/manager.ts#L70-L78)、[管理器注销](../../../src/main/lib/ios-provisioning/manager.ts#L255-L262)
- **处理与验收。** 账号动作结果不确定时重新核对已持久会话，将核对独立于已经关闭的窗口，并保护新账号状态免受迟到结果覆盖。测试登录及注销提交后取消、回执缺失、重启和账号切换，使用专用测试账户验收。

## DEV-14 hdckit 连接只触发 close 时读取无法结束

- **P2 · 本机回环套接字复现。** 定长读取监听 `readable`、`end`、`error`。套接字在无错误销毁时只发 `close`，正在读的 Promise 和监听仍保留。回环测试验证关闭后 `readValue` 仍挂起。调用方用带错误的销毁绕过了部分路径，底层通用读取仍受到影响。[定长读取](../../../vendor/packages/hdc-client/src/hdc/Connection.ts#L19-L54)、[已知读等待回归](../../../test/shell-timeout.test.cjs#L275-L294)
- **处理与验收。** 统一处理关闭事件和开始时已销毁的套接字，释放所有监听并完成正在等待读取的队列。覆盖完整帧交付、部分帧关闭、仅 `close`、带错误关闭及关闭后重连。

## DEV-15 HDC 发现超时后会继续复用挂起的底层请求

- **P2 · 静态调用链确认。** HDC 枚举通过 `listTargets` 打开连接并等待握手和目标列表回执。应用的 6.5 秒发现期限只拒绝当前调用，缓存的 `harmonyRead` 要等原始请求结算才清除。如果已连接的 HDC 服务停止回复而没有关闭连接，后续发现继续等待同一个请求。目标 Shell 的就绪探测另有类似缺口，其十秒期限只在等待探测返回后检查。[枚举调用](../../../src/main/lib/hdc.ts#L130-L149)、[枚举传输](../../../vendor/packages/hdc-client/src/hdc/Client.ts#L10-L16)、[握手](../../../vendor/packages/hdc-client/src/hdc/Connection.ts#L89-L110)、[目标探测](../../../vendor/packages/hdc-client/src/hdc/Target.ts#L33-L47)、[应用发现缓存](../../../src/main/lib/devices/index.ts#L15-L29)
- **处理与验收。** 给握手和目标探测传入可取消的期限，超时后关闭此次拥有的套接字，允许下一次刷新重新发现。测试回环服务第一次接受连接但保持静默、第二次正常应答，并验证迟到结果不覆盖新的目标代际。

## 2026-12-10 修复交接

| 问题 | 实现 | 证据与待验收 |
| --- | --- | --- |
| DEV-01 | 接入 HDC 连接代际。跟踪器和成功枚举中的移除都会使原连接过期。概览、遥控器、端口和文件在 IPC 或派发前核对代际。 | 同键换机、迟到读取和指令派发前连接替换的回归通过。双设备真机重连待验。 |
| DEV-02 | HiLog 启动和重启只读日志，界面只清理本地缓冲。 | 回环 HDC 协议确认未发送清除命令。真机保留日志标记待验。 |
| DEV-03 | 解析器保留多行并在完整尾部短暂静默或正常 EOF 时提交，限制单条记录缓冲。 | 分帧、续行、静默和完整 EOF 回归通过。真机日志边界与迟到续行待验。 |
| DEV-04 | Shell 和 HiLog 绑定主文档与 HDC 路由，文档重载或崩溃会取消打开中的握手并关闭旧连接。 | 模拟文档事件、接收方归属，回环握手和活动进程清理回归通过。 |
| DEV-05 | Tango 使用共享实例字段保留 USB 关闭状态，避免掩盖原读错误。 | 合成 USB 读异常和断连通过。Windows 安装版物理拔插待验。 |
| DEV-06 | Android GUI 附已绘制的尺寸和几何代际，拒绝陈旧触摸和滚轮，保留手势释放。 | 合成旋转、派发和 Renderer 回归通过。无尺寸或流配置变化的旋转仍受 scrcpy 可观测信息限制。 |
| DEV-07 | ReplayKit 启动前转屏保留原 WDA 截图会话，重取几何后有限重试。 | 模拟 90°、180° 连续旋转和关闭并发通过。USB 真机待验。 |
| DEV-08 | 应用退出等待所有原生镜像和独立截图的关闭结果。 | 先失败与后完成并发的合成回归通过。多台 USB iPhone 同时退出待验。 |
| DEV-09 | HarmonyOS 捕获清理汇总各会话。HDC 看门狗释放自己的退出等待，其他清理继续。 | 合成 HDC 挂起与其他退出屏障并存时，没有提前终止应用。 |
| DEV-10 | 关闭普通投屏和回收启动失败进程时，在设备端复核扩展名及 PID 启动时间。 | 替换进程、正常关闭及断连恢复的合成回归通过。真机验证待执行。 |
| DEV-11 | IPA 派发后缺少最终回执时报告结果未知并保留设备暂存和恢复记录。明确完成或拒绝时才正常清理。 | Python 和 IPC 覆盖派发前后取消、清理和回执。设备仍保留 IPA 时不能由安装代理查明原事务，按未知保留，真机验收待执行。 |
| DEV-12 | 主工作区传播 Harmony 投屏文档的真实状态，出错后可用原窗口重试，等待旧捕获清理。 | 启动、首帧、失败、文档重载及重试回归通过。真实设备断流待验。 |
| DEV-13 | 签名结果不确定时通过独立调用核对持久账号状态，保护新会话免受迟到结果覆盖。 | 模拟提交后取消、确定失败及迟到结果通过。专用 Apple ID 实际登录和注销待验。 |
| DEV-14 | HDC 定长读取在 close 时结束并释放监听，保留正常 EOF 的行为。 | 本地回环覆盖关闭、部分帧、正常 EOF 和重新连接。 |
| DEV-15 | HDC 发现、就绪探测和握手有可取消的边界。刷新超时后允许新的发现请求。 | 本地回环覆盖静默握手、无响应、再次发现和独立设备读取。真机待验。 |
