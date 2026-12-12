# RSD 原始 USB 服务流

2026-12-12，原始流候选 `fa645ad4` 基于 `89d8f004`。在 [rsd_session.py](../../native/ios-device/rsd_session.py) 的 `start_lockdown_service_without_checkin` 移除 `pymobiledevice3.service_connection.ServiceConnection`，补充[独立回归](../../native/ios-device/test_rsd_stream.py)。沿用[会话](ios-rsd-session.md)已经验证的目录和选定设备的 USB 拨号器。

集成分支 `codex/mit-rsd-on-xpc` 基于 `353dd08c`，先挑入[文件流](ios-xpc-transport.md) `54c37a3b`（本地 `a0c54203`），再挑入原始流（本地 `2c11592f`）。保留 `from xpc_transport import RemoteXPCConnection` 和仓内整数类型。未切换镜像路由、构建、锁文件或许可声明。

## 接口与所有权

依据 [USB 拨号器](../../native/ios-device/usb_rsd.py)、[DTX 调用](../../native/ios-device/dtx_connection.py)、[仓内 plist 帧](../../native/ios-device/usb_services.py) 和 `44677d00` 的镜像服务调用独立实现。仅用[锁定版本](../../native/ios-device/requirements.lock)的公开方法签名和模拟拨号器核对行为。旧 `create_using_tcp` 向注入的拨号器传递主机与整数端口，等待 1 秒后对未完成的拨号报超时。

- 保留目录端口和传输类型检查。只向已有 USB 拨号器请求选定的主机和端口，原始流拨号限时 1 秒，不回退到系统网络。拨号结束时若 RSD 已关闭，释放迟到的写端并拒绝交付。拨号器在取消后仍返回连接或改报连接重置时，比较本次拨号前后的取消计数，关闭迟到的写端，继续传播取消。外层超时仍可识别自己的取消。
- 原样交出拨号器返回的 `reader` 和 `writer`，不自动发送握手。DTX 首包是能力通知，DTX 直接关闭写端。使用 `sendall` 时接受 `bytes`、`bytearray`、`memoryview`，写入后等待 `drain`。已交付的服务流由业务调用方关闭，RSD 只拥有发现连接。
- 保持 RSD 没有 `start_lockdown_service` 方法。`44677d00` 的 `image_service.open_image_stream` 会自行发送一次 `RSDCheckin`，核对同一流上的两帧应答。`cryptex_service._check_unmounted` 随后还需要 `send_recv_plist(dict)` 来查询镜像、挂载清单和开发者模式。使用四字节大端长度和 XML 请求，复用 `PlistService.receive` 校验并读取字典应答。请求和应答各限 16 MiB。
- `sendall` 与 `send_recv_plist` 在同一条流上串行。写入或等回复时发生失败、取消或半帧 EOF，关闭本条流，保留原始错误，不重发。调用方直接读写原始流时自行安排顺序和期限。重复 `close` 不重复释放，等待写端关闭最多 1 秒，超时或取消则中止该写端的传输，取消继续向上传播。

## 离线证据

macOS 27.2.1 arm64、Python 3.13.9，使用助手已装依赖。原始流迁移前在屏蔽旧模块时无法导入，迟到的连接只调用 `close`，没有等待 `wait_closed`。集成后以下完整回归 250 项通过，包含新增的 13 项服务流测试。USB 和 TLS 合成测试需要允许在本机回环地址监听临时端口。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest discover -s . -p 'test_*.py'
```

在同一目录用以下命令组合 `44677d00` 的镜像握手测试，禁用旧服务模块和网络连接。33 项通过，含上面的 RSD 测试。

```sh
python -B -X dev -W error - <<'PY'
import subprocess, sys, tempfile, unittest
from pathlib import Path

def audit(event, args):
    if event in ('socket.connect', 'socket.getaddrinfo', 'socket.bind'):
        raise AssertionError(event)

sys.addaudithook(audit)
sys.modules['pymobiledevice3.service_connection'] = None
with tempfile.TemporaryDirectory() as folder:
    for name in ('image_service', 'cryptex_service', 'ddi_images', 'ddi_mount', 'test_ddi_mount'):
        source = subprocess.check_output(['git', 'show', f'44677d00:native/ios-device/{name}.py'])
        (Path(folder) / f'{name}.py').write_bytes(source)
    sys.path.insert(0, folder)
    suite = unittest.defaultTestLoader.loadTestsFromNames(
        ['test_rsd_stream', 'test_rsd_session', 'test_ddi_mount.ShimTests'])
    result = unittest.TextTestRunner().run(suite)
    assert result.wasSuccessful() and not result.skipped
PY
```

## 兼容性复核

- [工作区回归](../../native/ios-device/test_developer_lockdown.py) 用 `network.dial` 供给合成发现和 DTX 流。两次分别从进程查询与应用启动进入，均按 2222、50011 拨号，只发一次发现握手，两个写端均关闭。禁用旧 lockdown、ServiceConnection、RSD、RemoteXPC、XPC 编码器及 CoreDevice 子包后，工作区此用例与五个 RSD、XPC 和 CoreDevice 测试模块共 83 项通过。另在临时目录将该测试与 `ddcd4a7a` 三方合并，保留其服务应答检查，开发者会话和 RSD 定向 41 项通过。
- 用本机成对套接字比较锁定版 11.57.1 公开接口。三组原始写入和三种镜像查询（各用 XML、二进制回复一次）共 9 次、1,597 字节，发出的内容一致。普通重置、取消和 1 秒超时的异常类型一致。模拟拨号器吞掉取消后返回流或报重置，原始流候选在四组场景均丢失取消或超时；集成版与旧接口的异常类型一致，且释放迟到的流。
- 另用本机成对套接字注入目录及分片的二进制 plist。内存加载 `44677d00` 的镜像服务，仅将 Cryptex 文件描述及整数类型改从本仓导入。拨号顺序为发现端口 2222、三次镜像端口 50012、安装端口 50013、DTX 端口 50011。依次核对未挂载复查、已挂载快速返回和 `CopyDevices` 半帧 EOF。每条镜像流只发送一次握手，对端均观察到关闭。同一 RSD 上调用 `_upload`，32 KiB 初始流窗口，逐一核对五个合成文件的声明、内容和延迟确认，共 1,048,851 字节。随后 DTX 握手成功，最后释放发现连接。

## 集成边界

已有 `353dd08c` 和 `54c37a3b` 时，仅需接入 `native/ios-device/` 下的 `rsd_session.py`、`test_rsd_stream.py`、`test_developer_lockdown.py` 和本文。后者的工作区测试保留了 `GetValue`、`StartService` 回复中的 `Request`。基线仍有旧冷挂载和 iOS 14 以前的 TLS 路径，不能据此裁掉整个旧服务模块。回退本批时只恢复原始流的旧适配，保留其他分支的传输选择。

未连接设备或账号，未取图、签票、传输真实镜像或构建安装包。Windows、真机冷挂载和断线重连、冻结产物中的导入清单仍待集成验收。
