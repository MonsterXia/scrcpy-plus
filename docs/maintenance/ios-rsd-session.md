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

**冷挂载继续使用旧 RSD。** 在 [device.py](../../native/ios-device/device.py) 的 `mount_over_rsd=True` 路径，`runner_rsd` 将挂载标记传给 `usb_rsd`，仅此时延迟导入旧类作为 `discovery`。挂载和启动沿用同一隧道与提供方。锁定版 11.57.1 的 `uses_cryptex_image` 用同一份 iOS 27.2.1 模拟目录核验，目录中 `com.apple.security.cryptexd.remote` 明示支持 `CryptexInstall`。旧 RSD 得到 `True`，本批会话得到 `False`。即使目录中有该服务也不能把新对象直接传给旧 `auto_mount`。本批没有实现远程 lockdown 的 check-in、镜像挂载、个性化或 Cryptex 文件传输。

旧挂载仍依赖原 RSD，冻结检查要求保留此模块。回退时同时恢复原调用方、构建缓存输入和冻结规则，并重建助手。

## 契约与来源

依据[公开 RSD 服务说明](https://idevice.wiki/docs/service-reference/connection/rsd/)、[RemoteXPC 协议和目录样例](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)、三个仓内调用方及[锁定版本](../../native/ios-device/requirements.lock)的公开接口与离线行为独立编写。[RemoteXPC 接入](ios-xpc-route.md)后，普通发现和 CoreDevice 使用仓内传输与编码器，保留原 `ServiceConnection` 和两类服务异常。未复制旧服务发现实现，单独导入新模块不加载旧 RSD。

- 发现连接先建立 RemoteXPC，再发设备握手并读取一次目录，合计限时 15 秒。仅在完整验证后公开 `udid`、`product_version` 和 `peer_info`。通过 `services` 枚举名称及端口，通过 `get_service_port` 和 `get_service_features` 查询单项。路由来自单独保存的不可变记录，修改公开目录不能重定向连接。
- 端口允许十进制字符串和 XPC 整数，规范化为 1 至 65535 的 Python 整数。最多 4,096 个服务，每个服务最多 4,096 个功能标识，名称和标识各限 512 字符。底层帧读取及解码使用[仓内 RemoteXPC](ios-xpc-route.md)。新会话检查已解码的目录。
- `37cbcc02` 的 DTX 用 `await start_lockdown_service_without_checkin(name)` 直接取得服务流。首包由 DTX 发出。 `f8d9f29b` 的 CoreDevice 用同步的 `start_remote_service(name)` 创建未连接的 RemoteXPC 对象，随后调用方建立连接、执行 `require_feature` 并提交启动请求。非空功能列表缺少目标时拒绝，未声明或空列表交给服务判断。显式声明的传输类型与请求不符时拒绝。
- DTX 与 CoreDevice 各自关闭业务连接，RSD 关闭自己的发现连接，外层最终释放 USB 路由。关闭或取消后会话不能重用，已构造而未连接的服务也无法再次拨号。不会切到系统网络或其他设备。

## 离线复验

macOS 27.2.1 arm64，Python 3.13.9，使用现有助手环境执行以下命令，13 项通过。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest -v test_rsd_session
```

- 初版用本机成对套接字运行旧 RemoteXPC 与 ServiceConnection，通过 HTTP/2 帧传入合成目录和启动回复。确认只在发现连接发一次设备握手、业务服务使用目录端口、原始流没有额外 check-in。半包结束和主动取消均在对端观察到 EOF。
- 模拟测试覆盖非法身份、端口及功能表、服务缺失、功能拒绝、路由篡改、关闭时正在拨号或等待目录、清理失败和重复关闭。两个模拟 USB 会话即使使用相同的虚拟地址和服务端口，仍各自保留自己的 UDID 和拨号器。
- 另用 `git show` 只读加载上述三个提交的调用方，在内存中替换 USB 握手和网络对象，指定新 RSD 并用本机套接字回送模拟数据。匹配时依次拨号 2222、50010、50011，CoreDevice 收到启动确认，DTX 读到夹具的 PID 42。UDID 不符时只拨号 2222 并报设备变化。

早期独立验证未操作设备、账号或安装包。后续 [macOS 冻结和 USB 实测](ios-developer-lockdown.md#集成复验)覆盖 iOS 27.2.1 的普通服务发现，iOS 26 启动、Windows、冷挂载分流和拔插仍待验。
