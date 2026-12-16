# WDA IPA 内的 Apple 与 XCTest 材料

## XCTRunner 项目方确认

2026-12-15，项目方确认当前 Xcode 27.2 构建中的 Apple `XCTRunner` 符合本项目的分发要求。当前流程由 Windows x64 和 macOS arm64 桌面包携带未签名的 `WDA.ipa`，用户在本地签名并安装到自己的 iPhone。此项依据项目方确认登记，未独立核阅授权文书。

对应 [#374 最终构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200885123/job/151358104474)的外层可执行文件 `Payload/WebDriverAgentRunner-Runner.app/WebDriverAgentRunner-Runner`，大小为 147,008 字节，SHA-256 为 `73be8b9b9e16194fd009b176d7b7dbc0b499058c3d9f62df8d650ee8ee1bbcee`。整包摘要见[主干复验](mit-runbook.md#主干复验)。

本次确认仅针对上述交付方式下的 `XCTRunner`。其他 Apple 组件与历史包单独核对。更名后的未签名 IPA 见 [Scrcpy Plus 名称与图标](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。Apple 组件保留原有条款，项目的 MIT 许可不覆盖这些组件。

## Xcode 27.2 构建复验

2026-12-14，基线 `fbc1de49` 加本地改动。CI 与 Release Build 的[共享 WDA 作业](../../.github/workflows/ios-wda-artifact.yml)使用 [GitHub 的 xcode-27 镜像](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)，通过作业级 `DEVELOPER_DIR` 选择 Xcode 27.2，核对版本并打印 iOS SDK 版本。桌面打包的运行器和两平台共用的 `unsigned-wda` 制品保持不变。

| 未签名 IPA | 字节 / 文件数 | 外层 Runner 最低 iOS | SHA-256 |
| --- | --- | --- | --- |
| [#371 旧作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49118935998/job/151095570740)，Xcode 16.4 | 3,184,630 / 19 | 13.0 | `5b3e47f9e2966230fd0d066a4dfdccabb44dbe25e5b60aa015d167dc87ddf865` |
| 本机 macOS arm64 隔离构建，Xcode 27.2 (27B52) | 812,476 / 15 | 17.0 | `b4a002f5c2e18aa3c3d336a6b3e6338b9d110ece98834b18ae5916ca717f5678` |
| [PR #374 的共享作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200049519/job/151355336196)，`420eee31`，Xcode 27.2 (27B52) | 812,599 / 15 | 17.0 | `1201319cd8424fb11bde7f2cd09c9ec6ec1c19c7143007cfdcdfc3e9f017fbd2` |

本机用已核验的固定源码归档全新编译，再以本机 Xcode 路径执行工作流中的构建、打包和检查命令。新 IPA 未带 `Testing.framework` 的三个文件和 `libXCTestSwiftSupport.dylib`。插件仍加载该 dylib，外层可执行文件的 arm64 切片仍与本机 Apple `XCTRunner` 一致。Xcode 对上游广播扩展 `FBExtSessionPipeline.m:744` 报告引用计数警告，未阻止构建。

上传前先运行 [结构校验](../../native/ios-device/validate_ipa.py)，再运行 `python3 script/audit-wda-materials.py build/ios-wda/WDA.ipa --ipa-only --no-bundled-testing`。新模式只接受上表新版的框架布局，默认模式保留历史检查。两份实物各自通过对应模式，交换模式后均报出四个差异。定向工作流、WDA 准备和缓存测试 40 项、清点测试 12 项、打包测试 4 项通过。

**兼容性**　新 IPA 中 `WebDriverAgentRunner-Runner.app/Info.plist` 的 `MinimumOSVersion` 为 17.0。内部 WDA 测试插件、库和广播扩展仍标记 15.0，iOS 15 和 16 无法安装整个应用。表中的 13.0 仅是旧外层应用的声明，不能据此推断旧版在 iOS 13 上可用。受影响功能和已绑定设备的升级建议见[系统要求与升级](../scrcpy-plus/ios-usb-wda.md#系统要求与升级)。

[远端 WDA 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200049519/job/151355336196)确认 Xcode 27.2 和 iOS SDK 27.2。IPA 结构和框架检查通过，已上传 `unsigned-wda`。两平台安装检查结果见 [PR #374](https://github.com/MonsterXia/scrcpy-plus/pull/374)。

**待验**　发布前需在真机复验首次签装、旧绑定升级、动态库加载和投屏。桌面端通过 USB 自动启动新版 Runner 需要 iOS 17.4 或更高版本。iOS 17.0–17.3 的手动启动仍待真机验证。

## 新打包的 IPA 排除 dSYM（2026-12-12）

[打包器](../../native/ios-device/package_wda.py)仅在收集文件时跳过 `.dSYM` 目录下的成员。符号仍留在原构建目录中，排查崩溃时应另存与插件 UUID 对应的 dSYM。没有新增符号上传。当时的[构建脚本](../../script/build-ios-provisioning.mjs)验证后原样复制 `IOS_WDA_IPA`，历史包可继续包含符号。当前桌面构建另要求外部 IPA 通过 `--require-branding` 检查。下文 dev.5 的 `dwarfdump` 命令适用于带符号的旧包。

在临时目录还原本机 dev.7 IPA 的成员和权限，另以已有的未签名 Xcode 27.2 构建目录为输入。`52877a11` 的打包器分别复现下表两份原始 IPA。新打包器各排除 `PlugIns/WebDriverAgentRunner.xctest.dSYM/` 下 3 个文件，保留成员的内容、压缩数据、权限及顺序逐项一致，原构建目录不变。dev.7 从 22 项减至 19 项（3,184,632 字节），本地暂存版从 18 项减至 15 项（812,624 字节）。新旧样本均通过 `validate_ipa.py`。用 `python3 -B native/ios-device/test_package.py` 复跑[打包回归](../../native/ios-device/test_package.py)。

整包摘要变化可能触发[旧绑定重新签装](../../src/main/lib/ios-provisioning/manager.ts)。本轮仅核对本地归档，未重签或验证设备升级。Runner、Testing 及 dylib 的材料范围不变。

## dev.7 安装版与本地暂存版（2026-12-12）

在 macOS 27.2.1 arm64 上，只读检查已安装的 Scrcpy Plus（应用 plist 版本 `1.0.5-dev.7`）和本地 `resources/ios-provisioning`。以 `e0779695` 为源码基线。[dev.7 记录](../releases/prereleases.md#v105-dev7)中的 `889245ce` 至该基线，`vendor/ios-wda/`、[WDA 构建入口](../../script/ios-wda.mjs)、[IPA 打包器](../../native/ios-device/package_wda.py)和[生成 unsigned-wda 的工作流](../../.github/workflows/ios-wda-artifact.yml)均无变化。工作流在 macos-15 上选用当时的 `xcode-select -p`。同一 WDA 提交可以产生不同的材料组合。

| 实测位置 | WDA.ipa 字节 / 文件数 | WDA.ipa SHA-256 | 同目录 manifest.json SHA-256 |
| --- | --- | --- | --- |
| 已安装 dev.7 的 `Contents/Resources/ios-provisioning` | 3,607,788 / 22 | `6218593cec103d99e46495f585ab3e774f5f74558fc750a7d8b61f284ee36ff9` | `5fb7081a473f3b2c3cfbd7112311eda57f2215d5b4ba5181240fdba5fd16349c` |
| 本地暂存目录 | 1,267,959 / 18 | `ffe4034af724f77b9a39e3aab8669002491c8a123d064ed53c6ed1719017627a` | `b1e68fbf9659beb553e551f8dac6e85fe09ad9dc69855a1562cd15931754be15` |

两份随包清单均为 v1、darwin/arm64，各自的 `files[].sha256` 与对应 IPA 匹配，`wdaCommit` 均等于[源码清单](../../vendor/ios-wda/manifest.json)的 `8ce9d6f528e6f6c01bc0fa903b33555842d43571`。源码清单自身 SHA-256 为 `5ba4799d8b8afa6ed99c35aa94552cb40fdcd519ef8efa8fccd460e980e31aa1`。其 `sha256` 对应上游源码 tar.gz，本地缓存实测为 `66e1e8b3bbc8c1bbf5d7a0a62627fed8d2a9987447efd5bd7f26a9f87a4ba64f`。单独核对的 `session-ownership.patch` 摘要与清单一致。随包清单由[资源生成脚本](../../script/build-ios-provisioning.mjs)写入，未给出各个 IPA 成员的预期摘要。仅凭这些摘要无法证明构建时确实使用了该源码和两处补丁。

### dev.7 包内读数

以下路径相对 `Payload/WebDriverAgentRunner-Runner.app/`。Runner 与 Testing 的 Info.plist 均为 `iphoneos18.4.internal`、`16F1t`，WDA 插件、库及广播扩展均为 `iphoneos18.5`、`16F6`。插件的 `LC_LOAD_DYLIB` 含 `@rpath/libXCTestSwiftSupport.dylib`，该库的两个切片均有 `@rpath/Testing.framework/Testing`。

| 成员 | 读数 | SHA-256 |
| --- | --- | --- |
| WebDriverAgentRunner-Runner | 单个 arm64 切片，UUID `F833C771-E5AE-3FDE-B622-0CC54D78A1C4`，内嵌 `XCTest-23796` | `af16c8b28b15cbe6074c5b4a746c901348236429eccd1ec316d6941aa9c9d131` |
| Info.plist | 1.0 (1)，最低 iOS 13.0 | `6c75cc1d991d402e9fe5af30bde4882ef11d79917668302976e41c97c747d8de` |
| PkgInfo | 8 字节 | `82502191c9484b04d685374f9879a0066069c49b8acae7a04b01d38d07e8eca0` |
| Frameworks/Testing.framework/Testing | arm64 和 arm64e | `af3de908dc94702261f06bfd1eb8d63b1ff39eed08e19918263d386aa91dd2ac` |
| Frameworks/Testing.framework/Info.plist | `com.apple.dt.swift-testing`，1.0 (124.4) | `570278089b319132772dc063055df60694c6e081eb9e2ff6da16023a9dc3ea9a` |
| Frameworks/Testing.framework/version.plist | 1.0 (124.4)，Citrine_iOS / 124004000000000 | `857ab60f74358944333d2220304e3ced03b2fa31ac219772f5a0c7e495846757` |
| Frameworks/libXCTestSwiftSupport.dylib | arm64 和 arm64e，`LC_ID_DYLIB` 版本 23796.0.0，内嵌 `XCTest-23796` | `2a2576230f0ad467f145ce905fc3cc8b9c232df1d4b5c07c32fb07ccbab035a8` |

与 [dev.5 双平台清单](dev5-native.tsv)逐平台按路径比较，13 项 `WDA nested` 各有 12 项相同。只有 `WebDriverAgentLib.framework/WebDriverAgentLib` 从 `ba0f43a7b020a1fa12db549d495614d338e2c5b369702e22822346aeef8ad0a1` 变为 `67e0adc288393d28685f7cbb99968ac4ead861e406cee81875aa840b2f088b3c`，其 plist 仍匹配，版本为 16.8.0。整包字节数相同但摘要不同。旧 TSV 未列 PkgInfo、Testing 的 version.plist 等另外 9 项，不能据此断言两包仅一处变化。

### 本地暂存版的差异

以已安装 dev.7 为参照，本地 IPA 少了表中 Testing 的 3 个文件及 dylib，新增 0 项，12 项内容变化，6 项相同。WDA 插件仍有上述 dylib 的加载命令。插件、库和广播扩展均为 `iphoneos27.2`、`27B52`，根 plist 为 `iphoneos27.2.internal`、`27B49`，最低 iOS 17.0，摘要 `d93bfe5217df128126238b071ee15b40f22645b105cc8239073b085818225e6b`。

本地 Runner 是单切片通用二进制文件，含头部的 SHA-256 为 `214b052706a4de6369930c0976498ae06af0115d0c2c965898131cdfaef3d3a8`。剥离该头后的 arm64 部分与本机 Xcode 27.2 (27B52) 的 `iPhoneOS.platform/Developer/Library/Xcode/Agents/XCTRunner.app/XCTRunner` 中 arm64 部分相同，均为 130,624 字节，SHA-256 为 `af04be357937295c376760b710f8a44ba7a54e357b7f8048db8399cdfe8a47ee`，UUID 为 `257AB317-7290-3053-BAA8-2BC6A57C4733`，内嵌 `XCTest-25435`。PkgInfo 也与模板一致。

本轮未下载公开安装器或重建 Xcode 16.4 环境，未核对 dev.7 Windows 包。暂存版仅代表本机已有文件。尚需用同一候选提交的 CI 原件、Windows 与 macOS 实际安装目录逐一对照，另验设备能否解析加载路径、启动与投屏。上述检查不判定再分发授权。

## 只读清点工具

[脚本](../../script/audit-wda-materials.py)使用 Python 3.9+ 标准库，不解压到磁盘，不运行包内文件。按仓库的 IPA 路径和清单格式读数，按 SDK 公开头文件 `mach-o/fat.h`、`mach-o/loader.h` 和 `mach/machine.h` 读取已见的 FAT_MAGIC、64 位小端 ARM 切片及加载命令。只记录 `LC_LOAD_DYLIB` 中以 `@rpath/` 开头的路径，`xctestMarkers` 是二进制中可见的版本字串。完整链接分析仍需下文的 `otool` 等工具。

```sh
installed="/Applications/Scrcpy Plus.app/Contents/Resources/ios-provisioning/WDA.ipa"
python3 -B script/audit-wda-materials.py "$installed"
python3 -B script/audit-wda-materials.py resources/ios-provisioning/WDA.ipa --baseline "$installed"
python3 -B script/audit-wda-materials.py build/ios-wda/WDA.ipa --ipa-only --no-bundled-testing
python3 -B test/test_audit_wda_materials.py
```

默认读取 IPA 同目录下的 `manifest.json`，可用 `--manifest` 指定随包清单。独立 CI 原件用 `--ipa-only` 跳过这一步，报告中 `manifest` 为 null。JSON 的 `ipa.files` 逐项列出字节数和 SHA-256。默认对照上述 dev.7 结构检查 5 个 bundle 及可执行文件、PkgInfo、Testing 版本对应、dylib 和额外框架材料。未给基线时不锁定各成员的历史摘要。`--baseline` 另对比整包和所有文件，`changed` 记录变化前的成员摘要，`added` 和 `removed` 记录增减路径。该参数只读取参照 IPA。

退出码 0 表示所选检查未发现差异，1 表示有缺件、清单不符或基线差异，2 表示输入无法解析或超出边界。拒绝重复或不安全路径、归档内符号链接和签名目录，ZIP 与总展开大小各限 128 MiB，最多 4,096 项。工具只核对 WDA 对应项，整套助手另用[原有资源检查](../../script/ios-provisioning-resources.mjs)。本次前两条命令分别返回 0、1。[合成 IPA 回归](../../test/test_audit_wda_materials.py)在 Python 3.9.6 和 3.13.9 各通过 11 项，覆盖异常 plist、重叠切片和清单版本类型。

## dev.5 历史样本

核查基线 `131d2aed`，发行样本为 dev.5（`8101b7d1`）。从[原 WDA 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46350485773/job/141622676094)取回 unsigned-wda 制品 15345993328。IPA 共 22 个文件、3,607,788 字节，SHA-256 为 `4572ef383e32b57e9a21cc3ff11fa5c6eaf202138b23e71bb3bfe41a5c33dc12`，与 [Windows x64 和 macOS arm64 桌面包的记录](dev5-native.tsv)相同。

## 逐项对应

原作业使用 Xcode 16.4 构建测试目标。下表的路径相对 IPA 内的 WebDriverAgentRunner-Runner.app；Xcode 输入相对 iPhoneOS.platform/Developer。六个可加载 Mach-O 的逐文件 SHA-256 均可从上述 TSV 查到。

| IPA 成员 | 构建来源、实际用途与待核范围 |
| --- | --- |
| WebDriverAgentRunner-Runner、根 Info.plist、PkgInfo | 原日志从 Library/Xcode/Agents/XCTRunner.app/XCTRunner 取 arm64 切片，拷贝 PkgInfo，并以模板 plist 展开应用名及标识。外层 Runner 的 UUID 为 `F833C771-E5AE-3FDE-B622-0CC54D78A1C4`，加载 XCTest。第三方桌面包再发行 Apple 模板及切片的依据待核。 |
| Frameworks/Testing.framework/{Testing,Info.plist,version.plist} | 从 Library/Frameworks/Testing.framework 复制。标识 `com.apple.dt.swift-testing`，版本 1.0 (124.4)，来源元数据 Citrine_iOS / 124004000000000，架构 arm64 与 arm64e。plist 署名 Apple Inc. 与 Swift project authors。 |
| Frameworks/libXCTestSwiftSupport.dylib | 来自 usr/lib/libXCTestSwiftSupport.dylib，arm64 与 arm64e，内嵌项目标识 `XCTest-23796`。重导出 XCTest，并以 LC_LOAD_DYLIB 加载 Testing.framework。对应版本的单独分发条款待核。 |
| PlugIns/*.xctest 中的 WebDriverAgentRunner、WebDriverAgentLib.framework 及各自的 plist，另有 WebDriverAgentBroadcast.appex 的可执行文件和 plist | WDA 工程测试代码、库和 ReplayKit 广播扩展由 Xcode 编译。WDA 输入为[固定的源码和两个补丁](../../vendor/ios-wda/manifest.json)，保留[BSD 三条款](../../vendor/ios-wda/LICENSE)。测试插件通过 LC_LOAD_DYLIB 加载 libXCTestSwiftSupport。三处 plist 均记 iphoneos18.5、Xcode build 16F6；外层 Runner 和 Testing 框架记 iphoneos18.4.internal、16F1t。 |
| PlugIns/WebDriverAgentRunner.xctest.dSYM 的 Info.plist、DWARF/WebDriverAgentRunner 和 Relocations/aarch64/WebDriverAgentRunner.yml | 日志 GenerateDSYMFile 的输入是编译出的测试插件。dwarfdump 所见 UUID `DAE101F1-B421-3623-B716-9374469C38DD` 与插件一致。这套符号对应 WDA 测试目标。 |
| 根与测试插件各一份 AppIcon60x60@2x.png、AppIcon76x76@2x~ipad.png、Assets.car | 原日志显示 actool 输入是 WDA 工程的 WebDriverAgentRunner/Assets.xcassets。实测两处同名产物逐字节相同。 |

[IPA 打包器](../../native/ios-device/package_wda.py)排除顶层 Frameworks/XC*.framework。该 dylib 导入 XCTest、XCTestCore、XCUIAutomation，弱链接 XCTAutomationSupport；该 IPA 未携带这四个 framework。归档仍含表内两件测试运行时及 Runner。仅删除 Testing 或 dylib 会留下现有必需的加载命令。

在独立的 macos-15 CI 运行器选择同一 Xcode 16.4 (16F6)，对照上述 IPA 的原始字节计算 SHA-256。Testing 可执行文件及两份 plist、libXCTestSwiftSupport、模板 PkgInfo 均与 Xcode 安装树原件吻合。按历史命令从模板提取 arm64 后，Runner 切片的完整哈希也吻合。可在装有该版本的 Mac 上重跑[只读检查命令](https://github.com/MonsterXia/scrcpy-plus/blob/fbee84999be529bac16b757dbcb358e0860a3ac2/.github/workflows/wda-input-inspection.yml)；原始摘要及 UUID 见[运行日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46846102778/job/143338663945)。

## 条款与发行边界

以下保留 Xcode 16.4 历史样本的核查结果。当前 Xcode 27.2 构建的处理见 [XCTRunner 项目方确认](#xctrunner-项目方确认)。

同一 Xcode 的 LicenseInfo.plist 标为 GM / EA1879，en.lproj/License.rtf 的 SHA-256 为 `ffffc7530aaddce6636da743e61e8888d4f941f294c3dab5d2bd7fdb368e4f55`，文末日期为 06/10/2024。[同版协议复验](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46846762407)在 §2.2 定位到“internal use license”，§2.4 指向第三方使用时的单独协议，§2.7 的限制包含“redistribute, or sublicense the Apple Software and Apple Services, in whole or in part”。随附 Acknowledgments.pdf 的 SHA-256 为 `23a99181c338f686433337456550c8b4a74b85a0f203e34bc7dfadd863c6c337`。其 PDFKit 可提取文本（683,096 字节）中未检出 Swift Testing、swift-testing、Testing.framework、libXCTestSwiftSupport 或 XCTRunner；仍需由适用声明对应组件。

[Apple 的公开 Xcode 协议](https://www.apple.com/legal/sla/docs/xcode.pdf)在 2026-12-02 获取时为 EA2002（06/08/2026），PDF SHA-256 为 `5e6bd16bcba3dd591bde1c57f7c6f19f08a194c84cdc54485c4660f90e2a26ec`。§2.2.A/B 的授权限于内部开发、测试及指定设备等用途，§2.4 指向单独的开发者计划协议，§2.5 要求获准复制时完整保留适用的软件包或部分及其声明，§2.7 限制再分发，保留书面许可例外“unless otherwise expressly permitted by Apple in writing”，§8.1 将第三方材料指向各自的条款。[开发者计划协议 §2.6](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)同样限定 Apple 软件整体或部分的再分发，开头原文为“Except as otherwise set forth in this Agreement”。适用于发行账户的已接受英文版本及任何特别书面授权仍须由账户持有人提供。[Apple 协议入口](https://developer.apple.com/support/terms/)

[Swift Testing 6.1.1 的源代码许可](https://github.com/swiftlang/swift-testing/blob/32cf2c500cbc1b45bd4b4803a2a108995f2d31e6/LICENSE.txt)为 Apache-2.0 并附 Runtime Library Exception。例外涉及使用该软件编译时嵌入产物的部分；原作业从 Xcode 安装树复制预编译框架，最终 IPA 保留该框架的可执行文件和两份 plist。需对应 124.4 的源修订、构建差异、第三方材料和适用条款。该公开源码许可也不能确认相邻的 XCTRunner 或 libXCTestSwiftSupport 的分发权。

**发行缺口。** 需要将具体授权对应到上述模板、dylib 和框架，覆盖随 Windows/macOS 安装包公开提供未签 IPA、下游签署及向用户设备部署。已核文件和协议不足以确认这条发行路径。已有开发者测试及签名记录只证明对应安装场景的运行结果。

**替代路径。** 可从固定 WDA 源码向有权使用 Xcode 的用户提供本地构建入口，避免由项目交付 Apple 二进制。这需要 Mac 环境，尚不能满足 Windows 免配置 USB 的产品要求。要维持现有体验，需获得适用分发授权，或单独验证不捆绑这些材料的后端。须在两平台检查首次安装、签署及续签、启动 XCTest、截图与触控、ReplayKit 首帧及重连，并检查实际安装包和升级残留。

## 只读复验

以下命令在 macOS 上处理已有 IPA。若 CI 附件已过保留期，可以从[dev.5 制品](dev5-native.md)解出同一 SHA-256 的文件。TMP 为一处空的临时目录。

```sh
shasum -a 256 "$IPA"
unzip -Z1 "$IPA" | wc -l
unzip -q "$IPA" -d "$TMP"
app="$TMP/Payload/WebDriverAgentRunner-Runner.app"
testbundle="$app/PlugIns/WebDriverAgentRunner.xctest"
dwarfdump --uuid "$app/WebDriverAgentRunner-Runner" "$testbundle/WebDriverAgentRunner" \
  "$app/PlugIns/WebDriverAgentRunner.xctest.dSYM/Contents/Resources/DWARF/WebDriverAgentRunner"
otool -arch arm64 -L "$app/Frameworks/libXCTestSwiftSupport.dylib" "$testbundle/WebDriverAgentRunner"
plutil -p "$app/Frameworks/Testing.framework/Info.plist"
plutil -p "$app/Frameworks/Testing.framework/version.plist"
for name in AppIcon60x60@2x.png 'AppIcon76x76@2x~ipad.png' Assets.car; do
  cmp "$app/$name" "$testbundle/$name" || exit 1
done
```
