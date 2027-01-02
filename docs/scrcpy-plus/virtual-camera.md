# 将单台投屏作为摄像头

[Windows 工单 #647](https://github.com/MonsterXia/scrcpy-plus/issues/647) · [macOS 工单 #648](https://github.com/MonsterXia/scrcpy-plus/issues/648) · [多端投屏](integration.md)

桌面包不安装相机。Windows 11 x64 和 macOS 13 起需要另行部署对应平台的可选组件，系统授权和真实会议软件兼容性仍待验收。请先用无敏感内容的投屏测试。

## 选源与停止

1. 打开「多端投屏」，启动一台或多台设备。可用独立或合并布局。无线 Android 和模拟器投屏不接入该画面通道。
2. 在「投屏会话」点击「虚拟摄像头」。选中一台正在运行的设备，核对名称和平台。**所有能访问这台摄像头的应用都可能看到这台设备的完整画面，含本地裁剪隐藏的区域**。确认后勾选同意，点击「开始共享」。改选会清空同意。
3. 等到共享指示出现后，在会议软件的相机列表中选择名称以 Scrcpy Plus 开头的来源。Windows 会附加 Windows Virtual Camera。macOS 选择 Scrcpy Plus Camera。若列表未刷新，重新打开会议软件的设备设置。画面应保持原方向，等比缩放，空白处填黑。没有声音、桌面、工具栏、其他分栏或摄像头叠字。
4. 点击主窗口或来源投屏的「停止摄像头共享」。关闭对话框、最小化或隐藏主窗口、退出程序也会停止。切换设备必须先停止，再选择和同意。断线、换连接或重启不会恢复共享。摄像头无法删除会议软件已缓存或录制的画面。

组件不可用时核实下面的部署条件。拒绝访问时检查 Windows「设置 → 隐私和安全性 → 摄像头」及组织的访问策略。占用时结束其他输出会话或关闭独占使用者。无法确认停止时先关闭接收视频的应用，检查组件后再试。不要通过关闭系统保护排查。

## Windows 独立构建

在 Windows 11 x64、Visual Studio 2022 C++ 工具和 Windows SDK 10.0.26100.0 的 **x64 Native Tools Command Prompt** 中，从仓库根运行以下命令。选择新建的专用输出目录。

```bat
native\virtual-camera\windows\build.cmd .device-regression\camera-win
```

[构建脚本](../../native/virtual-camera/windows/build.cmd)以 C++17、静态运行库、警告视为错误编译四个目标。它只执行测试程序，不启动 CameraHost.exe，不注册 DLL，不安装设备。

| 目标 | 用途 |
| --- | --- |
| CameraSource.dll | Windows Frame Server 加载的 COM 视频源。单路 YUY2，640 × 360，15 fps，使用 Media Foundation 分配缓冲区和调度采样 |
| CameraHost.exe | 桌面主进程启动的会话助手。检查本机组件，启用当前用户的临时摄像头，传帧，停止并移除 |
| source-test.exe | 从绝对路径直接加载本次编译的 DLL，用合成色块核对 COM 激活、样本、方向、清帧、隔离、重启和卸载 DLL |
| host-test.exe | 用真实匿名管道和相机替身检查完整帧、截断、停写、拒绝、占用、组件缺失、撤权和停止失败 |

仅在获得授权的独立环境中评估安装。管理员需要审核来源、满足签名和组织信任要求，使用受保护的 `%ProgramFiles%\Scrcpy Plus Camera` 目录部署 **CameraHost.exe** 和 **CameraSource.dll**。仅管理员可更改文件，Frame Server 需有读取和执行权。登记 64 位 COM 类 `HKLM\SOFTWARE\Classes\CLSID\{740928D2-4579-452F-8193-277F55CE9D4B}\InprocServer32`，默认值为 DLL 完整路径（REG_SZ），`ThreadingModel` 为 `Both`。没有自注册入口，无需安装驱动或常驻服务。若该类已被其他路径占用，应停止部署。卸载前停止输出，退出使用者并核实临时摄像头已经消失。管理员只移除仍指向本次安装的类注册和本组件文件。若系统仍持有 DLL，等正常释放后再清理。

## macOS 独立构建

在装有 Xcode 和 macOS SDK 的 Mac 上，从仓库根运行以下命令。选择尚不存在的输出目录。

```sh
bash native/virtual-camera/macos/build.sh .device-regression/camera-mac
```

[构建脚本](../../native/virtual-camera/macos/build.sh)按本机架构编译宿主和 [Core Media I/O 相机扩展](https://developer.apple.com/documentation/coremediaio/creating-a-camera-extension-with-core-media-i-o)，校验属性列表和中英文资源。在命令末尾加 `--universal` 可同时编译并校验 arm64 和 x86_64 两种架构。扩展位于 `Scrcpy Plus Camera.app/Contents/Library/SystemExtensions`。构建不提供发行签名，不启动宿主或扩展，只在本机架构运行两个测试程序。

[相机组件 CI](../../.github/workflows/virtual-camera-macos.yml) 在 Apple Silicon 和 Intel 两种 Mac 上分别运行。每个作业先核对 `uname -m`，再以 `--universal` 构建并在当前架构执行下列测试。检查日志时应在两个作业中都看到写入端和扩展测试通过。Intel 检查只针对独立相机组件，桌面应用仍按 arm64 发行。

- `WriterTest` 使用管道、合成帧和单槽队列检查方向、颜色、拒绝、撤权、忙碌、超时、EOF 和停止失败。
- `ExtensionTest` 在内存中把写入端生成的真实样本交给扩展帧缓存，验证首尾色块和停止时的黑帧，再检查写入者筛选、隔离拷贝、时间戳与迟到帧。测试替代签名核验和系统传输，不查询实际相机。

### 授权部署与移除

1. 默认的团队标识 `UNSIGNED00` 仅供编译检查。授权部署前由维护者通过 `CAMERA_TEAM_ID` 指定获批的十位开发团队标识重新构建，核对宿主 `com.monsterxia.scrcpyplus.camera` 和扩展 `com.monsterxia.scrcpyplus.camera.extension`。按 [Apple 验证要求](https://developer.apple.com/videos/play/wwdc2022/10022/?time=685)，宿主和扩展共用的应用组与 Mach 服务名均为 `<团队标识>.com.monsterxia.scrcpyplus.camera.extension`。用输出目录的 `Host.entitlements` 和 `Extension.entitlements` 逐一核对沙箱和授权配置。只有宿主声明安装扩展和访问相机的权限。由获授权的发布者准备匹配的描述文件和同团队签名，按分发渠道满足强化运行时及公证要求。不要通过关闭系统保护加载测试产物。
2. 管理员确认来源和权限后，将受保护的宿主放在 `/Applications/Scrcpy Plus Camera.app`，避免普通用户可替换其中的可执行文件。在「应用程序」打开它，点「启用」。如需替换旧扩展，先确认再按系统提示批准。等待[系统请求结果](https://developer.apple.com/documentation/systemextensions/ossystemextensionrequestdelegate)，如提示重启则完成重启。启用后未共享时相机仍可见，输出黑色。
3. 回到 Scrcpy Plus，按上文选源并同意。第一次共享时 macOS 可能询问相机权限。拒绝或撤销后，在「系统设置 → 隐私与安全性 → 相机」检查 Scrcpy Plus Camera、Scrcpy Plus 和会议软件各自的权限。写入端拒绝访问或失去授权后需重新启动共享。会议软件自身失去访问权时仍需主动停止共享，其他获准应用可能仍在接收。
4. 卸载时先停止共享，关闭接收应用，在独立宿主点「移除」并确认。按提示重启或等待系统确认移除。核实相机列表已无该来源后，退出并移除宿主。请求失败时保留宿主供重试。

## 画面通道

- 主窗口主文档通过 `virtualCamera` 发送状态、启动和停止请求。主进程按设备键、投屏 ID、GUI 所有权和连接代次固定唯一来源。只向该投屏文档的 `AutomationFrameSource` 请求已绘制的设备画布。换文档或连接会使在途帧失效。所选分栏也可以通过 `stopVirtualCamera` 停止。
- 投屏文档按已绘制的方向居中缩放到不透明画布。每帧 921,600 字节 RGBA，最多每秒 15 次，一次只等一帧。静态屏幕允许重复采样。读帧限时 500 毫秒。解码器重置时先送黑帧，超过 1.5 秒仍无画面则停止。
- 主进程只启动固定助手。助手通过标准输出发单字节状态，`R` 表示就绪，`A` 确认本帧，标准输入 EOF 表示停止，`C` 确认清理。拒绝、占用、缺失、不支持和错误分别为 `D B M U E`。启动限时 15 秒，每帧确认限时 1 秒，关闭超时后仅终止本次子进程。
- 助手已启动但尚未就绪时停止，主进程须收到 `RC`。有一帧待确认时须收到 `AC`，其余正常停止只收 `C`。回执缺失、顺序错误、多余字节或异常退出均显示失败。若撤权后清帧或停止也失败，助手优先返回 `E`，提示无法确认共享状态。
- 助手主动报告错误时，以单个错误码结束。Windows 的 [Start](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-imfvirtualcamera-start) 失败时只关闭本次相机对象并核对结果。此时对象可能指向已有相机，不能直接移除。若关闭也失败，助手返回 `E`。
- 两端助手每次等待读取下一帧的时限为 800 毫秒，与各自的缓存过期时间一致。即使管道保持打开，未在时限内读满一帧也会丢弃已收到的字节、请求清帧并停流。恢复后需要重新选源和同意。
- Windows 采用 [MFCreateVirtualCamera](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-mfcreatevirtualcamera) 的 Session 和 CurrentUser 参数。通过 [SendCameraProperty](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-imfvirtualcamera-sendcameraproperty) 向[自定义媒体源](https://learn.microsoft.com/en-us/windows-hardware/drivers/stream/frame-server-custom-media-source)发送只写属性。每个实例只保留一帧，停流清空，超过 800 毫秒未写入后下次采样输出黑色。停止时先请求清帧，留出两个采样周期，再调用 Stop、Remove、Shutdown。

- macOS 固定启动 `CameraHost --stream`。写入端检查系统相机授权，仅向指定 UID 的单个输出流提交 640 × 360、15 fps 的不透明 BGRA。启动时先送黑帧，队列取走后才请求投屏。逐帧复查授权。EOF 后再次送黑帧并停流。回执只能证明样本离开队列，会议软件是否显示需另验。
- 扩展通过 [CMIOExtensionClient.signingID](https://developer.apple.com/documentation/coremediaio/cmioextensionclient/signingid) 与 [SecCodeCheckValidity](https://developer.apple.com/documentation/security/seccodecheckvalidity(_:_:_:)) 核验宿主及团队，一次只接受一个写入者。仅复制有效像素并按原始时间戳检查时效。写入者停止或断开时清空，超过 800 毫秒未更新时下次采样送黑帧。新会话丢弃旧回调。

## 分层验收

运行 `node --test test/virtual-camera*.test.cjs test/automation-frame-source.test.cjs test/automation-controller.test.cjs` 核对来源、方向、背压、迟到帧、真实子进程管道和 macOS 权限声明。完成桌面构建后运行 [Electron 验收](../../.agents/skills/verify-scrcpy-plus/features/virtual-camera.md)，分别检查英文浅色独立布局和中文深色合并布局。测试的设备与外部相机进程均为模拟。Windows 上的 macOS 界面场景也会模拟平台。

仍需在授权环境中复核签名与安装、系统拒绝和允许、实际帧服务器的大帧传输、会议软件枚举和横竖屏预览。用两台不同色块的投屏及带标记的桌面核对只出现所选画面。检查占用、撤权、物理断开、异常退出、停止、重新启动、注销重登和卸载，分开记录系统来源状态与客户端缓存。未在上述环境验收前保留工单。
