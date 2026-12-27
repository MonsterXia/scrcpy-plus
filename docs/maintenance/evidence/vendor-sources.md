# 仓内第三方源码和补丁复核

2026-12-13，以 `f872aef9` 与本次工作区为准。覆盖随源码库交付的依赖、改编片段、许可证副本和三份独立补丁。[图像与内嵌样本](../image-provenance.md)和[历史源码](../echo-migration.md#公开源码候选复查)已分项复查。从外部取得的成品二进制按[桌面产品清单](../mit-runbook.md#里程碑二-桌面产品)验收。

## 来源与处置

| 范围 | 仓内依据和处理 |
| --- | --- |
| 四项桌面改编 | [mz、VS Code、async-limiter 和 dd-plist](../desktop-notices.md#许可原文和待核事项)均已定位到直接发布包、文件及使用入口。保留[补充声明](../../../vendor/desktop-notices/)和较早版本的出处。 |
| hdckit、Licia、16 个 Luna 包 | 对照 [18 份原始清单](../../../vendor/manifest.json)的名称、版本、来源和许可摘要。16 个 LICENSE 与首次导入的原文一致。luna-modal 和 luna-toolbar 各增加一行本项目替代实现的署名，移除该行后均与原文一致。另保留 [Luna 共享控件](../../../vendor/ui-controls/LICENSE)及 [Licia 构建辅助代码](../../../script/lib/utilities-build.mjs)的来源。 |
| Tango 的 9 个包 | 逐项比对锁定 npm 版本，保留各自的 MIT 正文、Simon Chan 署名及本地修改记录，详见下表。 |
| Android 服务端 | [scrcpy 3.3.3](../../../vendor/scrcpy-server/SOURCE.json) 保留 [Apache-2.0](../../../vendor/scrcpy-server/LICENSE) 和 [AOSP 与修改说明](../../../vendor/scrcpy-server/ATTRIBUTION.txt)。许可与[上游](https://github.com/Genymobile/scrcpy/blob/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1/LICENSE) Git blob 均为 `1196b3dae0a3b16c21457f7a923417a3ee6fbc58`。保留[六改一增的标记](../android-delivery-audit.md#固定版本的许可与署名)。 |
| iOS 签名器 | [四个上游 fork](../../../native/ios-sign/forks/) 中 isideload、idevice 保留 MIT，srp 保留 MIT 与 Apache-2.0，apple-codesign-quick 保留 LGPL-2.1-or-later 和两份修改文件头。复核 [idevice](https://github.com/jkcoxson/idevice/blob/d32c8189c51c2789496b0768039419c3705498c3/LICENSE.txt)、[isideload](https://github.com/nab138/isideload/blob/a733f536f4f24611a9971a62285bfbff869f92c9/LICENSE) 两份原文，Git blob 分别与本仓 `bae7492b`、`78a8b6b5` 相同。另见[签名器注册表声明](../ios-sign-notices.md)、[原生流库清单](../../../vendor/ios-usb-stream/manifest.json)和 [Apple 证书](../ios-signing-migration.md#apple-公共证书)。 |
| Electron、WebDriverAgent、Nsis7z | [三份补丁](source-patches.md)均核对来源、许可和正反向应用。补入 Electron MIT 与 Chromium BSD 文本，给 Nsis7z 七个修改文件加日期和修改说明。WDA 补丁保留上游 BSD 及相关署名。 |
| NSIS、鸿蒙材料 | [NSIS 两份源码归档](../nsis-distribution.md)和[鸿蒙材料](../harmony-native-audit.md#仓内文件核对)保留各自的源码、许可、修改与构建说明。StdUtils 的 VC6 库另行取得，未加入源码 ZIP。 |
| 其他入口 | [glob 兼容层](../../../vendor/glob-legacy-api/index.cjs)调用 npm 安装的 modern-glob，未导入 glob 源码。独立 [CLI/MCP](../cli-mcp-migration.md) 随包材料与桌面声明分开。保留 [Echo 与共享源码署名](../electron-share-review.md)，不扩大本项目 MIT 授权。 |

## Licia 历史来源

在 [456 个现用 TypeScript 模块](../../../vendor/packages/utilities/src)中复查外部来源注释。保留 Licia 1.49.0 的 MIT 原文、原始测试和历史对照。以下材料给出来源和使用边界，原作者未记录的修订没有补填为实际版本。

- [Lodash](../../../vendor/desktop-notices/licia-lodash.txt) 涵盖 castPath、deburr。[其他工具声明](../../../vendor/desktop-notices/licia-utilities.txt)覆盖 ini、isFullWidth、slugify、morphDom。上游在 `727cd1e5` 的六个文件均对上原始清单。参考版 npm 原文均与对应 GitHub 版本核对。
- [浏览器与小程序声明](../../../vendor/desktop-notices/licia-browser.txt)记录 cssPriority、easing、highlight、selector、wx 以及 parseHtml 的历史来源。旧 HTML 解析器所引 [John Resig 版本](https://johnresig.com/files/htmlparser.js)还标注 Erik Arvidsson 的 MPL 来源。现用 [parseHtml](../../../vendor/packages/utilities/src/parseHtml.ts)改用本地逐字符读取标签及属性，保留回调接口和历史出处。9,360 种组合的新旧行为相同。额外测试覆盖属性末尾反斜线、引号、空属性和自闭合分隔。以反斜线结尾的引号属性不会再吞掉后一个属性。部分缺少属性分隔符的畸形标签可能与旧实现解析不同。
- [morse](../../../vendor/packages/utilities/src/morse.ts) 保留 [Licia 的 54 项兼容码值](https://github.com/liriliri/licia/blob/727cd1e5f92af3da75dc6c0767fd647d21aa5ec0/src/morse.js)。其中 45 项直接对应 [ITU-R M.1677-1](https://www.itu.int/dms_pubrec/itu-r/rec/m/R-REC-M.1677-1-200910-I!!PDF-E.pdf#page=4)。另有五个重音字母、分号、下划线、合并括号和七点表示空格的兼容处理。保留旧注中的 calguire 网址，原网页本次不可访问，未引入其页面或声明该网页采用 MIT。[seedRandom](../../../vendor/packages/utilities/src/seedRandom.ts) 的问答链接用于说明递推常数，保留本地闭包实现及算法出处。
- 两个桌面目标的以上模块中仅 `castPath.js` 参与当前构建。[生成器](../../../script/lib/desktop-materials.mjs)按实际输入选择补充声明，使用新组时需要复核摘要。[回归](../../../test/desktop-notices.test.cjs)覆盖未使用、缺件和内容变化。

## Tango 源码比对

按 [SOURCE.json](../../../vendor/tango/SOURCE.json) 的名称和版本读取 npm 元数据，先核验每份归档的 SHA-512 完整性和包级 MIT 声明，再按 Git 跟踪路径逐字节对照，排除本机构建生成的 JS。9 份 LICENSE 均与原件相同。796 个跟踪文件中 741 个与原件相同，9 份本地包清单、43 份源文件或声明有改动，另增 3 个路径。新增项为 adb-scrcpy 的 2.6.1 源文件及类型声明、adb 的[独立求逆实现](../desktop-notices.md#tango-的模逆元)。其余适配涉及异步流、设备及通道生命周期、控制和选项兼容，保留原包署名。

| npm 包（@yume-chan） | 相同 / 跟踪 | 归档 SHA-256 |
| --- | ---: | --- |
| [adb 2.6.4](https://registry.npmjs.org/@yume-chan/adb/-/adb-2.6.4.tgz) | 109 / 123 | `1976f09eff460f3166d7eb15b73f0cc7438bcd5422fe2134618651992a063666` |
| [adb-daemon-webusb 2.3.2](https://registry.npmjs.org/@yume-chan/adb-daemon-webusb/-/adb-daemon-webusb-2.3.2.tgz) | 14 / 16 | `f4a4c5c3ad3ab23376b8b474790e81299322bc50b06a7a9a15efb5397b0376fa` |
| [adb-scrcpy 2.3.2](https://registry.npmjs.org/@yume-chan/adb-scrcpy/-/adb-scrcpy-2.3.2.tgz) | 108 / 116 | `1996e5b7771c372c58c58101c484088d9b426dc39c7959f30303d06308cb0b7c` |
| [async 4.1.3](https://registry.npmjs.org/@yume-chan/async/-/async-4.1.3.tgz) | 7 / 9 | `0741f995f2e78f161150a3a965163641a2272f74dfe658bc68692429b1da421c` |
| [event 2.0.0](https://registry.npmjs.org/@yume-chan/event/-/event-2.0.0.tgz) | 15 / 16 | `4cdd913416656b411102aa4c537f362542d82fafbe45384930f642d27fce12ab` |
| [no-data-view 2.0.0](https://registry.npmjs.org/@yume-chan/no-data-view/-/no-data-view-2.0.0.tgz) | 19 / 20 | `77d0cda8381bb817843a791939260db930cabbc27685f307e18ac9db69216fcc` |
| [scrcpy 2.3.0](https://registry.npmjs.org/@yume-chan/scrcpy/-/scrcpy-2.3.0.tgz) | 376 / 396 | `9a6f248b8ad319f4b255c2e4ebd1a54edc51884bfe05e4da03d6fd79624a95b2` |
| [stream-extra 2.6.1](https://registry.npmjs.org/@yume-chan/stream-extra/-/stream-extra-2.6.1.tgz) | 60 / 66 | `53ad5a4a6f5626fe97ab4fb20d0504aaae4db9cd7ac817393c41c5243e0ecc3d` |
| [struct 2.3.2](https://registry.npmjs.org/@yume-chan/struct/-/struct-2.3.2.tgz) | 33 / 34 | `90461ffc34b3292ea0344f07d6b6244d95879088c3ebce1bac72fca36ff1e72c` |

## 离线复验

在已按锁安装依赖的仓库根目录运行 `node docs/maintenance/evidence/check-vendor-sources.mjs`。[脚本](check-vendor-sources.mjs)检查四项改编输入及其署名、27 个本地包的许可及三份补丁摘要。重新取上游原件时按上述固定链接、版本和校验值比对。需要构建复验时先运行 `npm run build:vendor`，再按[双目标声明复验](../desktop-notices.md#补充声明复验)执行。

Windows x64 本轮 15 个 Node 测试文件中，120 项在常规工作区通过，包含无头 Chrome 用例。Android 整树测试在当前目录额外发现 12 个被 Git 忽略的 `server/.gradle/` 缓存文件，原有断言拒绝了该目录。在临时目录仅复制 Git 跟踪的 104 个文件后，该项按原断言通过，含 101 个服务端文件。未清除开发缓存或修改校验值。另有 6 项 StdUtils 离线测试通过。正式签名、安装、重链接和真机另按[桌面产品验收](../mit-runbook.md#里程碑二-桌面产品)执行。
