# HDC 归档、SDK 源码与共享库核查

## 官方预编译 HDC

2026-12-13，基线 `94cc7ae0` 加工作区改动。任务 C 已改用 [OpenHarmony SDK Manager](https://repo.harmonyos.com/sdkmanager/v5/ohos/getSdkList) 返回的 **Toolchains 26.0.0.38 Release（API 26），HDC 3.2.0f**。三个目标都从官方独立 ZIP 取件，旧 HDC 镜像退出当前下载路径。此变更仅涉及主机工具。Hypium 与设备视频库仍独立核查。

### 选版和取件

以 POST JSON 查询上面的 SDK Manager，使用 `supportVersion=26.0-ohos-single-2`，分别传入下表的 `osType` 和 `osArch`。筛选 `path=toolchains`、`releaseType=Release` 并按版本各段数值比较，三组最新正式版一致。服务返回 `license=OpenHarmony-SDK`。每个 ZIP 内的 `toolchains/oh-uni-package.json` 均标记 API 26、平台 26.0.0、版本 26.0.0.38 和 Release。另可查 [OpenHarmony 7.0 公共 SDK 目录](https://repo.huaweicloud.com/openharmony/os/7.0-Release/)。以下摘要只对应 SDK Manager 独立 ZIP。

| osType / osArch | ZIP 字节 | ZIP SHA-256 前 12 位 | HDC 前 12 位 | SDK libusb 前 12 位 |
| --- | ---: | --- | --- | --- |
| windows / x64 | 77,717,327 | `3d927dbc315d` | `9d32d2bc6bb6` | `1324edd2c85c` |
| darwin / arm64 | 75,168,194 | `cb751d4d79fa` | `8dcc25459984` | `fab4cba98fdd` |
| darwin / x64（兼容） | 75,526,576 | `4c1b1702bae5` | `49ec3e7ff1ff` | `9b231ecbc643` |

[SDK 清单](../../vendor/harmony-host/sdk.json)固定下载地址、大小、归档和 NOTICE 摘要，[成员表](../../vendor/harmony-host/members.json)按归档摘要索引原件。[初始化](../../script/resources.mjs)先验 ZIP，再从 `toolchains/` 只取 HDC 和配套 libusb，验证长度及 SHA-256 后切换目录。下载失败时保留旧缓存并报错。构建会拒绝与新清单不符的旧文件。后续升级需同时更新清单、成员、声明和[声明输入摘要](../../vendor/harmony-host/notice-inputs.json)。

### 验证与交付范围

- 同一检出优先复用核验通过的 `resources/hdc`，其次从[本地缓存](../build-guide.md)恢复，最后自动下载。三平台各缓存两份 SDK 原件，共 19,206,592 字节。用不可用的下载地址在三个空目录并发初始化，均从缓存恢复并通过暂存及审计，暂存目录未带入缓存。另验证缓存损坏时重新下载及下载失败时保留原目录。
- 按表将三个归档存为 `windows-x64.zip`、`darwin-arm64.zip`、`darwin-x64.zip`，在仓库根运行 `python -B docs/maintenance/evidence/check-hdc-sdk.py <归档目录>`。三份归档、六个二进制、架构及三份 SDK NOTICE 已核对。脚本还逐字节比较 [SDK 声明](../../vendor/harmony-host/sdk-notices.txt)。升级时加 `--write` 可重新汇编。只合并三个目标中正文完全相同的 HDC 和 libusb 分组，保留原始许可正文。
- SDK 的 HDC 分组列 Apache-2.0，原配 libusb 为 1.0.28。Windows 初始化与 macOS 显式签名封装继续采用[本项目可重建的 libusb 1.0.26](../../vendor/harmony-host/libusb/libusb-README.md)。macOS 开发缓存保留 SDK 原配。用 LIEF 0.16.4 对照 PE 导入和 Mach-O 绑定，Windows 使用 24 个 libusb 符号，两种 Mac 各 25 个。原配 99 个导出、重建库 90 个导出都覆盖所用符号。此项只验证符号覆盖。
- Windows x64、Node 24.24.0，三目标隔离初始化、暂存、审计与临时 ASAR 声明读回一致。本地 `resources/hdc` 已通过真实官方下载更新。运行 `node script/check-host-libusb.mjs resources/hdc` 返回 `Ver: 3.2.0f`。隔离端口 28710 上核对服务进程及加载的 DLL，重建库摘要为 `08ffa236129f…`，原生 CLI 与 hdckit 均枚举到零台设备。测试服务已关闭。Mac 两架构按版本函数的参数核对为 3.2.0f。
- [#363 的 macOS arm64 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49006850265/job/150736363605)在 `9ebac4aa` 验证 SDK 原配 HDC 与 libusb 的签名、读取 HDC 版本。换入项目重建库后对两件文件执行 `codesign --force --sign -` 临时签名。检查报告为 `Ver: 3.2.0f`，设备枚举返回 `[Empty]`。此项未使用正式分发签名或 USB 真机。
- [本批原件与源码对照](#api-26-原件与源码对照)已定位两份 macOS HDC 的四组第三方静态依赖，并补入新版署名。[项目方确认](harmony-native-audit.md#项目方确认)涵盖本批拆分随包、换库及重签。公开源码与原件的确切构建对应关系仍待生产者记录佐证。

### API 26 原件与源码对照

2026-12-13，基线 `40f57e8c` 加本次改动。重查 SDK Manager，三个 Toolchains 正式版条目的 URL、大小及 SHA-256 与[锁定值](../../vendor/harmony-host/sdk.json)相同。按目标和归档摘要从[成员表](../../vendor/harmony-host/members.json)核对 `resources/hdc-cache` 中三份 HDC 和三份配套 libusb，大小及 SHA-256 均相符。本次未执行 HDC、连接设备或重签。

从 [OpenHarmony 7.0 公开 SDK](https://repo.huaweicloud.com/openharmony/os/7.0-Release/) 的 `ohos-sdk-windows_linux-public.tar.gz` 和 `ohos-sdk-windows_linux-public_20260829.tar.gz` 各读取前 131,072 字节，解压首个成员 `manifest_tag.xml`。两份 XML 各 133,639 字节，SHA-256 分别为 `a3b8d8c517b89dd7a7c06cf3727528d4366a0bde69801f5c67d0933e55246cb1` 和 `b4d31383b332a43907c16adda5347b4b50f4a73059508bb44695bf23c950cbef`。下表五项及构建项目的修订均一致。仅取公开大包中的清单作对照，未核验整个大包或认定其与 SDK Manager 独立 ZIP 相同。

| [主机目标](https://github.com/openharmony/developtools_hdc/blob/e7468ef49421bf3e78d79f7dd2ec77260ecbe0c0/BUILD.gn#L394-L496) | 公开源码修订 | macOS arm64 目标数 | macOS x64 目标数 |
| --- | --- | ---: | ---: |
| HDC 3.2.0f | [e7468ef4](https://github.com/openharmony/developtools_hdc/tree/e7468ef49421bf3e78d79f7dd2ec77260ecbe0c0) | 46 | 46 |
| libsec · libboundscheck 1.1.16 | [2ae82839](https://github.com/openharmony/third_party_bounds_checking_function/tree/2ae82839ecaaa7d031e66ccbd2076d671acfd615) | 11 | 11 |
| libuv 1.52.0 | [26cb8e7a](https://github.com/openharmony/third_party_libuv/tree/26cb8e7ae51f0d1ee65a390e3225224c28fca2fe) | 31 | 31 |
| LZ4 1.10.0 | [20813c1a](https://github.com/openharmony/third_party_lz4/tree/20813c1a8e000c80c6ceab35e4ecea44d01a58ec) | 1 | 1 |
| OpenSSL 3.0.9 · libcrypto + libssl | [448a1103](https://github.com/openharmony/third_party_openssl/tree/448a110352e8c36cc29828f53ffe0a44c1d56500) | 768 + 38 | 781 + 38 |
| 共计 | | 895 | 908 |

版本列来自对应源码的 `HDC_VERSION_NUMBER` 或 `README.OpenSource`。按[上游生成顺序](https://github.com/openharmony/developtools_hdc/blob/e7468ef49421bf3e78d79f7dd2ec77260ecbe0c0/scripts/hdc_hash_gen.py)复算协议摘要 `73c487f8b34a2ba5`，三个原件均含此值。两份 Mach-O 的 `N_OSO` 条目分别无重复，全部 46 个 HDC 目标都能按名称定位到本表修订的实现。按下文[历史脚本](evidence/check-hdc-notices.py)的规则去除构建机前缀并排序，两个清单的 SHA-256 依次为 `e1fb89be33555908116596a890ed16ab4908f1d0da1cb4ff73955306c5c75dfa`、`c17c096da0cafd48f83e3b066ad5954fb87c223b26114437e31a35180f83e1c1`。两份原件的 `LC_CODE_SIGNATURE` 区域均含 `Developer ID Application: OpenAtom Foundation (RVSQZNHQM5)`。该字符串不能验证签名有效性，也不能证明允许替换签名。

Windows PE 偏移 4,409,064、4,415,808 分别有 `1.52.0`、`1.10.0`，4,896,998 有 `OpenSSL Default Provider` 和紧邻的 `3.0.9`。`../src/barrier.c` 和 `../src/rwlock.c` 仍紧随对应的线程断言，另有 libc++abi 路径。[7.0 构建配置](https://github.com/openharmony/build/blob/3c2643c42feb53de8858b4d8914c9f8fda819458/prebuilts_config.json#L802)列出 MinGW-w64 11.0.1，保留[线程库对照署名](../../vendor/harmony-host/hdc-winpthreads-reference.txt)。这些特征与源码相符，仍缺 Windows 完整链接清单。不能将 Mac 目标数套用到 PE。

[7.0 对照声明](../../vendor/harmony-host/hdc-sdk-reference-notices.txt)补入 HDC 2025、2026 年文件头、libuv 的 `src/idna.c` 及 LZ4 的 `lib/lz4.c`。LZ4 库目录许可署名止于 2020 年，实际源文件头止于 2023 年。两项均保留。五项源码中与[历史声明](../../vendor/harmony-host/hdc-reference-notices.txt)逐字节相同的许可、署名和 NOTICE 在新版中按文件名交叉引用。保留两份声明，避免把旧版本号当作当前版本。上述核对能识别一批相关源码，确切修订、补丁、构建参数和全部运行库仍需生产者的记录。

#### 离线复验 API 26

按[脚本](evidence/check-hdc-sdk-references.py)的 `INPUTS` 取表中五个源码归档。下载地址为 `https://codeload.github.com/openharmony/<项目>/tar.gz/<完整提交>`，分别保存成 `<项目>-<完整提交>.tar.gz`。在仓库根运行以下命令。仅检查源码和声明时，可省略 `--cache` 和路径。要复核三平台原件，可直接使用完整缓存，或把上文三个经校验的 ZIP 内的 HDC、libusb 分别放入同一目录下的 `win-x64`、`mac-arm64` 和 `mac-x64`，将缓存参数指向该目录。使用 SDK 原配 libusb。

```sh
python -B docs/maintenance/evidence/check-hdc-sdk-references.py <源码归档目录> --cache resources/hdc-cache
```

Windows x64、Python 3.13.5 实测五份源码归档的 SHA-256 和 Git 修订、共享声明、六个原件、协议摘要、PE 字节特征及两份 Mach-O 记录均符合上文。脚本在内存重建的新版声明与仓内文件逐字节相同，5,765 字节，SHA-256 为 `281461f364c0284a5a656ab07d13057d50206b8e4035e0ec944438db1caf42fd`。脚本不联网，不执行归档内容。SDK ZIP、公开清单和协议原文需分别按上文核对。

### 拆分与重签的依据

三条正式版元数据均指定 `license=OpenHarmony-SDK`。重取 [OpenAtom 协议](https://contentcenter-drcn.dbankcdn.com/pub_1/DevEcoSpace_1_900_9/30/v3/YWtkd1clTSeXoP6f2HhheQ/ywexRYlMTKOCoFHsH7uoKQ.txt)原文，14,999 字节，SHA-256 为 `24e7fd9dd6c90c4c7162955ea7a4f33e22f4a68fc7ce9e685859cf02a3c9720e`。第 1.2 条纳入工具链，第 2.1、2.2 条限定兼容设备应用开发用途。第 3.3 条限制修改、再分发 SDK 或其部分组件，例外限于适用第三方许可要求的范围。第 3.4 条要求保留权利声明。

SDK 的[原始 NOTICE 分组](../../vendor/harmony-host/sdk-notices.txt)将 HDC 列入 [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)，其第 2、4 条允许在满足条件时分发适用作品的目标形式。仅凭上述公开材料无法确认本项目对 SDK 组件的全部交付操作。

2026-12-13，[项目方另行确认](harmony-native-audit.md#项目方确认)覆盖当前锁定的 Toolchains 26.0.0.38 HDC 及其静态组件拆分随包分发、替换配套 libusb 和 macOS 重签。范围对应本页三份原件及当前交付方式，未延伸至历史镜像或未来升级。继续保留 SDK、各组件声明和 libusb 对应源码。最终签名安装包仍须验证替换库加载、声明和源码随包、双平台安装升级、真机 USB 及端口转发。

## 历史镜像记录

以下为切换前的证据。[旧成员表](../../vendor/harmony-host/mirror-members.json)只供历史脚本复验。

2026-12-12，基线 `bd2aa676`。**可确认三个镜像包的直接来源及项目重建 libusb 的源码。镜像中的 HDC 仍缺生产者记录和拆分分发依据，MIT 候选保留此项阻塞。** 本次只读取公开材料、仓内输入和 Windows 旧缓存。历史 SDK 代码段、签名及安装实验见[主机工具记录](harmony-host-provenance.md)。

## 直接来源与本机差异

按[旧下载配置](https://github.com/MonsterXia/scrcpy-plus/blob/94cc7ae0/script/resources.mjs)重新读取 [electron-resources 固定提交](https://github.com/liriliri/electron-resources/tree/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8/hdc)。三个 ZIP 的 SHA-256 全部相符。各包只有 HDC 和一个共享库，六个成员的文件名、逐文件摘要均与[镜像成员表](../../vendor/harmony-host/mirror-members.json)相符。归档没有构建清单、许可或 NOTICE。以下为字节数和 SHA-256 前 12 位。

| 镜像目标 | ZIP | HDC | 原配 libusb |
| --- | --- | --- | --- |
| Windows x64 | 2,116,576 · `9b24e9085906` | 4,795,904 · `5f266e1dddf2` | 196,608 · `455b63e90a72` |
| macOS arm64 | 1,581,648 · `be8538ac2f49` | 4,353,312 · `b492a64a6d4b` | 183,472 · `65639a039f80` |
| macOS x64（兼容） | 1,820,469 · `aac3ac6c735f` | 4,926,384 · `4e90b93c7d2f` | 156,544 · `bc3b973c13ea` |

本机 `resources/hdc` 与 `dist/resources/hdc` 均只有 Windows 镜像原件。两处 DLL 均为 `455b63e90a72…`，缺源码 ZIP、重建脚本和说明。[当前暂存校验](../../script/lib/harmony-host-resources.mjs)对这两处均返回 `Unexpected staged members`。保留原样取证。当前 Windows 初始化会换入 `08ffa236129f…` 和三份材料，macOS 仅在显式签名封装时换库。正式交付复核应使用重新初始化、构建并安装的对应提交。

## SDK 清单与发布标签

从官方 [5.0.2](https://repo.huaweicloud.com/openharmony/os/5.0.2-Release/) 和 [5.0.3](https://repo.huaweicloud.com/openharmony/os/5.0.3-Release/) 的 `ohos-sdk-windows_linux-public.tar.gz` 分别读取前 131,072 字节，解压首个成员 `manifest_tag.xml`。两份 XML 分别为 115,783 与 116,024 字节，SHA-256 为 `0f49b03f0df59ad363c4eac4a78e1f50538df7113f57752595bdd49c81e2123f`、`14bba3ae219b1e2579c6add1b0a655366ac30bede75c2aa52217afab30c7a906`。未下载或核验整个大归档。

六个项目的 XML 修订号均与 Gitee 的 `OpenHarmony-v5.0.2-Release` 和 `OpenHarmony-v5.0.3-Release` 标签解引用结果相符。以下链接按该修订读取 GitHub 保留的源文件。版本与声明列取自 HDC 的 LICENSE、依赖的 README.OpenSource 及 libusb 文件头。链接方式取自两版 HDC 的 [5.0.2](https://github.com/openharmony/developtools_hdc/blob/5834599c805028ab715bc284db6d4c3f5e8ae963/BUILD.gn) 和 [5.0.3](https://github.com/openharmony/developtools_hdc/blob/3575a53d73e486165b808b875635ef4be0774f3b/BUILD.gn) 主机目标。表内是官方版本的候选输入，镜像实际链接的修订待证。

| 组件 | 5.0.2 | 5.0.3 | 版本与声明 |
| --- | --- | --- | --- |
| HDC | [5834599c](https://github.com/openharmony/developtools_hdc/blob/5834599c805028ab715bc284db6d4c3f5e8ae963/LICENSE) | [3575a53d](https://github.com/openharmony/developtools_hdc/blob/3575a53d73e486165b808b875635ef4be0774f3b/LICENSE) | Apache-2.0 |
| 动态 libusb | [073fd033](https://github.com/openharmony/third_party_libusb/tree/073fd033864c89b98edaf1ccbe5e0075ace36e33) | 同左 | 1.0.26，LGPL-2.1-or-later |
| 静态 libsec | [db9050d4](https://github.com/openharmony/third_party_bounds_checking_function/blob/db9050d4cd95292166c1e66523b5124feb53fcf1/README.OpenSource) | 同左 | libboundscheck 1.1.16，MulanPSL-2.0 |
| 静态 libuv | [616d0c01](https://github.com/openharmony/third_party_libuv/blob/616d0c0105339489a876ab3e3e2de1318cf8eb0b/README.OpenSource) | [056d379b](https://github.com/openharmony/third_party_libuv/blob/056d379b1fd87cef66767f9462e54ea0fff8a990/README.OpenSource) | 1.48.0，MIT |
| 静态 LZ4 | [7beb6949](https://github.com/openharmony/third_party_lz4/blob/7beb6949241a883870eb6b955610fd67497b9e80/README.OpenSource) | 同左 | 1.9.4，BSD-2-Clause |
| 静态 libcrypto | [b000219e](https://github.com/openharmony/third_party_openssl/blob/b000219e108229128191d6d85881330e7972b35c/README.OpenSource) | [b054f807](https://github.com/openharmony/third_party_openssl/blob/b054f80759f66dd3949a5854ae70070ea6f54e13/README.OpenSource) | OpenSSL 3.0.9，Apache-2.0 |

**同名标签的提交号有差异。** 用 `git ls-remote --tags` 分别查 Gitee、GitHub 的 `openharmony/<项目>.git`，取末尾 `^{}` 的提交。按 `https://codeload.github.com/openharmony/<项目>/tar.gz/<提交>` 取两端修订的归档，去掉第一层目录，比较非目录成员的相对路径、模式和内容。HDC 5.0.2 对应 GitHub [2150f292](https://github.com/openharmony/developtools_hdc/tree/2150f292a2de591e6ec07d1648b728ce38433ab0)，265 项中仅 `.gitattributes` 不同。5.0.3 对应 [a105eb0a](https://github.com/openharmony/developtools_hdc/tree/a105eb0a9007145c28e43814df77ac3e68a08e8e)，271 项中也仅该文件不同。两次均为 SDK 修订列出 Git LFS 规则、GitHub 标签为空文件。libusb 两版对应 GitHub [db68b08a](https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221)，16 项完全相同。

## libusb 重建输入

从上述两个 libusb 修订分别读取 `libusb-1.0.26.tar.bz2` 和两份 `config.h`。tar 的 SHA-256 均为 `12ce7a61fc9854d1d2a1ffe095f7b5fac19ddba095c259e6067a46500381b5a5`。对[源码 ZIP](../../vendor/harmony-host/libusb/libusb-source.zip)逐成员比较，28 个成员等于 tar 的 `libusb-1.0.26/<成员名>`，另两项等于上游 `darwin/config.h` 和 `windows/config.h`。AUTHORS 和 COPYING 与[声明生成器](../../script/lib/vendor-notices.mjs)读取的两份文本也逐字节相同。三份库和三份材料均符合[当前重建清单](../../vendor/harmony-host/libusb/manifest.json)。

[重建脚本](../../vendor/harmony-host/libusb/rebuild-libusb.py)只在 Windows 编译前替换 `libusb/os/windows_winusb.c` 中唯一匹配的分配语句。2026-12-13 从同一份 ZIP 原件分别应用两版脚本的替换内容，在内存中复算下表。修改说明、日期和替换方法见[随包说明](../../vendor/harmony-host/libusb/libusb-README.md)。

| `windows_winusb.c` 的状态 | 源文件 SHA-256 |
| --- | --- |
| ZIP 原件 | `d021cb2d038e8331f57c8dc6d3a0a75bdfbb3569a238fa3e8e7b53236084fbdf` |
| `72389f88` 改用 `calloc` | `c2a39189e574c1ab1499ace8309cd6c1e43398e31636af8618c2217699ff218c` |
| `f872aef9` 在同一行保留 `calloc` 并标明修改方、日期和原因 | `b159f9cb9d47940887ad9e253e5ccab38fb9a6171f3bc0843188a55cde0a72b3` |

本次未重新编译。三份动态库的摘要单列在[重建清单](../../vendor/harmony-host/libusb/manifest.json)。此前重复编译的结果见[主机构建记录](harmony-host-provenance.md#从源码交付共享库)。

## 镜像里的目标文件与随包声明

2026-12-12 在 `c1078a43` 基线上重取三个固定镜像 ZIP，复核全部六个成员。对两个 macOS HDC 直接读原始 Mach-O 的 `LC_SYMTAB`，按 `N_OSO` 记录统计目标文件。对照上表的主机构建目标，实际镜像有四组第三方静态依赖。下表两行记录均无重复。Windows PE 只核对了 ZIP 和文件摘要，没有把 Mach-O 清单套用到 Windows。

| 镜像 | HDC | libsec | libuv | LZ4 | libcrypto | 合计 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| macOS arm64 | 32 | 9 | 32 | 1 | 646 | 720 |
| macOS x64 | 34 | 9 | 32 | 1 | 659 | 735 |

两份镜像的记录都能定位到 `libsec_static.a(memcpy_s.o)`、`libuv_source/inet.o`、`liblz4_static.a(lz4.o)` 和 `libcrypto_static.a(aria.o)` 等输入。记录可证明目标文件名及其归属项目，仍缺每个目标的源码修订、补丁、编译参数和供应方分发依据。HDC 版本号沿用[原始工具运行记录](harmony-host-provenance.md#与官方-toolchains-逐平台比对)。

本次读取上表 HDC 与四项静态依赖的八份固定源码归档。对同一项目有两个修订的，所取的每份声明都逐字节相同。[对照原文汇编](../../vendor/harmony-host/hdc-reference-notices.txt)保留原始文件或开头的完整许可注释，另加上游链接、组件及路径标题。包括 HDC 四个年份的版权行和许可证、libsec 的华为署名及木兰宽松许可证第二版、libuv 的 LICENSE 和 LICENSE-extra 及树结构、地址转换、堆和其他文件头、[LZ4 库目录的许可](https://github.com/openharmony/third_party_lz4/blob/7beb6949241a883870eb6b955610fd67497b9e80/lib/LICENSE)、OpenSSL 的 AUTHORS.md 和 COPYRIGHT.OpenSource。OpenSSL 的 LICENSE.txt 与 NOTICE 字节相同，合并展示并标出两个文件名。汇编为 58,567 字节，SHA-256 为 `bb2f3ebaf230a810215c3ab831469c8180a8dc459f85d37c8f27afbaa7982ec1`。

[声明生成器](../../script/lib/harmony-native-notices.mjs)按目标写入镜像 URL、ZIP 和签名前 HDC 摘要，明确这些对照材料的范围。主机 libusb 的来源与 LGPL 原文仍由[桌面声明](../../script/lib/vendor-notices.mjs)单列。配套的设备材料及构建验证见[设备端声明](harmony-device-provenance.md#桌面随包声明)。

### 离线复验

按[源码修订表](#sdk-清单与发布标签)取 HDC 与四项静态依赖的源码，下载地址为 `https://codeload.github.com/openharmony/<项目>/tar.gz/<提交>`，存成 `<项目>-<提交>.tar.gz`。三个[固定 ZIP](https://github.com/liriliri/electron-resources/tree/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8/hdc)保留原文件名并放入同一目录。从仓库根运行 `python -B docs/maintenance/evidence/check-hdc-notices.py <目录>`。[脚本](evidence/check-hdc-notices.py)先核对镜像与成员摘要，去掉目标文件路径的 `/obj/` 及之前的构建机前缀，按名称排序，每项追加一个 LF 后核对完整清单摘要。然后从源码归档重新拼出汇编并逐字节比较。脚本不执行归档内容，源码比对范围限于列出的声明。

## 主机源码构建与 Windows 运行库

2026-12-13，基线 `94cc7ae0`。核对[15 份源码归档](evidence/hdc-sources.tsv)和本地 Windows 镜像 HDC 原件。macOS 沿用前述对象记录和[原件协议摘要](harmony-host-provenance.md#源码与编译输入)。本次没有重新取 Mac 镜像、执行下载内容或编译 HDC。

### 可复验的构建输入

两份 OpenHarmony 源码标签自带固定修订的 XML。[5.0.2 清单](https://github.com/openharmony/manifest/blob/ed169a3b5410b3f1377480be497ecf6d3064e8f0/tag/manifest_tag_20250121_165604.xml)含 444 个项目，摘要与上述 SDK 内 XML 一致。[5.0.3 清单](https://github.com/openharmony/manifest/blob/db554281b9a2909b1e595b9dda6bbfa8758c6656/tag/manifest_tag_20250320_101213.xml)含 445 个项目，116,024 字节，SHA-256 为 `ea6aa19536642b6a94690452df8b3a3c8f25da8ab069b9dd4fddfe05c04453d5`。构建系统分别取 [58106541](https://github.com/openharmony/build/tree/58106541ad12fef9ac7f1c0f3372ae78a0862592) 和 [5686b52e](https://github.com/openharmony/build/tree/5686b52e17a1c980a05ad3dc180443b4ed852b57)。

本轮重新读取[5.0.3 SDK](https://repo.huaweicloud.com/openharmony/os/5.0.3-Release/ohos-sdk-windows_linux-public.tar.gz)开头 131,072 字节，首个成员的摘要与上次记录一致。与源码标签的 XML 逐行比较，只需将 `kernel_linux_5.10` 从第 172 行移至第 170 行，再将 `multimedia_media_foundation` 从第 192 行移至第 189 行，就能还原 SDK 清单的完整摘要。445 个项目的修订均相同。[离线脚本](evidence/hdc-source-check.py)对两版均复算 SDK 清单摘要。此结论限于清单，不建立镜像 HDC 与构建产物的对应关系。

| 目标 | 源码候选与镜像一致的特征 | 主机工具链 |
| --- | --- | --- |
| macOS arm64 | 5.0.2 的 32 个 C++ 实现，协议摘要 `47d583e40754ffe6` | `//build/toolchain/mac:clang_arm64` |
| macOS x64 | 5.0.3 的 34 个 C++ 实现，协议摘要 `7bca7aebfc4e7048` | `//build/toolchain/mac:clang_x64` |
| Windows x64 | 5.0.3 新增的 `host_shell_option.cpp` 和 `tlv.cpp` 文件名与同一协议摘要均出现在 PE 中 | `//build/toolchain/mingw:mingw_x86_64` |

上述 Mac 比较限于实现数与协议摘要。默认打开 UART 时，5.0.2、5.0.3 的 `src/common` 与 `src/host` 共 70、74 份 C++ 实现和头文件均有 Apache-2.0 注释。[早期 3.1.0b](https://github.com/openharmony/developtools_hdc/tree/2ad99c50e1b4cf71e2acc7be40e23fa3436d391d) 也符合 arm64 的两项特征，这 70 份文件中仅 [host_usb.cpp](https://github.com/openharmony/developtools_hdc/blob/5834599c805028ab715bc284db6d4c3f5e8ae963/src/host/host_usb.cpp#L161-L269) 不同。5.0.2 增加了分配会话失败时的 `delete hUSB` 和检查完配置后的 `libusb_free_config_descriptor`。仅凭特征仍无法确定原件修订。

[HDC 官方说明](https://github.com/openharmony/developtools_hdc/blob/3575a53d73e486165b808b875635ef4be0774f3b/README_zh.md#L42-L58)已停止在仓内提供预制件。[仓内 CMake 示例](https://github.com/openharmony/developtools_hdc/blob/3575a53d73e486165b808b875635ef4be0774f3b/src/host/CMakeLists.txt)定义 `HOST_LINUX`、`TEST_HASH` 和测试用协议值。建议先在完整的 5.0.3 源码树按[上游构建说明](https://github.com/openharmony/build/blob/5686b52e17a1c980a05ad3dc180443b4ed852b57/README_zh.md#L297-L309)验证 `./build.sh --product-name ohos-sdk --ccache`。Windows 用 Ubuntu 交叉编译，Mac 用对应架构的 macOS。[模块表](https://github.com/openharmony/build/blob/5686b52e17a1c980a05ad3dc180443b4ed852b57/ohos/sdk/ohos_sdk_description_std.json#L12-L65)将 `//developtools/hdc:hdc` 和 `//third_party/libusb:libusb` 都安装至 `toolchains`，[平台选择](https://github.com/openharmony/build/blob/5686b52e17a1c980a05ad3dc180443b4ed852b57/ohos/sdk/sdk.gni#L41-L76)见上表。保留 GN 参数、目标依赖树、链接映射和签名前摘要。统一版本会改变 arm64 的协议摘要，先验设备发现、USB 通信及转发兼容性。15 份归档只供核查部分输入，完整构建另需其余源码、预编译工具链及平台环境。

### Windows 线程库

本机 `resources/hdc/hdc.exe` 的完整摘要符合镜像清单。[HDC 主机目标](https://github.com/openharmony/developtools_hdc/blob/3575a53d73e486165b808b875635ef4be0774f3b/BUILD.gn#L408-L420)用 `--whole-archive` 链接 `-lpthread`，[工具链配置](https://github.com/openharmony/build/blob/5686b52e17a1c980a05ad3dc180443b4ed852b57/prebuilts_download_config.json#L204)列明 MinGW-w64 11.0.1。PE 偏移 3,587,266 和 3,587,501 各有一段断言文本，分别逐字节匹配 Winpthreads [barrier.c](https://github.com/mingw-w64/mingw-w64/blob/c3e587c067a00a561899d49d3e63a659e38802ec/mingw-w64-libraries/winpthreads/src/barrier.c) 和 [rwlock.c](https://github.com/mingw-w64/mingw-w64/blob/c3e587c067a00a561899d49d3e63a659e38802ec/mingw-w64-libraries/winpthreads/src/rwlock.c) 的断言表达式，NUL 后紧接各自相对路径。可据此补充运行库署名，无法据此独定工具链版本。

[Winpthreads 原文](https://github.com/mingw-w64/mingw-w64/blob/c3e587c067a00a561899d49d3e63a659e38802ec/mingw-w64-libraries/winpthreads/COPYING)有 MIT 许可和 Lockless Inc. 的 BSD 三条款，后者要求二进制分发时在文档或随附材料复现版权、条件及免责文本。[Windows 对照材料](../../vendor/harmony-host/hdc-winpthreads-reference.txt)保留完整 COPYING 及五个源文件的署名，包括 Intel。共 3,487 字节，SHA-256 为 `eaef0c561c483c09bdfd5bbfbb89bcde28e380b7b4557027f3fcc757001b33f5`。

PE 还含 `1.48.0`、`1.9.4`、紧随 OpenSSL Default Provider 的 `3.0.9` 和两个 libc++abi 源码路径。构建时应记录实际运行库版本，核实 [LLVM 的编译嵌入例外](https://github.com/llvm/llvm-project/blob/llvmorg-15.0.4/libcxxabi/LICENSE.TXT#L183-L201)对所用版本和链接方式的适用范围。以上线索仍不足以还原全部静态输入。

### 离线核对源码与 PE

按 [TSV](evidence/hdc-sources.tsv) 的 URL 和文件名准备源码归档，在仓库根运行以下命令。仅核验源码和声明时省略 `--windows` 及其参数。

```sh
python -B docs/maintenance/evidence/hdc-source-check.py <目录> --windows <旧镜像解包目录>/hdc.exe
```

[脚本](evidence/hdc-source-check.py)先核对归档 SHA-256 和 Git 归档记录的提交号，再读取 XML、GN、源码和许可。按上游生成器的输入顺序和 LF 重算协议摘要，重建 Windows 声明并逐字节对照。可选的 PE 检查先核对镜像成员摘要，再比对以上断言及字符串。全程离线，不释放或执行归档内的文件。

## 分发判定

- [Apache-2.0 第 2、4 条](https://www.apache.org/licenses/LICENSE-2.0)涵盖按条件分发对应源码及目标形式，需附许可、标注修改并保留适用的署名和 NOTICE。两版 HDC 源码 LICENSE 的 SHA-256 同为 `0cec06e0e55fbc3dc5cee4fca9b607f66cb8f4e4dbcf3b3c013594dd156732e9`。镜像与上述源码修订的精确对应关系仍待供应方确认。
- 重取 [OpenAtom SDK 协议](https://contentcenter-drcn.dbankcdn.com/pub_1/DevEcoSpace_1_900_9/30/v3/YWtkd1clTSeXoP6f2HhheQ/ywexRYlMTKOCoFHsH7uoKQ.txt)，SHA-256 `24e7fd9dd6c90c4c7162955ea7a4f33e22f4a68fc7ce9e685859cf02a3c9720e`。第 1.2 条纳入工具链，第 2.1 条限定兼容设备应用开发用途，第 3.3 条限制 SDK 及部分组件的再分发等行为，例外限于适用第三方许可要求的范围，第 3.4 条要求保留权利声明。协议适用于哪一批镜像、是否覆盖拆分与重签仍无确证。重新查询[官方元数据服务](https://repo.harmonyos.com/sdkmanager/v5/ohos/getSdkList)的三组平台，5.0 系列均只列出 5.0.0.71、5.0.1.111、5.0.2.123、5.0.3.135 的 Release。沿用[原始 SDK 实物对比](harmony-host-provenance.md#与官方-toolchains-逐平台比对)，没有找到完整摘要相同的官方 HDC。
- 依[随库 LGPL 2.1](../../vendor/harmony-host/libusb-COPYING)和 [GNU 第 2、4、6 条](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.dbk)，发行时逐项验证修改说明、对应源码、许可和署名、允许用户为自用修改及为调试修改而逆向的条款、兼容替换库的加载路径。现已核实本项目重建材料的来源。仍要在实际签名产品核验材料随包及替换行为，保留原装库的版本需单独核对。

若继续使用镜像 HDC，应补齐按 HDC 完整摘要对应的供应方发行包、构建参数、静态链接清单、修改记录及允许拆分随包和 macOS 重签的条款。若改为独立源码构建，可用表中修订作为核对起点，按实际选用的源文件和依赖保留许可、署名、修改记录与构建证据，并验证两平台交付和 USB 功能。当前没有把候选清单写成镜像本身的许可声明。
