# iOS Developer 与 Personalized 镜像挂载

2026-12-12，基线 `e0779695`。新增[镜像服务](../../native/ios-device/image_service.py)和[直接回归](../../native/ios-device/test_image_service.py)。本批只交付设备服务，未改生产入口、镜像获取、Cryptex 安装、冻结规则或许可声明。

## 集成

在 `0cc98b83` 的 `ddi_mount.py` 保留原来的版本分流、取图顺序和 Runner 对隧道的所有权。将两个挂载类改从 `image_service` 导入。预检和实际挂载使用同一上下文。传统路径也可以先调用 `raise_if_cannot_mount()`，这样 iOS 16 关闭开发者模式时会在取图前退出。

| 路径 | 预检 | 通过后用已校验路径调用 |
| --- | --- | --- |
| 17 以前 | `DeveloperDiskImageMounter(lockdown=lockdown)` 的 `await service.is_image_mounted('Developer')` 为真则返回 | `await service.mount(image, signature)` |
| 17 至 26 | `PersonalizedImageMounter(lockdown=lockdown)` 的 `await service.raise_if_cannot_mount()` | `await service.mount(image, build_manifest, trust_cache)` |

- [挂载路由](../../native/ios-device/ddi_mount.py) 只将 `image_service.AlreadyMountedError` 视为已挂载。身份不符、设备返回冲突记录和其他错误都不会走该分支。
- 路由自行比较 `Version("17.0")` 与 `Version("27.0")`。iOS 27 起使用 [Cryptex 服务](ios-cryptex-service.md)检查安装能力和目录。
- 支持已有配对的 `usb_services.LockdownSession`，也支持 `6628f179` 的 USB 桥和提供 `product_version`、`start_lockdown_service` 的连接。原始会话会在同一控制连接上读 `ProductVersion`。路由自身需要版本属性，宜使用 USB 桥。RSD 服务名带 `.shim.remote`，已有握手的流直接使用。`6073ac6f` 仅提供未握手的服务流，本模块会在该流上核对 `RSDCheckin`、`StartService` 两帧。仅镜像服务具备这项适配，其他 RSD 调用方仍需独立核对。外层须继续验证目标 UDID。
- 切换时更新构建缓存输入、冻结测试和路由替身，复核冻结实物与 notices。个性化路径在缓存未命中时加载 `ddi_ticket.py`。当前助手仍有旧入口和其他依赖，尚不能据此删包或变更许可。

## 写入条件

