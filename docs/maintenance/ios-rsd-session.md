# 配对 USB 的 RSD 服务发现

2026-12-12，基线 `e0779695`，分支 `codex/mit-rsd-session`。新增[会话](../../native/ios-device/rsd_session.py)和[离线回归](../../native/ios-device/test_rsd_session.py)。独立实现 `6073ac6f` 已在 `94973528` 基线上接入，见[配对连接集成验证](ios-developer-lockdown.md#集成验证)。

## 接线和回退

[usb_rsd.py](../../native/ios-device/usb_rsd.py) 的普通进程与启动路径使用 `rsd_session.RemoteServiceDiscoveryService`。两条路径沿用相同的构造和释放顺序。

```python
rsd = discovery((link.peer, link.port), open_connection=network.dial)
try:
    await rsd.connect()
    if rsd.udid != lockdown.udid:
        raise ConnectionError('USB device changed')
    yield rsd
finally:
    await rsd.close()
```

**保留上面的 UDID 比对。** 只有隧道调用方知道所选 USB 设备。会话验证目录身份和系统版本的格式，仅使用传入的拨号器，不能访问未选中的主机。错配时必须在交给业务层前退出。每次会话只建立一次发现连接，不隐式打开远程 lockdown。

**在本分支基线 `c6a6acc4` 中，冷挂载继续使用旧 RSD。** 在 [device.py](../../native/ios-device/device.py) 的 `mount_over_rsd=True` 路径，`runner_rsd` 将挂载标记传给 `usb_rsd`，仅此时延迟导入旧类作为 `discovery`。挂载和启动沿用同一隧道与提供方。锁定版 11.57.1 的 `uses_cryptex_image` 用同一份 iOS 27.2.1 模拟目录核验，目录中 `com.apple.security.cryptexd.remote` 明示支持 `CryptexInstall`。旧 RSD 得到 `True`，本批会话得到 `False`。即使目录中有该服务也不能把新对象直接传给旧 `auto_mount`。本批没有实现远程 lockdown 的 check-in、镜像挂载、个性化或 Cryptex 文件传输。

后续的[镜像服务接入](ios-ddi-images.md#接入与冻结复验)已使用仓内 RSD。原先的旧挂载分支与强制收集规则同时退出。

## 契约与来源

依据[公开 RSD 服务说明](https://idevice.wiki/docs/service-reference/connection/rsd/)、[RemoteXPC 协议和目录样例](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)、三个仓内调用方及[锁定版本](../../native/ios-device/requirements.lock)的公开接口与离线行为独立编写。[RemoteXPC 接入](ios-xpc-route.md)后，普通发现和 CoreDevice 使用仓内传输与编码器，保留两类服务异常。`c6a6acc4` 的原始服务流使用所选 USB 连接的 reader 和 writer。未复制旧服务发现实现，单独导入新模块不加载旧 RSD。

- 发现连接先建立 RemoteXPC，再发设备握手并读取一次目录，合计限时 15 秒。仅在完整验证后公开 `udid`、`product_version`、`ecid` 和 `peer_info`。通过 `services` 枚举名称及端口，通过 `get_service_port` 和 `get_service_features` 查询单项。路由来自单独保存的不可变记录，修改公开目录不能重定向连接。
- 端口允许十进制字符串和 XPC 整数，规范化为 1 至 65535 的 Python 整数。最多 4,096 个服务，每个服务最多 4,096 个功能标识，名称和标识各限 512 字符。底层帧读取及解码使用[仓内 RemoteXPC](ios-xpc-route.md)。新会话检查已解码的目录。
- `37cbcc02` 的 DTX 用 `await start_lockdown_service_without_checkin(name)` 直接取得服务流。首包由 DTX 发出。 `f8d9f29b` 的 CoreDevice 用同步的 `start_remote_service(name)` 创建未连接的 RemoteXPC 对象，随后调用方建立连接、执行 `require_feature` 并提交启动请求。非空功能列表缺少目标时拒绝，未声明或空列表交给服务判断。显式声明的传输类型与请求不符时拒绝。
- DTX 与 CoreDevice 各自关闭业务连接，RSD 关闭自己的发现连接，外层最终释放 USB 路由。关闭或取消后会话不能重用，已构造而未连接的服务也无法再次拨号。不会切到系统网络或其他设备。

## 可选 ECID 与镜像身份校验

`codex/mit-rsd-image-identity` 以 `c6a6acc4` 为基线。依据[仓内 XPC 目录夹具](../../native/ios-device/test_xpc_values.py)及 `976c0386` 的 `image_service.PersonalizedImageMounter`、`cryptex_service._target` 契约，读取目录 `Properties.UniqueChipID`。该值标识单台设备，`ChipID` 表示芯片型号，不能互相替代。现有 USB 目标 UDID 检查仍须保留。

- 缺少 `UniqueChipID` 时，`rsd.ecid` 为 `None`，发现过程不增加任何查询。提供时仅接受 1 至 2⁶⁴−1 的整数，支持 XPC 有符号和无符号整数。布尔值、空值、字符串、浮点数和超出范围的值触发 `ConnectionError`，在发布任何身份和端口前关闭连接。
- 校验完整目录后，将值转换为 Python `int`，通过只读属性提供给镜像服务。修改公开的 `peer_info` 无法覆盖快照。每个会话独立保存，关闭时立即清空。
- Personalized 服务可以把缓存票据和个性化查询的 ECID 与快照比对。目录未提供时，仍由镜像服务查询身份。Cryptex 继续独立检查原始目录、芯片身份和写入前目标。此提交不改变 USB 桥、镜像代码、挂载路由或冻结规则。回退本改动会恢复 Personalized 仅凭查询结果判断设备的行为，应同时复核挂载接线。

## 离线复验

macOS arm64，Python 3.13.9，使用现有助手环境执行以下命令，97 项通过，其中 RSD 目录和会话 15 项。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest -q test_rsd_session test_rsd_stream test_core_launch test_xpc_values test_xpc_transport test_usb_rsd
```

- 本机成对套接字运行仓内 RemoteXPC 与原始服务流，通过 HTTP/2 帧传入合成目录和启动回复。确认只在发现连接发一次设备握手、业务服务使用目录端口、原始流没有额外 check-in。半包结束和主动取消均在对端观察到 EOF。
- 模拟测试覆盖非法身份、端口及功能表、服务缺失、功能拒绝、路由篡改、关闭时正在拨号或等待目录、清理失败和重复关闭。两个模拟 USB 会话即使使用相同的虚拟地址和服务端口，仍各自保留自己的 UDID 和拨号器。
- 本批用缺少 ECID 的合成目录复验工作区和 Runner。进程读取返回 PID 42 并绑定 `com.example.calendar`。iOS 26 普通启动与 Runner 首启保留现有进程，恢复时请求替换，嵌套拒绝映射为 `developer-trust`。
- 另用 `git show` 只读加载上述三个提交的调用方，在内存中替换 USB 握手和网络对象，指定新 RSD 并用本机套接字回送模拟数据。匹配时依次拨号 2222、50010、50011，CoreDevice 收到启动确认，DTX 读到夹具的 PID 42。UDID 不符时只拨号 2222 并报设备变化。

在临时目录导出本分支与 `976c0386` 的 `ddi_images`、`ddi_mount`、`ddi_ticket`、`image_service`、`cryptex_service` 及其测试。禁止外部连接和域名解析，合跑上述五组镜像测试、`test_xpc_values`、`test_xpc_transport`、`test_rsd_session`、`test_rsd_stream`、`test_core_launch` 和 `test_device.RunnerLaunchTests`，216 项通过，零跳过。

另在导出副本中用成对套接字发送分片 XPC 目录，直接把新 RSD 交给 `ddi_mount.ensure_developer_image`，使用合成文件和票据代替下载和签名。八组结果如下。

- Personalized 的目录与缓存票据一致、目录缺少 ECID 而查询提供、查询缺少 ECID 而目录提供，三组均完成模拟挂载。目录分别与票据、个性化查询冲突的两组均在 `ReceiveBytes` 前停止。即使随后修改公开目录也不能改变判断。
- Cryptex 匹配时通过五条文件流传递 2,097,445 字节并收到安装后清单。芯片身份冲突和缺少目录 ECID 两组均未申请票据或传输文件。

以上为合成输入。此前的 [macOS 冻结与 USB 实测](ios-xpc-route.md#组合与实物)已验证普通服务发现，iOS 26 启动、Windows、冷挂载及拔插仍待验。
