# 配对 USB 的 RemoteXPC 字典传输与 Cryptex 上传

2026-12-12，分支 `codex/mit-remotexpc-transport`。在 `e0779695` 上实现字典传输，基于 `752e2ff7` 增补 Cryptex 上传。改动限[传输模块](../../native/ios-device/xpc_transport.py)、[离线测试](../../native/ios-device/test_xpc_transport.py)和本文。运行需要先组合 `4a8eb87f` 的 `xpc_values.py`。未改动主调用方、打包、锁文件或许可声明。

## 接线

1. 组合值编解码器与传输模块。在 `6073ac6f` 的 `rsd_session.py` 导入 `from xpc_transport import RemoteXPCConnection`。保留 `open_connection` 的 USB 地址和端口检查。拨号器是必传参数，没有系统网络回退。发现连接依次调用 `connect()`、`send_device_handshake(None)`、`receive_response()`。控制连接和应用连接仍由各自的调用方关闭。
2. `f8d9f29b` 的 `core_launch.py` 同步改用 `from xpc_values import XpcInt64Type, XpcUInt64Type`。这两个整数类和旧库的同名类型不可混用。CoreDevice 使用独立连接，直接 `connect()` 后执行功能检查并调用 `send_receive_request(data)`。普通业务连接不发送设备握手。DTX 仍使用原始字节流。
3. 新传输遇到半帧 EOF 报 `ConnectionError`。更新 `test_rsd_session.py` 的半包预期及旧类型导入。若保留原 CoreDevice 编码基准的对照测试，注意用对应编码器的整数类构造输入。切换后把两个新模块加入构建缓存和冻结审计，复核声明及间接导入。回退时同步恢复 RSD 传输和 CoreDevice 整数导入。

4. `0dd66cff` 的 `cryptex_service.py` 需同步改为 `from xpc_values import FileTransferType, XpcInt64Type, XpcUInt64Type`。让 `start_remote_service` 为每次调用返回独立的本仓 `RemoteXPCConnection`。原 `CryptexdService._upload` 可直接按 `connect()`、`send_request(request, wanting_reply=True)`、逐个 `send_file_transfer(transfer_id, data)`、`receive_response()`、`close()` 的顺序使用。服务负责校验目标、票据、文件摘要、最终业务回复和安装后状态。

**冷挂载仍有依赖。** `6073ac6f` 还缺少 `start_lockdown_service` 对 `com.apple.mobile.mobile_image_mounter.shim.remote` 的 check-in。补齐并验证前保留可完成该检查的 RSD 路径。另需处理 `0dd66cff` 的 TSS、异常类型等依赖。此提交不包含下载、通用并发 RPC 或完整冷挂载，不能据此移除整个 `pymobiledevice3`。

## 协议依据与边界

