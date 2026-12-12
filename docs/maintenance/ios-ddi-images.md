# iOS 开发者镜像的定位、下载与缓存

2026-12-12，基线 `e0779695`。在 `eddbaef0` 的[镜像获取](../../native/ios-device/ddi_images.py)和 `0cc98b83` 的[挂载路由](../../native/ios-device/ddi_mount.py)上接入两项独立实现。[Cryptex 服务](ios-cryptex-service.md)从 `0dd66cff` 移入 `3b49bc60`，[传统和个性化镜像服务](ios-image-service.md)从 `0529f02f` 移入 `2c356ff2`。下文记录组合后的接口与验证。以下保留独立实现的基线与验证范围。生产入口、冻结和锁文件的变化见[接入与冻结复验](#接入与冻结复验)。

## 供挂载服务调用

入口均为同步函数，涉及文件校验和网络读取。在事件循环内用 `await asyncio.to_thread(ddi_images.fetch_personalized_ddi)` 等待，避免阻塞同一隧道上的其他服务。调用方保留已挂载判断、版本分流、设备身份选择、个性化和挂载。

| 基线自动选择的路径 | 入口 | 返回值 |
| --- | --- | --- |
| iOS 17 以前 | `fetch_developer_ddi(product_version)` | 两个 `Path`，依次为 DMG 和分离签名。按主次版本精确匹配，例如 16.4.1 对应 16.4。 |
| iOS 17 至 26 | `fetch_personalized_ddi()` | 三个 `Path`，依次为 `Image.dmg`、`BuildManifest.plist`、`Image.dmg.trustcache`。直接使用返回路径。 |
| iOS 27 起 | `fetch_cryptex_ddi()` | 一个可作为 `Restore` 使用的目录 `Path`。除上述三个文件外，包含 `Image.dmg.cryptex_info` 和 `Image.dmg.root_hash`。相同文件名在两种镜像中的内容不同。 |

校验失败、非预期 HTTP 应答和未收录的版本会抛出 `DdiError`。超时、网络和文件系统异常也会向上传递。只有整组校验通过才返回，调用方不能从失败的尝试中自行拼接文件。集成时已将模块加入[构建指纹](../../script/build-ios-provisioning.mjs)并复查 [PyInstaller 收集规则](../../native/ios-device/ios-device.spec)、间接导入、元数据及 notices。下载使用锁文件中已有的 `certifi` CA 包。

## 挂载适配层与剩余依赖

[device.py](../../native/ios-device/device.py) 将是否要准备镜像传给 [runner_rsd](../../native/ios-device/usb_rsd.py)。它通过 [ensure_developer_image](../../native/ios-device/ddi_mount.py) 分流，并在镜像服务退出后再进入 Runner 启动阶段。准备失败或取消时不再启动。设备服务报错、只读进程降级及错误码映射使用仓内的异常类型。

分流依据为[上游公开指南](https://github.com/doronz88/pymobiledevice3/blob/master/docs/guides/cli-recipes.md)、[已挂载镜像的处理说明](https://github.com/doronz88/pymobiledevice3/blob/master/docs/guides/troubleshooting.md)、锁定的 `pymobiledevice3 11.57.1` 公开方法签名和离线模拟。

- 传统镜像先查 `Developer`。已挂载直接返回，未收录的主次版本保留 `DeveloperDiskImageNotFoundError`。个性化路径先调用 `raise_if_cannot_mount`，避免已挂载时因断网失败。后续由 [image_service.py](../../native/ios-device/image_service.py) 在同一提供方上重查、处理签票和上传。两种服务报告的 `AlreadyMountedError` 均视作已有可用镜像。
- iOS 27 起，普通 USB 连接在任何取图前抛出带原设备标识和版本的 `RSDRequiredError`。通过现有 `start_remote_service` 接口识别 RSD，不要求第三方 RSD 类。由 [cryptex_service.py](../../native/ios-device/cryptex_service.py) 的 `uses_cryptex_image` 判断能力。仅当能力查询返回 `InvalidServiceError` 或 `DeviceFeatureNotSupportedError` 时才依基线选用个性化镜像。其他错误、取消和取图失败不会触发第二次写入或改用另一种镜像。
- Cryptex 预检结束后关闭该服务流。下载前记录 RSD 的设备标识和芯片身份，下载后将已验证目录交给同一 RSD 的仓内安装服务。若身份改变，在打开安装连接前终止。签票前后都复查挂载，活跃镜像不会被卸载。仅当两次查到同一版本的残留 DDI 且确认未挂载，才可能清理该指定版本。设备端没有原子检查和替换操作，详见[残留清理与竞争窗口](ios-cryptex-service.md#来源和行为边界)。取消时不派发后续挂载，已启动的同步下载或签名线程可能继续运行。
- `image_service.open_image_stream` 为预检、重新打开的镜像服务及每次 Cryptex 复查提供同一个连接入口。已握手的流直接使用。`6073ac6f` 的 RSD 只提供 `start_lockdown_service_without_checkin`，此时对 `com.apple.mobile.mobile_image_mounter.shim.remote` 在 15 秒内完成[协议版本 2 的握手](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)，核对 [RSDCheckin 和 StartService 两帧](https://pkg.go.dev/github.com/danielpaulus/go-ios/ios#RsdCheckin)。失败或取消只关闭该服务流。DTX 使用自己的原始流，DDI 不修改 RSD 对象、拨号器或底层库。

**组合依赖。** `976c0386` 通过仓内 `xpc_values` 构造整数和文件描述符，经 `xpc_transport` 传输。安装服务要求上传方具备完整文件流接口，在清理残留镜像前试编码安装声明。应用必须在冷挂载时也使用仓内 RSD。五个 DDI 模块可在禁用 `pymobiledevice3.remote`、`pymobiledevice3.services.mobile_image_mounter`、`pymobiledevice3.services.cryptexd` 和 `developer_disk_image` 的进程中运行。本批仍依赖 `pymobiledevice3.exceptions`、Cryptex 路径的 `restore.tss` 与 `requests`、个性化路径的 `pyimg4` 与 `h11`，以及 `certifi` 和 `packaging`。

**集成变化。** 上述依赖为独立实现阶段的快照。组合后移除了旧设备异常、旧 TSS 和通用镜像解压库。构建指纹和服务声明覆盖五个镜像模块，详见[接入与冻结复验](#接入与冻结复验)。

## 取图前的设备和协议校验

基于 `976c0386`、`c6a6acc4` 的服务流和 `4763cc56` 的可选只读 ECID。两种镜像服务先查询挂载状态。已挂载直接返回，无需安装能力、镜像文件或签名。未挂载时从 iOS 16 起核对开发者模式。

- `image_service.device_identity` 在取图前记住提供方的 UDID、系统版本、ECID 和目录给出的芯片型号。ECID 和芯片型号只接受正的 64 位整数，布尔值无效。若目录与会话不一致，立即停止。只有旧接口没有 `ecid` 属性时才从目录取得 ECID。新接口明确给出 `None` 时，可变目录不能自行补写它。取图、签票和上传期间会再核对目标。
- 个性化路径保留原有的按镜像摘要查询票据顺序。目录或提供方已给出的 ECID、芯片型号要与设备查询和 IM4M 中对应字段一致。设备查询省略 ECID 时可用已核对的会话值。未提供 ECID 的普通 USB 桥仍需从设备查询取得它。当前流程在取得镜像后核对设备查询和票据，失败时不会上传。
- 对 iOS 27 起的未挂载设备，只有服务缺失或不支持 `CryptexInstall` 时才选择个性化路径。Cryptex 必须有目录 ECID。在取图前检查 `ReadIdentifiers`，通过同一 RSD 的 `start_remote_service` 验证已记录的协议类型及上传接口，随即关闭未连接的客户端。此步骤不调用 `connect`，也不额外拨号。明确声明非 XPC 的端点、缺少必需能力或上传接口不匹配都会终止本次操作。安装前仍检查实际发送连接。镜像服务复查只需要原始流的 `reader`、`writer` 与 `close`。

离线复核使用以上两个 RSD 提交的临时导出，叠加本批五个 DDI 模块和对应测试，拒绝外部连接、域名查询与上述旧后端导入。分别通过 249 和 251 项，均无跳过。

```sh
python -B -X dev -W error -m unittest test_ddi_images test_ddi_mount test_ddi_ticket \
  test_image_service test_cryptex_service test_rsd_session test_rsd_stream \
  test_xpc_values test_xpc_transport test_core_launch test_dtx_connection test_dtx_wire \
  test_device.RunnerLaunchTests \
  test_device.DeveloperImageTests.test_start_routes_mount_to_tunnel_only_when_required \
  test_device.DeveloperImageTests.test_cancel_or_pairing_failure_during_ddi_probe_stops_startup
```

另复跑 RemoteXPC、DDI 和 Runner 组合核验报告中的十个路由及四个边界场景。沿用报告的临时入口接线、成对套接字与合成镜像，改用 `4763cc56` 和本批 DDI。缺少读取能力或协议不符时取图调用均由一次降为零。ECID 冲突停在上传前。正常模拟冷挂载经一次发现、三次镜像握手和六次 Cryptex 业务连接，传完五个文件后复查安装并进入 DTX。没有真机、真实签票、下载或冻结验证。

## 定位顺序与写入范围

1. 先检查本应用按镜像类型或主次版本、上游提交分开的缓存。默认路径为 macOS 的 `~/Library/Caches/Scrcpy Plus/DDI` 或 Windows 的 `%LOCALAPPDATA%\Scrcpy Plus\DDI`。三个入口都支持 `cache_dir=`。指定后只使用该目录、显式传入的本地来源和固定下载源，不自动查找本机其他镜像。
2. 传统镜像只读查找 `/Applications/Xcode.app` 或显式 `xcode=` 指定的应用包，再查找 `~/.pymobiledevice3/Xcode.app`。相对目录为 `Contents/Developer/Platforms/iPhoneOS.platform/DeviceSupport/<主次版本>`。
3. 另两种镜像只读查找 `~/.pymobiledevice3/Xcode_iOS_DDI_Personalized` 或 `~/.pymobiledevice3/Xcode_iOS_DDI_Cryptex`，兼容旧个性化目录里的 `Image.trustcache`。随后尝试已展开的 `/Library/Developer/DeveloperDiskImages/iOS_DDI/Restore` 或显式 `restore_dir=`。支持公开的拆分布局和原始构建号文件名，仅在暂存副本中规范化清单。不会打开或挂载外层磁盘镜像。
4. 本地没有完整且匹配的文件组时，从固定提交的 `raw.githubusercontent.com` HTTPS 地址下载整组。拒绝跳转、部分应答、超限或长度不符的内容。没有长度头时仍限制累计字节并逐文件验摘要。单次套接字超时上限 20 秒，等锁和分块读取共享 150 秒预算。DMG 上限 256 MiB，分离签名 4096 字节，其余单文件 4 MiB。

同一组在进程间通过 [flock](https://docs.python.org/3.13/library/fcntl.html#fcntl.flock) 或 [msvcrt.locking](https://docs.python.org/3.13/library/msvcrt.html#msvcrt.locking) 互斥。锁文件保留，进程退出后操作系统释放锁。命中时重新验全部文件。初次发布将校验好的目录整体改名，修复污染时先备齐整组，再持锁逐文件替换已知成员，不清空其他目录。中途断网或截断不会覆盖旧文件。强制终止可能遗留临时目录，后续查找不会复用它。接口返回路径，无法防止其他程序在返回后改写文件。

## 数据来源与复核

依据 [0.3.0 对外说明](https://pypi.org/project/developer-disk-image/0.3.0/)、[固定提交的公开目录](https://github.com/doronz88/DeveloperDiskImage/tree/a9ae4c1c47105d195d860badf04c0e2a835b99d8)和仓内调用契约独立实现。仅用原环境中已安装包的公开签名及离线行为核对文件名、元组顺序、默认路径、版本分流和 `27B52` 构建号。探针隔离用户目录，替换仓库返回值和设备服务，禁止联网。`ddi_images.py` 可独立于原镜像包和设备包运行。

只读取 Git 树元数据及以下两份公开清单，未下载 DMG。传统镜像按 [Git blob 对象](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects)的 SHA-1 同时核对镜像与签名。固定树有 40 组，从 11.4 至 16.7，代码只接受表内版本。可用 `git ls-tree -r a9ae4c1c47105d195d860badf04c0e2a835b99d8 DeveloperDiskImages` 在具备该公开树的仓库复核。

| 27B52 公开文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| [Personalized 清单](https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/a9ae4c1c47105d195d860badf04c0e2a835b99d8/PersonalizedImages/Xcode_iOS_DDI_Personalized/BuildManifest.plist) | 800656 | `3c4eee2be4a0a853044dc32dbbd62699302b1dfd317aaf4f1cf36368b7639bb0` |
| [Cryptex 清单](https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/a9ae4c1c47105d195d860badf04c0e2a835b99d8/PersonalizedImages/Xcode_iOS_DDI_Cryptex/BuildManifest.plist) | 804097 | `537391eb2f37e604fc693f422c1568af97220067853e663391ba3e8258569d6e` |

两份清单各有 141 条 `BuildIdentities`。122 条提供个性化镜像和信任缓存的 48 字节摘要，18 条只有 20 字节摘要，另 1 条提供四个 Cryptex 组件。提取对应组的六个 SHA-384 摘要作为固定值，运行时先验整份清单，再验组件。两份清单各自保留另一组的原始路径，能交叉核对 `022-22446-061.dmg`、`022-22432-061.dmg` 和 `Firmware/` 下的配套文件。改回原名再转换成另一组的公开路径后，规范化 XML 的 SHA-256 与另一份清单一致。代码不按未经验证的清单路径访问文件。

更新镜像时需一起复核上游提交、两份清单、原路径、六项 SHA-384 及传统镜像表。固定摘要只证明与所选来源一致，Apple 签名、设备适配和再分发授权须另行核验。此次未随源码加入镜像或清单。

## 验证和后续

macOS 27.2.1 arm64，Python 3.13.9，使用基线助手环境。取图阶段的 [23 项合成测试](../../native/ios-device/test_ddi_images.py) 另在 Python 3.14.7 上通过。以下命令从 `native/ios-device` 执行。

```sh
python -B -S -W error -m unittest test_ddi_images
python -B -X dev -W error -m unittest test_ddi_images test_ddi_mount test_image_service test_cryptex_service
```

独立分支第二条命令 94 项通过，2 项依赖其他分支的传输模块。另用 `git archive 94973528 native/ios-device` 导出临时源码，加入 `6073ac6f` 的 `rsd_session.py`、`test_rsd_session.py` 及本批四个模块和四个测试。禁用对外连接、域名查询和旧挂载服务及镜像包的导入后，以下 122 项全部通过，零跳过。运行结束时再次检查 `sys.modules`，三个旧导入根均未加载。

```sh
python -B -X dev -W error -m unittest test_ddi_images test_ddi_mount test_image_service \
  test_cryptex_service test_rsd_session test_device.RunnerLaunchTests \
  test_device.DeveloperImageTests.test_start_routes_mount_to_tunnel_only_when_required \
  test_device.DeveloperImageTests.test_cancel_or_pairing_failure_during_ddi_probe_stops_startup
```

[组合回归](../../native/ios-device/test_ddi_mount.py) 用合成文件和票据贯通校验缓存、传统镜像上传、个性化冷挂载及 Cryptex 五个文件的模拟传输和最终清单核对。真实 RSD 类配合合成目录和本地成对套接字验证握手、选定端口、服务关闭和 RSD 保持可用。另一项用 `94973528` 的 `device.operate`、`device.start_runner` 和模拟服务核对 `usb_rsd.runner_rsd` 只开一次，安装和 `dtx_connection.DvtProvider` 共用同一个 RSD。覆盖错误握手、半途 EOF、取消、挂载竞争及不得切换镜像的失败。

未下载实际镜像、请求 Apple 个性化、连接设备、挂载镜像或操作真实安装服务。尚未验证实际 Xcode 文件、冷挂载、票据和回执、同隧道真机启动、Windows 文件锁、冻结和安装包。接入后需在两平台复验冷缓存、离线复用、残留恢复、拔插和启动结果。

## 接入与冻结复验

> 本节保留替换设备库及镜像库后的中间实物。最终同批交付的[原生流与完整资源核验](ios-usb-stream.md#构建与实物)已移除余下的三个网络包。

2026-12-12 在 `fc0bd117` 上组合验证。之前各节记录独立开发阶段。桌面和自动化仍调用同一个设备助手，不新增命令或设置。现行桌面和签名器许可保持不变。

- [Runner 的 USB 服务](../../native/ios-device/usb_rsd.py)复用已配对目标。保留 iOS 17–26 已挂载快查，其他情况按版本重新检查。只有选择的 USB 标识和系统版本都与 RSD 一致，才使用该目录。版本缺失、身份变化或冲突的挂载记录会终止流程。不得把发现阶段的 ECID 单独作为挂载凭证。
- 传统镜像上传前复核实际读取的 DMG 与签名字节。[个性化镜像服务](ios-image-service.md)用 `asn1crypto` 只读核对 IM4M 结构和绑定，设备负责验证签名。无须加载 pyimg4 或压缩库。[Cryptex](ios-cryptex-service.md#安装后版本确认)核对上传包的标识和版本，重读安装结果确认一致后才报告完成。公开远端和固定摘要见[来源](#数据来源与复核)。安装包不携带 Apple 镜像。镜像和票据的网络可用性、Apple 材料授权仍需单独核实。
- [锁文件](../../native/ios-device/requirements.lock)从 97 行裁至 19 行，其中 `asn1` 与 `enum-compat` 供合成测试编码使用。空目录新建 Python 3.13 虚拟环境并安装锁文件，`pip check` 通过。[spec](../../native/ios-device/ios-device.spec)按实际导入收集，[声明生成器](../../native/ios-device/notices.py)检查源码、PYZ、标准库归档、证书数据和扩展模块，拒绝旧库回流。退役旧缓存目录只读复用，保留既有 IPA 暂存路径，不删除用户数据。
- macOS 27.2.1 arm64 初次组合，`python -m unittest discover -s native/ios-device` 425 项通过，iOS 和发行相关 Node 定向 137 项通过。PyInstaller 导出独立目录后运行 `notices.py` 和 [inventory-ios-helper.py](../../script/inventory-ios-helper.py) 的 `--onedir --json --fail-on-drift`。PYZ 从 2,387 项降至 762 项，基础模块 154 项、独立源码 0 项、元数据 4 份。仅剩 `pmd_net_addr`、`pmd_net_proto` 与 `pmd_pytcp`，未发现声明漂移。
- USB iPhone（iOS 27.2.1）实际处于已挂载状态。源码验证时拦截下载、签票、上传及安装，执行 `runner_rsd(udid, prepare_image=True)` 查询已挂载镜像后，从同一 RSD 读取了 535 条进程。初版冻结助手另两次返回 535 条进程，每次有 3 条用户应用绑定。没有执行真实冷挂载、签票、清理、Runner 重启或应用安装。
- Windows 与双平台安装版、多设备和拔插未测。冷挂载需分别验证传统、个性化和 Cryptex 路径，包括网络中断和升级后回退。回退应恢复原 Runner 入口、异常映射、冻结规则、依赖锁、构建缓存输入和声明，重新构建助手。保留原缓存、配对记录与已挂载镜像。

### 组合审查与补测

首版 `f22805cb` 之后新增以下验证。

- 传输关闭或取消时丢弃未发出的数据，拒绝文件编号不匹配、文件未写完就返回成功的应答。RSD 镜像 check-in 明确失败或服务名不符时关闭流。镜像准备完成后，只有启动端点缺失才在原 USB 隧道内重新发现一次，同时复核目标身份，不重复挂载。
- [上游 27B52 的元数据文件](https://github.com/doronz88/DeveloperDiskImage/blob/a9ae4c1c47105d195d860badf04c0e2a835b99d8/PersonalizedImages/Xcode_iOS_DDI_Cryptex/Image.dmg.cryptex_info)为 428 字节，SHA-384 与 `ddi_images.py` 固定值一致。[安装结果核对](ios-cryptex-service.md#安装后版本确认)从中读出 `com.apple.MobileAsset.DDI` 和 `27.2.52.0`。iOS 27.2.1 已挂载设备的只读清单与两字段一致。仅读取这份元数据和设备状态，未下载镜像或触发卸载。
- [清点工具](ios-frozen-inventory.md)增加 `pyimg4` 与 `pylzss` 的核验。后者分别检查同名发行包与名为 `lzss` 的扩展。精简环境下助手 444 项、清点 12 项通过。

### 复审修复

- iOS 17–26 个性化流程同时核对 RSD 与 USB 返回的芯片身份，包括已缓存票据的情况。已知的 ECID 或 ChipID 有冲突时，在签票或传输前失败。缺失可选字段时仍检查实际可用的设备返回。
- [Cryptex](ios-cryptex-service.md) 在清理残留和上传前检查 IM4M、请求中的设备标识、nonce 及组件摘要，拒绝单字节、截断或绑定不符的票据。仅支持能够核对这些字段的票据编码。未取得真实 TSS 返回，实际系统版本兼容性待验证。设备负责最终签名验证。
- macOS arm64 的助手 456 项、清点 12 项与 Node 定向 137 项均通过。空目录重建后 PYZ 777 项、基础模块 154 项、独立源码 0 项、元数据 4 份，3 个受限导入根无变化，清点无漂移。助手 SHA-256 为 `63660dff4f93e61e2d422a3e73dbac864e5cd9f8861312d7309cbff9011f18aa`，PYZ 为 `5f11d273eb8a9f08505490fccf34a35de566248eb1d4269ea6c4d9845e0ed9e3`，Python 声明为 `01f295a18d3edd7475db3b13b6970a6e2dd8e8ef1f074800ac9f360f8a42a5a2`。
- 复测同一台已配对的 iOS 27.2.1 设备。禁用下载、取票、清理和安装后，源码经已挂载检查拿到 535 条进程。冻结助手两次查询均有 535 条和 3 条用户应用绑定。冷挂载、安装和 Windows 仍待复验。
