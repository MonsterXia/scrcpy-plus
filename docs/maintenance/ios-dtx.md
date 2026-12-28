# USB iOS 的 Instruments DTX 会话

2026-12-12，基线 `e0779695`，候选分支 `codex/mit-dtx-instruments`。独立实现的会话及离线回归见 `37cbcc02`。工作区和 Runner 已接入同一会话实现，锁文件、根许可和原始第三方声明保留。

## 接入

[进程命令](../../native/ios-device/instruments.py)继续负责进程列表、启动选项、PID 复核和信号。会话接收已选定的设备提供方，退出时只关闭自己的服务流。

```python
from dtx_connection import DvtProvider
from instruments import ProcessChannel, running_processes

async with DvtProvider(provider) as dvt:
    rows = await running_processes(dvt.dtx)
    process = await ProcessChannel.open(dvt.dtx)
```

- 已在 [workspace.py](../../native/ios-device/workspace.py) 的 `process_rows`、`control_app` 和 [device.py](../../native/ios-device/device.py) 的 `start_runner` 中替换 `DvtProvider` 的局部导入。原有测试的模拟路径同步更新。保持设备选择、用户应用检查、17.0–17.3 的 USB 限制、iOS 26 的 CoreDevice 启动分支和 Runner 身份复核。
- [dtx_connection.py](../../native/ios-device/dtx_connection.py)、[dtx_wire.py](../../native/ios-device/dtx_wire.py)、[dtx_archive.py](../../native/ios-device/dtx_archive.py) 均已纳入[构建缓存输入与声明核对](../../script/build-ios-provisioning.mjs)。[冻结规则](../../native/ios-device/ios-device.spec)排除旧的 DTX、DVT、相关代理和 CoreDevice 封装。
- 现有 RSD 通过 `start_lockdown_service_without_checkin` 打开 `com.apple.instruments.dtservicehub`，首包即 DTX。iOS 14 起的直连 lockdown 使用 `start_lockdown_service` 和 `com.apple.instruments.remoteserver.DVTSecureSocketProxy`。更早的 `remoteserver` 由[已配对 USB 提供方](ios-developer-lockdown.md#旧版-instruments-启动握手)通过同一服务接口完成握手，交给 DTX 已认证的流。配对、挂载、隧道和 CoreDevice 均在此会话之外。

## 协议与独立实现依据

[REcon 2018 的 Instruments Server 报告](https://recon.cx/2018/montreal/schedule/system/event_attachments/attachments/000/000/043/original/RECON-MTL-2018-Discovering_the_iOS_Instruments_Server.pdf)提供消息布局和通道请求样本。[go-ios 的公开协议类型说明](https://pkg.go.dev/github.com/danielpaulus/go-ios/ios/dtx_codec)用于核对首片、应答类型和辅助参数。[DTX 协议说明](https://doronz88.github.io/pymobiledevice3/master/internals/dtx-development/)用于核对字段宽度、通道符号及关闭压缩的协商。具体选择器、实参和错误映射取自仓内调用及下列离线行为对照。新模块独立编写，没有移植这些项目的源码或引入新的发行包。

用锁定版 `pymobiledevice3==11.57.1` 和候选分别运行仓内进程命令。提供方返回内存流，模拟对端解析请求并回送能力、开通道确认、列表和 PID。按顺序核对了 8 帧，包括能力交换、两次开通道、列进程、普通启动、Runner 后台恢复、查 PID 及发送信号。消息号、通道、应答要求、选择器、参数类型及解码值一致。开通道编号使用原始 int32，信号和 PID 使用归档整数。新归档包含 `NSObject` 父类信息，字节长度允许不同。对照没有连接设备。

[会话测试](../../native/ios-device/test_dtx_connection.py)中的两段二进制样本由本机 Foundation 的 `NSKeyedArchiver.archivedData(withRootObject:requiringSecureCoding:)` 生成。第一段为带日期、布尔值和中文名的单行进程列表，第二段为带 `NSUnderlyingError` 的两层 `NSError`。后者验证 Runner 仍能识别 `developer-trust`。反向用 Foundation 的 `NSKeyedUnarchiver` 和字符串、数组、字典、数字类白名单读取候选生成的选择器、启动参数、能力字典及两个整数，均能解开。

## 资源与失败边界

- 通道 0 握手后再开业务通道。一次会话最多开 64 个通道，同时等待 32 个请求。一个读取任务按消息号和通道匹配应答。取消后不复用消息号，迟到回复不能完成后续请求。写入后取消不撤销设备端已收到的操作，也不会自动重试。
- [报文实现](../../native/ios-device/dtx_wire.py)只发送不超过 64 KiB 的单片请求，接收支持交错分片和声明后的乱序片。单条及正在重组的声明总量上限为 16 MiB，同时最多保留 8 组，每组最多 4,096 片。拒绝重复片、长度不符和压缩报文。只解码控制通知需要的辅助参数。进程输出等回调按需确认，不向上层转发。
- 归档只接受有界的二进制 keyed archive，限制对象表、引用次数、读取量及 48 层递归。仅处理进程接口所需的 Foundation 数据类型，不按对端类型名动态加载类。[进程常驻内存](ios-performance.md) 使用专用 Sysmontap 通道读取一次指标，仅在该通道的进程表中接受整数 PID 键。没有通用 Instruments 性能采集、压缩、代理通道或 XCTest 支持。
- 建连和握手共限 10 秒，单次调用限 30 秒，外层较短的超时仍生效。流中断使全部等待者收到连接错误。协议错误、对端取消通道或写失败会关闭会话。远端调用错误保留 `NSError` 链。服务错误继承 `OSError`，便于现有进程读取走只读 PidList 降级。启动和终止不会触发降级写操作。

## 定向复验

macOS 27.2.1 arm64、Python 3.13.9。在仓库根目录用助手环境执行，`-S` 禁用第三方包。早期独立批次 25 项通过，`a29fa69a` 复审时为 26 项，涵盖两类提供方、旧 TLS 参数、握手失败、进程命令、错误链、断连、取消、并发和[异常输入](../../native/ios-device/test_dtx_wire.py)。本机成对套接字送入 1,500 条模拟记录，归档 190,820 字节，含声明共 13 片，逐项核对返回值和流结束。

```sh
python -B -S -X dev -W error -m unittest discover -s native/ios-device -p 'test_dtx*.py'
```

另在 `native/ios-device` 下使用已有依赖复跑以下两组测试，分别通过 10 项和 8 项。这些原有用例仍模拟基线入口，只用于核对调用契约。

```sh
python -B -m unittest test_device.RunnerLaunchTests
python -B -m unittest test_workspace.DeviceWorkspaceTests -k process -k test_launch -k test_ios_17
```

## 接入与实物核对

基于 [#335](https://github.com/MonsterXia/scrcpy-plus/pull/335) 的配对 USB 隧道，把上述会话与 [iOS 26 启动封装](ios-core-launch.md)接到工作区和 Runner。两个调用方同时切换并重建冻结助手。原来只为上游 DVT 服务加载的辅助模块同步退出。保留原有的移动镜像、RSD、RemoteXPC 与用户态 TCP 依赖。

- macOS 27.2.1 arm64、Python 3.13.9、PyInstaller 6.22.3。使用[生产规则](../../native/ios-device/ios-device.spec)在独立空目录重建。助手 SHA-256 为 `9a4bc5d57bbf73be44c2c709cd23af5d8cbc7b2726c8c6177cde165493a7035f`，PYZ 为 `4a9c296b72fa7a19bfde0b68755372a187672140dc7d2325cb01e1f4cb09dc1c`，Python notices 为 `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6`。
- 检查内嵌 PYZ、base_library.zip、散装源码、元数据和 notices。PYZ 2,722 个模块、pymobiledevice3 散装源码 96 份、元数据 83 份。4 个新增运行模块都在 PYZ。旧 DTX、DVT、CoreDevice 子包及旧 DTX 代理均已退出。仍有 [6 个受限导入根](ios-usb-rsd.md#实测与复验)，本批不切换包级许可。
- 已配对 iOS 27.2.1 USB 真机。直接用新 DTX 查询到 535 个进程。冻结助手首次外部探针 35 秒超时，原因未确定。只延长外部观测窗口，未改产品超时。再次连续调用两次 `--workspace` 的 `processes`，分别约 3.4 秒、3.0 秒，均正常结束并返回 534 行，3 行具有用户应用标识，确认未走只读降级。审查修正后重新冻结，连续两次读取各 535 行，均有 3 行用户应用绑定，耗时 25.03 秒及 1.99 秒。普通启动 Safari 返回成功。未保存设备标识和进程正文。
- 在 `native/ios-device` 运行构建 venv 的 `python -m unittest discover`，163 项通过。根目录执行 `node --test test/ios-*.test.cjs test/automation-ios-tools.test.cjs test/release-pack.test.cjs test/release-workflows.test.cjs`，129 项通过。构建结果对应当前运行源码，签名器材料由另一批独立核验。
- 同一用户的助手以小写 UDID 的 SHA-256 区分设备，在 macOS 用户 Application Support 或 Windows LocalAppData 的 `Scrcpy Plus/runner-locks` 目录持有系统文件锁。恢复和确认重启共用该锁，直到观察到结果或退出。并发请求返回 `busy`，只读检查不受影响。锁文件保留，取消或进程退出释放持锁状态。外部进程仍可改变设备状态，启动前继续检查目标身份。
- DTX 载荷长度和标志按独立字段解析。仓内启动器和 DTX 共同从结构化拒绝信息识别锁屏、开发者信任，保留原始错误在助手内部。自动化已派发写入仍报告结果未知，不自动重试。放宽的是合成对端测试的死锁保护上限，产品时限不变。
- 尚需验证 iOS 26 CoreDevice 真机、旧系统直连、Runner 重启、真实终止、拒绝与锁屏、断线重连、Windows 和双平台安装版。回退时恢复工作区及 Runner 的旧调用、模拟路径、构建摘要、声明和冻结规则后重建。
