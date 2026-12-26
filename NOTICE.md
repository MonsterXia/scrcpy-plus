# Scrcpy Plus license scope and third-party notices

## Source and desktop distribution

The [MIT License](LICENSE) is the primary license for Scrcpy Plus source. It applies to the project's original code, tests, build scripts and documentation to the extent the project holds the rights to license them. This includes the [standalone CLI/MCP implementation](docs/maintenance/cli-mcp-migration.md) and the [iOS signer crate](native/ios-sign/Cargo.toml).

The MIT License also covers the original contributions by Zzzzzzzjk in MonsterXia/scrcpy-plus pull requests #87 and #109. See [contribution history and scope](docs/maintenance/external-contributions.md). The project's own icon design and artwork, and the original portions of design previews, screenshots and test images, are covered by MIT. No trademark rights are granted.

The [Scrcpy Plus 1.0.5 desktop release](docs/releases/1.0.5.md) applies MIT to original Scrcpy Plus work only. The [1.0.5 desktop candidate](docs/maintenance/release-1.0.5.md) uses the [MIT License](LICENSE) for original Scrcpy Plus work. See the [package metadata](package.json) and [lockfile](package-lock.json).

Echo by surunzi remains under [AGPL-3.0](LICENSES/AGPL-3.0.txt). The MIT grant excludes upstream materials. Third-party code, forks, patches, binaries, certificates, artwork and other materials retain their own terms, including in files with multiple sources. Preserve applicable notices when redistributing. Earlier releases, including 1.0.5 development builds, retain the licenses shipped with them.

## 源码与桌面发行

[MIT](LICENSE) 是 Scrcpy Plus 的源码主许可，覆盖本项目有权授权的原创代码、测试、构建脚本和文档，包括独立 CLI/MCP 实现与 iOS 签名器主包。[Zzzzzzzjk 在 #87 和 #109 中的原创贡献](docs/maintenance/external-contributions.md)也按 MIT 授权。图标母版、正式图标、设计预览、截图及测试图中的自有部分适用 MIT。该许可不授予商标权。

[Scrcpy Plus 1.0.5 桌面正式版](docs/releases/1.0.5.md)以 [MIT](LICENSE) 为主许可，覆盖 Scrcpy Plus 自有部分。见[包元数据](package.json)和[锁文件](package-lock.json)。[此前的 1.0.5 桌面候选版](docs/maintenance/release-1.0.5.md)采用相同的授权范围。

surunzi 的 Echo 保留 [AGPL-3.0](LICENSES/AGPL-3.0.txt) 许可。项目的 MIT 授权不包含这些上游材料。第三方代码、分支、补丁、二进制文件、证书和图像等保留各自条款，同一文件混合多个来源时也按相应来源区分。再分发时请保留适用的声明。历史版本（含已发布的 1.0.5 开发预发布）沿用各自的随包许可。

Desktop builds with the embedded CLI and MCP adapter include their dependency notices in `app.asar/cli/THIRD_PARTY_LICENSES.txt`, including the MCP SDK, Zod, @xmldom/xmldom and pngjs. The standalone package includes the same file at its root.

内置 CLI 和 MCP 的桌面构建在 `app.asar/cli/THIRD_PARTY_LICENSES.txt` 中保留 MCP SDK、Zod、@xmldom/xmldom 和 pngjs 等依赖声明。独立包在根目录保留同一文件。

## Component index · 组件索引

| Material · 材料 | Sources and terms · 来源与条款 |
| --- | --- |
| Echo | [Echo by surunzi](https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b) · [AGPL-3.0](LICENSES/AGPL-3.0.txt) · [Source manifest](vendor/manifest.json) |
| electron-share, icon-share | The historical snapshots had no separate license files. 两份历史快照均无独立许可文件。[Origins](docs/maintenance/echo-migration.md#两个外部-gitlink-的来源核对) · [Code review](docs/maintenance/electron-share-review.md) · [Icon replacements](docs/maintenance/echo-asset-provenance.md) |
| Icons and images · 图标与图像 | [Artwork and image inventory](docs/maintenance/image-provenance.md) · [UI icon license](src/renderer/icon/LICENSE) · [Historical material](docs/maintenance/echo-asset-provenance.md) |
| Device brand icons · 设备品牌图标 | [Simple Icons 16.41.0](https://github.com/simple-icons/simple-icons/tree/708f8d0e4e09029cd553a6158a8d5620b3696fad) · [Collection license (CC0-1.0)](https://github.com/simple-icons/simple-icons/blob/708f8d0e4e09029cd553a6158a8d5620b3696fad/LICENSE.md) · [Individual marks and terms · 逐图说明](https://github.com/simple-icons/simple-icons/blob/708f8d0e4e09029cd553a6158a8d5620b3696fad/DISCLAIMER.md). Brand marks belong to their respective owners. 各品牌标识归相应权利人所有。 |
| JavaScript and desktop dependencies · 桌面依赖 | [Local packages and licenses](vendor/README.md) · [Adaptations and source credits](docs/maintenance/evidence/vendor-sources.md) · [Desktop notices](docs/maintenance/desktop-notices.md) |
| Electron, NSIS, WebDriverAgent | [Patch sources and terms](docs/maintenance/evidence/source-patches.md) · [Electron](vendor/electron-runtime/SOURCES.md) · [NSIS](vendor/nsis/README.md) · [Historical StdUtils](docs/maintenance/nsis-distribution.md#stdutils-和-vc6-对象复核) · [WebDriverAgent](vendor/ios-wda/LICENSE) |
| Android | [scrcpy server license](vendor/scrcpy-server/LICENSE) · [Attribution](vendor/scrcpy-server/ATTRIBUTION.txt) · [Tango](vendor/tango/SOURCE.json) · [Delivery inventory](docs/maintenance/android-delivery-audit.md) |
| HarmonyOS, HDC, libusb | [SDK notices](vendor/harmony-host/sdk-notices.txt) · [HDC source references](vendor/harmony-host/hdc-sdk-reference-notices.txt) · [libusb license](vendor/harmony-host/libusb-COPYING) · [Sources and rebuilds](docs/maintenance/harmony-native-audit.md) · [Distribution scope](docs/maintenance/harmony-native-audit.md#项目方确认) · [Device components](vendor/native-video/README.md) · [musl](vendor/native-video/hoscrcpy-musl-COPYRIGHT) |
| iOS | [Signer and forks](docs/maintenance/ios-sign-notices.md) · [Apple public certificates](native/ios-sign/forks/APPLE-CERTIFICATES.txt) · [USB libraries](vendor/ios-usb-stream/manifest.json) · [Device helper](docs/maintenance/ios-frozen-inventory.md) · [Apple materials](docs/maintenance/wda-apple-materials.md) |
