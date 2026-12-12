# iOS 27 开发者镜像的 Cryptex 安装

2026-12-12，首次实现 `0dd66cff`，挂载保护见 `66761b7b`。分支 `codex/mit-cryptex-ticket` 的 `902bccef` 让[安装服务](../../native/ios-device/cryptex_service.py)和[离线回归](../../native/ios-device/test_cryptex_service.py)使用仓内 [DDI 票据接口](../../native/ios-device/ddi_ticket.py)。后续补上安装后版本确认。本批未改动生产入口、冻结规则或许可证。

## 接到挂载路由

[挂载路由](../../native/ios-device/ddi_mount.py)在 `44677d00` 已切换能力判定和安装服务。锁定版的 `mounter.uses_cryptex_image` 会在调用时导入旧的 `services.cryptexd`，只换最后一步仍会加载镜像仓库。

1. iOS 27 普通 USB 连接抛出 `RSDRequiredError`。Runner 核对选定设备与隧道的 UDID 后，在同一 RSD 上调用 `cryptex_service.uses_cryptex_image`。只在服务或功能明确不支持时继续走原个性化镜像分支。
2. 取图前执行 `raise_if_cannot_mount()`。构造 `CryptexdService(lockdown)` 记住设备身份后，取回经 `ddi_images.fetch_cryptex_ddi` 校验的目录，再调用 `auto_install_ddi(restore_dir=restore)`。外层捕获两种 `AlreadyMountedError`。失败后不换镜像或隧道。

需要同一 RSD 的 `peer_info`、`udid`、`product_version`、`require_feature` 和 `start_remote_service`。预检与复查共用 [image_service](../../native/ios-device/image_service.py) 的 `PersonalizedImageMounter`，由它处理已握手和原始 shim 流。取消握手的清理修复见 `1424cc20`。Runner 保有隧道，安装服务只关闭自己打开的连接。

