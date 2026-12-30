# 将单台投屏作为摄像头

[Windows 工单 #647](https://github.com/MonsterXia/scrcpy-plus/issues/647) · [多端投屏](integration.md)

桌面包不安装相机。Windows 11 x64 需要另行部署下述可选组件，系统授权和真实会议软件兼容性仍待验收。请先用无敏感内容的投屏测试。

## 选源与停止

1. 打开「多端投屏」，启动一台或多台设备。可用独立或合并布局。无线 Android 和模拟器投屏不接入该画面通道。
2. 在「投屏会话」点击「虚拟摄像头」。选中一台正在运行的设备，核对名称和平台。**所有能访问这台摄像头的应用都可能看到这台设备的完整画面，含本地裁剪隐藏的区域**。确认后勾选同意，点击「开始共享」。改选会清空同意。
3. 等到共享指示出现后，在会议软件的相机列表中选择名称以 Scrcpy Plus 开头的来源。系统会附加 Windows Virtual Camera。若列表未刷新，重新打开会议软件的设备设置。画面应保持原方向，等比缩放，空白处填黑。没有声音、桌面、工具栏、其他分栏或摄像头叠字。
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
| host-test.exe | 使用替身调用系统边界，检查完整帧、截断、拒绝、占用、组件缺失、撤权和停止失败 |

仅在获得授权的独立环境中评估安装。管理员需要审核来源、满足签名和组织信任要求，使用受保护的 `%ProgramFiles%\Scrcpy Plus Camera` 目录部署 **CameraHost.exe** 和 **CameraSource.dll**。仅管理员可更改文件，Frame Server 需有读取和执行权。登记 64 位 COM 类 `HKLM\SOFTWARE\Classes\CLSID\{740928D2-4579-452F-8193-277F55CE9D4B}\InprocServer32`，默认值为 DLL 完整路径（REG_SZ），`ThreadingModel` 为 `Both`。没有自注册入口，无需安装驱动或常驻服务。若该类已被其他路径占用，应停止部署。卸载前停止输出，退出使用者并核实临时摄像头已经消失。管理员只移除仍指向本次安装的类注册和本组件文件。若系统仍持有 DLL，等正常释放后再清理。

## 画面通道

- 主窗口主文档通过 `virtualCamera` 发送状态、启动和停止请求。主进程按设备键、投屏 ID、GUI 所有权和连接代次固定唯一来源。只向该投屏文档的 `AutomationFrameSource` 请求已绘制的设备画布。换文档或连接会使在途帧失效。所选分栏也可以通过 `stopVirtualCamera` 停止。
- 投屏文档按已绘制的方向居中缩放到不透明画布。每帧 921,600 字节 RGBA，最多每秒 15 次，一次只等一帧。静态屏幕允许重复采样。读帧限时 500 毫秒。解码器重置时先送黑帧，超过 1.5 秒仍无画面则停止。
- 主进程只启动固定助手。助手通过标准输出发单字节状态，`R` 表示就绪，`A` 确认本帧，标准输入 EOF 表示停止，`C` 确认清理。拒绝、占用、缺失、不支持和错误分别为 `D B M U E`。启动限时 15 秒，每帧确认限时 1 秒，关闭超时后仅终止本次子进程。异常退出或缺少清理回执显示失败。
- Windows 采用 [MFCreateVirtualCamera](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-mfcreatevirtualcamera) 的 Session 和 CurrentUser 参数。通过 [SendCameraProperty](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-imfvirtualcamera-sendcameraproperty) 向[自定义媒体源](https://learn.microsoft.com/en-us/windows-hardware/drivers/stream/frame-server-custom-media-source)发送只写属性。每个实例只保留一帧，停流清空，超过 800 毫秒未写入后下次采样输出黑色。停止时先请求清帧，留出两个采样周期，再调用 Stop、Remove、Shutdown。

## 分层验收

运行 `node --test test/virtual-camera.test.cjs test/automation-frame-source.test.cjs test/automation-controller.test.cjs` 核对来源、方向、背压、迟到帧和真实子进程管道。完成桌面构建后运行 [Electron 验收](../../.agents/skills/verify-scrcpy-plus/features/virtual-camera.md)，分别检查英文浅色独立布局和中文深色合并布局。测试的设备与外部相机进程均为模拟。

仍需在授权环境中复核签名与安装、系统拒绝和允许、实际帧服务器的大帧传输、会议软件枚举和横竖屏预览。用两台不同色块的投屏及带标记的桌面核对只出现所选画面。检查占用、撤权、物理断开、异常退出、停止、重新启动、注销重登和卸载，分开记录系统来源状态与客户端缓存。未在上述环境验收前保留工单。
