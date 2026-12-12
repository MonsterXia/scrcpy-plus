# 主机 HDC 与共享 libusb 的来源核验

当前采用[官方预编译 HDC](hdc-distribution-provenance.md#官方预编译-hdc)。[发行输入清单](../../vendor/harmony-host/members.json)以 SDK Manager 独立 ZIP 的 SHA-256 索引成员。下文原件及版本比对对应[旧镜像](../../vendor/harmony-host/mirror-members.json)。

dev.5 成品与镜像的对应关系见[安装包取证](dev5-native.md)。历史 Echo 从 release.liriliri.io 迁往 GitHub 时只更换下载 URL；GitHub 的首次提交包含三个 ZIP，后续提交移动目录。两次提交都没有记录 SDK 包名、源码提交或编译命令。[旧地址迁移](https://github.com/liriliri/echo/commit/59ce4cead105e4a18377ffd93550896f6d840483) · [ZIP 导入](https://github.com/liriliri/electron-resources/commit/dfb80bfedac4b7cd05fd8fd5eca99a4acf38d0f7) · [目录移动](https://github.com/liriliri/electron-resources/commit/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8)

## 从源码交付共享库

2026-12-12 修复 [BUILD-02](code-review-2026-12-12/delivery.md)。保留 30 个上游归档成员，随包的 `rebuild-libusb.py` 仅对 Windows 编译输入应用根集线器指针表清零补丁。LLVM-MinGW 20250114 UCRT 重建原始 DLL 的摘要与旧清单一致。修复后连续两次构建的 SHA-256 均为 `08ffa236129f7d2812f4967595cb292f46d742c3833c34a14ec7c5b18ae07137`，90 个 `libusb_*` 导出名与旧版相同。[分配失败回归](../../test/host-libusb.test.cjs)在主机编译实际补丁后的分配函数和析构函数，覆盖两次分配分别失败及成功三种情形。[Windows 托管机验证](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48925597495)已确认 HDC 加载新 DLL 并枚举空清单。下文的安装证据属于先前版本，新 DLL 仍需在 Windows 实机验证 USB 设备枚举、分配失败清理和安装升级。

[交付材料](../../vendor/harmony-host/libusb/)包含三份由本项目编译的共享库、实际使用的 30 个源码归档成员（含配置、AUTHORS 与 COPYING）、离线重建脚本和替换说明。源码取自下述 OpenHarmony 修订，各目标重复构建两次均逐字节相同，90 个公开 `libusb_*` 名称分别与历史镜像一致。工具链和系统 SDK 见[随包说明](../../vendor/harmony-host/libusb/libusb-README.md)，产物摘要见[新库清单](../../vendor/harmony-host/libusb/manifest.json)。

- Windows x64 的初始化器在已验证的私有解包目录替换 DLL 并加入源码材料，再原子安装。build、pack 验证实际缓存和暂存摘要；使用旧缓存的开发者需重跑 `npm run init`。
- Mac 两种架构的厂商签名 HDC 使用 Hardened Runtime。实际将新库直接置于原件旁，系统拒绝载入；因此开发缓存、可直接运行的 dist 和普通未要求签名的封装保留原装配对。在 `--adhoc-sign` 和 `--release` 的产品封装中，afterPack 将核过摘要的新库和重建材料写入应用，再由现有产品签名流程处理两份 Mach-O。macOS x64 继续用于初始化兼容。
- arm64 实际复用已有 dist 执行此版本的 pack，挂载只读 ad-hoc DMG（SHA-256 `35921c01c69f46331eb9656481981dc697bee15e7ed8a22f6b1f6756525c56a5`），应用深度签名通过，已安装库的代码段和三份重建材料匹配，包内 HDC 返回 3.1.0b。正式签名、公证和物理设备通信需另记实测。Windows 安装验收检查 DLL、重建材料和 HDC 版本。产品设置支持指定外部 HDC 可执行文件，替换步骤见随包说明。

在 `ece8833e` 上，[原生 Windows 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47070373878) 从初始化目录启动 HDC 3.1.0e，枚举空目标，并从服务进程模块表确认加载的 DLL 路径。[两平台升级作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47070427200) 完成全量构建、从 dev.5 升级和安装后检查。Windows 核对完整 DLL；macOS 核对库签名及去签后的全部字节，仅允许签名造成的 `__LINKEDIT` 映射长度变化。两个安装包均核对三份源码材料和 HDC 版本。本地用重新签名的库篡改只读字符串，arm64 和 Rosetta x64 均拒绝该副本。现场未发现可用于本轮的鸿蒙 USB 设备，正式签名与物理通信仍待验。

以下 SDK 和历史许可调查对应原始镜像。

## 与官方 Toolchains 逐平台比对

从 DevEco 的 OpenHarmony SDK 元数据服务读取 toolchains 的版本、归档摘要和下载地址。下列各包均已按服务给出的 SHA-256 复算，其内部 `toolchains/oh-uni-package.json` 标记 Release。两种 Mac 的镜像原件都通过 `codesign --verify --strict`。表中签名时间为北京时间，PE 时间为 UTC。

| 镜像 | 对照 SDK 与 ZIP SHA-256 | 原件与对照包的结果 |
| --- | --- | --- |
| macOS arm64 | [5.0.2.123](https://contentcenter-drcn.dbankcdn.cn/pub_1/DevEcoSpace_1_900_9/1a/v3/qe7nHcRvQdKptArK4S88tg/Ge962IPDSMSKnbbi_qdFSw.zip) · `e2f08d6289f38789c6e3bbf53ab372c282f2e1a920b817cf6684cf0d14046578` | 镜像两文件签于 2025-01-09，Team ID 为 OpenAtom 的 `RVSQZNHQM5`。HDC 均报告 3.1.0b，机器代码段不同。libusb 去签副本等长，全文件仅有 43 个字节不同，全部位于 LC_UUID 和九个 N_OSO 对象文件时间值。两者的代码段完全相同。 |
| macOS x64（初始化兼容） | [5.0.3.135](https://contentcenter-drcn.dbankcdn.cn/pub_1/DevEcoSpace_1_900_9/12/v3/zgPXMG7hRKmXHqSsw0mKsA/5wSb5ZyNRlm3GIPWHCxA_w.zip) · `e11868b48bc4fe21428130d4974432734b2ea9021bc0962517459053e30a7751` | 镜像两文件签于 2025-03-27，Team ID 为 Huawei 的 `TZEA3TN37Q`。HDC 均报告 3.1.0e；HDC 与 libusb 各自的代码段完全相同，去签后的完整文件长度均不同。 |
| Windows x64 | [5.0.3.135](https://contentcenter-drcn.dbankcdn.cn/pub_1/DevEcoSpace_1_900_9/8e/v3/-gji5m9aQiK35geCOwh46g/idfeM-qORiS62BQz5eCAPg.zip) · `2a63dd214b3e008606a7c3c5002943c9421e3d4900cc1250a69d9bda559b2ded` | 镜像 HDC 与 DLL 的 COFF 时间为 2025-02-20 18:40:46、18:38:59；两者均无嵌入式签名。HDC 代码段等长但内容不同。DLL 全文件 196,608 字节，仅 6 个字节不同，分布在 COFF 与调试目录的两个时间字段（文件偏移 128、190468）。历史 Windows 运行记录报告 HDC 3.1.0e。[现场记录](M2-5-refresh-failure.md) |

其他对照包括 arm64 的 5.0.1.111，以及 Windows、Intel Mac 的 5.1.0.107。均未找到同哈希原包。华为的版本表还列有 5.0.2 Beta1、5.0.3 Beta1/2 及 5.0.4 SDK，时间线提供候选范围。SDK 服务此次返回的公开 Release 包无法证明镜像取自其中哪一版。[5.0.2](https://developer.huawei.com/consumer/cn/doc/harmonyos-releases/overview-502-release) · [5.0.3](https://developer.huawei.com/consumer/cn/doc/harmonyos-releases/overview-503/) · [5.0.4](https://developer.huawei.com/consumer/cn/doc/harmonyos-releases/overview-504)

## 源码与编译输入

- HDC 的消息结构摘要可从源码生成。macOS arm64 原件含 `47d583e40754ffe6`，其他两目标含 `7bca7aebfc4e7048`。以对应候选源码运行 `python3 scripts/hdc_hash_gen.py -f hdc_hash_gen.h -i . -o ./` 可分别重现。生成器对配置文件选取的结构文本取 SHA-256 并截取前 16 位。协议摘要只覆盖这些文本；同一摘要可以覆盖多次主机实现修改。[arm64 签名前的分支提交](https://github.com/openharmony/developtools_hdc/tree/2ad99c50e1b4cf71e2acc7be40e23fa3436d391d) · [5.0.3 HDC](https://github.com/openharmony/developtools_hdc/tree/a105eb0a9007145c28e43814df77ac3e68a08e8e) · [生成器](https://github.com/openharmony/developtools_hdc/blob/a105eb0a9007145c28e43814df77ac3e68a08e8e/scripts/hdc_hash_gen.py)
- 候选 HDC 的 GN 主机目标有 `HDC_HOST`、`HARMONY_PROJECT` 和线程池设置，macOS 加 `HOST_MAC`。它引用动态 libusb 和静态 libsec、libuv、LZ4、libcrypto。镜像的 Mach-O 依赖表和 Windows 导入表均列出共享 libusb。arm64 的 LC_BUILD_VERSION 标出最低系统及 SDK 11.0、ld 1053.12；Intel 的 LC_VERSION_MIN_MACOSX 标出最低系统 10.13、SDK 11.1。OpenHarmony 5.0.3 的下载配置固定候选 Darwin Clang 15.0.4-5bb798 和 clang-mingw-20240510；确定生产者实际使用的工具与参数仍需构建记录。[HDC 构建目标](https://github.com/openharmony/developtools_hdc/blob/a105eb0a9007145c28e43814df77ac3e68a08e8e/BUILD.gn#L347) · [工具清单](https://github.com/openharmony/build/blob/bcf7ca0bd961cf423d12248914aa810ca70859e1/prebuilts_download_config.json)
- 两个 OpenHarmony 发布标签的 third_party_libusb 都指向 `db68b08abad0202c528766dc9eb9b8881d74e221`。其 libusb-1.0.26.tar.bz2 的 SHA-256 为 `12ce7a61fc9854d1d2a1ffe095f7b5fac19ddba095c259e6067a46500381b5a5`。install.sh 展开后应用 fix-init-fail.patch（`799e9cb69073099cef1dd38bab4ec211c176492f57bea83f5d8525068ecaa770`）；已验证补丁适用，唯一改动在 Linux 后端。GN 列出六个公共 C 文件、三个 Darwin 或五个 Windows 后端文件，以及平台 config.h。元数据和 SDK NOTICE 均列 openEuler:libusbx 1.0.26-1.oe2203sp3，tar 内版本尾号为 11724。[源码、平台配置与补丁](https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221) · [GN 源文件与参数](https://github.com/openharmony/third_party_libusb/blob/db68b08abad0202c528766dc9eb9b8881d74e221/BUILD.gn)
- 上述源文件在 macOS 以 Apple Clang 21.0.0、SDK 27.2 分别构建 arm64 与 x86_64 dylib，两者公开的 90 个 `libusb_*` 名称集合各自等于镜像；四份库的 `libusb_get_version()` 均返回 1.0.26.11724。在同机使用 LLVM-MinGW 20250114 UCRT（Clang 19.1.7）交叉编译的 x64 DLL 也与原件有相同的 90 个 `libusb_*` 导出名。此项验证源码可编译及上述 ABI 样本；重建库未放入产品，Windows DLL 未在 Windows 加载。[LLVM-MinGW](https://github.com/mstorsjo/llvm-mingw/releases/tag/20250114)

在 Apple Silicon 的独立临时目录中，对两个架构各自的镜像 HDC 和同目录共享库副本执行 ad-hoc 签名后运行 `DYLD_PRINT_LIBRARIES=1 ./hdc -v`。分别放入镜像库和上述重建库，dyld 均显示加载当前目录中的文件；arm64 两次均输出 3.1.0b，x86_64 在 Rosetta 下两次均输出 3.1.0e。移走共享库后，两者都因缺少 `@rpath/libusb_shared.dylib` 启动失败。此项只验证主机加载路径和版本查询，正式签名应用内的替换及真机 USB 通信仍待验证。

## 再分发材料与待办

官方 SDK 的 NOTICE 将 HDC 列在 Apache-2.0 文件组，将共享 libusb 列在 LGPL-2.1 文件组。libusb 源码如 core.c 标注 LGPL-2.1-or-later。SDK 服务返回的 OpenHarmony-SDK 协议 SHA-256 为 `24e7fd9dd6c90c4c7162955ea7a4f33e22f4a68fc7ce9e685859cf02a3c9720e`；第 2.1 条说明兼容设备应用的开发用途，第 3.3 条对再分发等活动设限并列有适用第三方许可要求的例外。安装和调试指南描述的本机复制方式不足以单独证明第三方桌面应用可拆分分发这一组文件。[SDK 协议](https://contentcenter-drcn.dbankcdn.com/pub_1/DevEcoSpace_1_900_9/30/v3/YWtkd1clTSeXoP6f2HhheQ/ywexRYlMTKOCoFHsH7uoKQ.txt) · [HDC 使用说明](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/hdc/) · [libusb 上游材料](https://github.com/openharmony/third_party_libusb/blob/db68b08abad0202c528766dc9eb9b8881d74e221/README.OpenSource)

构建在 `dist/THIRD_PARTY_NOTICES.txt` 为 HDC 共享库单列文件名、参考源码、1.0.26 的完整 AUTHORS 和 COPYING（分别为 SHA-256 `f65aea37d2003ebc379321858883b90e9eebcb7e6f36580b90335ada8479fff3`、`5df07007198989c622f5d41de8d703e7bef3d0e79d62e24332ee739a452af62a`）。两份原文随仓库保留，构建缺件会退出。安装后该声明位于 `app.asar` 根目录，Windows 归档为 `resources/app.asar`，macOS 为 `Contents/Resources/app.asar`。[作者原文](../../vendor/harmony-host/libusb-AUTHORS) · [许可原文](../../vendor/harmony-host/libusb-COPYING)

在 `78216d4a` 上执行完整 build 和 macOS arm64 ad-hoc/no-publish pack（复用已验证的 WDA IPA 与 iOS 缓存）。实际只读挂载 DMG（SHA-256 `487257382ca2ca80080f7dd2486dcabb3f07868cf4ecfc117a1f5cd4ada427d0`），从安装包 ASAR 解出的声明与 dist 逐字节一致（`48d20f738ab4fe6d98c147d122b75e69d55bd996d321efac2a6a716b63e35426`），其中 HDC 段保留上述两份原文。

目标发行仍需供应方将三个目标的六个完整文件摘要映射到实际 SDK 包和构建清单，提供精确源码修订、GN args、编译器与链接输入、静态依赖及本地补丁，并核实对应版本的拆分分发条款。libusb 还需随发行提供匹配的源码和替换共享库所需材料，验证签名后替换路径及目标机 USB 功能。macOS x64 只保留初始化兼容性。当前未切换根许可或放行 MIT 发行。

## 复算

在独立目录下载上表官方 ZIP，校验对应 SHA-256 后解包。可向 `https://repo.harmonyos.com/sdkmanager/v5/ohos/getSdkList` POST JSON（本次使用 `{"osType":"darwin","osArch":"arm64","supportVersion":"6.1-ohos-single-2"}`，Windows 使用 `windows` 和 `x64`），按 `path=toolchains`、版本和架构读取 archive 字段。镜像取自本页首段的固定提交。分别对镜像和 SDK 的实际二进制运行 LLVM 的节导出；最后一个参数为一次性输出副本。Mach-O 使用 `__TEXT,__text`，PE 使用 `.text`。下表以 LLVM 导出的实际节长度计数，排除了 PE 的文件对齐填充。

```sh
llvm-objcopy --dump-section "__TEXT,__text=hdc.text" toolchains/hdc temp-copy
shasum -a 256 hdc.text
```

| 镜像目标 | HDC 代码段字节及 SHA-256 | libusb 代码段字节及 SHA-256 |
| --- | --- | --- |
| macOS arm64 | 1698488 · `41e2669249920486239ddd795b87ff2334ddd4ffc0f495076715768793ad66fd` | 54520 · `865cb8f52fa18427ad90afd1e8feddd0f9b6bc481dcaa6df3f7ac031d83ed8e8` |
| macOS x64 | 2332117 · `33e0a5adf4d686583b03c7a98eacd261cbf6336a65ead1ee1dd8d44f16773ad1` | 60241 · `442e45894335f4c8ee4164ce8b7adea46d0d1e7a2e65ac6b10c6e8b1820cfcd2` |
| Windows x64 | 3585974 · `a0e3e8b0dca2604e677fb6c63c578118a67c142ad8361cfa0bd348b2f17fa21d` | 144150 · `8bef39ad558f872f681f40fc59398af2f2c48494f99e8980451f0d3e273a9472` |

构建可按 GN 的 sources 列表编译和链接。Mac 两个目标分别使用 `-target arm64-apple-macos11`、`-target x86_64-apple-macos10.13`，加 `-Os -dynamiclib -DPLATFORM_POSIX`、Darwin config.h 和上游头文件目录，链接 IOKit、CoreFoundation、Security 和 objc，将 install name 设为 `@rpath/libusb_shared.dylib`。Windows 使用 `x86_64-w64-mingw32-clang -shared -Os -DPLATFORM_WINDOWS`、Windows config.h 和同一组公共头文件。比较公开符号名可分别用 `nm -gjU` 和 `llvm-readobj --coff-exports`。
