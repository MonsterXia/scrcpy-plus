# 第二轮审查 · 设备平台、传输与原生助手

15 项原有复查问题已修复并通过对应的本机合成或回环验证。应用清单、原生助手和 Android Java 服务端深入审查另增加五项修复。真机输入、安装、投屏及端口替换仍待验收。 [第一轮设备 Runbook](../devices.md)、[191 个设备与原生文件的审查记录](../full/device-files.tsv)

## DEV2-01 Android 用户切换后，旧确认可能清除另一用户的应用数据

- **P1 · 合成生产 Android Package Manager 路径复现。** 应用列表按当时的 Android 用户读取。确认只保留设备和包名，清除和卸载在请求开始时重新读取当前用户。合成响应先让用户 12 显示应用，再在仍用旧选择完成确认前切至用户 24。后端派发了用户 24 的清除操作并返回成功。[应用确认](../../../../src/renderer/main/components/application/Application.tsx#L75-L118)、[应用用户和列表](../../../../src/main/lib/devices/androidApps.ts#L42-L46)、[数据清除与缓存](../../../../src/main/lib/devices/androidApps.ts#L105-L108)、[卸载与清除派发](../../../../src/main/lib/devices/androidApps.ts#L181-L190)
- **处理与验收。** 应用列表、详情、进程归属和写入确认携带同一 Android 用户身份。用户变更后旧确认失效。测试两个用户安装相同包的清除、卸载和后台切换，以及仍在原用户下的成功操作。

同一边界也涉及 APK 安装。后端在上传完成后才执行含 `--user current` 的安装命令，上传期间切换用户时可能重选安装对象。加测大文件上传期间切换前台用户。[Android APK 派发](../../../../src/main/lib/devices/android.ts#L335-L345)

- **已修复 · 本机验证。** 桌面清单、详情和进程快照传递 Android 用户 ID。写入先检查当前用户，随后只派发到已确认的数字 ID。合成用户 12 到 24 切换时清除和卸载均零写入。另模拟 APK 上传途中切换，安装零派发并清除临时文件。原用户正常安装、清除、取消及队列重试用例通过。 [应用用户测试](../../../../test/android-apps.test.cjs)、[APK 回归](../../../../test/plus-devices.test.cjs)

## DEV2-02 HarmonyOS 应用操作仍有同键换机归属缺口

- **P1 · 静态链路确认。** 第一轮 DEV-01 给概览、遥控、端口、文件增加了代际。应用面板的确认仍只发原设备键和包名。断开和同键替换发生在工作区刷新前时，主进程会从新连接取得操作代际，旧确认可能清除或卸载新连接的应用。[应用确认和派发](../../../../src/renderer/main/components/application/Application.tsx#L75-L118)、[HDC 应用操作](../../../../src/main/lib/hdc/bundle.ts#L192-L208)、[清除及卸载](../../../../src/main/lib/hdc/bundle.ts#L246-L269)、[第一轮 DEV-01](../devices.md#dev-01-同一-harmonyos-连接键重用后沿用旧设备弹窗和上下文)
- **处理与验收。** 将显示列表、确认和具体设备写入绑定到发起方的原代际。进程和 HAP 安装等相关入口也按同一规则复核。模拟旧确认与真实派发之间发生换代，确认新目标零写入。

- **已修复 · 本机验证。** HarmonyOS 应用、进程与 HAP 入口传递原连接代际。HDC Shell 等待设备就绪后再次检查代际，原生安装和卸载在实际派发前再检查，含大写扩展名的 HAP 暂存。合成清除和卸载旧确认零写入，回环设备在 readiness 等待期间换代时未发送旧命令。 [应用回归](../../../../test/bundles.test.cjs)、[回环派发回归](../../../../test/echo-hdc-command-dispatch.test.cjs)

独立审查补查了出错投屏窗口的重试入口。同键设备重连后，旧窗口曾在重载时继续向工具栏和 HAP 拖放返回上一次的连接代际。现在重试从新选择的设备替换完整目标信息，保留窗口已分配的标题和标题栏文本。回归先在旧实现读到代际 1，修复后读到代际 2，旧品牌字段也已清除。窗口生命周期、工具文档和拖放三组本机测试共 24 项通过。[审查意见](https://github.com/MonsterXia/scrcpy-plus/pull/322#discussion_r4869315189) · [回归](../../../../test/screencast-window-lifecycle.test.cjs)

## DEV2-03 HarmonyOS 应用操作可把空回执报告为成功

- **P2 · 合成生产应用命令复现。** 桌面路径只排除可识别的失败文本。自动化路径则要求退出状态。测试将设备回复替换为空字符串，桌面启动、停止、清除数据和清缓存均完成而未抛错，界面随后能显示清除成功。[命令结果验证](../../../../src/main/lib/hdc/bundle.ts#L150-L162)、[清除成功反馈](../../../../src/renderer/main/components/application/Application.tsx#L96-L103)
- **处理与验收。** 共享明确的命令完成证据。覆盖成功但无业务输出、有输出却失败、命令未完成的断流及确认丢失。只有确认成功后更新应用视图。

- **已修复 · 本机验证。** 桌面写命令要求可验证的 shell 退出状态。无业务输出的状态 0 成功，空回执、失败文本、非零状态和连接断流均失败。回环包含静默命令到期断开及同设备下一次成功。 [应用回归](../../../../test/bundles.test.cjs)、[回环回复回归](../../../../test/echo-hdc-command-dispatch.test.cjs)

## DEV2-04 iOS 尚未派发的队列取消会让投屏进入永久输入隔离

- **P2 · 合成生产 WDA 队列与镜像复现。** WDA 会串行处理长时间的布局等读请求。若后续输入在等待时被取消，队列可在请求派发前拒绝。镜像的写入处理将所有拒绝视作设备写入结果不确定。用合成交换验证了零写入，但下一次 Home 被拒绝，镜像仍显示已连接。[WDA 队列](../../../../src/main/lib/devices/ios-wda.ts#L16-L24)、[镜像输入队列](../../../../src/main/lib/devices/ios.ts#L225-L231)、[写入和隔离](../../../../src/main/lib/devices/ios.ts#L256-L260)
- **处理与验收。** 在实际发送处登记派发阶段，区分队列取消、明确拒绝及已发送后回执缺失。只对真正不确定的动作隔离后续输入。测试合成慢读取、未发送取消和发送后失联三个分支。

- **已修复 · 本机验证。** WDA 在 HTTP 请求真正结束写入前登记派发，隔离仅应用于已派发且无法确认结果的输入。合成慢层级读取后排队写入取消，监听记录零派发。另一条无回复请求记录一次派发，镜像已有的回执丢失测试仍隔离后续写入。 [WDA 回归](../../../../test/plus-ios-wda.test.cjs)、[镜像回归](../../../../test/plus-ios-mirror.test.cjs)

## DEV2-05 iOS 资料读取的临时失败会切断仍在线的投屏

- **P2 · 合成生产镜像协调器复现。** USB 枚举能看到 iPhone，但任意 lockdown 资料读取错误都会给该设备返回未授权状态。协调器把仍在清单中的非 ready 状态当作移除，关闭 WDA/ReplayKit。模拟一次未授权样本后，已有镜像被关闭并进入断连状态。[USB 资料读取](../../../../src/main/lib/devices/ios-usbmux.ts#L108-L135)、[iOS 投屏协调](../../../../src/main/window/nativeMirror.ts#L72-L96)
- **处理与验收。** 区分物理缺失、明确撤销信任及资料读取暂时未知。阻止不确定设备开始新的敏感操作，按健康状态和所有权决定已有镜像是否继续。覆盖一次超时、连续失败、明确撤销信任和物理拔插。

- **已修复 · 本机验证。** USB 仍检测到设备但读取资料失败时标为不可用，保留原投屏；明确的授权错误和 USB 清单缺失按断开处理。三次连续未知样本保持投屏，明确授权失效关闭镜像，既有拔插和重连用例通过。 [USB 回归](../../../../test/plus-ios-usb.test.cjs)、[投屏状态回归](../../../../test/plus-native-window.test.cjs)

## DEV2-06 HarmonyOS 端口界面把失败文本当成成功或空列表

- **P2 · 合成生产 hdckit 方法复现。** 桌面端口读写走旧分支。写入只搜成功字样，列表只提取看起来像映射的行。模拟明确失败的新增、删除和列表回执，前两项返回成功，列表返回空数组。上一轮的代际防护未改变这些结果判断。[列表解析](../../../../vendor/packages/hdc-client/src/hdc/portMapping.ts#L5-L16)、[写回执](../../../../vendor/packages/hdc-client/src/hdc/portMapping.ts#L35-L61)、[桌面端口分派](../../../../src/main/lib/hdc/port.ts#L78-L96)
- **处理与验收。** 识别明确的失败与完整成功回执，成功后可按精确端点读回核对。只用受支持的空清单标记清空现有视图。测试正反向、删除、空清单、错误回执和截断回执。

- **已修复 · 本机验证。** 端口库存要求明确空标记或有效正反向记录。写入匹配完整成功格式，删除回执核对请求端点。已覆盖 [Fail] 中混入成功词、破损库存、含 Empty 的设备键与标准成功。 [测试](../../../../test/hdc-client-ports.test.cjs)、[Huawei HDC 协议输出](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/hdc/)

## DEV2-07 iOS ReplayKit 未送出首张图就显示为视频

- **P2 · 合成生产视频启动复现。** Keyframe 命令得到回执后就完成启动。只到达编解码配置包时，流超时还会重新计时。后端报告视频状态后，定时器切到只观察方向，界面可能停留在上一张截图。合成启动完成时采集到的实际画面数为零。[ReplayKit 启动](../../../../src/main/lib/devices/ios-video.ts#L64-L84)、[切换到视频](../../../../src/main/lib/devices/ios.ts#L196-L222)、[截图与方向轮询](../../../../src/main/lib/devices/ios.ts#L135-L161)
- **处理与验收。** 一直保留截图刷新至收到可解码且已呈现的首帧，分别记录配置包与真实画面的最后到达时间。覆盖只回命令、持续配置包、首帧迟到、首帧解码失败和真机回退。

- **已修复 · 本机验证。** ReplayKit 等待窗口成功绘制视频并确认序号，在此期间继续刷新截图。仅配置包不推进首帧或视频活动计时。合成回执、配置、未绘制关键帧与实际绘制的状态分别断言；现有旋转回退、打开/关闭和解码错误回归通过。 [视频启动回归](../../../../test/plus-ios-video.test.cjs)、[解码窗口回归](../../../../test/plus-native-renderer.test.cjs)

## DEV2-08 HarmonyOS 原生投屏会使用未确认的转发启动

- **P2 · 合成生产原生视频启动复现。** 转发返回无法识别的非显式失败回复时，代码将 `forwardConfirmed` 留为 false，仍标记准备完成并调用开流。合成回执下，启动返回成功且进入开流，转发仍未确认。[转发创建与启动](../../../../src/main/lib/hdc/nativeVideo.ts#L407-L423)
- **处理与验收。** 以当前所属端点的准确转发记录或明确成功回执作为开流条件。未知时保留独立清理义务。覆盖空回执、非标准回复、转发确已写入但回执缺失以及同端口不同转发。

- **已修复 · 本机验证。** 启动前要求准确的转发成功回执或权威库存的同目标、同端口、同远端端点记录。模拟无回执时另一设备占同端口，未开流；相同完整记录则开流一次。 [启动与清理回归](../../../../test/native-video-deployment.test.cjs)

## DEV2-09 HDC 枚举误解析会撤销仍在线的设备路由

- **P2 · 生产解析器复现。** 解析器看到任意 `Empty` 子串就清空清单，且可能把错误输出接纳为设备键。合成清单含两个正常非空键，其中一个只是在名字里有该子串，最终得到空列表。第一轮的新逻辑会信任这一结果，撤销原来在线设备的代际和工具连接。[设备列表解析](../../../../vendor/packages/hdc-client/src/hdc/targetList.ts#L4-L14)、[权威枚举退役](../../../../src/main/lib/hdc.ts#L149-L171)
- **处理与验收。** 使用完整的已知空列表状态，确保不透明设备键原样保留，并拒绝失败或无法判定的清单。回归测试两个同批设备、错误回复、空回复及真正移除一台设备。

- **已修复 · 本机验证。** 仅接受完整已知空清单标记，保留含 Empty 的设备键，拒绝空回复与失败状态。枚举解析、连接退役和健康同批设备选择由合成与回环用例验证。 [hdckit 枚举](../../../../test/hdc-client-discovery.test.cjs)、[目标刷新](../../../../test/target-refresh.test.cjs)

## DEV2-10 HDC 确认守护进程已更替后，旧 WebView 保留项仍可能一直占位

- **P2 · 静态链路确认。** 临时转发保留与 HDC 地址、目标绑定。换成同地址的新守护进程后，旧路由失去清理授权。即使主机探测已观察到已验证 PID 与旧服务不同，WebView 并未用该证据结束旧保留项，后续同目标检查仍可能返回 BUSY。普通桌面转发也有未确认项长期堵塞的对应分支。[同地址服务识别](../../../../src/main/lib/hdc.ts#L106-L120)、[临时保留与清理](../../../../src/main/lib/hdc/webviewInspection.ts#L62-L74)、[重复请求处理](../../../../src/main/lib/hdc/webviewInspection.ts#L119-L141)、[桌面转发未确认状态](../../../../src/main/lib/hdc/base.ts#L256-L270)
- **处理与验收。** 将已验证的新守护进程身份作为旧转发已失效的证据，结束旧资源并允许新检查。对仍不能核对归属的同地址切换保持现有保护。测试 PID 已确认变化、同进程改路由、PID 读取失败和旧清理迟到。

- **已修复 · 本机验证。** 记录 HDC 回环监听者和握手已验证的守护进程身份。确认代换时释放旧保留；同地址重选或归属不可确认时仍保留隔离。合成同地址旧 PID 到新 PID 允许自动化查询，旧清理没有向替换端点发送删除。仍覆盖仅重选、迟到回执和对端映射保护。 [路由与保留回归](../../../../test/hdc-webview-route.test.cjs)、[守护进程探测](../../../../test/targets.test.cjs)

## DEV2-11 Android 投屏收到流元数据后可能长期黑屏却显示已连接

- **P2 · 静态生产链路确认。** Android 打开视频流后依据 scrcpy 元数据发出已连接，从流读取到实际图像没有独立首帧期限。原生镜像窗口收到已连接就向工作区报告运行中。若设备视频套接字保持开启但画面数据未到，GUI 可以一直显示连接成功和空画布。自动化通常等到请求自己的截止。[Android 元数据和读流](../../../../src/main/lib/devices/android.ts#L470-L484)、[原生镜像状态映射](../../../../src/main/window/nativeMirror.ts#L173-L181)
- **处理与验收。** 将首张实际呈现的画面作为运行状态的条件，并给空闲首帧设置截止和恢复路径。测试只有元数据、只有 H.264 配置帧、迟到首帧、解码失败及设备已停止发流。

- **已修复 · 本机验证。** Android 窗口回报绘制序号才进入运行，首帧欠缺十秒时转到可重试的错误并关闭传输。合成配置流未进入运行，关键帧未绘制仍等待，画面绘制后成功，通过虚拟时钟验证首帧截止。 [Android 传输回归](../../../../test/plus-devices.test.cjs)、[窗口回归](../../../../test/plus-native-window.test.cjs)

## DEV2-12 HDC 握手成功后的部分单次请求缺少回复期限

- **P2 · 静态生产链路确认。** 第一轮给设备枚举、探测和握手加了截止。已有桌面端口、WebView 及旧 shell 路径仍直接等待回复。保持 TCP 连接但不返回命令结果时，调用及关联去重或保留项可长期挂起。受影响的是单次命令路径，交互式流另有窗口生命周期。[主机单次请求](../../../../vendor/packages/hdc-client/src/hdc/Client.ts#L10-L16)、[端口命令回复](../../../../vendor/packages/hdc-client/src/hdc/portMapping.ts#L19-L31)、[桌面 Shell](../../../../src/main/lib/hdc/base.ts#L197-L207)、[转发复用](../../../../src/main/lib/hdc/base.ts#L286-L297)
- **处理与验收。** 在通用单次请求处传递取消信号和有限回复期限，超时后回收所属通道并重新确认可能派发的写入。用回环服务保持连接却不回复，覆盖列表、变更、共享去重和下次重试成功。

- **已修复 · 本机验证。** 有限 Shell 与端口查询/写入回复设有截止，失效时关闭通道。完整帧后截断的后续帧报告错误。回环服务器已完成握手但保持 Shell 回复静默，测试确认超时回收并允许下次成功；端口合成无回复测试覆盖销毁套接字。 [回环 Shell](../../../../test/echo-hdc-command-dispatch.test.cjs)、[帧和端口回归](../../../../test/hdc-client-channel.test.cjs)

## DEV2-13 Android Shell 或 Logcat 已进入关闭时，应用退出不等其清理

- **P2 · 合成生产会话复现。** 单个流关闭时先从会话表删除，再异步等待进程停止及释放 ADB。应用退出只等待仍登记的会话与等待打开的任务。合成用例先关闭一个 Shell 并挡住进程停止回执，随后调用整体释放。整体释放提前完成，ADB lease 仍未释放。[单会话关闭](../../../../src/main/lib/devices/androidStreams.ts#L136-L150)、[整体清理](../../../../src/main/lib/devices/androidStreams.ts#L234-L239)
- **处理与验收。** 单独记录正在关闭的 Promise。销毁文档与退出应用加入相同的清理义务和截止。测试先关闭 Shell 或日志，再立即退出、同时断连、多个会话清理失败及正常关闭。

- **已修复 · 本机验证。** 正在关闭的流单独登记。测试先把 Shell 移出活动集合再启动全局关闭，阻塞进程停止时全局仍等待，恢复后 ADB 只释放一次。现有日志与断连清理用例通过。 [关闭回归](../../../../test/android-desktop-streams.test.cjs)

## DEV2-14 Android 一次拖动可以跨越两个画面坐标代际

- **P2 · 合成生产 Android 后端复现。** 第一轮 DEV-06 给每个输入附带已绘制画面的代际。拖动时 Renderer 对每个 move 和 up 都重新读取最新画面的代际，未保存 down 所属的代际。模拟旋转后，后端接收了在 1000×2000 初始画面下的 down 和在 2000×1000 画面下的 move，仍作为同一指针串发。[Renderer 输入与事件](../../../../src/renderer/native-mirror/App.tsx#L67-L75)、[按下和释放监听](../../../../src/renderer/native-mirror/App.tsx#L225-L233)、[指针移动和取消](../../../../src/renderer/native-mirror/App.tsx#L276-L287)、[第一轮 DEV-06](../devices.md#dev-06-android-投屏触摸未携带实际呈现的尺寸)
- **处理与验收。** 将手势绑定按下时的代际，变化时结束原手势并拒绝后续移动，保留能安全派发的释放。覆盖旋转中拖动、旋转后新拖动和同代手势。

- **已修复 · 本机验证。** 窗口保留按下的画面代际，旋转后只发送安全释放；Android 控制队列也拒绝用新代际继续旧拖动。测试旧代按下、旋转后新代移动拒绝、安全释放及新一代正常拖动。 [输入回归](../../../../test/plus-devices.test.cjs)、[窗口回归](../../../../test/plus-native-renderer.test.cjs)

## DEV2-15 HarmonyOS 桌面网页检查正常关闭后可能留下转发

- **P3 · 静态所有权链确认，守护进程保留时长待验。** 桌面发现每个前台进程调试目标时可能创建回环转发，已有转发也可被复用。关闭 DevTools 窗口时只撤销隔离的监听。连接状态退休时清除本地映射缓存，但该路径没有移除已创建的设备转发。同一在线设备上浏览多个进程时，旧转发可持续留在共享 HDC 服务。[发现与创建](../../../../src/main/lib/hdc/webview.ts#L34-L47)、[检查器关闭](../../../../src/main/lib/hdc/webview.ts#L100-L118)、[缓存与转发复用](../../../../src/main/lib/hdc/base.ts#L274-L309)
- **处理与验收。** 区分本应用创建的转发与原有共享映射，让发现和检查器各自持有租约，在最后一个使用者离开时清理所属项。覆盖仅发现无页面、关闭检查器、多个 PID、外部已有转发和真实 HDC 输出。

- **已修复 · 本机验证。** 枚举扫描释放短租约，检查器在窗口生命周期内持有租约。最后一个检查器退出时对本应用确认拥有的准确转发执行清理，外部共享映射不删除。合成两窗口共享、第一窗口退出仍保留、第二窗口退出只删除一次，原有映射重用和路由退役用例通过。 [租约回归](../../../../test/hdc-webview-route.test.cjs)、[发现回归](../../../../test/webviews.test.cjs)

## DEV2-16 Android Java 服务端单个套接字错误会中断其余通道清理

- **P2 · Java 合成套接字。** 首个套接字 shutdown/close 抛出 IOException 时，其余通道未获清理。控制通道初始化失败也能越过旧的套接字清理范围。
- **已修复 · 本机验证。** 每个通道都完成关闭尝试，保留首个失败和附带错误。连接或构建控制通道失败时关闭已打开的套接字。服务端保留等待退出的步骤及最终 close。使用 JDK 替身覆盖首个 shutdown 失败、首个 close 失败、控制构造失败及逆向连接失败四条路径，并用 Android SDK 35 AIDL、Java 和 D8 完成服务端编译。 [通道生命周期](../../../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/device/DesktopConnection.java)、[服务端关闭](../../../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/Server.java)

## DEV2-17 WDA 构建中途失败会覆盖原 IPA，预构建归档允许重复路径

- **P2 · 本机合成归档。** Runner 的嵌套 Info.plist 在打包中途解析失败时，旧输出已打开并截断。预构建输入检查可让相同归档条目出现多次，构建与签名阶段可能读到不同内容。
- **已修复 · 本机验证。** 在同目录临时路径完成归档后原子替换；预构建输入拒绝重复路径。两个合成回归纳入 iOS Python 助手测试全套，70 项通过。 [打包](../../../../native/ios-device/package_wda.py)、[预构建校验](../../../../native/ios-device/validate_ipa.py)、[归档回归](../../../../native/ios-device/test_package.py)

## DEV2-18 HarmonyOS 桌面应用清单把空回执、错误回执显示成空清单

- **P2 · 合成生产 IPC。** 应用目录原先截掉第一行后返回剩余包名。命令没收到有效结果或第一行是失败消息时，桌面路径可把清单替换为空数组。
- **已修复 · 本机验证。** 桌面枚举使用 shell 退出状态确认，并拒绝明确失败。合成应用 IPC 验证空回执、显式失败、非零退出、可以确认的空清单和非空清单。与既有包清单兼容测试同跑共 62 项通过。 [应用命令](../../../../src/main/lib/hdc/bundle.ts#L280)、[测试](../../../../test/bundles.test.cjs)

## DEV2-19 Android 11 音频启动失败的重试会丢弃上一轮 AudioRecord

- **P2 · Android 11 的旧分支。** 上游服务端的录音重试在 AudioRecord 创建成功后尝试开始采样。失败会重试，旧录音器在新对象赋值时失去引用。额外占用原生录音资源可能使后续尝试也失败。当前桌面默认禁用音频。
- **已修复 · 本机编译。** 创建、启动和读取器初始化都完成后才保存录音器。单次尝试失败时释放本次分配并保留原异常。SDK 35 Java/DEX 编译通过。Android 11 前台采集与厂商备用路径仍待实机。 [音频重试](../../../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/audio/AudioDirectCapture.java#L72)

## DEV2-20 Android 摄像头配置未返回回调时会阻塞初始化及清理

- **P2 · 上游可选摄像头分支。** 相机打开前收到断开，旧回调只设置失效标记，等待打开的 Future 未完成。打开或配置回调丢失也会永久等待。通用编码器的采集初始化发生于资源清理范围之前，异常可跳过释放。
- **已修复 · 本机编译。** 打开与会话配置均有等待上限，明确断开发回失败，迟到回调释放资源。初始化纳入编码器和采集资源的保证释放范围。SDK 35 Java/DEX 编译通过。相机 Camera2、EGL 与 Samsung 等 OEM 回调时序仍待真机验证。 [Camera2 回调](../../../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/video/CameraCapture.java#L316)、[编码器释放](../../../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/video/SurfaceEncoder.java#L65)

## DEV2-21 鸿蒙采集会话未绑定窗口选定的连接代际

**P1 · 主进程 IPC。** 投屏重试已经刷新窗口中的设备信息，但创建采集会话时主进程仍只采用文档提交的连接键。同键重连后，旧文档的创建请求在回归中意外成功。另一台设备的窗口也能提交该键。

主进程在替换已有会话前，先核对发送窗口的设备键和 HDC 连接代际，再把绑定路由的失效信号保存到会话。旧凭据在启动及排队回调中失效。进行中的输入操作同时监听会话与路由的撤销信号，HDC 服务切换后立即取消。验证覆盖旧凭据失效、旧文档被拒、重试后新文档获得会话、其他设备文档被拒，以及两台设备的队列隔离。可运行 `node --test test/capture-sessions.test.cjs test/screencast-window-lifecycle.test.cjs`。下一步用物理拔插核对新设备首帧及输入归属。[主进程](../../../../src/main/lib/hdc/captureSessions.ts)、[窗口回归](../../../../test/screencast-window-lifecycle.test.cjs)

## 本机验证范围

- 核对设备平台 IPC、HDC 路由、Android 触摸与流、USB iOS 和 ReplayKit 的关键生命周期。设备端另外检查原生 Python 助手入口和打包、Rust 签名入口、Android Java 流与控制边界及 Android 文件和构建清单。
- 设备组 22 个 Node 测试文件共 359 项通过。Python iOS 助手 70 项通过。Rust 签名助手使用 `cargo test --locked --offline` 共 9 项通过。TypeScript 检查、Android SDK 35 Java/DEX 及 `git diff --check` 通过。
- 仍需真机确认 HarmonyOS 守护进程和转发回执、iPhone ReplayKit 解码与回退、Android 旋转手势和多用户 APK，以及不同操作系统的原生助手和旧 Android 音频/摄像头分支。
