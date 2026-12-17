# WDA 编译输入和公开分发核查

**2026-12-15 更新**　项目方已确认当前 Xcode 27.2 构建中 [XCTRunner 的分发范围](wda-apple-materials.md#xctrunner-项目方确认)。下列本机候选已替换上游的应用名称和图标。历史制品的标识与授权范围仍按各自版本核对。

## 广播扩展与连接回收（2026-12-17）

沿用下方的上游归档。当前[清单](../../vendor/ios-wda/manifest.json) SHA-256 为 `b0427eeadb47bcb5853eb99889b605a036c3510c4a59737f473e1dc2f593a439`。[准备脚本](../../script/ios-wda.mjs)对每个改动文件核对原摘要、每个替换位置的唯一性和最终摘要。

- `FBTCPSocket.m` 保留本机回环限制，在断开回调中取消已移除的连接。[专项复验](device-regression-2026-12-17.md#iphone-投屏专项)包含旧版与新版对照。
- 广播扩展的 Xcode 资源阶段加入 Runner 的同一份图标目录，Debug 与 Release 均指定 `AppIcon`。打包时将三个包的内部构建号统一为 2，保留原标识和显示版本。
- macOS arm64、Xcode 27.2 的未签名 IPA SHA-256 为 `689030516a2cfbc5a961422c4895b3b6f7d0f7fbceb0c11f4134b407d862144b`。应用、XCTest 和广播扩展中的三组 iPhone 及 iPad 图标和 `Assets.car` 分别逐字节一致。扩展的 `assetutil --info` 显示 `AppIcon` 引用 `scrcpy-plus-1024.png`。`--require-branding` 与 `--ipa-only --no-bundled-testing` 均通过。打包验证不能代替手机系统共享面板的外观复验。

## Scrcpy Plus 名称与图标

2026-12-15，在 `3689c570` 上验证本地修改。上游源码归档与提交未变。[准备脚本](../../script/ios-wda.mjs)按[清单](../../vendor/ios-wda/manifest.json)核对原文件，在新解压的副本内替换两份显示名、两条广播异常提示、图标目录配置和图像。旧归档和旧缓存保持原样，重复使用时核对新缓存的文件摘要。

- [图标生成器](../../script/generate-app-icons.mjs)从[项目母版](../../script/lib/app-icon-design.mjs)导出不透明的 [1024 × 1024 PNG](../../vendor/ios-wda/scrcpy-plus-1024.png)，SHA-256 为 `4567d35114961dfe78e1eaedd01cade8468ba74fe714d16782cfd1ec318ae247`。适用范围见[图像来源记录](image-provenance.md)。新构建的图标目录只含该图与 `Contents.json`。
- 应用及 XCTest 插件的 `CFBundleDisplayName` 为 `Scrcpy Plus`，ReplayKit 扩展为 `Scrcpy Plus Broadcast`。回读广播可执行文件确认停止、断连提示均使用新名称。Bundle ID 规则、签装流程和 `/mobilerun/` 协议路径不变。[随包声明](../../script/ios-wda-notices.mjs)记录修改并保留 WDA 上游署名及 BSD、Apache-2.0 全文。
- [共享 WDA 作业](../../.github/workflows/ios-wda-artifact.yml)上传前和[桌面构建](../../script/build-ios-provisioning.mjs)复用缓存前都运行 [`validate_ipa.py`](../../native/ios-device/validate_ipa.py) 的 `--require-branding` 模式。它检查三个显示名和 Bundle ID、两层 iPhone 与 iPad 主图标引用、编译出的两种 PNG 摘要及两层 `Assets.car` 的一致性和源图文件名。外部输入仍需另验来源。

本机 Xcode 27.2 (27B52) 构建结果如下。两份 IPA 均含 15 个文件，均通过 `--require-branding` 和 `audit-wda-materials.py --ipa-only --no-bundled-testing`。两次构建中仅三个本地编译的可执行文件内容有差异。

| 未签名 IPA | 字节 | SHA-256 |
| --- | ---: | --- |
| 工作区增量构建 | 767,771 | `1a077a0f046e73e0abd50d6b8f42cb59b5129c99b6b0880828774fb634ae8ea7` |
| 独立目录全新构建 | 767,761 | `995396c505ec6cba57d07511bba0a9f678d333ccc12a017f2c488964d4b2559b` |

应用和插件各自的两个 PNG 与 `Assets.car`共六项，均与更名前的本地版本不同，两次新构建逐项相同。`xcrun assetutil --info` 确认主图标 `AppIcon` 引用 1024 × 1024 的 `scrcpy-plus-1024.png`。外层 `XCTRunner` 与更名前的本地版本逐字节一致，SHA-256 为 `214b052706a4de6369930c0976498ae06af0115d0c2c965898131cdfaef3d3a8`。外层最低 iOS 仍为 17.0。[打包回归](../../native/ios-device/test_package.py) 10 项、材料清点 12 项、工作流及 WDA 准备与缓存回归 40 项通过。

macOS arm64 上指定 `IOS_WDA_IPA` 为增量构建产物，按仓库流程刷新旧版 HDC 缓存后，`npm run build` 通过。核对 `resources/ios-provisioning` 与 `dist/resources/ios-provisioning` 的两份清单，各 78 项通过。两处 IPA 均与输入逐字节相同，WDA 声明与生成器输出一致。渲染器产物含中英文共六条新版信任与启动提示。Electron 模拟设备检查、lint 和类型检查通过。`npm test` 的应用测试通过 2,985 项，跳过 8 项，Licia 两种模式各通过 606 项、待处理 4 项。Xcode 仍对上游 `FBExtSessionPipeline.m:744` 报告引用计数警告。

更名前的 [#374](https://github.com/MonsterXia/scrcpy-plus/pull/374) 不覆盖本次修改。待从同一提交的 Windows x64 和 macOS arm64 安装包核对 IPA 和随包声明，再在 iPhone 上复验首次签装、旧绑定升级、主屏幕、广播选择器、启动和投屏。

## 历史核查

下文记录 2026-12-12 主干 `bd2aa676` 的核查结果。已定位 WDA 上游源码、两处本仓修改和 Xcode 16.4 的预编译组件。当时未确认旧包内三组 Apple 材料的公开分发依据。

## 从上游归档到实际编译文件

重新读取[锁定源码包](https://codeload.github.com/droidrun/WebDriverAgent/tar.gz/8ce9d6f528e6f6c01bc0fa903b33555842d43571)，774,030 字节、674 个普通文件，SHA-256 为 `66e1e8b3bbc8c1bbf5d7a0a62627fed8d2a9987447efd5bd7f26a9f87a4ba64f`。[上游 LICENSE](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/LICENSE) 与[仓内副本](../../vendor/ios-wda/LICENSE)逐字节相同，SHA-256 为 `d9910c6ba5e4c29ae415ee3ce875c9e18a60d8bc4d7fe2c2d104db2a718b1bb4`。按[清单](../../vendor/ios-wda/manifest.json)在内存重放两处修改，`FBTCPSocket.m` 和 `FBSessionCommands.m` 原文、[补丁文件](../../vendor/ios-wda/session-ownership.patch)及两份修改后内容的摘要均匹配。两处目标均进入实际编译。

[dev.7 发行构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352/job/149735015551)与 [`900b0ce9` 双平台验收的 WDA 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48971799364/job/150624093534)均使用 Xcode 16.4。按 `CompileC` 记录逐条核对，两次的归档内输入路径及重复次数相同。每次 143 个编译任务中，1 个为生成的 `WebDriverAgentLib_vers.c`，其余 142 个对应 139 个不同的上游文件。`FBBroadcastProtocol.m`、`FBVideoEncoder.m`、`GCDAsyncSocket.m` 各编译两次。以下数字按不同源路径计算，头文件另核。日志可追溯路径，无法单独证明编译时的每个文件字节。

[139 项编译清单](evidence/wda-compiled-sources.tsv)按上游相对路径排序。将两次日志中 `CompileC` 后的 `WebDriverAgent-8ce9d6f528e6f6c01bc0fa903b33555842d43571/` 至 ` normal` 之间的输入路径与 `in target` 配对，按路径合并，目标按字母排序。清单的 `upstream_sha256` 对应补丁前的归档内容。两处本地修改后的哈希见上文链接的清单。头文件、生成文件、图片及 Apple 预编译件均未计入 139 项。

| 组件与证据 | 结论与随包处理 |
| --- | --- |
| [WDA 库及测试插件](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib)、[广播扩展](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentBroadcast) | 136 个编译文件指向根 BSD 三条款。109 个为 Facebook 2015 起、4 个为 Facebook 2018 起、23 个为 Droidrun 2026 起。二进制发行材料应保留版权、条件与免责全文，避免暗示背书。 |
| [LRUCache 目录](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib/Utilities/LRUCache) | `LRUCache.m`、`LRUCacheNode.m` 均编入库，两份同名头均有引用。四份声明均为 Apache-2.0。[Appium 初次引入提交](https://github.com/appium/WebDriverAgent/commit/7e36b8f4846f3a24177b1479caa3cdd45396adf9)的完整递归 Git 树及当前归档均无头注提到的 NOTICE。保留原注，未另推断权属。 |
| [FBHTTPStatusCodes.h](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib/Routing/FBHTTPStatusCodes.h) | Neo Visionaries Inc. 2013，Apache-2.0。由 `FBCommandStatus.h`、`FBResponseJSONPayload.h`、`RouteResponse.h` 和库公开头引用。SHA-256 为 `c33856c5d965cc847f2d4efdabb520745686dbbf6dbe0c419fe518c85859e5c4`。 |
| [CocoaAsyncSocket](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib/Vendor/CocoaAsyncSocket) | `GCDAsyncSocket.m` 进入库和广播扩展，未见 `GCDAsyncUdpSocket.m` 编译任务。前者及其头文件声明 public domain，署名 Robbie Hanson、Deusty LLC 与 Apple 开发者社区。[原项目许可](https://github.com/robbiehanson/CocoaAsyncSocket/blob/master/LICENSE.txt)另列可选 BSD。此处以锁定副本的文件头为据。 |
| [图标输入](https://github.com/droidrun/WebDriverAgent/commit/8c7a31488b631a538034569e054b7c372df85d1d) | 上游明确用 Mobilerun 标识替换占位图。该提交与锁定版的 `icon-1024.png` 同为 Git blob `d8e0b481feab9adcbb46e2521a085cc9e5ea5e9d`，源图 SHA-256 为 `b1c748818ca6d5569cdf5ae37c95e9625069535db15c9ece2f0b915bd5bdf32e`。作业编译了所在的 Assets.xcassets，两处同名产物摘要一致。当时未找到单列的品牌许可。后续构建已[替换并复核两处输出](#scrcpy-plus-名称与图标)。 |
| [Tunnel 目标](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/ThirdParty/README.md) | `FBTunFdFinder.m` 标注改编自 MIT 的 Tun2SocksKit，归档的 ThirdParty 下只有说明文件。两次均未见该目标的编译任务，本次 IPA 无该扩展。库内另有管理代码，不能据此把引擎或嵌套子模块计入本次包。 |

在基线 `bd2aa676`，WDA 段仅附根 LICENSE，缺少以上内嵌组件的署名及 [Apache-2.0 第 4 节](https://www.apache.org/licenses/LICENSE-2.0#redistribution)要求的许可副本。第 4(d) 项涉及作品实际包含的 NOTICE。这里未收到独立 NOTICE，若以后取得则核对其适用内容。现有两份本仓补丁均未修改上述 Apache 文件。

## WDA 随包声明

2026-12-12，在 `c1078a43` 基线上重新下载并校验上述源码归档，逐项比对 139 个编译输入与清单摘要，使用 `node script/ios-wda.mjs fetch` 重放两处补丁并核对产出。[桌面构建](../../script/build-ios-provisioning.mjs)现在将[来源声明](../../vendor/ios-wda/source-attributions.txt)与原版 BSD 及 Apache-2.0 全文写入 `resources/ios-provisioning/THIRD_PARTY_NOTICES.txt` 的 WDA 段。原有 IPA、图标和 Apple 组件均未变动。

- 根 BSD 全文外，保留 Facebook 2018 起及 Droidrun 2026 起的两条版权声明和权利保留行。列明两处修改的文件路径、用途、修改前后摘要和会话补丁摘要。
- 四份 LRUCache 文件共享同一头注，按原文列一次。另附 Neo Visionaries 的头注。[Apache 官方许可原文](https://www.apache.org/licenses/LICENSE-2.0.txt)共 11,358 字节，与[仓内现有副本](../../vendor/ios-sign/registry/Apache-2.0.txt)逐字节相同，SHA-256 为 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`。WDA 独立校验这份副本。
- CocoaAsyncSocket 的头文件和实现文件分别保留原作者注明的 2010 年第三、第四季度，及维护者和 public domain 声明。锁定归档的文件名及内容均未检出 GCDWebServer。

[生成器](../../script/ios-wda-notices.mjs)在复用缓存之前核对来源清单、补丁、两份许可及来源声明的摘要。声明正文与生成器均计入缓存标识。升级 WDA 时，先按上表复核实际编译的文件、引用头、资源与许可，再同步来源声明和摘要。外部 `IOS_WDA_IPA` 的构建来源仍需另验。

[构建回归](../../test/ios-build-cache.test.cjs)在 Windows x64 与 macOS arm64 两种模拟目标上回读 WDA 段及文件清单。逐一截短五份输入均在命中缓存前失败，完整旧输出仍可复用，生成器变更触发重建。回归使用模拟编译和冻结工具。安装版还需从同一提交的两平台产物核对 IPA、WDA 段和整个声明文件的清单摘要。

Windows x64 上两项新回归均通过。工作区两份签名器许可的 CRLF 换行导致既有摘要断言失败。用 `git -c core.autocrlf=false archive` 导出基线输入，确认两份原文与 Git 对象一致，覆盖本次 WDA 相关改动后运行 `node --test test/ios-build-cache.test.cjs test/ios-wda-setup.test.cjs test/ios-usb-stream-notices.test.cjs`，30 项通过，2 项 macOS 专用测试跳过。另复跑文末两组 Python 测试，15 项通过。

## CI 原件的 19 个文件

[作业归档 16616100957](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48971799364/artifacts/16616100957)为 3,162,538 字节，下载后 SHA-256 与作业记录的 `3d40d37e4817a652662f280eb99ddefc12596b6cbc0e069e66382de4acbce496` 相同。内层 `WDA.ipa` 为 3,184,631 字节，SHA-256 为 `c6f3c31745740842ce4688b6f86c628bab8cf16ab439086d2fa63b2d94d51272`。下表来自内存读取，路径相对 `Payload/WebDriverAgentRunner-Runner.app/`。未运行样本。该原件已排除 dSYM，不能用[本地重打包结果](wda-apple-materials.md#新打包的-ipa-排除-dsym2026-12-12)替代此摘要。

| 路径 | SHA-256 |
| --- | --- |
| `AppIcon60x60@2x.png` | `d3df207b0bdc2871fa50e0697eedf130b303275cd6cf86c42c84fdb416073823` |
| `AppIcon76x76@2x~ipad.png` | `fc7e728a02457f4e853e458e93a4873cea5d8f5077687e666d1627ac35e8f002` |
| `Assets.car` | `8ba3e5a7939e220dc0c9ce5637de0c7a67297b4e5c0af61945ecc7d56badc6d5` |
| `Frameworks/Testing.framework/Info.plist` | `570278089b319132772dc063055df60694c6e081eb9e2ff6da16023a9dc3ea9a` |
| `Frameworks/Testing.framework/Testing` | `af3de908dc94702261f06bfd1eb8d63b1ff39eed08e19918263d386aa91dd2ac` |
| `Frameworks/Testing.framework/version.plist` | `857ab60f74358944333d2220304e3ced03b2fa31ac219772f5a0c7e495846757` |
| `Frameworks/libXCTestSwiftSupport.dylib` | `2a2576230f0ad467f145ce905fc3cc8b9c232df1d4b5c07c32fb07ccbab035a8` |
| `Info.plist` | `6c75cc1d991d402e9fe5af30bde4882ef11d79917668302976e41c97c747d8de` |
| `PkgInfo` | `82502191c9484b04d685374f9879a0066069c49b8acae7a04b01d38d07e8eca0` |
| `PlugIns/WebDriverAgentBroadcast.appex/Info.plist` | `31e82dbaf1248e52554065540a93b153640c037c7d8dc53219976b2b8396687f` |
| `PlugIns/WebDriverAgentBroadcast.appex/WebDriverAgentBroadcast` | `9a53f5634732a048867e975dd91e91541e5833793f3d57e0e768cf87afb52f78` |
| `PlugIns/WebDriverAgentRunner.xctest/AppIcon60x60@2x.png` | `d3df207b0bdc2871fa50e0697eedf130b303275cd6cf86c42c84fdb416073823` |
| `PlugIns/WebDriverAgentRunner.xctest/AppIcon76x76@2x~ipad.png` | `fc7e728a02457f4e853e458e93a4873cea5d8f5077687e666d1627ac35e8f002` |
| `PlugIns/WebDriverAgentRunner.xctest/Assets.car` | `8ba3e5a7939e220dc0c9ce5637de0c7a67297b4e5c0af61945ecc7d56badc6d5` |
| `PlugIns/WebDriverAgentRunner.xctest/Frameworks/WebDriverAgentLib.framework/Info.plist` | `69fb9390d7f2afa296e8b34d87549e780ccbe316d33302305f551bf86e12f9be` |
| `PlugIns/WebDriverAgentRunner.xctest/Frameworks/WebDriverAgentLib.framework/WebDriverAgentLib` | `5fba9ca2ed9c9b8c28435cbbb3d17ea0ba09dc6e478a3de11a95021f07e48bc7` |
| `PlugIns/WebDriverAgentRunner.xctest/Info.plist` | `d72bb75c32d1653fb6cc17d8c18d9dd04cc778f01dc272a95819207e9dbb8ef1` |
| `PlugIns/WebDriverAgentRunner.xctest/WebDriverAgentRunner` | `4722348cb5fde0c3ba83face1b71c477e35a78a4b065135e073cafcec8c9706e` |
| `WebDriverAgentRunner-Runner` | `af16c8b28b15cbe6074c5b4a746c901348236429eccd1ec316d6941aa9c9d131` |

另取回 [dev.7 作业归档 16486076745](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352/artifacts/16486076745)。ZIP 的 SHA-256 为 `532582d577743d663179b7a9d71f5be3495d31dc96ad3b6718200cb0eb4413e1`，内层 IPA 为 `6218593cec103d99e46495f585ab3e774f5f74558fc750a7d8b61f284ee36ff9`，与 dev.7 macOS 安装记录匹配。逐路径比对，旧包 22 项中的 15 项内容相同、3 项 dSYM 已移除。另有 4 项内容变化，即 WDA 库可执行文件与库、测试插件、广播扩展各自的 Info.plist。新包没有新增路径。两次源码路径相同仍可能产生成员差异。

## Apple 材料和发行边界

下列三组材料来自 Xcode 16.4。当前 [Xcode 27.2 构建](wda-apple-materials.md#xcode-272-构建复验)已移除两项随包测试库，保留的 `XCTRunner` 见[项目方确认](wda-apple-materials.md#xctrunner-项目方确认)。

- 作业从 `XCTRunner.app/XCTRunner` 抽取 arm64，并从 iPhoneOS 平台目录复制 Testing.framework 及 libXCTestSwiftSupport.dylib。外层 Runner、根 plist、PkgInfo、Testing 的三件及 dylib 共七件与 [dev.7 安装版实测](wda-apple-materials.md#dev7-包内读数)逐一相同。Runner 和 Testing 的 plist 记载 `16F1t`，Testing 为 124.4。WDA 测试插件、库及广播扩展记载 `16F6`。本次 WDA 库二进制与 dev.7 摘要不同。
- [Xcode 16.4 随附 EA1879 复验](wda-apple-materials.md#条款与发行边界)与本次核读的[公开 Xcode 协议 EA2002](https://www.apple.com/legal/sla/docs/xcode.pdf)按版本分列。后者 §2.2、§2.4、§2.7 及 §8.1 分别涉及内部使用、另行协议、再分发限制和第三方材料。[Apple Developer Program 协议 §2.6](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)也对 Apple 软件再分发设有限制和协议内例外。现有材料未能把这三组二进制及模板映射到明确覆盖上述交付方式的条款。应以发行账户实际接受的协议和适用书面许可核准。
- [Swift Testing 的源码许可与运行库例外](https://github.com/swiftlang/swift-testing/blob/32cf2c500cbc1b45bd4b4803a2a108995f2d31e6/LICENSE.txt)没有提供预编译 124.4 与该源码的对应证据，亦未覆盖相邻 Runner 及 dylib。只移除符号或更换根许可都不会改变这三组文件的来源。若不能确认授权，备选方案及兼容性代价见[既有评估](wda-apple-materials.md#条款与发行边界)。

## 复核范围

`git diff 900b0ce9 bd2aa676 -- vendor/ios-wda script/ios-wda.mjs native/ios-device/package_wda.py .github/workflows/ios-wda-artifact.yml` 无差异。本机 `python -B test/test_audit_wda_materials.py` 11 项、`python -B native/ios-device/test_package.py` 4 项通过。以上为来源核对及本机合成回归。本轮未重建 Xcode 环境、运行真机或从两平台安装目录回读该 IPA。正式发行应从同提交的安装版读取 IPA 与声明，按[只读清点步骤](wda-apple-materials.md#只读清点工具)对照 CI 原件。使用外部 `IOS_WDA_IPA` 时需独立提供构建记录，随包清单中的提交号由仓内清单填入，不能单独证明外部输入来源。