按 [RFC 9113 的连接前言和帧格式](https://www.rfc-editor.org/rfc/rfc9113.html#section-3.4)、[HTTP/2 流量控制](https://www.rfc-editor.org/rfc/rfc9113.html#section-6.9)、[RemoteXPC 握手与目录说明](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)、仓内接口和离线模拟对端所见报文独立编写。沿用[锁文件](../../native/ios-device/requirements.lock)已有的 `hyperframe==6.1.0` [公开帧 API](https://python-hyper.org/projects/hyperframe/en/latest/api.html)，生产传输模块不导入旧 RemoteXPC。未移植旧后端源码。

- 握手先写客户端前言、SETTINGS、连接窗口更新和两条流的初始化帧，再确认对端设置。设备握手使用版本 7 和无符号版本标志。未传 UUID 时每次生成临时 UUID，不读取或持久化主机标识。调用方可显式传入 UUID。
- 消息号从 1 起按奇数递增。两条流分别累计字节，按完整 XPC 消息边界解码。支持跨帧、交错、同帧多条消息、空控制消息、SETTINGS 和 PING 确认。按消息完成顺序交付，不依赖设备回送相同消息号。组合请求持锁到收到回复，分开的 `send_request`、`receive_response` 由调用方保证顺序。
- HTTP/2 单帧载荷上限 16 KiB。发送同时核算连接与流窗口，收到数据后分批补充窗口。使用值层的 16 MiB 单消息上限，两个流合计允许额外一帧拆包余量，待取队列最多 64 条消息。建连限时 10 秒，普通交换限时 30 秒，外层较短的期限仍生效。取消、截断、协议异常或传输失败后关闭，绝不重发启动请求。

### 文件流

依据 `0dd66cff` 的安装参数与文件大小限制、`4a8eb87f` 的文件描述和消息头定义、[HTTP/2 流编号](https://www.rfc-editor.org/rfc/rfc9113.html#section-5.1.1)和 [DATA 帧](https://www.rfc-editor.org/rfc/rfc9113.html#section-6.1)独立实现。RemoteXPC 专有前导、分块与结束顺序通过已装 `pymobiledevice3==11.57.1` 的公开 `send_file_transfer` 接口说明和内存流输出对照，未读取或移植其实现。

- 安装请求在流 1 预告 `image`、`trustcache`、`im4m`、`info`、`volumehash`，服务分配 ID 1 至 5。传输层只接受请求回复的分步发送，记录最多五个不重复的正整数 ID 和精确长度。空文件、镜像超过 256 MiB、其他文件单个超过 4 MiB 或合计超过 272 MiB 会在发声明前失败。单次上传只接受调用方已有的 `bytes`，不另行缓存整份文件。未声明、重复或长度不符的发送不会打开数据流。
- 流 1 和 3 继续承载控制消息。每个文件另开奇数流，依次使用 5、7、9、11、13。先发 HEADERS，再发 24 字节 XPC 头，标志为 `ALWAYS_SET | FILE_TX_STREAM_REQUEST`，消息号为文件 ID。按连接窗口与流窗口分块发送原始字节，以空 DATA 携带 END_STREAM。窗口不足时等对端补充，单文件最多 180 秒。服务原有的整组 180 秒截止时间仍生效。
- 整组共享一个读取任务，处理窗口更新、控制帧和延迟到达的文件确认。每条文件流最多接收一个 24 字节 `FILE_TX_STREAM_RESPONSE`，允许拆帧，也允许省略确认。发送内容无需等确认，文件流结束不会终止控制流。收到提前的业务回复、重置或断连时中止在途发送。取消或关闭时回收任务，不自动重试。全部文件发送后最多等 60 秒，业务结果由 `receive_response()` 返回给服务判定。

### 取消上传与核对确认号

2026-12-12，在 `fea7b2b1` 上用合成消息复核。文件流打开时记录实际发送的文件 ID。若对端发送确认，完整的 64 位消息号须与该流的文件 ID 相符。确认可以延迟、拆帧或省略，空 END_STREAM 仍合法。文件 1 所在的流收到编号 2 时抛出 `ConnectionError` 并关闭连接，即使紧跟安装成功回复也不会交付。控制流仍允许使用独立消息号。

关联规则依据仓内文件声明、请求前导和成对套接字夹具。用已装 `pymobiledevice3==11.57.1` 的公开 `XpcWrapper.parse` 核对了前导和合成确认中的标志与编号。文件 ID 为 `2**33 + 17` 时，跨帧同号确认通过，仅低位相同的 17 和 0 均被拒绝。公开解析器只确认字段编码，真实设备如何回送确认号仍需验证。

取消未完成的发送任务时立即调用 `transport.abort()` 丢弃待写数据。正常关闭仍调用 `close()` 并等待 `wait_closed()`，等待超过两秒或关闭过程被取消时再中止传输。外层取消继续传播。已交给系统套接字的数据无法撤回。

在 `native/ios-device` 目录用助手环境执行 `python -B -X dev -W error -m unittest test_xpc_transport`，原 29 项均通过，新增 6 项在修复前有 4 项失败，修复后共 35 项通过。执行 `python -B -X dev -W error -m unittest discover -s . -p 'test_*.py'` 共 264 项通过。另做两组离线复核。

- 本机成对套接字暂停对端读取，发送缓冲区设为 4 KiB，上传 1 MiB 合成数据，等写入阻塞后取消。修复前两秒后仍有 12,348 字节待写，恢复读取共收到 16,444 字节。修复后分别取消上传、等待关闭超时、取消关闭，三次待写均归零，对端均只收到此前已进入套接字的 4,096 字节。
- 在内存中组合 `44677d00` 的 DDI 与 Cryptex 服务，文件与整数类型改用本仓编码器。禁用外部连接与旧 ServiceConnection，33 项 RSD 和 shim 测试通过。调用 `CryptexdService._upload` 发送五份合成数据共 1,048,851 字节。延迟同号确认成功，跨文件错号后跟成功回复时上传失败，两次均可继续通过同一 RSD 会话打开 DTX。

### USB 排队写入与最终结果

2026-12-12，在 `69d62241` 上复核两种传输。取消或失败的交换、异常退出上下文、主动关闭未完成的上传时，先中止当前写端，再清空连接引用。正常关闭仍刷新排队写入。普通 RSD 和 CoreDevice 请求的成功回复不会自动关闭连接。

`drain()` 只控制反压。收到安装回复时，若有未发送文件或 asyncio 写队列仍包含文件字节（包括最后的 END_STREAM），本次上传失败。末尾另行排队的 PING 确认和窗口更新不会触发误判。每个文件的确认仍可省略。

上传连接专用，`receive_response()` 在交付最终业务结果前正常关闭这条流并等待 `wait_closed()`。沿用两秒关闭上限，超时、取消和底层写入失败向调用方传播。调用方仍可重复关闭。USB 桥接 `edeebf67` 的写队列大小不含 Rust 内部的 16 KiB 发送队列，因此只剩原生数据时不能直接判断回复是否到得过早。此时依赖该桥接等待正常 TCP 关闭。若对端恢复窗口并完成关闭，才交付已收到的结果。若要在收回复的瞬间拒绝这种情况，原生 ABI 还需暴露每条流的待发字节数。真机是否总能在两秒内完成关闭待验证。

本轮使用已缓存的依赖，从 `42d42c56` 隔离导出 Rust 项目并执行 `cargo build --frozen --release -j 1`，将动态库放在 `edeebf67` 的桥接模块旁，使用其 `MemoryPeer` 作为合成 USB 对端。未连接设备。传输测试 45 项，完整 iOS 助手 Python 回归 274 项。另组合桥接、传输、值层、CoreDevice 和两组 RSD 测试，119 项通过，无跳过。

- 零窗口阻塞上传后并发关闭，原先恢复窗口会发送 65,614 字节。等待最终回复时取消或收到错号后，原先会补发 1,084 字节。修复后三种场景均补发 0 字节。取消普通请求也未补发。写队列尚有 16,453 字节时收到成功回复，连接中止。
- 仅原生队列积压 1,084 字节时注入成功回复，等待期间取消、主动关闭、重置、USB EOF、持续零窗口超时均未交付成功，恢复窗口后补发 0 字节。另测正常恢复，收到全部字节并完成 FIN 后才返回结果。
- 用实际 `44677d00` 的 `CryptexdService._upload` 分别组合本机成对套接字和上述动态库。五份合成数据共 1,048,851 字节，正确分片确认成功，错号后跟成功消息仍失败。动态库另测全部省略文件确认成功。成对套接字另测取消、主动关闭、错号和提前回复，四次仅收到此前已交给系统的 4,096 字节，队列里剩余 19,973 字节均丢弃。

## 离线证据

macOS 27.2.1 arm64、Python 3.13.9。在隔离临时目录读取其他分支的文件，未改动对应工作树。使用已装助手依赖，在仓库根目录复验传输层可执行以下命令。

```sh
case_dir=$(mktemp -d)
git show 4a8eb87f:native/ios-device/xpc_values.py > "$case_dir/xpc_values.py"
cp native/ios-device/xpc_transport.py native/ios-device/test_xpc_transport.py "$case_dir/"
python -B -X dev -W error -m unittest discover -s "$case_dir" -p 'test_xpc_transport.py'
```

- 传输测试 29 项通过。隔离目录组合 `4a8eb87f` 的 19 项值测试、按上述导入和 EOF 预期接线的 `6073ac6f` 的 13 项 RSD 测试、`0dd66cff` 的 24 项 Cryptex 服务测试，共 85 项通过。Cryptex 测试临时改用本仓连接与值类型，并将 `encode_frame` 别名为 `create_xpc_wrapper`。覆盖初始化、拆包与并包、并发隔离、输入上限、双窗口流控、延迟确认、缺失或重复文件、提前回复、阻塞时重置、主动关闭、取消与断连。
- 双向成对套接字模拟 32 KiB 流窗口和分片确认。另用已建连夹具调用 `0dd66cff` 实际 `_upload`，模拟对端核对五份合成数据的 ID、声明长度和内容，共 8,388,883 字节，进度回调在五个文件发送前各触发一次。单独模拟省略文件确认、最终返回错误码 17，传输层原样交付。
- 旧公开 API 和本仓实现各以空 SETTINGS 完成建连，清空记录后发送相同的 `install` 声明及五份合成数据。镜像为 33,000 个零字节，其余依次为 `cache`、`ticket`、`info`、`hash` 的 ASCII 字节。两边发出的 33,682 字节逐字节相同。此对照只覆盖发送方向。
- 使用 `pymobiledevice3==11.57.1` 的公开连接 API 和候选各连接一次模拟流，输入空 SETTINGS。固定 `UUID(int=1)`，依次发送设备握手、要求回复的 `{'one': True}` 和无需回复的 `{'two': True}`。含连接前言及启动帧，双方写出的 607 字节一致。
- 本机成对套接字组合 `be506ecf` 的 USB 入口、`6073ac6f` 的 RSD、`f8d9f29b` 的应用启动和 `37cbcc02` 的 DTX。替换 USB 握手和网络对象，匹配时收到模拟启动确认并读到夹具的 PID 42，UDID 不符只连接发现端口。另用旧编码器构造分片的成功和拒绝回复，以旧解码器读回新请求，验证协议版本整数符号、Runner 环境和替换选项。两次各只发一条业务请求，拒绝保留错误码 10002 和 Security 原因。

本分支未操作设备或账号，未下载真实镜像或请求签名。真实设备的握手、目录规模、拒绝与重连、iOS 26 启动、iOS 27 Cryptex 上传与冷挂载、Windows 和两平台冻结包均待验证。
