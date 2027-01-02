# USB iPhone 进程常驻内存

[工单 #541](https://github.com/MonsterXia/scrcpy-plus/issues/541) 的首个指标是 Instruments Sysmontap 提供的进程常驻内存。选择已就绪的 USB iPhone，进入「进程」，在可核实的用户应用行点击「开始采样」。曲线显示最近 120 条读数，滑块可查看本地读取时间和读数。暂停或停止后仍可回看。恢复时断开曲线，重新开始或切换进程会清空旧记录。刷新、离页和断连会取消读取。

## 指标依据

只参考以下固定版本的协议定义和公开数据，运行时没有引入额外设备库。

- [pymobiledevice3 的设备属性查询](https://github.com/doronz88/pymobiledevice3/blob/67f023e67ac524a0027c39a2f2df1fd0803f3c33/pymobiledevice3/services/dvt/instruments/device_info.py#L205-L223) 和 [Sysmontap 配置及解码](https://github.com/doronz88/pymobiledevice3/blob/67f023e67ac524a0027c39a2f2df1fd0803f3c33/pymobiledevice3/services/dvt/instruments/sysmontap.py#L38-L96) 给出指标发现方式及按请求列顺序解码的约定。[同版 CLI 字节字段](https://github.com/doronz88/pymobiledevice3/blob/67f023e67ac524a0027c39a2f2df1fd0803f3c33/pymobiledevice3/cli/developer/dvt/sysmon/process.py#L40-L56) 区分 `memResidentSize` 和 `physFootprint`。这里只将前者除以 1,048,576 显示为 MiB。
- [Tap 收发](https://github.com/doronz88/pymobiledevice3/blob/67f023e67ac524a0027c39a2f2df1fd0803f3c33/pymobiledevice3/services/dvt/instruments/tap.py#L23-L74) 及 [DTX 反向通道](https://github.com/doronz88/pymobiledevice3/blob/67f023e67ac524a0027c39a2f2df1fd0803f3c33/pymobiledevice3/dtx/_reader.py#L181-L186) 说明无应答控制请求与异步通知的处理。配置采样和推送间隔均为一秒。每次只取一帧有效的进程表，之后发送停止并关闭专用会话。含启动和释放开销，实际点间距会大于一秒。
- [idb 公开解码转录](https://github.com/dkw72n/idb/blob/9a4350330e9076adac8f6a68f206c4b1b45df5a5/README.md#L173-L251) 可对照整数 PID 键、进程列声明和后续省略声明的帧。示例 PID 144 的常驻内存为 1,900,544 字节，即 1.8125 MiB。仓内测试只取这个数值作为量纲示例，重新构造最小两列输入。未获得该次抓取的原始二进制帧。

## 读取边界

1. [进程页](../../src/renderer/main/components/ios/IosDeviceTools.tsx) 显式请求带采样信息的进程列表。一般自动化列表不会额外返回 USB 连接编号和启动时间。只有开发者服务返回的进程绑定到已安装用户应用并带有效启动时间，才开放采样。无法建立信任时不访问进程。iOS 17.0 至 17.3 受现有 USB 通道限制。降级列表只按 PID 和名称展示。
2. [工作区助手](../../native/ios-device/workspace.py) 复用已配对 USB 路径，每个读数绑定原连接的 DeviceID 和设备标识。重新查询用户包类型及标识。在同一 Instruments 会话中，[采样器](../../native/ios-device/instruments.py) 前后核对唯一 PID、包标识和启动时间。只请求 `pid` 与 `memResidentSize`，表键须与行内 PID 一致。缺字段、错列、归属变化或无权限均停止采样。不会以整机数据、内存占用估计或零代填。
3. [DTX 会话](../../native/ios-device/dtx_connection.py) 仅在对应反向通道消费推送。等待指标限时 6 秒。助手只回传所选进程的字节数，不写入配置。每次读取完成一秒后再请求下一次。取消沿原有工作区请求 ID 关闭子进程输入，助手退出时关闭服务。无需 WDA，不挂载开发者镜像、不安装组件或更改配对与开发者设置。
4. [主进程](../../src/main/lib/devices/ios-workspace.ts) 将采样列表和读数绑定到当前 USB DeviceID，在启动助手和交付结果时复核。同一部手机若在两次发现之间拔插，设备标识可能不变。发现连接编号已变时会取消旧请求，丢弃迟到的结果。进程启动标识中的连接编号也必须匹配。
5. 若系统版本或开发者服务限制采样，备用进程列表没有有效行或只返回通用错误 `device-error` 时，进程页仍显示已知限制。备用查询明确提示锁屏、未信任、断连或超时时，优先显示该提示。若首次查询断连或超时，备用查询又只返回通用错误，则保留首次查询的断连或超时提示。普通自动化列表保留原有行为。

## 离线复验与待验项

运行 `cargo build --release --locked --manifest-path native/ios-usb-stream/Cargo.toml` 后，在 `native/ios-device` 执行 `python -B -m unittest test_dtx_connection test_dtx_wire test_workspace test_developer_lockdown test_usb_stream`。完成桌面三个构建及 Doctor 后，执行 `node script/check-ios-performance.cjs`，使用临时配置、回环 HDC 和模拟发现及工作区 IPC。

2026-12-28 在 Windows x64 上使用 Node 22.22.2 和 Python 3.13.5。USB 流库和助手源码导入审计通过。首次 Python 环境缺少 hyperframe，直接从锁定版本 6.1.0 的 wheel 读取依赖后，上述 131 项均通过。覆盖 Foundation 进程列表、构造的 DTX 通知、错列、缺值、PID 复用、超时停止、迟到消息和 USB 中断。工作区 IPC、设备文件与日志、Android 趋势、调试工作区及 iOS 构建缓存定向测试通过 94 项，跳过 2 项 macOS 框架符号链接测试。首次模拟断连发现助手正常返回可能覆盖取消状态，已在主进程返回前复核取消和 USB 就绪状态并复验。

Electron 45 英文浅色 1120×780、简体中文深色 960×780 均验证了 12.5 和 37.5 MiB 的模拟读数、键盘回看、恢复后的零值、同名进程切换、权限拒绝及模拟 iOS 17.3 受限提示。两轮分别在暂停、停止、切换目标、拒绝目标切换、离页和断连时取消 6 次在途读取，均无意外 HDC 命令，正常退出并清理临时目录。截图及无障碍快照各 14 份。桌面测试在 IPC 边界模拟数据，Python 测试通过内存流独立验证协议。

独立审查发现短暂停后也会显示「采样间隔过长」。已区分主动恢复和实际长间隔。重建后用上述双语流程确认恢复时曲线分段，间隔未超过 5 秒时不出现长间隔提示。

### 2026-12-29 同设备重连与空列表

在 Windows x64 上用 Node 22.22.2、Python 3.13.5 和模拟输入复现了两处问题。旧版在两次发现之间重连时会交付旧进程列表或内存读数。开发者服务不可用且备用进程列表为空或没有有效行时，界面会丢失限制原因。

修复后，离线构建 USB 流库、助手源码导入审计和上面的 132 项 Python 测试通过。运行 `node --test --test-concurrency=1 test/ios-workspace-ipc.test.cjs test/ios-device-files.test.cjs test/ios-device-logs.test.cjs test/ios-build-cache.test.cjs test/debug-workspaces.test.cjs test/android-performance.test.cjs`，100 项通过，2 项 macOS 框架符号链接测试跳过。覆盖同一设备连接编号变化、迟到成功、旧标识拒绝、新连接重新采样及普通列表兼容。类型检查、lint、双语词条、桌面三个构建和 Doctor 通过。

再次运行 `node script/check-ios-performance.cjs`。英文浅色和简体中文深色各完成 10 个场景。模拟同一设备直接重连后，旧曲线消失，新进程可选。备用列表无有效行时分别显示 USB 版本限制和开发者服务权限提示。每种语言取消 7 次在途读取，退出时无待处理读取和意外设备命令，临时目录已清理。留存本地截图及无障碍快照各 20 份。

仍需在获授权的 USB iPhone 上记录系统版本、可用属性、原始列与应用读数对照、采样开销、切换进程、暂停恢复、停止、拔插释放及同设备重连。保留脱敏的选中行和时间范围，避免记录其他进程、设备标识或配对材料。尚未验证 Windows 或 macOS 安装包对实际开发者服务的兼容性。
