# dev.5 原生供应链复核

核对对象是构建提交 `8101b7d` 的 Windows x64 EXE、macOS arm64 DMG 和独立 CLI tgz。三份下载文件的长度和 SHA-256 均与[发行记录](../releases/1.0.5-dev.5-evidence.json)一致。[逐文件清单](dev5-native.tsv)记录 89 个 Windows 条目、52 个 macOS 条目和 7 个 CLI 成员，路径分别相对解包根、应用包及 tar 根。NSIS outer 从外层读取，`!/` 后面是 IPA 内部路径。复核在 macOS arm64 上静态读取两平台安装器。旧制品的运行验收见原发行记录。

| 组件 | 来源与实际文件 | 目标发行仍需的材料 |
| --- | --- | --- |
| Android USB | 两个 ASAR 内均为 node-usb 2.19.1（MIT），各有 12 个 unpacked 预构建。Windows x64 的 PE 导入只有 KERNEL32、USER32 和 node.exe。macOS 通用 binding 的两个架构只链接系统框架和系统库。该版默认由 `libusb.gypi` 静态编入 libusb 1.0.30.12037。两端 ASAR 均实际含 GPL-2.0-or-later 的 ezusb.c、ezusb.h 和 fxload.c。[固定的 libusb 源码](https://github.com/libusb/libusb/tree/87a55632db62c9bdc58cd31d3ccfa673f1bb017f) | 保留 node-usb 的 MIT、libusb 的 LGPL-2.1-or-later、对应源码和本地差异。对实际静态 binding 提供相应重新链接材料并复验。裁去示例和非目标预构建后，另验直连、已有 ADB 服务和重连。设备端 scrcpy 3.3.3 另随 Apache-2.0 和 SOURCE.json。 |
| HDC / 主机 libusb | 下载镜像快照 `442ef860` 的 Windows ZIP SHA-256 为 `9b24e90859062e9f0d4231785a70dcb9ddf0798da061278b52b2ed510d4335a3`，macOS arm64 ZIP 为 `be8538ac2f4982afb73517a0d2695916548df23db1fb8b75fa01385699deadcb`。Windows 两个成员与 EXE 内文件逐字节一致。对 macOS 镜像与 DMG 内副本分别移除签名后，hdc 和 libusb_shared.dylib 各自字节一致。最终签名后哈希见清单。[下载镜像](https://github.com/liriliri/electron-resources/tree/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8/hdc) | 历史镜像保留[平台成员清单](../../vendor/harmony-host/mirror-members.json)。Windows 初始化和显式签名的 Mac 封装改用[由交付源码重建的共享库](../../vendor/harmony-host/libusb/libusb-README.md)。[主机工具核查](harmony-host-provenance.md)记录官方 SDK 的代码段对照、候选源码重建和许可。历史构建清单及相应分发材料仍待供应方确认。 |
| Hypium | 快照 `dfb80bfe` 的 SDK ZIP SHA-256 为 `6788c9859eab844adc70b80368fc45639aa73d3d551728913bf570d16f4b6187`。两端的 agent 与 ZIP 成员同为 `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b`。README 指向华为 Hypium，最低 UiTest 版本为 4.1.4.0。[归档来源](https://github.com/liriliri/electron-resources/blob/dfb80bfedac4b7cd05fd8fd5eca99a4acf38d0f7/echo/uitestkit_sdk-1.1.0.zip) | [设备 agent 与华为发行包比对](hypium-device-agent.md)列出签名证书、候选版本及其 Apache 原文。1.1.0 仍缺哈希匹配的原包与拆分分发授权，候选 1.1.3 已在 ARM64 模拟器验证拖动和 JPEG 重开。输入法首用页遮挡的负例已保留，选择基本模式后两次文本读回通过。实体机和独立 ELF 分发范围待核。 |
| HOScrcpy | 比对两端各 6 个设备 ELF 与[固定 JAR 的成员哈希](../../vendor/native-video/manifest.json)。上游发行 v1.0.16-beta，SDK 1.0.18-beta。随包 MIT 文本的署名仍为占位符。 | [六库逐项核查与复验](hoscrcpy-device-libraries.md)已对齐固定附件、build ID 和内嵌华为证书。待权利人确认六个哈希的拆分分发权，或验收替代视频后端。 |
| WDA / Apple 运行时 | 两端 IPA 同 SHA-256，内嵌 Runner、广播扩展、WebDriverAgentLib、Testing.framework 和 libXCTestSwiftSupport.dylib 的实际成员见清单。droidrun/WebDriverAgent `8ce9d6f5` 加[两个受校验补丁](../../vendor/ios-wda/manifest.json)，保留原 BSD 三条款。构建日志显示 Xcode 16.4 和 iPhoneOS 18.5 SDK。Runner 模板自身 Info.plist 另记 `DTSDKName=iphoneos18.4.internal`。[构建记录](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46350485773) | [WDA 内嵌测试材料](wda-apple-materials.md)已比对 Xcode 模板、两个运行时、WDA 编译目标和符号。第三方桌面包公开分发与用户重签的授权待核。[Apple 协议入口](https://developer.apple.com/support/terms/) |
| iOS 签名与冻结助手 | 两平台各自含 0.1.0 签名器，根 Cargo 声明 AGPL-3.0。isideload 0.5.2 的源为 `326e5622`，idevice 0.1.68，二者元数据为 MIT。两份 notices 均列 apple-codesign-quick 0.1.0（LGPL-2.1-or-later）。同包冻结助手是另一套输入，Windows PyAV 夹带的 23 个 DLL 单列。[Cargo 输入](../../native/ios-sign/Cargo.toml) | 签名器根源文件需有权授权或独立替换。按 target、features、最终链接图核实 Rust 库及重新链接所需材料。保留 USB 配置与续签验收；Python 内嵌模块和相互冲突的 wheel 声明沿用[逐项清单](mit-migration.md)。 |
| Electron / FFmpeg | Electron 45.0.0 的 Windows 官方运行时 ZIP 与 npm 校验值一致，其 ffmpeg.dll 及另 5 个根 DLL 与历史成品逐字节相同。macOS 同版运行时 ZIP 也通过官方校验。移除副本签名后，libffmpeg.dylib 仅一字节不同，对应 Mach-O `__LINKEDIT.vmsize`。两个平台的独立 ffmpeg ZIP 与实际运行时载荷不同。Electron 选 Chrome branding，其 Chromium 156.0.8078.48 固定 FFmpeg `9db86ce5`。该源码的 Chrome/win/x64 和 Chrome/mac/arm64 配置均为 CONFIG_GPL、CONFIG_NONFREE、CONFIG_VERSION3 = 0。[Electron 输入](https://github.com/electron/electron/blob/v45.0.0/DEPS) · [GN 参数](https://github.com/electron/electron/blob/v45.0.0/build/args/all.gn) · [FFmpeg 目标配置](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f/chromium/config/Chrome/) | 保留 Electron MIT 与 Chromium 第三方声明。对应 FFmpeg 修订、Electron 补丁、实际编译输入及可替换库的提供方式需随目标包确认。另核 DXC、SwiftShader、Vulkan 及其他实际运行时的 notices；Windows 冻结助手中的 x264/x265 仍是独立阻断项。[FFmpeg 授权说明](https://ffmpeg.org/legal.html) |
| NSIS（Windows） | 从 EXE 外层对 7 个 DLL 逐个比对。System、nsDialogs、nsExec 与 nsis-3.0.4.1 的 Plugins/x86-unicode 成员同哈希。StdUtils、UAC、nsis7z、WinShell 与 nsis-resources-3.4.1 的 plugins/x86-unicode 同哈希。两个下载归档的 SHA-256 分别为 `9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa`、`593a9a92ef958321293ac6a2ee61e64bf1bd543142a5bd6b3d310709cc924103`，与 app-builder-lib 26.15.3 固定值相同。PE 版本资源给出 StdUtils 1.1.4.0、nsis7z 19.00.0.0。[工具包](https://github.com/electron-userland/electron-builder-binaries/releases/tag/nsis-3.0.4.1) · [插件包](https://github.com/electron-userland/electron-builder-binaries/releases/tag/nsis-resources-3.4.1) | NSIS 包内 COPYING 区分 zlib/libpng、bzip2、CPL 的 LZMA 和链接例外。StdUtils 发布说明区分 LGPL 库和通过插件接口使用其原件的安装器。待各插件逐版本源码与适用条款、实际压缩模块和卸载器输入齐备后再确认目标包。[NSIS 许可](https://nsis.sourceforge.io/License) · [StdUtils 许可](https://nsis.sourceforge.io/StdUtils_plug-in) |

## HDC 与 Hypium 的发行输入

从固定镜像的三个 HDC ZIP 和同一份 Hypium ZIP 复算全部成员。新增的历史兼容包 `hdc-mac-x64.zip` 的 SHA-256 为 `aac3ac6c735f3b26fb324f70f3835f91f1619306d9167c543520800b707d0df4`。每个目标收集 HDC 可执行文件、共享 libusb、Hypium README、最低版本文件和 agent，共五个普通文件。逐成员摘要见[历史 HDC 清单](../../vendor/harmony-host/mirror-members.json)和 [历史 Hypium 1.1.0 清单](https://github.com/MonsterXia/scrcpy-plus/blob/10fcf956cfa9c56514207d279e474036fed1626b/vendor/harmony-host/members.json)。

三个目标的原始归档分别解到临时资源目录，向输入和旧 dist 注入额外文件后重新暂存，输出均只有清单中的五个文件。以另一架构 HDC 代替目标输入、改动 agent 一个字节，分别在暂存或封装前检查中被拒绝。仓库回归另覆盖缺少最低版本文件及封装前新增文件。macOS 最终签名会改变 Mach-O 字节，签后检查仍按上表的方法。源码与授权核验继续按组件推进。

## 重建哈希表

在临时目录先按[发行清单](../releases/1.0.5-dev.5-evidence.json)核对三个附件的完整 SHA-256。以下命令使用 7-Zip 和 Python 3.11 或以上。在 macOS arm64 上用 7-Zip 26.04 重做；工具输出只含制品内相对路径。清单覆盖表中材料及七个 CLI 包成员。冻结 PYZ 内容、ASAR 内源码、签名链和真机行为另按[迁移记录](mit-migration.md)验证。

```sh
7zz x "$WIN_EXE" -onsis
7zz x 'nsis/$PLUGINSDIR/app-64.7z' -owin
7zz x "$MAC_DMG" -omac
python3 "$REPO/script/inventory-dev5-native.py" win mac/*/*.app nsis "$CLI_TGZ" > actual.tsv
diff -u "$REPO/docs/maintenance/dev5-native.tsv" actual.tsv
```

回退本批次只需撤销清单、取证脚本和对应 Runbook 行。最终切换使用新源码和新制品重新验收。