构建指纹需覆盖 `cryptex_service.py` 和 `ddi_ticket.py`，保留 `h11`、`certifi`、CA 文件及[锁文件](../../native/ios-device/requirements.lock)中的 `asn1crypto` 和 `cryptography`。`f22805cb` 已使用仓内异常、XPC 整数、文件描述符、上传传输和 RSD 会话。生产入口和冻结复验见[组合记录](ios-ddi-images.md#接入与冻结复验)。

## 挂载保护和残留记录

合成对端复现了 `44677d00` 的两种分歧。签名后若 `CopyDevices` 出现 Developer，或查询只带 `DetailedError` 而没有 `Error`，原复查仍可能发送卸载和安装。若 `Personalized` 的 `IsMounted` 明确为假，原复查会把未挂载的记录当成可用镜像。改为每次都执行与取图前相同的查询和判断。已挂载的 Personalized 由外层直接复用，其他开发镜像、矛盾字段、无效记录及查询错误均会阻止写入。仅在 Cryptex 清单中存在一条记录，不能证明镜像已挂载。

在签名成功后先核对实际上传连接具有异步请求、文件传输和收取回执的接口，并完成连接。若存在残留记录，先连好清理通道，再复查清单、挂载、开发者模式、目标身份和上传流的关闭状态。仅对未挂载且标识和版本均未改变的唯一 DDI 发出限定版本的移除请求。清理成功后重读 nonce，必要时重新签名。上传前再核对清单中已无 DDI、没有其他挂载、设备一致且上传流仍可用。一直复用预先连好的上传连接。没有原子替换接口，不能排除最后一次检查后的外部竞争、断线或设备拒绝。写入失败不会自动重试。

## 票据请求和校验

`976c0386` 对旧接口的调用限于 `TSSRequest()`、`add_cryptex1_tags(identity, chip, nonce)` 和 `tags()`。本批在已配对的 DDI 安装路径内，依据下方清单字段和合成请求对照实现 19 个字段。读取 nonce 后再次核对同一 RSD 的身份，再构造请求。

- `ddi_ticket.request_fields()` 生成 `@HostPlatformInfo`、`@VersionInfo` 和每次独立的大写 UUID。只请求 `@Cryptex1,Ticket`。
- 清单的 `Cryptex1,ChipID` 和 `Cryptex1,ProductClass` 转为整数。沿用清单的 Type、SubType、UseProductClass、NonceDomain、Version 和 PreauthorizationVersion。设备返回的芯片号和 ECID 按此顺序各编码为 8 字节无符号大端数，拼为 `Cryptex1,UDID`。ProductionMode 为布尔值，Nonce 为 48 字节，UniqueTagList 为空字节串。只取已校验的 GenericTrustCache、CryptexInfoPlist、GenericVolume 三个 Digest。
- `ddi_ticket.fetch_ticket(..., cryptex=True)` 复用 XML plist 编码、固定 HTTPS 地址、证书链和主机名校验。请求限 1 MiB，应答正文限 4 MiB。要求 HTTP 200、完整报文、成功前缀和非空二进制 `Cryptex1,Ticket`。拒绝跳转、压缩、重复字段、携带 Error 的应答和仅含 AP 票据的应答。默认的 PersonalizedDMG 分支仍只取 `ApImg4Ticket`，保留 1 MiB 票据上限及镜像服务原有的 IM4M 检查。
- 此路径改为直接建立 TLS 连接，不读取系统 HTTP 代理。依赖代理的网络需另行验证。TLS、HTTP 和票据解析失败对上层只报告静态 `TSSError`。超时和取消向上传递，已取得的流会关闭。首次取票失败时不进入卸载或上传。设备仍负责验证 Apple 签名和 nonce 的最终有效性。

### 卸载和上传前的 IM4M 检查

在 `f22805cb` 的合成残留 DDI 场景，HTTP 成功应答内的 `Cryptex1,Ticket = b'x'` 触发一次卸载、五次文件传输和六次进度回调。加固后同一探针抛出 `TSSError`，三项计数均为零。校验位于 `_sign` 返回后，覆盖首次取票和清理后 nonce 改变时的重新取票。卸载前和上传前再次读取同一域的 nonce，变动时停止写入。若清理已成功且改变了 nonce，只允许重新取票一次。新票据无效时不上传，也不再次卸载。

- 复用 [image_service 的 DER 解析](ios-image-service.md#im4m-检查)核对单个不超过 1 MiB 的 IM4M、整数版本、非空签名、唯一 MANB、MANP 和组件集合，拒绝截断、尾随数据、重复字段及标签错位。证书序列必须非空，逐项用 `cryptography.x509.load_der_x509_certificate` 检查 DER 结构。设备收到原票据字节。结构检查无法证明证书链受信或签名有效，最终认证由设备完成。
- 本机 `cryptexctl-personalize(1)` 描述 ECID、BNCH 等身份字段。原 11.57.1 公开的 `CryptexAssetType`、`CRYPTEX1_PAYLOAD_KEYS`、`CryptexdService.install` 和 `TSSRequest.add_cryptex1_tags` 说明提供了资产标签、请求标识和个性化组件的依据。仅使用本地公开接口和仓内请求数据，没有真实票据样本。这些资料不足以证明所有 iOS 27 设备的返回编码。
- 本次仅支持可直接对照的格式。MANP 中的 BNCH 必须逐字节匹配提交的 48 字节 nonce，设备标识至少有一项可核对，UDID 按请求的 16 字节比对，ECID 按已核对的设备值比对。同时出现时不能冲突。若有 CHIP 或 CPRO，只接受与请求的 Cryptex 芯片号或生产模式对应的值。没有猜测其他 nonce 哈希转换或 AP 字段别名。分别要求 `gtcd`、`ginf`、`gtgv` 的 DGST 与请求的信任缓存、信息 plist、卷哈希三个摘要对应。无法按此格式核实的票据会被拒绝，包含可能由设备接受的其他编码。真实格式仍待授权集成验证。

本批在 `f22805cb` 工作树中禁用联网、DNS 和旧设备库导入，直接回归 52/52，以下组合回归 202/202。覆盖每个截断位置、异常证书、单字节、摘要互换、标识和 nonce 冲突、清理后旧票据复用、签名期间 nonce 改变及五流正常传输。合成 IM4M 复用 `test_image_service.ticket`，证书和签名均为无效测试内容。`test_ddi_mount.py` 继续导入 `test_cryptex_service.TICKET` 即可。自定义测试设备或载荷时应使用 `cryptex_ticket(ticket_fields(...))` 构建匹配的合成数据。

```sh
cd native/ios-device
python -B -X dev -W error -m unittest test_cryptex_service test_ddi_ticket test_image_service \
  test_ddi_mount test_rsd_session test_xpc_transport test_xpc_values
```

## 安装后版本确认

在 `902bccef` 重现了错误完成。合成包版本为 `1.0`，安装回执为零，最后的 `copy-installed` 返回同一标识的 `0.9` 或 `9.9` 时，旧逻辑仍返回对应记录并报告 164/164 字节。

本机 Darwin 手册 `cryptex.plist(5)` 的 Basic Identity Keys 将 `CFBundleIdentifier` 和 `CFBundleVersion` 列为必填字符串，另列的可选 `Version` 可与包版本不同。`cryptexctl-create(1)` 也按 CFBundleVersion 描述版本。锁定版 11.57.1 公开的 `CryptexdService.install` 说明将名称和版本归于上传的 `info`，将 `cryptex1_properties` 归于构建身份。`copy_installed` 说明返回已安装的标识和版本。上述资料没有保证个性化参数 `Cryptex1,Version` 或预授权版本与安装清单版本相同。

1. 校验四个组件摘要后，从待上传的同一份 `Image.dmg.cryptex_info` 解析包标识和版本。要求标识为 `com.apple.MobileAsset.DDI`，版本为非空、可打印且首尾无空白的字符串。无效 plist、重复字段、缺项或身份不符在取票、清理和上传前停止。
2. 收到零错误后，最终清单须有唯一 DDI，其 `remote-cryptex-identifier` 和 `remote-cryptex-version` 与包身份逐字相等，并在查询返回后复核同一 RSD。无法确认时抛出异常，进度不报完成，不补发安装或卸载。没有版本归一化或新旧排序，`1.0.0` 不能代替 `1.0`。

仅依据本机手册、已安装库的公开说明和合成输入核对，未读取实际 DDI。真机集成需核对所用 `27B52` 包身份和设备清单的版本表示。若字段缺失或格式不同，当前实现会停止。即使版本相同，清单也无法单独证明镜像内容或排除其他客户端同时安装同版本。

## 来源和行为边界

依据[公开 CLI 契约](https://github.com/doronz88/pymobiledevice3/blob/master/docs/guides/cli-recipes.md)、[RSD 目录样例](https://github.com/doronz88/pymobiledevice3/blob/master/misc/RemoteXPC.md)、[27B52 拆分清单的字段定义](https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/a9ae4c1c47105d195d860badf04c0e2a835b99d8/PersonalizedImages/Xcode_iOS_DDI_Cryptex/BuildManifest.plist)及仓内调用契约独立编写。只读检查已装 [pymobiledevice3 11.57.1](https://pypi.org/project/pymobiledevice3/11.57.1/) 的公开签名和说明，以合成文件及替身记录旧服务发出的请求、类型、应答和异常。未移植旧服务实现，测试输入不含真实镜像、清单、票据、设备标识或账号。

- `Restore` 只接受 `ddi_images` 规范化的五个固定文件。交接后重新核对清单 SHA-256 和四个载荷的 SHA-384，上传已核对的同一份字节。拒绝符号链接、重解析点、空文件、路径变更、错误的个性化标志和重复身份。DMG 上限 256 MiB，其他文件各 4 MiB。升级镜像时同步复核两模块的清单摘要、名称、字段和大小。
- RSD 的设备标识、系统版本和 ECID 须有效，个性化芯片实例须匹配 ECID 及目录提供的 ChipID。使用 `ReadIdentifiers` 和 `CryptexInstall` 能力。按清单的 `Cryptex1,NonceDomain` 传无符号句柄。当前支持 56 字节结构，从偏移 2 取 48 字节，核对尾部小端长度。签名请求包含该 nonce、芯片与 ECID 组成的标识、信任缓存、信息和卷哈希的摘要。通用 DMG 本身不参与个性化。
- 端点和应答字段参照[公开 TSS 协议用例](https://github.com/libimobiledevice/libtatsu/blob/master/src/tss.c)。旧版 `send_receive` 的 HTTP 调用替身在 `STATUS=2` 与 `MESSAGE=SUCCESS` 同时出现时仍交出测试票据。仓内接口严格要求 `STATUS=0&MESSAGE=SUCCESS&REQUEST_STRING=` 前缀。
- 安装请求在一条 RemoteXPC 连接上依次声明并发送 `image`、`trustcache`、`im4m`、`info`、`volumehash`，ID 为 1 至 5。回调 `progress(sent, total)` 可选，按文件边界同步报告累计字节，包含票据。仅在设备明确返回零错误且通过[版本确认](#安装后版本确认)后报告总数并返回标识与版本。单独的进度消息不能证明成功。一般查询限时 15 秒，签名等待 45 秒，上传及回执合计 180 秒，其中回执最多 60 秒。取消后同步文件读取线程仍可能继续到返回，但不会再派发安装。

## 验证和后续

macOS 27.2.1 arm64，Python 3.13.9，使用主检出的既有虚拟环境只读运行。测试以临时目录和合成 plist 替换发布摘要，模拟 RSD、安装、TSS 和文件传输，实际执行签名参数构造及 XPC 请求编码。

版本确认修复后直接测试 46/46。复现中的两种错误版本均停在 150/164，只有精确匹配的 `1.0` 到达 164/164。另测包版本与个性化参数及可选 Version 分别不同、身份字段含歧义、复查时设备变化、经真实 XPC 编码传输五份合成载荷后旧版本重新出现。

按下方临时导出方案联跑通过 168/169。唯一失败为 `test_ddi_mount.IntegratedImageTests.test_cryptex_download_through_confirmed_install_on_one_raw_route` 的第四个文件仍硬编码 `b'info'`。新夹具需要可解析的合成 plist。在内存中将该断言的期望值换成同一测试已保存的 `files['Image.dmg.cryptex_info']` 后 169/169 通过。此断言留给集成批次更新，当前提交未改路由测试。

票据迁移前，在独立进程禁用 `pymobiledevice3.restore` 会在 `976c0386` 的 `cryptex_service.py` 第 19 行触发导入错误。迁移后同时阻止网络、DNS 和旧 restore、remote、cryptexd、mobile_image_mounter、developer_disk_image、ipsw_parser 等模块的导入，直接回归 40/40，组合回归 163/163，无跳过。覆盖目标在读取 nonce 时变化、生产模式与 64 位边界、nonce 更新后二次取票、错误和重复字段、证书拒绝以及取票中取消后的连接关闭。

另将 `976c0386` 的 `_ticket` 和本批 `_ticket` 以相同合成输入调用。分别在旧 `requests.post` 和新 `ddi_ticket._exchange` 处截取 XML，禁止旧库的 `send_receive`。两套清单字段、三组芯片和 ECID、布尔及两种整数的 0/1 共六种生产模式表示、两组 nonce 共 72 种组合。校验各自 UUID 为大写 UUIDv4 并统一该字段后，72/72 组 XML 逐字节一致。等价范围限于请求正文，未验证真实服务和设备端结果。

`976c0386` 缺少配套 XPC 模块。以下在仓库根目录用本地 `c6a6acc4` 临时导出 Runner、RSD 和传输，再覆盖当前 DDI 文件，仅运行合成测试。

```bash
stage=$(mktemp -d)
git archive c6a6acc4:native/ios-device | tar -xf - -C "$stage"
cp native/ios-device/{ddi_mount,ddi_images,ddi_ticket,image_service,cryptex_service}.py "$stage/"
cp native/ios-device/test_{ddi_mount,ddi_images,ddi_ticket,image_service,cryptex_service}.py "$stage/"
cd "$stage"
python -B -X dev -W error -m unittest test_cryptex_service test_ddi_ticket test_image_service \
  test_ddi_mount test_rsd_session test_xpc_transport test_xpc_values
```

挂载保护批次直接测试 34/34。与路由和镜像服务合跑 81 项通过，2 项因独立基线没有 Runner 传输和 RSD 会话而跳过。新增用例经 `ddi_mount.ensure_developer_image` 进入真实的 plist 查询。另以合成字节流驱动锁定版 RemoteXPC，检查清理连接建立期间出现其他挂载时不会发出写请求，正常清理后重新查清单再传五个文件。

在临时目录合并 `353dd08c` 的助手、`1424cc20` 相对 `e0779695` 的助手增量和挂载保护批次的两个 Python 文件，追加 `test_rsd_session test_xpc_transport test_usb_rsd.UsbRsdTests`，合跑 120/120。另有 13 组合成 socketpair 探针通过，覆盖有无残留记录时的复查结果、五流上传、连接关闭和仅支持字典的 XPC 被拒。探针模拟 USB 拨号、票据应答和 Runner 状态，保留实际握手和消息编解码。

早期 `0dd66cff` 直接回归 24/24，与基线的启动测试合跑 38/38。内存接到 `0cc98b83` 后用 `4a8eb87f` 的 `xpc_values.decode_frame/encode_frame` 往返合成安装请求，700 字节一致。该对照只验证编码兼容性。

未连接设备、访问真实签名或安装服务、下载镜像或生成冻结包。实际 TSS 应答、设备 nonce 和安装回执、未挂载冷启动、残留 DDI 恢复、同隧道启动 Runner、断连、Windows 和两平台安装包仍需在集成批次验证。
