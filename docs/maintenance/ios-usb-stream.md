# 配对 USB 的原生 TCP 流与 Python 桥接

2026-12-12，原型基线 `89d8f004`。已将[桥接模块](../../native/ios-device/usb_stream.py)和 [Rust 动态库](../../native/ios-usb-stream/README.md)接入开发者服务。源代码和[合成测试](../../native/ios-device/test_usb_stream.py)沿用现有握手参数，替换三个 pmd 网络依赖。验证范围见[构建与实物](#构建与实物)。

## 接入边界

保留 [usb_rsd.py](../../native/ios-device/usb_rsd.py) 的配对设备选择、CoreDeviceProxy 握手及发现后的 UDID 比对。当前使用 `from usb_stream import Network`，仍在 `async with Network(service, link) as network` 内把 `network.dial` 传给 RSD。RSD 负责逐项校验服务目录与端口。桥接只接受握手时记录的对端字符串和 1 至 65535 的整数端口。每次进入创建一个独立原生上下文，退出释放，外层继续负责关闭 USB 服务。

源码运行从模块所在目录加载 `libios_usb_stream.dylib`、`ios_usb_stream.dll` 或 `libios_usb_stream.so`。[PyInstaller onedir](https://pyinstaller.org/en/stable/runtime-information.html) 冻结运行只从 `sys._MEIPASS` 指向的 `_internal` 顶层加载。传给 ctypes 的路径必须为绝对路径。缺库、路径指向目录外或冻结根目录为相对路径时，在调用加载器前失败。没有按库名搜索系统路径或回退到当前目录。版本不符或创建失败会终止建连。

没有宿主机拨号、监听、虚拟网卡、回环中转、文件传输或网络回退。私有 ABI v1 已与 `ceaf8ee4` 的 `native/ios-usb-stream/ios_usb_stream.h` 和实际动态库核对。参考 `75f0aac1` 的内存 TCP 试验、仓内 USB 调用、Python [ctypes](https://docs.python.org/3.13/library/ctypes.html) 与 [asyncio 传输和协议](https://docs.python.org/3.13/library/asyncio-protocol.html)独立编写。未移植旧 TCP 栈实现。

- 所有 `ios_usb_*` 调用位于同一个事件循环线程。指针按指针宽度声明，IP 为 16 字节网络序，长度用 `size_t`，端口和 MTU 用 `uint16`，单调毫秒用 `uint64`。先检查 `abi_version() == 1`，再调用 `new`。收包与轮询各一个任务，`poll` 返回 0 至 1000 毫秒，流读写和收到数据均可提前唤醒。退出前对每个仍在用的流调用一次 `release`，停止任务后仅调用一次 `free`。
- 两个 IPv6 地址必须不同且同属一个 /64，MTU 限 1280 至 16000。按 40 字节首部和载荷长度读取整包，非目标地址的入包丢弃，错误地址的出包中止链路。入包未获接收时只保留当前一包等待下次轮询。出包每次只交付一个完整包，等待 `service.sendall` 后再取下一包。帧长度错误、异常轮询、USB 断开会唤醒受影响的拨号与读写等待者。
- 最多 16 条流，拨号上限 10 秒，取消拨号立即释放 ID。返回标准 `StreamReader` 和 `StreamWriter`。每轮每流各读写至多 16 KiB。读端依照 asyncio 的 `limit` 暂停和恢复，默认 64 KiB，允许设置到 256 KiB。待写队列每流硬上限 256 KiB，超过时抛 `BufferError`，默认 64/16 KiB 高低水位控制 `drain()`。大载荷需分块写入并等待反压解除。短写保留余量，零进度等下次轮询。
- 状态 3 先读尽缓存再交付 EOF，另一方向仍可写。`write_eof()` 在 Python 待写队列清空后调用一次 `finish`，允许继续等回复。原生栈仍可能有未发字节。收到状态 4 后才按正常关闭释放。显式 `close()` 或双向 EOF 开始计时，10 秒仍未完成则以 `ConnectionError` 终止该流并唤醒等待者。单向半关闭和普通写入反压不会单独触发此时限。主动 `transport.abort()` 可立即丢弃在途数据。应用层确认仍由调用方负责。
- `dial` 接受 `limit` 及关闭的 `ssl` 选项，拒绝额外套接字、地址覆盖及 TLS。为兼容基线 `ServiceConnection.create_using_tcp(..., keep_alive=False)`，`get_extra_info('socket')` 提供逻辑流句柄，无系统文件描述符。该原型只面向当前原始 RSD 和 RemoteXPC 调用，不支持套接字选项或 TLS 升级。

## 离线证据

macOS arm64、Python 3.13.9，从仓库根目录构建真实库，再执行桥接测试。

```sh
cargo build --release --locked --manifest-path native/ios-usb-stream/Cargo.toml
cd native/ios-device
python -B -X dev -W error -m unittest -v test_usb_stream test_usb_rsd
```

- 原型不带库时 17 项通过，4 项原生联调跳过。当前集成验证缺库即失败。用 `ctypes.CFUNCTYPE` 构造 v1 函数表，模拟超过 32 位的上下文地址并核对线程、调用次序与释放次数。覆盖双向整包、输入反压与短写、慢读暂停、两条流互不阻塞、先关一端再回包、单流失败、16 条待拨号取消、链路失联、发送阻塞时退出、非法长度和非目标拒绝。另以临时目录模拟 Windows 和 macOS 的库名与嵌套模块，核对缺库和相对路径不会触发系统加载。
- 基线 `89d8f004` 的 RSD 原始服务通过合成库完成一次请求、回复和关闭。另在隔离临时目录组合 `c6a6acc4` 的 USB、RSD、RemoteXPC 与 CoreDevice 模块，只注入此桥接和合成对端。目标匹配时依次使用目录、应用和原始 DTX 服务端口 2222、50010、50011，核对一次设备握手、一条合成启动请求及原始流双向字节，三个 ID 全部释放。目标不符时只打开并释放发现流。

### 与 Rust 动态库的组合验证

早期原型的独立复验方法如下。当前生产构建见下方，实际使用本分支 Rust 源码。

```sh
case_dir=$(mktemp -d)
git archive HEAD native/ios-usb-stream | tar -x -C "$case_dir"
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

## 构建与实物

2026-12-12，基于 [#348](https://github.com/MonsterXia/scrcpy-plus/pull/348) 的 `fc0bd117`。镜像候选 `8351cd41` 的旧转发层在模拟上传取消后仍会补发 23 字节。当前 USB 栈没有该转发层，不创建本地中继套接字。原生栈与挂载入口在 [#349](https://github.com/MonsterXia/scrcpy-plus/pull/349) 一起接受验证。已挂载检查、挂载和启动保持同一设备选择，启动端点缺失时只刷新一次目录。

- [构建脚本](../../script/build-ios-provisioning.mjs)分别处理签名器与流库。资源需要重建时，即使设置了 `IOS_SIGN_RELEASE_DIR`，也运行[流库锁定构建](../../script/build-ios-usb-stream.mjs)。流库与本地签名器共用 [Cargo 构建模块](../../script/lib/ios-cargo.mjs)，从本次报告中匹配 `ios_usb_stream` 的唯一 `cdylib` 记录，在 `filenames` 中按平台文件名选出动态库。构建指纹包含该模块、Rust 输入、桥接源码和供应商材料。核验后立即将动态库复制到本次构建独占的 `publish-*` 目录，保留平台文件名。随后核对依赖声明并安装 Python 依赖，最终通过 `IOS_USB_STREAM_LIBRARY` 将副本的绝对路径传给 [spec](../../native/ios-device/ios-device.spec)，收入 `_internal` 顶层。副本随暂存目录清理。若回滚本身失败，保留暂存目录以便恢复旧资源。原生扩展、PYZ、证书及声明由[清点代码](../../native/ios-device/notices.py)核验。Python 3.13 的锁文件共 15 行，未安装 pmd 网络包。
- [独立 Rust 组件](../../native/ios-usb-stream/Cargo.toml)使用[组件 MIT 文本](../../LICENSES/MIT.txt)。随包声明写入本组件名称、版本和许可。[材料生成器](../../script/ios-usb-stream-notices.mjs)核对两个目标的 8 个生产依赖、Cargo 锁定摘要及[许可正文](../../vendor/ios-usb-stream/manifest.json)。[候选打包检查](../../script/lib/installer-license.mjs)同时看实际文件和 manifest，遇到根包许可不明、重复或目标平台不合时拒绝通过。
- 原审查复现了第二个 256 KiB 块超过剩余写入空间。镜像和 plist 写入现在按剩余容量和 64 KiB 上限分段等待。使用实际 cdylib 和模拟 USB 对端，对 525,056 字节镜像和大型挂载参数逐字节比对，并覆盖写入中断、断开与非默认水位。Rust 调试版和 release 各通过 14 项测试。
- [跨层测试](../../native/ios-device/test_xpc_usb_upload.py)使用实际 Rust 动态库和内存对端。早期实现有一次在取消后补发 1,042 字节。还有一种情况是 Python 队列为空，文件尾块仍在原生队列，此时收到的成功回复可能在开窗后被采信。新增的 `ios_usb_pending` 查询各条流已排队且未确认的字节数。收到安装回复时同时核对两层队列，排除文件结尾之后的控制帧。有尾块就立即中止该流，恢复窗口后补发 0 字节。正常开窗后，即使没有逐文件确认，两份文件仍逐字节一致。另测 FIN 等待时取消和另一条流继续交换。
- 对 `2aec568c` 复验时，成功回复和窗口恢复在同一 TCP 包或相邻两包抵达，仍会补发 146 字节。现在每轮收到应用数据后，先让读取方处理回复，再从 Rust 取出待发送的包。提前成功时队列仍可丢弃。[普通镜像回退](../../native/ios-device/test_image_usb_abort.py)还复现了取消后补发 131,072 字节镜像或 839 字节挂载命令，以及挂载命令未送达却接受成功回复。改为在读取回复时核对两层队列，异常先中止当前流，正常关闭超时向调用者报错。13 项原生跨层测试连续 12 轮通过，包括先开窗、确认送达后再回执的对照。直连 USB 的模拟端口也确认取消写入时先中止再关闭。
- 复验 `19740264` 时，完整回执落在接收环两端会被拆成两次读取。在第一次读取后开窗可能多发 146 字节并误判成功。普通镜像写入受阻时，提前回复可能让对端多收 507,600 字节。RemoteXPC 的 PING 应答也可能让读取方卡在写入上，多发 49,152 字节。现在每条流每轮取齐最多 16 KiB 的接收数据，再允许输出。顺序请求在写入开始时登记长度，收到提前回复或断流即检查未提交、已排队和未确认的字节。上传期间只有文件发送方等待写入水位，控制帧仍受同一队列上限约束。
- [原始镜像服务](../../native/ios-device/test_image_usb_abort.py)和 [RemoteXPC](../../native/ios-device/test_xpc_usb_upload.py)共 30 项真实库用例连续 8 轮通过，覆盖同包开窗、延时开窗、跨环、控制帧、截断及无正文断流。完整提前回执不会补发镜像或挂载命令，实际分片在尾块确认后才收完整的对照仍能完成。全量 Python 528 项通过。未在真机注入提前回执或中断。
- 在 `ace7e978` 的对照测试中，`ReceiveBytesAck` 与后续成功、错误或 FIN 同包或紧邻抵达时，提前回执可能在提交镜像前已进入读取缓冲。顺序协议现会在登记下一次写入前检查未消费字节和 EOF。另测 16,383 和 16,384 字节的截断回复带 FIN。原先恰好填满接收环会使 FIN 延迟一轮，补发了 146 字节。现在半关闭流读到空才结束，如果读端暂停则在恢复后继续读。使用 CPython 3.13 的 StreamReader 内部缓冲检查，升级 Python 时须复验。此次全量 Python 540 项通过，两个跨层测试文件共 41 项，连续 8 轮共 328 次通过。提前回执、失败与断流均未补发，正常对照传输完整。
- macOS 27.2.1 arm64，以本机原未签名 Runner 构建产物重新生成 IPA，运行 `npm run build:ios`，再次执行命中缓存。完整发布资源目录的 78 项清单验证通过。`device/ios-device --check-usb-stream` 在不连接设备的情况下验证 ABI v1 和 13 个必需符号。macOS 和 Windows 安装验收脚本均调用该检查。
- 在[首次安装验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48968597785/job/150614942107)中，macOS 已经生成 DMG，但签名后 Python.framework 新增了 `device/_internal/Python.framework/Versions/3.13/_CodeSignature/CodeResources`。本机 dev.7 安装样本也只多出该文件。[共用校验器](../../script/ios-provisioning-resources.mjs)仅在 macOS arm64 的安装后模式、同版本 Python 与 Resources/Info.plist 都已作为普通文件列入清单时，接受该位置新增的非空普通文件。暂存、缓存和其他目标仍严格比对清单，安装验收继续执行应用的完整签名检查。[回归测试](../../test/ios-helper-resources.test.cjs)覆盖签名前后、版本、目标、链接、缺件和多余成员。升级 Python 时须核对实际 framework 布局并复跑安装验收。
- 生产助手 SHA-256 为 `13b21e824a0ead2a8bc3f9f0e491febb04ccb269a53ca3135523eb3989530dbd`，PYZ 为 `075e02d418dd6cbddc5f398b355d01787ca04547ef0a351bf0fd35252daf76c7`，完整声明为 `e4ec49d201b984ace3f7f1fbd37fe39ac613c3d3b67a9da3553fa9b28c6cd0b2`。运行 `inventory-ios-helper.py --onedir --json --fail-on-drift`，PYZ 316 项、基础模块 154 项、独立源码 0 项、元数据 1 份，历史受限根和声明冲突包均为 0，无漂移。用本机平台清单和助手实物执行许可预检，仍报告桌面和签名器的 AGPL-3.0 声明。
- iOS 27.2.1 已配对 USB iPhone，完整生产助手连续三次均返回 535 条进程和 3 条用户应用绑定（1.95、1.01、1.00 秒），普通启动 Safari 成功。本机仅对 Windows x64 核对目标依赖图、交叉检查和合成夹具。双平台安装与升级以修复后的 CI 结果为准。真实签票与冷挂载、旧版设备、拔插和跨版本回退仍需验收。回退应同时恢复旧流、镜像入口、锁定依赖、声明和构建检查，再重建助手。
