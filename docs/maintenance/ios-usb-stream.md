# 配对 USB 的 Python 流桥接原型

2026-12-12，基线 `89d8f004`，分支 `codex/mit-usb-stream-bridge`。新增[桥接模块](../../native/ios-device/usb_stream.py)和[合成测试](../../native/ios-device/test_usb_stream.py)。生产入口、构建、依赖与许可声明均未改动。

## 接入边界

保留 [usb_rsd.py](../../native/ios-device/usb_rsd.py) 的配对设备选择、CoreDeviceProxy 握手及发现后的 UDID 比对。集成时可将原 `Network` 换为 `from usb_stream import Network`，仍在 `async with Network(service, link) as network` 内把 `network.dial` 传给 RSD。RSD 负责逐项校验服务目录与端口。桥接只接受握手时记录的对端字符串和 1 至 65535 的整数端口。每次进入创建一个独立原生上下文，退出释放，外层继续负责关闭 USB 服务。

源码运行从模块所在目录加载 `libios_usb_stream.dylib`、`ios_usb_stream.dll` 或 `libios_usb_stream.so`。[PyInstaller onedir](https://pyinstaller.org/en/stable/runtime-information.html) 冻结运行只从 `sys._MEIPASS` 指向的 `_internal` 顶层加载。传给 ctypes 的路径必须为绝对路径。缺库、路径指向目录外或冻结根目录为相对路径时，在调用加载器前失败。没有按库名搜索系统路径或回退到当前目录。版本不符或创建失败会终止建连。

没有宿主机拨号、监听、虚拟网卡、回环中转、文件传输或网络回退。私有 ABI v1 已与 `ceaf8ee4` 的 `native/ios-usb-stream/ios_usb_stream.h` 和实际动态库核对。参考 `75f0aac1` 的内存 TCP 试验、仓内 USB 调用、Python [ctypes](https://docs.python.org/3.13/library/ctypes.html) 与 [asyncio 传输和协议](https://docs.python.org/3.13/library/asyncio-protocol.html)独立编写。未移植旧 TCP 栈实现。

- 所有 `ios_usb_*` 调用位于同一个事件循环线程。指针按指针宽度声明，IP 为 16 字节网络序，长度用 `size_t`，端口和 MTU 用 `uint16`，单调毫秒用 `uint64`。先检查 `abi_version() == 1`，再调用 `new`。收包与轮询各一个任务，`poll` 返回 0 至 1000 毫秒，流读写和收到数据均可提前唤醒。退出前对每个仍在用的流调用一次 `release`，停止任务后仅调用一次 `free`。
- 两个 IPv6 地址必须不同且同属一个 /64，MTU 限 1280 至 16000。按 40 字节首部和载荷长度读取整包，非目标地址的入包丢弃，错误地址的出包中止链路。入包未获接收时只保留当前一包等待下次轮询。出包每次只交付一个完整包，等待 `service.sendall` 后再取下一包。帧长度错误、异常轮询、USB 断开会唤醒受影响的拨号与读写等待者。
- 最多 16 条流，拨号上限 10 秒，取消拨号立即释放 ID。返回标准 `StreamReader` 和 `StreamWriter`。每轮每流各读写至多 16 KiB。读端依照 asyncio 的 `limit` 暂停和恢复，默认 64 KiB，允许设置到 256 KiB。待写队列每流硬上限 256 KiB，超过时抛 `BufferError`，默认 64/16 KiB 高低水位控制 `drain()`。大载荷需分块写入并等待反压解除。短写保留余量，零进度等下次轮询。
- 状态 3 先读尽缓存再交付 EOF，另一方向仍可写。`write_eof()` 在 Python 待写队列清空后调用一次 `finish`，允许继续等回复。原生栈仍可能有未发字节。收到状态 4 后才按正常关闭释放。显式 `close()` 或双向 EOF 开始计时，10 秒仍未完成则以 `ConnectionError` 终止该流并唤醒等待者。单向半关闭和普通写入反压不会单独触发此时限。主动 `transport.abort()` 可立即丢弃在途数据。应用层确认仍由调用方负责。
- `dial` 接受 `limit` 及关闭的 `ssl` 选项，拒绝额外套接字、地址覆盖及 TLS。为兼容基线 `ServiceConnection.create_using_tcp(..., keep_alive=False)`，`get_extra_info('socket')` 提供逻辑流句柄，无系统文件描述符。该原型只面向当前原始 RSD 和 RemoteXPC 调用，不支持套接字选项或 TLS 升级。

## 离线证据

macOS arm64、Python 3.13.9，执行以下命令可独立运行合成测试，无需原生库。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest -v test_usb_stream
```

- 不带库时 17 项通过，4 项原生联调跳过。用 `ctypes.CFUNCTYPE` 构造 v1 函数表，模拟超过 32 位的上下文地址并核对线程、调用次序与释放次数。覆盖双向整包、输入反压与短写、慢读暂停、两条流互不阻塞、先关一端再回包、单流失败、16 条待拨号取消、链路失联、发送阻塞时退出、非法长度和非目标拒绝。另以临时目录模拟 Windows 和 macOS 的库名与嵌套模块，核对缺库和相对路径不会触发系统加载。
- 基线 `89d8f004` 的 RSD 原始服务通过合成库完成一次请求、回复和关闭。另在隔离临时目录组合 `c6a6acc4` 的 USB、RSD、RemoteXPC 与 CoreDevice 模块，只注入此桥接和合成对端。目标匹配时依次使用目录、应用和原始 DTX 服务端口 2222、50010、50011，核对一次设备握手、一条合成启动请求及原始流双向字节，三个 ID 全部释放。目标不符时只打开并释放发现流。

### 与 Rust 动态库的组合验证

从仓库根目录导出 `ceaf8ee4` 到隔离临时目录。在已缓存依赖的 macOS 上可按以下步骤复验。

```sh
case_dir=$(mktemp -d)
git archive ceaf8ee4 native/ios-usb-stream | tar -x -C "$case_dir"
cp native/ios-device/{usb_stream,test_usb_stream}.py "$case_dir/"
(cd "$case_dir/native/ios-usb-stream" && cargo build --frozen --release -j 1)
cp "$case_dir/native/ios-usb-stream/target/release/libios_usb_stream.dylib" "$case_dir/"
(cd "$case_dir" && python -B -X dev -W error -m unittest -v test_usb_stream)
```

- 在 `e4ccf473` 复现了提前释放。合成对端从握手起通告零窗口，写入 8,192 字节后立即关闭。700 毫秒再开窗时，原 500 毫秒定时器已让 `wait_closed()` 成功，实际收到 0 字节。修复后在关窗期间持续等待，开窗后逐字节收到 8,192 字节、FIN 和返回数据。另用缩短的测试时限确认 Python 队列堵塞和原生 FIN 未确认都会报告超时，其他流继续使用。
- 调试库与模拟 onedir 布局的 release 库各 21 项通过。后者将 Python 模块放在 `_internal/nested`，设定冻结标志和绝对的 `sys._MEIPASS`，从 `_internal` 顶层实际加载动态库。Rust 自身 release 测试 9 项通过。两个版本的原始 RSD 适配器（`89d8f004` 和 `c6a6acc4`）均完成真实原生栈上的合成请求、回复及关闭。
- 16 条流同时连接。1 条零窗口阻塞超过 1 秒后完整发送 163,840 字节，1 条重置，其余 14 条拒收损坏的回复后各自完成对端先关闭写端的交互。最大上行包不超过 1,460 字节。另测截断的 USB 帧使阻塞的写入和另一个等待中的读端同时报错。两个独立上下文即使地址、端口和流 ID 相同，数据及断开也互不影响。
- 额外延长零窗口至 12 秒。另一上下文在此期间完成并断开，受阻流仍保留 245,760 字节 Python 队列和 16,384 字节原生队列。恢复后收到完整 262,144 字节和 FIN，两端上下文均无残留流。

本次使用真实 Rust 库与内存合成对端，未操作设备，未构建或签名冻结包。Windows 实际加载、完整 PyInstaller 产物和改动后的真机仍待集成方验证。原有 TCP 依赖的退出须以生产接线和制品核查为准。
