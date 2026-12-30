# Android Studio 模拟器投屏

先在 Android Studio 的 Device Manager 启动 AVD，等待 Android 进入桌面。Scrcpy Plus 只查看本机已有的 ADB 服务，不启动模拟器或管理 ADB 服务。

1. 打开「多端投屏」，刷新设备。核对「Android · 模拟器」后面的实例编号，例如 `emulator-5554`。两台设备的型号可以相同，编号应不同。普通回环端口不会显示为模拟器。
2. 在已就绪的实例行点「开始投屏」。画面出现后可点击、滚动、发送按键和文字。向设备发送文字可能替换模拟器剪贴板内容。
3. 打开另一台实例。每个窗口标题包含 AVD 和实例编号。关闭其中一扇窗口或在对应行点「停止」，另一台继续投屏，两个 AVD 和原 ADB 服务继续运行。
4. 实例重启、断开或编号复用时，旧会话失效。若仍显示旧窗口，先关闭它。刷新并核对当前编号，再手动启动。不会转向同名设备、USB 真机或无线端点。

如果行显示离线、未授权或冲突，请在 Android Studio 中检查实例，并用本机 `adb devices -l` 核对状态和传输编号。ADB 列表不可用或无法持续监测连接时，请等待服务恢复再刷新。模拟器使用独立投屏窗口，也可[参加多设备工作流](automation/workflows.md#选择本机-android-模拟器)。不使用设备档案、自动投屏、普通设备批量启动、合并布局、安装、录制或声音转发。

## 连接与失效

[本机 ADB 客户端](../../src/main/lib/devices/androidServer.ts) 只访问 `127.0.0.1:5037` 上已有的服务。从 `host:devices-l` 识别 `emulator-<端口号>`，排除带 USB 标记的行。序列号或 transport ID 存在冲突时禁止启动。不会探测任何模拟器端口，也不会按型号推断来源。

[Android 设备层](../../src/main/lib/devices/android.ts) 给每次可核实的连续连接分配临时代次。每个就绪的模拟器用一条只读 `host:track-devices-l` 连接监测变更，即使尚未打开投屏也能识别 ADB 服务重启。失去监测、描述变化、授权丢失或传输改变会撤销旧代次及其控制通道。若服务既未上报断开，所有标识也未变化，仅靠 ADB 无法判断底层是否被替换。

主窗口通过 `temporaryAndroid` 获取可选行，使用 `openTemporaryAndroidMirror(key, attachment)` 复查后按传输编号启动。USB 工具和自动恢复路径不使用这些行。停止投屏只关闭本次投屏的资源。

### 工作流选择的有效期

每次连续监测的模拟器连接都有一个独立的 `workflowKey`。桌面选择、CLI 和 MCP 共用这个临时标识。它包含可读的实例编号和本次连接的随机后缀。应用或 ADB 服务重启、实例断开或编号复用后，请重新列出实例并明确选择。旧标识不会转向新连接，也不能授权自动重跑、保存组合或读取历史画面。

[工作流入口](../../src/main/automation/workflowDevices.ts)将模拟器与普通设备分开，只允许工作流租用会话、读取画面、执行脚本输入，以及读取脚本所需的应用与界面信息和启动应用。无线端点不进入这份清单。工作流可复用用户已打开的对应投屏，手动输入会中断该实例的脚本控制。

## 复查

- [协议测试](../../test/android-local-server.test.cjs)通过回环服务核对清单解析、传输冲突、监测通道关闭和所用 ADB 命令。
- [会话测试](../../test/plus-devices.test.cjs)模拟同名双实例与 USB 并存，检查编号复用时排队输入失效、旧代次拒绝启动和另一实例继续收取输入。
- [工作流测试](../../test/automation-workflow-emulator.test.cjs)核对来源、可用操作、排队和历史重试边界。[多入口回归](../../test/automation-workflow-run.test.cjs)覆盖两个模拟实例和一台模拟 USB 的混跑。
- [界面测试](../../test/wireless-android-workspace.test.cjs)核对中英文来源和独立行选择。
