# WDA IPA 内的 Apple 与 XCTest 材料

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
