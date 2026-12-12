# 配对 USB 的 IPv6 TCP 流库

[scrcpy-plus-ios-usb-stream](Cargo.toml) 提供可由 ctypes 加载的 Rust 动态库 `ios_usb_stream`，在一个上下文中处理同一 USB 对端的多条 TCP 流。依据[仓内 USB 契约](../ios-device/usb_rsd.py)与 smoltcp 的 [Device 接口](https://docs.rs/smoltcp/0.14.0/smoltcp/phy/trait.Device.html)独立实现。仅在内存中交换完整 IPv6 包，客户端没有宿主机网络接口、系统 socket、监听、转发、发现、磁盘 I/O 或目标选择入口。只有[合成对端](src/tests.rs)使用栈内监听。

本次独立编写的 Rust 组件采用仓库的[组件 MIT 文本](../../LICENSES/MIT.txt)，仅覆盖本目录自有实现。第三方 crate 各自的声明与校验材料见[清单](../../vendor/ios-usb-stream/manifest.json)。桌面、CLI/MCP 和原签名器的根包许可未变。配对、CDTunnel 握手、设备身份核验和拆帧由调用方负责。三个 pmd 包是否退出仍以[冻结助手实物](../../docs/maintenance/ios-usb-stream.md#构建与实物)为准。

## 私有 C ABI v1

以[头文件](ios_usb_stream.h)为准。所有调用使用 `ios_usb_` 前缀和 C 调用约定。上下文为单线程独占的不透明指针，ctypes 应显式声明参数和返回类型，包括 `new` 的 `c_void_p`。除 IPv6 地址外整数均为主机序。缓冲区由调用方持有，必须对给定长度有效且不与上下文重叠。所有函数都不保留调用方指针。无效参数、失败的流和已释放 ID 返回 -1。字节操作要求长度或容量在 1 到 INT32_MAX 之间，0 返回值表示暂无进度。

1. 核对 `abi_version() == 1`。向 `new` 交付已验证的 16 字节网络序主机与对端地址、协商 MTU 和单调毫秒时间。地址须为同一 /64 中不同的 IPv6 单播地址，MTU 为 1,280 至 16,000。创建失败返回空指针。非空上下文用完后调用一次 `free`。
2. `open` 只接受该对端已确定的服务端口，返回正整数 ID。每个上下文最多同时保留 16 个 ID，释放后可复用容量，旧 ID 失效。每流各有 16 KiB 的 TCP 收发缓冲，连接建立超时 10 秒。已连接的空闲流不受此超时影响。
3. `feed` 每次接收一个完整 IPv6 包，长度或地址错误返回 -1。与已有流无关的同链路包及过期回复会被消耗并忽略，避免产生额外应答。输入、输出队列各限 32 帧。`feed` 返回 0 时保留原包，轮询并排空输出后重试。
4. `poll` 接受不倒退的毫秒时间，返回下次等待的 0 至 1,000 毫秒。新输入、开流、读写及半关闭应立即唤醒轮询。每次轮询后重复 `drain` 直到返回 0，每次只取一帧。容量不足返回 -1 并保留该帧。建议提供协商 MTU 大小的输出缓冲。
5. `state` 返回 1 表示连接中，2 表示已建立，3 表示收到对端 FIN，4 表示正常关闭，-1 表示失败。按 `write` 和 `read` 的实际字节数推进。状态 3 仍须读取至 0，若本地尚未关闭写端仍可回复。`finish` 排入 FIN，之后只读，等待对端时状态仍可能为 2。
6. 正常关闭应继续轮询、排空输出和剩余数据，至状态 4 后 `release`。已排队的最后一个 ACK 仍可取出。连接失败也须释放 ID。调用方负责 USB 中断、取消及业务超时。
7. 提前 `release` 视为取消，立即清理该流的缓冲和待处理帧。对已建立的连接，若输出队列有空间，库会排入一帧 TCP 重置通知。继续 `drain` 才能把它交给对端。若其他流已占满队列，取消仅在本地生效，保留其他流的帧。取消不保证交付此前 `write` 接受的数据。

### 等待发送确认

未发布的 ABI v1 增加必需符号 `int32_t ios_usb_pending(ios_usb_ctx *ctx, int32_t id)`，版本号仍为 1。加载时须同时校验该符号。它只查询指定流的 TCP 发送队列，返回未发和已发未确认的载荷字节总数。正常关闭后即使还有只读尾部数据也返回 0，连接失败、无效上下文或失效 ID 返回 -1。

传输 Cryptex 时，调用方应先送完自己的待写数据，再继续处理 USB 收发和 `poll`，直至 `pending` 返回 0。仅取完 `drain` 输出无法确认对端收齐数据。TCP 确认也不代替设备服务返回的业务结果。

## 验证与限制

2026-12-12，基线 `fe59f3f3`，macOS 27.2.1 arm64，Rust/Cargo 1.95.0，单作业。[14 项合成回归](src/tests.rs)在调试版和 release 版均通过。格式、Clippy 和 C 头文件语法检查通过。Windows x64 MSVC 仅完成库和测试目标的交叉编译检查，未链接或运行。

| 合成输入 | 观察结果 |
| --- | --- |
| 16 流双向数据 | 同一对端 16 个服务各接收 16 KiB 不同内容并回复。第 17 个 ID 被拒绝，释放后同一服务可获得 16 个不同的栈内源端口。 |
| 零窗口和 ACK | 暂扣 ACK 时，已发和未发部分都计入待确认字节数。对端通告零窗口后，本流的 5 字节保持待发，另一条流可独立清零。恢复窗口后，收到并处理 ACK 才清零。另验超时、重置、正常关闭、尾部待读和失效 ID。 |
| 双向各 4 MiB 加 37 字节 | 同时暂停两侧读取，发送和接收缓冲填满后两侧写入均返回 0，另一条流仍可传输。恢复后分别以 4,093 和 3,001 字节的缓冲读回，每段比对一致，两端完成关闭。 |
| 取消后重开同一服务 | 原版释放 ID 后模拟对端仍处于 ESTABLISHED。修复后，未交给 USB 的旧数据被丢弃，重置通知的序号与对端期望一致，另一条流继续传输。重开后旧回复被忽略，新回复可读。另验队列饱和时不挤掉其他流的帧。 |
| 坏帧、队列满和取消 | 截断、尾随数据、地址不符、空指针、无效长度和时间倒退被拒绝。短输出缓冲不丢帧，队列满后可重试，旧回复不传给新 ID。 |
| 无应答、重置及坏校验和 | 未应答连接超时，重置的流报告失败，其他空闲流仍可收发。损坏的回复未交付，重传数据正确。 |
| 16,000 字节协商 MTU，16,393 字节上行 | 客户端 IP MTU 取 `min(协商值, 1460)`，普通 IPv6/TCP 首部后最多 1,400 字节数据。首写不足时续写，最大帧 1,460 字节，逐字节比对一致。 |
| 双方分别先关闭写端 | 另一方仍能回复。客户端在 TIME-WAIT 到期后仍可分次读完最后的数据，随后状态为 4。正常释放保留最后的 ACK，未生成重置通知。 |

按[既有大包回归](../../docs/maintenance/ios-usb-rsd.md#大包传输)设置 8,192 字节上限。在临时副本中仅将 [src/lib.rs](src/lib.rs) 的 `mtu.min(1460)` 换成 `mtu`，重跑 `large_upload`，实测 16,000 字节帧触发断言。固定上限没有实现动态路径 MTU 探测，实际吞吐量和其他路径上限待测。

本地 release 库为 `target/release/libios_usb_stream.dylib`，Windows 预期文件名为 `ios_usb_stream.dll`。用 `nm -gU` 核对 13 个导出。C 程序通过头文件链接并调用当前动态库，确认 ABI 版本为 1，新开流的 `pending` 为 0，释放后为 -1。

以下为新增 `pending` 前的联验记录。Python 3.13.9 ctypes 实际加载并调用原有 12 个函数，以大于 32 位的起始时间和独立合成报文完成握手、三字节请求与 FIN、两字节响应与 FIN、读完关闭及释放后取出最后的 ACK。

另在内存中加载 `e4ccf473` 的 `usb_stream.py`，让其从 release 目录加载当前动态库。独立合成服务确认首次拨号取消后收到一次重置通知。同端口重连，按 64 KiB 分块写入并逐次等待 `drain()`，4,194,341 字节逐字节一致。收到响应并关闭后，流表、任务和上下文均已释放。此项为本地联验，未改动 Python 源码。

集成负责人反馈 `ceaf8ee4` 配合 `e4ccf473` 在 iOS 27.2.1 真机成功 4 次。该结果对应收尾前版本，本次取消行为变更尚未复测真机。

## 构建与声明成本

[现有资源脚本](../../script/build-ios-provisioning.mjs)用 Python 和 PyInstaller 冻结助手，另用 Cargo 构建签名器。独立 Rust 栈可以复用编译工具链。接入仍需增加每平台原生库的构建、加载和签名验证，更新资源摘要、打包清单和第三方声明。当前签名器的 metadata 不会收集本目录。

| 路线 | macOS arm64 / Windows x64 第三方包 | 取舍 |
| --- | --- | --- |
| [smoltcp 0.14.0](https://github.com/smoltcp-rs/smoltcp/blob/v0.14.0/Cargo.toml) | 8 / 8，锁定 17 个 | [0BSD](https://github.com/smoltcp-rs/smoltcp/blob/v0.14.0/LICENSE-0BSD.txt)，要求 Rust 1.91+。关闭默认功能，只开 `alloc`、`medium-ip`、`proto-ipv6`、`socket-tcp`。无需 Tokio，调用方负责轮询和定时。 |
| [jktcp](https://github.com/jkcoxson/jktcp) 0.1.7 | 29 / 28，本次解析锁定 53 个 | MIT。[仓内 idevice](../ios-sign/forks/idevice/Cargo.toml)将其列为可选项，基线签名器未锁入。禁用默认功能后仍引入 futures、rand、tokio、tracing。本轮仅对比依赖图。 |

计数按 `cargo tree --target` 中包名和版本去重，包含构建依赖，不含本地根包。jktcp 为单流批次的独立对照，唯一测试依赖为 `jktcp = { version = "=0.1.7", default-features = false }`，未提交其锁文件，传递版本可能变化。

多流版使用 `alloc` 让上下文拥有 socket 和缓冲区。[Cargo.lock](Cargo.lock) 的 17 个第三方条目与 `ceaf8ee4` 逐项相同，包含版本、来源、依赖和归档摘要。归档 SHA-256 已与本地下载的 crate 逐个比对。下表列出两个目标都使用的 8 个包，其中只有 cfg-if 和 stable_deref_trait 与[签名器锁文件](../ios-sign/Cargo.lock)完全相同。

| 包和版本 | Cargo 许可表达式 | 已核对的正文文件 |
| --- | --- | --- |
| smoltcp 0.14.0、managed 0.8.0 | `0BSD` | `LICENSE-0BSD.txt` |
| bitflags 1.3.2 | `MIT/Apache-2.0` | `LICENSE-MIT`、`LICENSE-APACHE` |
| byteorder 1.5.1 | `Unlicense OR MIT` | `COPYING`、`LICENSE-MIT`、`UNLICENSE` |
| cfg-if 1.0.5、hash32 0.3.1、heapless 0.9.4、stable_deref_trait 1.2.1 | `MIT OR Apache-2.0` | `LICENSE-MIT`、`LICENSE-APACHE` |

锁文件和 metadata 另含 defmt、defmt-macros、defmt-parser、proc-macro2、quote、syn、thiserror、thiserror-impl、unicode-ident。两个目标的编译图都未启用这 9 个包。若随包提供完整依赖源码，还须核对这些材料，尤其是 unicode-ident 的 `LICENSE-UNICODE`。依赖图不能代替最终二进制核查。

## 复验与下一步

在本目录运行。首次获取依赖需要访问 crates.io，Windows 检查需要已安装对应 Rust 标准库。

```sh
cargo fetch --locked
cargo fmt --check
cargo test --frozen -j 1 -- --test-threads=1
cargo test --frozen --release -j 1 -- --test-threads=1
cargo build --frozen --release --lib -j 1
cargo clippy --frozen --all-targets -j 1 -- -D warnings
cargo check --frozen --all-targets --target x86_64-pc-windows-msvc -j 1
cargo tree --frozen --target aarch64-apple-darwin
cargo tree --frozen --target x86_64-pc-windows-msvc
cargo metadata --frozen --format-version 1
```

集成时应验证真实 USB 上的大文件确认、取消重开及拔插断线，保持握手对端与设备身份绑定。尚需验证双平台冻结助手、安装版和动态库签名，复核实际模块、散装文件、元数据与 notices 后再判断三个 pmd 包是否退出。
