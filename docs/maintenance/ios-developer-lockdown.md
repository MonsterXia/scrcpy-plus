# iOS 开发者服务的已配对 USB 连接

2026-12-12，从 `94973528` 建立 `codex/mit-developer-route`，挑入 `6628f179` 的[配对连接](../../native/ios-device/developer_lockdown.py)和 `6073ac6f` 的[RSD 会话](ios-rsd-session.md)。[工作区](../../native/ios-device/workspace.py)的进程列表、启动、终止和 [Runner](../../native/ios-device/device.py) 的启动已接入。独立实现的原基线为 `e0779695`。

## 调用与适用范围

```python
from developer_lockdown import developer_device
from usb_services import InstallationProxy, PlistService

async with developer_device(udid) as lockdown:
    async with await lockdown.start_lockdown_service('com.apple.mobile.installation_proxy') as stream:
        apps = await InstallationProxy(PlistService((stream.reader, stream.writer))).lookup(options)
```

| 调用方 | 集成方式 |
| --- | --- |
| 工作区 `operate` | 在进程列表、启动和终止共用的 USB 入口用 `async with developer_device(request['udid']) as lockdown`。沿用 `process_apps` 的精确应用查询和写入前校验。 |
| iOS 14 之前 | [旧版 Instruments 启动握手](#旧版-instruments-启动握手)与版本查询、安装代理共用同一次配对选择。只在指定的旧服务完成认证后交给 DTX。 |
| iOS 14–16 | 与 `37cbcc02` 的仓内 `dtx_connection.DvtProvider` 一起接入。它通过 `start_lockdown_service` 打开 `com.apple.instruments.remoteserver.DVTSecureSocketProxy`，直接使用流的 reader 和 writer。旧库的 DvtProvider 会另取服务属性和证书文件，不能直接接入此对象。 |
| iOS 17 及以上的工作区 | 保持 `developer_provider` 对 17.0–17.3 的限制，只有只读 PID 降级。17.4 起把已选连接传给仓内 `usb_rsd(lockdown)`。Instruments 的 `dtservicehub` 由 RSD 提供。 |
| Runner 启动隧道 | [runner_rsd](../../native/ios-device/usb_rsd.py) 使用同一入口。iOS 17 以下直接交给 DTX。其余版本由 `usb_rsd` 核对 RSD 返回的 UDID，并在退出隧道后释放配对会话。 |

**镜像挂载仍有旧连接。** `device.operate` 在未确认已挂载时仍为旧 `auto_mount` 创建连接。本批不实现 DDI 挂载、个性化查询和上传。要求经 RSD 挂载的分支使用隧道内的旧 RSD 对象，挂载与启动只开一条隧道。

## 旧版 Instruments 启动握手

2026-12-12，`codex/mit-legacy-tls` 从 `89d8f004` 拆出，`codex/mit-legacy-on-route` 在 `ddcd4a7a` 上挑入 `7548020c`。原版读到低于 14 的系统版本后会关闭配对会话，再用旧 lockdown 连接相同设备。当前候选复用已核对设备证书的会话和 USB DeviceID。`developer_lockdown.py` 已移除旧 lockdown 导入。此处未修改配对记录、首次信任、构建或许可。

- 按 [go-ios 的公开握手说明](https://pkg.go.dev/github.com/danielpaulus/go-ios/ios#DeviceConnection.EnableSessionSslHandshakeOnly)和[仓内调用约定](../../native/ios-device/dtx_connection.py)独立实现。只对 iOS 14 之前的 `com.apple.instruments.remoteserver` 使用握手后直接传 DTX 的协议。控制会话和其他服务的 TLS 生命周期保持原样。
- [配对层](../../native/ios-device/usb_services.py)要求 `StartService` 明确返回布尔值 `EnableServiceSSL=true` 和有效端口。若返回服务名，还须与请求一致。复用 `PairedTLS` 的主机身份和设备证书 DER 比对。通过 [Python SSLObject 与 MemoryBIO](https://docs.python.org/3.13/library/ssl.html#memory-bio-support) 在 5 秒内逐条读取 TLS 记录，按 [RFC 5246 §6.2.3](https://www.rfc-editor.org/rfc/rfc5246#section-6.2.3) 限制密文片段长度。OpenSSL 验证握手，末条记录后的字节留给原 reader。
- 只接受以服务端 Finished 结束的 [TLS 1.2 完整握手](https://www.rfc-editor.org/rfc/rfc5246#section-7.3)。[TLS 1.3 的握手顺序](https://www.rfc-editor.org/rfc/rfc8446#section-2)允许客户端本地握手完成后才收到主机身份拒绝或[后续票据](https://www.rfc-editor.org/rfc/rfc8446#section-4.6)。目前没有额外的设备确认来界定此时的切换位置。此候选拒绝该组合、恢复会话和未明确要求 TLS 的旧服务，不限制配对上下文的协商上限，不尝试低版本重连或明文重试。对应旧设备可能无法启动 Instruments。
- [连接层](../../native/ios-device/developer_lockdown.py)直接返回已认证的流。服务握手失败或取消会关闭端口并停用本次控制会话。设备上下文负责释放仍未关闭的流。DTX 只选择服务名，不接收证书文件或端口。

保留 `ddcd4a7a` 对 `GetValue`、`StartService` 的请求名、可选结果和服务名的核验。模拟 iOS 13.7 和 16.7 的错序或失败回复，即使带有效端口也不能拨号、握手或启动。两版遇到 `ServiceLimit`、`ServiceProhibited` 时，只有进程查询能回退到 PID 和名称，启动和终止均返回 `developer-services`。

macOS 27.2.1 arm64、Python 3.13.9、OpenSSL 3.6.3。原批次 `7548020c` 通过 54 项，另用内存流停在半条 TLS 记录，5 秒超时前只发出 ClientHello。在 `ddcd4a7a` 上集成后，助手环境的连接回归 57 项、Runner 11 项、工作区 9 项均通过。最后一条命令用未安装 `pymobiledevice3` 的独立 Python 环境复跑其中 9 项旧版用例，全部通过。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest test_developer_lockdown test_dtx_connection test_usb_services
python -B -X dev -W error -m unittest test_device.RunnerLaunchTests
python -B -X dev -W error -m unittest test_workspace.DeviceWorkspaceTests -k test_process -k test_oversized_process -k test_launch -k test_ios_17 -k test_ios26_launch
python3 -B -X dev -W error -m unittest test_developer_lockdown -k .test_legacy_
```

[本地环回](../../native/ios-device/test_developer_lockdown.py)屏蔽旧 lockdown 和旧 TLS 模块，临时双向证书验证合成 iOS 13.7。同一次写入携带服务端最后一批 TLS 记录和 DTX 能力帧，真实 `DvtProvider` 完成能力交换，随后仍可通过原配对连接启动全程 TLS 的安装代理。同名异证书、损坏的 Finished、TLS 1.3、截断、异常长度、服务名不符和取消均未交出未验证的流。未连接真机，未构建冻结助手或安装包。下一步在 Windows 和 macOS 的旧版已配对设备上核对服务标志、协商版本、DTX 首帧和 Runner 启动，并由集成批次复核冻结清单。

## 来源与行为

- 复用 [usb_services.py](../../native/ios-device/usb_services.py) 与[配对协议夹具](../../native/ios-device/test_usb_services.py)。`paired_device` 按传入序列号精确匹配 USB 条目，读取既有配对记录，建立 TLS 并比对设备证书。连接对象的 `udid` 来自本次选择，`product_version` 来自同一条已认证会话上的 `GetValue(ProductVersion)`。版本必须有一至三段十进制数，主版本为正数。缺失或异常返回 `device-error`，不猜测版本。
- 依据工作区、上述仓内 DTX 与隧道提交的实际调用及旧版公共接口离线探测独立实现。未移植旧库源码，未新增依赖。仅为 [LockdownSession.service](../../native/ios-device/usb_services.py) 增加可选开发者错误处理与应答校验，默认调用方保留既有语义。
- `start_lockdown_service` 和 `start_lockdown_developer_service` 返回已打开的异步上下文，提供 `reader`、`writer`、`await sendall(bytes)` 和 `await close()`。服务复用同一 USB 地址并按 `EnableServiceSSL` 决定是否升级为配对 TLS。控制连接串行启动服务，数据流可独立使用。失败或取消后拒绝再用同一控制连接发请求。退出设备上下文时回收仍打开的服务，再关闭配对会话。
- 锁屏、配对拒绝分别保留 `device-locked`、`trust-computer`。连接截断映射到工作区 `disconnected` 或 Runner `device-unavailable`，超时保留 `timeout`。服务不可用时 `DeveloperServiceUnavailable` 可被进程列表的 `OSError` 分支捕获，也符合工作区操作的 `ValueError` 错误码约定。启动和终止得到 `developer-services`。Runner 的[错误白名单](../../src/main/lib/ios-provisioning/protocol.ts)不含该码，按原入口映射为 `device-error`。开发者模式关闭仍由原状态检查报告。

## 集成验证

2026-12-12，macOS arm64，Python 3.13.9。以下 Python 定向 114 项、Node 22 项通过。命令从仓库根目录运行，Python 使用已安装锁定依赖的助手环境。独立工作树的 Node 测试通过 `NODE_PATH` 使用已有依赖。

```sh
(cd native/ios-device && python -B -m unittest test_developer_lockdown test_rsd_session test_usb_rsd test_workspace test_device test_usb_services test_frozen_payload)
node --test test/ios-build-cache.test.cjs test/ios-helper-protocol.test.cjs test/ios-helper-recovery.test.cjs test/ios-helper-resources.test.cjs test/ios-workspace-ipc.test.cjs
```

- [连接测试](../../native/ios-device/test_developer_lockdown.py)从 `workspace.operate` 进入真实配对封装、隧道握手、RSD 目录解析、DTX 和安装代理，使用内存服务端模拟下层传输，返回匹配 bundle 的 PID 42 并单独验证普通启动。未走旧连接或 PID 降级。另测低版本探测释放、重连设备或版本变化、锁屏和畸形版本不回退。
- [隧道测试](../../native/ios-device/test_usb_rsd.py)模拟经 RSD 挂载，核对挂载后 DTX 使用同一个旧发现对象，挂载失败时不启动，两个分支均校验 UDID 并关闭。没有执行真实挂载。
- [构建缓存](../../script/build-ios-provisioning.mjs)及[对应夹具](../../test/ios-build-cache.test.cjs)加入两个模块，核对改动任一文件都会触发重建，并将模块名加入自有服务声明。[冻结规则](../../native/ios-device/ios-device.spec)要求 PYZ 同时包含两条路径的入口，旧库的元数据和声明保留。[冻结测试](../../native/ios-device/test_frozen_payload.py)模拟归档缺项，并屏蔽旧 lockdown 和 RSD 验证普通入口可导入。未进行实际冻结或设备操作。

## 独立实现验证

macOS arm64，Python 3.13.9，使用已安装锁定依赖的助手环境。以下 76 项通过，其中新增 11 项。环回夹具用临时证书双向 TLS，提供同序列号的网络条目和另一台 USB 设备，核对配对、安装代理、Instruments 和 CoreDeviceProxy 的四次连接全部使用目标 USB 地址。覆盖服务 TLS 拒绝、明文服务流、锁定与信任、无效版本或端口、17.0–17.3 只读降级、取消、断线、关闭与不重发。

```sh
cd native/ios-device
python -B -m unittest test_developer_lockdown test_usb_services test_workspace test_device
python -B -S -c "import developer_lockdown"
```

另从 `37cbcc02` 和 `711920d7` 读取仓内模块和夹具，在内存流上运行实际 `DvtProvider` 与 `usb_rsd.handshake`。合成 16.7.1 会话发出 DTX 能力交换并完成关闭，合成 26.4.2 会话发送 `CDTunnel` 握手、解析端点并保留紧随应答的字节。`-S` 仅验证模块可独立导入，真实配对 TLS 继续使用原有 cryptography。

后续需验证双平台冻结实物，并在安装版复验多设备选择、锁屏、拔插重连、旧系统直连、DDI 冷挂载以及 Runner 启动。回退时还原本批接线、构建指纹及冻结检查后重建助手。

## 集成复验

将 `94973528..89d8f004` 的接线应用于 `99ac6bcc`。保留 [#337](https://github.com/MonsterXia/scrcpy-plus/pull/337) 的重启互斥和错误提示，补入仅含 `Device locked.` 的拒绝与解锁反例。以下为本批验证。

- macOS 27.2.1 arm64、Python 3.13.9。助手目录执行 `python -m unittest discover` 通过 195 项。根目录执行 `node --test test/ios-*.test.cjs test/automation-ios-tools.test.cjs test/release-pack.test.cjs test/release-workflows.test.cjs` 通过 129 项。
- 在空目录按生产 spec 重建并运行[实物清点](ios-frozen-inventory.md#复验)的 onedir 模式。助手 SHA-256 为 `bb79227fe9290bc32b155cd40c8836013b5adcbc734ca3ffcd6c7a8dfe8d886e`，PYZ 为 `2677d47920ac7956fc291f90823c7fee6b4513098c40b18cbc9b9398f72a021c`，notices 为 `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6`。PYZ 2,724 个模块，基础库 154 个，散装源码 111 份，元数据 83 份。新连接和目录均在 PYZ，6 个受限根未变，未发现声明漂移。
- 已配对 iOS 27.2.1 USB 真机，直接从源码建立三次独立连接，每次都核对当前设备身份并查询到 535 行进程、3 个用户应用绑定。初审前的冻结助手首次读取同样返回 535 行与 3 个绑定，紧接一次只返回 534 行且无绑定。原因未确定，前一版也观察到同类现象。仅 PID 和名称不足以确认终止对象。间隔两秒再次读取四次，普通启动 Safari 成功后另读两次，六次均为 535 行与 3 个绑定。未放宽产品时限，未改写自动重试策略。
- [初审](https://github.com/MonsterXia/scrcpy-plus/pull/343#issuecomment-7649431584)后，开发者连接逐次核对版本和端口应答的 Request、可选 Result 和可选服务名。错序或失败回复即使有端口也不会拨号。服务受限时恢复只读 PID 列表，写操作不降级。使用上面所列摘要的新冻结助手再次查询 3 次，均为 535 行与 3 个绑定，普通启动 Safari 成功。应用全量通过 2,834 项、跳过 6 项，Licia 两种模式各通过 606 项、待定 4 项。
- 尚未验证 iOS 14 前的 TLS 分支、iOS 26 启动、实际冷挂载、重启、拔插、多设备和 Windows 安装版。旧挂载、RemoteXPC、底层服务流与 TCP 依赖仍在。回退应同时恢复 USB 接线、spec 和构建缓存输入。

## 旧版连接集成复验

2026-12-12，基于 `9d9e66d5` 集成 `955e02f8` 与 `4763cc56`，简化 DTX 选路。移除按端口二次打开的接口。旧服务只允许低于 14 的已配对设备使用。另在 [RSD 目录](ios-rsd-session.md)保存只读的可选 ECID，提供该字段时要求有效的非零 64 位无符号整数。缺失时仍可查询进程，未将该值用作单独的挂载凭据。

- macOS 27.2.1 arm64，执行 `python -m unittest discover -s native/ios-device` 通过 268 项，Node 的 iOS、自动化与发行定向测试通过 137 项。合成旧版握手的证据和限制见[上文](#旧版-instruments-启动握手)。旧机未实测。
- 使用同一份助手源码和项目虚拟环境执行 PyInstaller、`notices.py` 及[冻结清点](ios-frozen-inventory.md)。PYZ 2,387 项、基础模块 154 项、独立源码 104 项、元数据 83 份，仍有 6 个受限导入根。助手 SHA-256 为 `866b4e7cfde833fb5c6811e14ed8d24532d3f5ef259a754638529d674fafdf5f`，PYZ 为 `25ed8125884dbed9808c8db37071600189ce1bddf25e1d29c4d6aefd423fdb25`，声明为 `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6`。
- 已配对 USB iPhone（iOS 27.2.1）使用冻结助手连续三次查询进程，每次均返回 535 条且有 3 条用户应用绑定。普通启动 Safari 返回成功。只覆盖新系统路径，未测 Windows、安装版、冷挂载或旧机。下一步独立替换镜像挂载和 TCP，回退本批需同步恢复配对服务、DTX 入口和 RSD 校验，重新冻结助手。
