# HDC 归档、SDK 源码与共享库核查

2026-12-12，基线 `bd2aa676`。**可确认三个镜像包的直接来源及项目重建 libusb 的源码。镜像中的 HDC 仍缺生产者记录和拆分分发依据，MIT 候选保留此项阻塞。** 本次只读取公开材料、仓内输入和 Windows 旧缓存。历史 SDK 代码段、签名及安装实验见[主机工具记录](harmony-host-provenance.md)。

## 直接来源与本机差异

按[下载配置](../../script/resources.mjs)重新读取 [electron-resources 固定提交](https://github.com/liriliri/electron-resources/tree/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8/hdc)。三个 ZIP 的 SHA-256 全部相符。各包只有 HDC 和一个共享库，六个成员的文件名、逐文件摘要均与[镜像成员表](../../vendor/harmony-host/members.json)相符。归档没有构建清单、许可或 NOTICE。以下为字节数和 SHA-256 前 12 位。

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

[重建脚本](../../vendor/harmony-host/libusb/rebuild-libusb.py)只在 Windows 编译前替换 `libusb/os/windows_winusb.c` 中唯一匹配的分配语句。在内存复算，修改前 SHA-256 为 `d021cb2d038e8331f57c8dc6d3a0a75bdfbb3569a238fa3e8e7b53236084fbdf`，修改后为 `c2a39189e574c1ab1499ace8309cd6c1e43398e31636af8618c2217699ff218c`。修改说明、日期和替换方法见[随包说明](../../vendor/harmony-host/libusb/libusb-README.md)。本次未重新编译。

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

## 分发判定

- [Apache-2.0 第 2、4 条](https://www.apache.org/licenses/LICENSE-2.0)涵盖按条件分发对应源码及目标形式，需附许可、标注修改并保留适用的署名和 NOTICE。两版 HDC 源码 LICENSE 的 SHA-256 同为 `0cec06e0e55fbc3dc5cee4fca9b607f66cb8f4e4dbcf3b3c013594dd156732e9`。镜像与上述源码修订的精确对应关系仍待供应方确认。
- 重取 [OpenAtom SDK 协议](https://contentcenter-drcn.dbankcdn.com/pub_1/DevEcoSpace_1_900_9/30/v3/YWtkd1clTSeXoP6f2HhheQ/ywexRYlMTKOCoFHsH7uoKQ.txt)，SHA-256 `24e7fd9dd6c90c4c7162955ea7a4f33e22f4a68fc7ce9e685859cf02a3c9720e`。第 1.2 条纳入工具链，第 2.1 条限定兼容设备应用开发用途，第 3.3 条限制 SDK 及部分组件的再分发等行为，例外限于适用第三方许可要求的范围，第 3.4 条要求保留权利声明。协议适用于哪一批镜像、是否覆盖拆分与重签仍无确证。重新查询[官方元数据服务](https://repo.harmonyos.com/sdkmanager/v5/ohos/getSdkList)的三组平台，5.0 系列均只列出 5.0.0.71、5.0.1.111、5.0.2.123、5.0.3.135 的 Release。沿用[原始 SDK 实物对比](harmony-host-provenance.md#与官方-toolchains-逐平台比对)，没有找到完整摘要相同的官方 HDC。
- 依[随库 LGPL 2.1](../../vendor/harmony-host/libusb-COPYING)和 [GNU 第 2、4、6 条](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.dbk)，发行时逐项验证修改说明、对应源码、许可和署名、允许用户为自用修改及为调试修改而逆向的条款、兼容替换库的加载路径。现已核实本项目重建材料的来源。仍要在实际签名产品核验材料随包及替换行为，保留原装库的版本需单独核对。

若继续使用镜像 HDC，应补齐按 HDC 完整摘要对应的供应方发行包、构建参数、静态链接清单、修改记录及允许拆分随包和 macOS 重签的条款。若改为独立源码构建，可用表中修订作为核对起点，按实际选用的源文件和依赖保留许可、署名、修改记录与构建证据，并验证两平台交付和 USB 功能。当前没有把候选清单写成镜像本身的许可声明。
