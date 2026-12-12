# iOS 26 CoreDevice 启动（2026-12-12）

基线 `e0779695`。仅替换 [Runner 启动](../../native/ios-device/device.py) 和 [工作区应用启动](../../native/ios-device/workspace.py) 在 iOS 26 上的 CoreDevice 调用。[core_launch.py](../../native/ios-device/core_launch.py) 借用调用方选定的 RSD，独立构造启动请求，检查回复并关闭本次服务连接。隧道和挂载仍由原调用方管理。终止进程和其他系统版本的启动走[仓内 DTX 会话](ios-dtx.md)。

## 来源与契约

- [RemoteXPC 公开握手样例](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)列出 `com.apple.coredevice.appservice` 及能力 `com.apple.coredevice.feature.launchapplication`。公开的[启动拒绝样例](https://developer.apple.com/forums/thread/821989)展示了 10002 与下层 Security 错误。错误码取舍沿用本仓 `device.core_launch_error` 和既有测试。
- 对[锁定依赖](../../native/ios-device/requirements.lock)中 11.57.1 的公开启动接口做离线行为对照。用模拟 RSD、RemoteXPC 记录服务名、能力、请求和清理顺序，返回合成的 `CoreDevice.output`。新旧请求分别用真实 XPC 编解码器往返，校验并去除两个随机 UUID 后逐字段比较值及类型。工作区、Runner 首启和替换三组均一致。仅以协议字段和接口行为为依据，未移植旧服务实现或改动许可。
- DDI 协议值 2 和版本分量数均用有符号 64 位整数，`629.3` 两个分量用无符号 64 位整数。每次请求生成独立的设备与调用 UUID，应用按精确 bundle 指定。空平台选项编码为 XML plist。封装不打开标准流，不处理安装、枚举、文件和媒体。

| 入口 | 启动与失败契约 |
| --- | --- |
| 工作区 `launch` | 使用已查到的 bundle，环境为空，`terminateExisting=false`。无法归类的拒绝或无有效输出报 `launch-failed`，超时与连接重置沿用工作区映射。失败不改走 DVT。 |
| Runner `start` | 传入 `USE_IP=127.0.0.1` 和 `USE_PORT=8100`，保留原进程。启动应答后继续探测 WDA 就绪。 |
| Runner `recover`、`restart` | 沿用恢复前的重复探测。显式重启在连接和能力检查后、写入前复核 bundle、Runner 和会话。目标变化或已空闲时不发送。需要替换时传入相同环境和 `terminateExisting=true`，显式重启还需等到新的 Runner 身份。 |
| 拒绝、取消和断连 | Runner 和工作区都解析最多 8 层错误，识别 `developer-trust` 和 `device-locked`。Runner 对其余 10002 拒绝报 `launch-failed`。结构化错误不原样输出。单次写入丢失应答也不重试。连接建立失败、提前返回、取消和异常均尝试关闭本次连接。已有异常时保留首个错误，正常返回时的关闭错误向外传播。 |

## 无设备验证

macOS arm64，Python 3.13.9。以下命令在已安装锁定依赖的环境中执行。早期独立批次正常和屏蔽旧子包两次均通过 58 项，`a29fa69a` 复审时组合为 61 项，其中[直接契约测试](../../native/ios-device/test_core_launch.py) 8 项。测试用合成 RSD 服务清单驱动真实服务发现类，在连接、收发和关闭处使用替身，覆盖能力缺失、拒绝、损坏回复、取消、关闭异常和不重发。[Runner 测试](../../native/ios-device/test_device.py)及[工作区测试](../../native/ios-device/test_workspace.py)核对实际交给传输层的请求和调用方行为。

```sh
cd native/ios-device
python -B -m unittest test_core_launch test_device test_workspace
python -B - <<'PY'
import sys
import unittest
sys.modules['pymobiledevice3.remote.core_device'] = None
suite = unittest.defaultTestLoader.loadTestsFromNames(['test_core_launch', 'test_device', 'test_workspace'])
result = unittest.TextTestRunner().run(suite)
assert not any(k.startswith('pymobiledevice3.remote.core_device') and v is not None
               for k, v in sys.modules.items())
sys.exit(not result.wasSuccessful())
PY
```

## 冻结集成

`core_launch.py` 已纳入[构建指纹](../../script/build-ios-provisioning.mjs)和[缓存测试夹具](../../test/ios-build-cache.test.cjs)。[冻结规则](../../native/ios-device/ios-device.spec)已排除整个 `pymobiledevice3.remote.core_device` 目录。[RemoteXPC 接入](ios-xpc-route.md)后，普通启动使用仓内传输和整数类型，冷挂载继续保留 `remote.xpc_message`、`remotexpc` 和 `remote_service_discovery`。原有依赖的元数据和声明仍保留。[冻结测试](../../native/ios-device/test_frozen_payload.py)覆盖 PYZ、散装源码及字节码残留。

[集成验证与回退](ios-dtx.md#接入与实物核对)记录了 macOS 助手和 iOS 27 的 DTX 真机结果。此设备不走 iOS 26 启动入口。仍需用 iOS 26 真机验证普通应用前置、Runner 首启、恢复、确认重启及断连。