1. `LookupImage` 中的有效签名或明确存在标志会阻止写入。iOS 14 起，空签名、明确不存在或仅有完成状态时还要用 `CopyDevices` 核对 `EntryList`。遇到另一种开发镜像、矛盾字段或不明确的清单就退出。14 以前需要明确的查询结果。iOS 16 起还要确认开发者模式。调用 `mount` 会重查，已挂载时不会读本地文件。
2. 传统签名沿用取图层校验过的文件对。个性化路径按镜像 SHA-384 查设备端 IM4M。仅在没有签名且返回完成状态，或明确报告需要个性化的 `InternalError` 时，在同一提供方重开镜像服务。其他错误或坏票据直接停止。新票据使用板号、芯片号、ECID、设备 nonce 和 `Ap,` 标识。若提供方也报告 ECID，必须一致。
3. 签票前重验 `27B52` 的清单 SHA-256，固定值要与 `ddi_images` 一同更新。只选唯一匹配的生产域 Personalized 身份，分别比对 DMG 与信任缓存的 SHA-384。取图层提供的路径是唯一的本地输入。按清单规则构造两个组件，通过 [HTTPS 签票](#personalized-签票)取得 `ApImg4Ticket`。缓存及新票据都由 [IM4M 检查](#im4m-检查)核对结构、ECID、两个摘要和签名及证书字段是否存在，已知板号或芯片号时还比对对应字段。Apple 签名与 nonce 的最终有效性由设备验证。
4. 上传前和挂载前分别重查挂载状态。收到 `ReceiveBytesAck` 才分块发送原始字节，收到传输 `Complete` 才允许后续挂载，最终需要明确的完成应答。全程不卸载、不滚动 nonce、不重试写入。设备端没有原子检查与挂载操作，最后一次检查后仍有竞争窗口。断线后不假设写入结果，后续操作需重新查询。

本模块将 DMG 读入内存快照，限制为 256 MiB，按 256 KiB 写入并等待流控。签名上限 4096 字节，清单和信任缓存各 4 MiB。快照保证参与摘要与实际发送的字节一致。传统文件对仍依赖上游校验和缓存路径在打开前未被改写。服务握手、单次查询、签票、传输、挂载分别限时 15、30、60、120、60 秒。外层负责建连和总时限。

## Personalized 签票

基线 `44677d00`。该版本使用的 `pymobiledevice3 11.57.1` 在 `restore/tss.py` 第 49、1164 行向 HTTP 地址提交请求，未设置请求超时。[独立签票模块](../../native/ios-device/ddi_ticket.py)只处理 PersonalizedDMG。依据下文的公开清单、仓内合成输入和基线公开 API 的离线请求行为编写。没有改动镜像服务握手、Cryptex 或生产接线。

- 清单中的 `ApCurrentProductionMode`、`ApRawSecurityMode` 和 `ApRequiresImage4` 分别匹配请求的生产模式、安全模式及 IMG4 支持情况。只使用匹配规则中的布尔 `EPRO` 和 `ESEC`，最终两者都必须为真。两个摘要均限 48 字节。保留原主机、版本、随机 UUID、设备标识、nonce 和两个组件的字段。规则适用范围限固定清单，更新镜像时重新核对。
- 通过锁文件已有的 `h11` 和 `certifi` 向 `https://gs.apple.com/TSS/controller?action=2` 直接 POST XML。TLS 校验证书链和主机名。只开一次连接，不跟随跳转，不回退到明文，不读取系统 HTTP 代理。总时限 45 秒，建连和写入各 10 秒，单次读取 20 秒，关闭等待最多 2 秒。取消时关闭已取得的流。
- 请求和二进制票据各限 1 MiB，应答正文累计限 4 MiB。要求 HTTP 200、完整 HTTP 消息和成功前缀 `STATUS=0&MESSAGE=SUCCESS&REQUEST_STRING=`，拒绝压缩、部分内容、重复 plist 字段、错误应答及缺失或非二进制的 AP 票据。错误信息不包含请求、原始应答、设备标识或底层解析异常。超时保留 `TimeoutError`，取消继续传递。
- 集成后的构建缓存包含 `ddi_ticket.py`，保留 `h11` 与 `certifi` CA 文件。IM4M 解析使用 `asn1crypto`。两种票据均由本地客户端申请，设备负责核验 Apple 签名。

在下述 macOS 助手环境使用[独立签票测试](../../native/ios-device/test_ddi_ticket.py)和已迁移签票替身的镜像测试。拦截网络和 `pymobiledevice3` 导入时前两组共 31 项通过。加上路由的合成冷挂载用例共 32 项通过，后者仍需路由及 Cryptex 的现有依赖。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest test_ddi_ticket test_image_service \
  test_ddi_mount.IntegratedImageTests.test_personalized_download_and_cold_usb_mount_with_offline_ticket
```

另在内存载入 `44677d00` 的签票函数，用替身截获 `send_receive` 调用。两组规则各配三组板号、芯片号和 ECID，去掉双方独立生成的 UUID 后，6 组请求的 XML plist 逐字节相同。验证覆盖证书校验配置、模拟证书拒绝、分块与截断、跳转、大小限制、脱敏、取消以及拒签和票据错配后无上传。测试只使用合成报文，没有外部网络、Apple 签票或设备操作。尚未验证真实 TLS 握手、企业代理网络、服务回执、Windows 或冻结包。

## IM4M 检查

基于 `526ff025`。在 `image_service._check_ticket` 内按需使用[锁定版本](../../native/ios-device/requirements.lock)的 [asn1crypto 1.5.1](https://pypi.org/project/asn1crypto/1.5.1/)（MIT），没有新增助手模块。依据 [IM4M 的公开字段说明](https://theapplewiki.com/wiki/APTicket#IM4M_APTicket/ApImg4Ticket_format)、[X.690 编码规则](https://www.itu.int/rec/T-REC-X.690-202102-I/en)、库的公开 `parser.parse` 和 `parser.emit` 接口、仓内设备和镜像夹具独立编写。合成票据继续用另一套已锁定的 `asn1` 编码器构造。

- 接受最多 1 MiB 的单个 IM4M 序列。按固定层次检查名称、非负版本、清单、非空签名字节和证书序列。每层最多处理 128 个直接子项，拒绝不定长、非最短长度、截断和尾随内容。证书只检查非空条目外层，内容保持不透明。没有递归解析证书、验证证书链、验证签名或生成签名。原票据字节保持不变，最终认证由 iOS 执行。
- `MANB` 下从 `MANP` 读取设备字段。私有标签必须与内层四字符名称一致，同一集合拒绝重复名称。标识按非负 64 位整数读取，接受高位为 1 时必需的前导零。ECID 必须与目标一致，已知的板号和芯片号须分别匹配 `BORD`、`CHIP`。字段顺序不影响匹配。
- `ltrs.DGST` 必须匹配信任缓存，另一个载荷的 `DGST` 必须匹配 DMG。两个预期值均为 48 字节 SHA-384 摘要。保留原先按摘要识别镜像的行为，不限定测试用名称 `pddi`。附加元数据集合不能替代镜像摘要。无效票据在 `ReceiveBytes` 前停止。

仅用本机生成的合成输入，对照锁定版 `pyimg4` 的公开解析结果。五个 ECID（含无符号上界）、两个板号、两个芯片号、三个镜像名称及五组目标条件共 300 组，匹配结果一致。另覆盖旧解析路径会接受的重复容器、标签名称冲突、尾随数据及空证书条目，新检查一律拒绝。直接回归还逐字节截断样本并验证票据大小和字段数的边界。

在新进程屏蔽网络连接、DNS、`pyimg4`、`pylzss`、`lzss`、`pymobiledevice3` 和 `developer_disk_image` 后运行下列测试，44 项通过，无跳过。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest test_image_service test_ddi_ticket
```

**集成依赖。** 单独加载本模块并检查票据不会导入镜像解压库。`526ff025` 的 Cryptex 仍经 `pymobiledevice3.restore.tss` 间接拉入 `pyimg4` 和 `pylzss` 提供的 `lzss`。在 `4763cc56` 的临时 RSD 导出中组合本批 DDI 与 `902bccef` 的 Cryptex 签票改动，屏蔽旧 TSS、旧 RemoteXPC、旧挂载服务、镜像包及上述解压依赖，[组合回归](ios-ddi-images.md#取图前的设备和协议校验) 262 项通过，无跳过。冻结产物和其他入口的实际依赖仍需主集成批次检查。未改锁文件、冻结配置或许可声明，未读取真实票据、访问设备或请求签名。

## 来源和证据

- 依据 [idevice 服务说明](https://idevice.wiki/docs/service-reference/files-apps/mobile-image-mounter/)、[go-ios 镜像 API](https://pkg.go.dev/github.com/danielpaulus/go-ios/ios/imagemounter)、[RSD 握手说明](https://pkg.go.dev/github.com/danielpaulus/go-ios/ios#RsdCheckin)、[公开协议字段表](https://deepwiki.com/master131/iFakeLocation/6.2.2-ios-17%2B:-personalized-image-mounting)及[缓存未命中的公开日志](https://www.scribd.com/document/857653309/idevice-log)核对请求、阶段和应答。没有收录设备日志或标识。
- 对照 [27B52 Personalized 清单](https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/a9ae4c1c47105d195d860badf04c0e2a835b99d8/PersonalizedImages/Xcode_iOS_DDI_Personalized/BuildManifest.plist)中的身份、`ltrs` 载荷、组件和规则。参考 [IM4M 格式](https://theapplewiki.com/wiki/APTicket)生成合成 DER。仅查阅公开清单，未下载镜像。
- 结合仓内 [USB 快查夹具](../../native/ios-device/test_usb_services.py)、`0cc98b83` 挂载契约和锁定版 11.57.1 公共 API 的离线黑盒行为独立实现。用合成设备和替代的 TSS 发送方法记录查询字段、签票标签及服务重开次序。新代码和直接回归均不导入旧挂载模块。

首批验证使用 macOS 27.2.1 arm64，Python 3.13.9，锁定助手环境。以下直接回归 21 项和原 USB 快查 5 项合计 26 项通过。单独禁用 site 包也能导入模块。

```sh
cd native/ios-device
python -B -S -c 'import image_service'
python -B -X dev -W error -m unittest -v test_image_service \
  test_usb_services.UsbServiceTests.test_confirmed_personalized_image_skips_legacy_mount_before_runner_start \
  test_usb_services.UsbServiceTests.test_missing_or_ambiguous_signature_requires_full_mount_backend \
  test_usb_services.UsbServiceTests.test_legacy_and_cryptex_versions_never_reuse_a_personalized_lookup \
  test_usb_services.UsbServiceTests.test_ddi_port_refusal_and_malformed_lookup_use_full_backend \
  test_usb_services.UsbServiceTests.test_ddi_query_preserves_lock_and_trust_errors
```

另在新进程拒绝网络连接、域名查询和导入旧挂载模块、`developer_disk_image`、`ipsw_parser`、`remotezip2`，21 项直接回归通过。覆盖两类镜像、空签名与挂载竞争、清单替换、票据错配、握手错误、取消、中断及上传确认。使用合成清单时只在测试内替换固定摘要。TSS 请求组装和 IM4M 解析使用实际库，发送方法被替换。

用 `git show` 在内存载入上述独立提交进行附加联验。按集成段替换 `0cc98b83` 路由的导入、版本判断、能力查询和异常捕获，核对清单固定值一致，用合成文件替代取图。16.7.1、17.0 和 26.4.2 都通过冷挂载与已有镜像退出。用 `6628f179` 的真实 USB 桥加模拟端口完成签票前重连，用 `6073ac6f` 的真实会话加合成目录和本机成对套接字验证握手、525,056 字节传输、挂载及服务关闭后 RSD 仍可用。

未连接真实设备、账号或 TSS，未测 Windows、冻结和安装包。接入批次需在授权环境核对各版本实际返回的 IM4M 字段和缓存未命中格式，验证冷挂载、离线复用、挂载竞争、内存峰值、拔插恢复及 Runner 启动。

## USB 写入与挂载回执

[原生流接入后](ios-usb-stream.md#构建与实物)，RSD 镜像服务在收到握手、查询、上传和挂载回复时同步检查 Python 队列与 TCP 未确认字节。失败或取消先中止服务流，再关闭该流，保留发现连接和其他服务。正常挂载若在关闭时超时则报告失败。配对端口的中断也会先丢弃积压写入，由原会话负责关闭。复验用内存对端和真实动态库，真实冷挂载仍待验证。
