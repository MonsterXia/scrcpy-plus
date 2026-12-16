# MIT 迁移原生交付物来源核查

2026-12-12，核查提交 [bd2aa676](https://github.com/MonsterXia/scrcpy-plus/commit/bd2aa676a481dbaf7d14a4094954dd0d794ff254)，Windows x64。**本轮已核对公开来源、项目输入和可取得的构建实物。现有证据仍不足以批准 MIT 候选发行。** 核查分别记录文件的取得途径、实际构建输入和覆盖交付方式的许可条款。哈希一致只回答文件是否相同。

## 本次处置

下表汇总至 [`5756b8b7`](mit-runbook.md#交接记录)。[#357](https://github.com/MonsterXia/scrcpy-plus/pull/357) 在 `7ed747c0` 合入来源基线。后续批次补齐声明、切换[主机和设备来源](harmony-device-provenance.md#当前供货路径)，接入[安装核对](harmony-native-audit.md#当前构建和安装)。下表分别列出已核实的材料和未完成的分发验收。

2026-12-15 补记，表中 WDA 一项的后续核对见 [XCTRunner 项目方确认](wda-apple-materials.md#xctrunner-项目方确认)及 [Scrcpy Plus 名称与图标复验](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。

| 材料 | 已落实 | 仍需核准或复验 |
| --- | --- | --- |
| [HDC](hdc-distribution-provenance.md#官方预编译-hdc) | 已切换官方 SDK Toolchains 26.0.0.38。三个目标的 ZIP、六个二进制和两组声明均经校验，Windows 验证重建库与空设备枚举。 | 核实该 SDK 的静态链接输入及拆分、重签依据，补签名包及真机验证。 |
| [Hypium](hypium-provenance.md) | 任务 D 已把生产代理切至华为云 wheel 的 ARM64 1.1.3，随包保留 wheel 许可和 cJSON 署名。已核对原件、旧版升级和断连重试的[离线记录](harmony-native-audit.md#任务-d-设备组件复验)。 | 需核准独立 ELF 及内嵌材料随桌面分发、复制到设备的范围，补真机和两平台安装升级验收。 |
| [HOScrcpy](hoscrcpy-provenance.md) | 默认由华为云 wheel 提供六库，SDK 离线兼容。附两份许可，另附 gRPC、protobuf、Abseil 源码对照声明。 | 尚缺对应构建清单，以及六个 ELF 和内嵌代码拆分交付、复制到设备的授权依据。 |
| [WDA](wda-distribution-provenance.md#wda-随包声明) | 按 139 个编译输入补随包署名、两处补丁、BSD 和 Apache 文本，加入构建缓存检查。 | Mobilerun 标识及 Apple 交付材料的分发依据。 |
| [Android](android-delivery-audit.md#逐文件标记和重建) | 恢复 3.3.3 原许可，保留历史署名和 AOSP 版权。6 项修改、1 项新增均有文件标记，重建与两平台 dev.7 的服务端一致。 | 历史包保留旧声明。复验同提交成品的许可、署名和重建结果。 |
| [iOS 签名器](ios-signing-migration.md)、[CLI/MCP](cli-mcp-migration.md) | 自有实现对应的许可与成品生成路径改为 MIT。 | 验正式附件及安装后的重链接。 |
| [#87、#109](external-contributions.md) | 维护方确认两批原创贡献已获 MIT 改授授权，[源码声明](../../NOTICE.md)及随包声明均保留署名。 | 在正式安装版核对署名、MIT 正文和第三方材料的独立声明。 |

## 逐项结论

以下是 `bd2aa676` 核查时的原始记录。HDC 镜像和 Hypium 1.1.0 仅作历史对照。当前采用的官方 Toolchains 与 ARM64 Hypium 1.1.3 见[本次处置](#本次处置)。

| 对象 | 当时已核实 | 当时提出的处置 |
| --- | --- | --- |
| [HDC 与 libusb](hdc-distribution-provenance.md) | 三份固定 ZIP 的六个成员吻合。重建 libusb 的 30 个源码和配置文件与上游对应。官方 SDK 的两个候选修订及四个静态依赖已定位，未找到完整摘要相同的官方 HDC。 | 要求能对应实际 HDC 摘要的构建记录、静态链接清单和允许拆分分发、重签的依据，或从明确来源重建。按实际输入补声明。 |
| [Hypium 1.1.0](harmony-device-provenance.md#同名的两份-hypium-110) | 镜像、仓内 hdckit 和缓存一致。5.0.7.200 的两份副本里同名 ELF 与生产文件构建 ID 不同。七份华为云包均含已测试的 1.1.3 候选，均未匹配生产 1.1.0。 | 保留 1.1.0 需取得与 `ab6ce651…` 对应的原始发行物和适用条款，或取得覆盖该文件的明确授权。若更换候选，另核许可并补真机及升级验收。 |
| [HOScrcpy 六个视频库](harmony-device-provenance.md#六份视频库的第二个来源) | 新确认六个 ELF 同时存在于固定 SDK 和华为云 xdevice-devicetest 26.0.0.500。wheel 的 RECORD 全部吻合，含 Apache-2.0 文本。 | 核准六库拆分、向手机复制及内嵌第三方材料的适用范围，补齐对应声明。GitCode 项目 MIT 声明不能单独回答这些问题。 |
| [WDA 与 Apple 材料](wda-distribution-provenance.md) | 重放两处补丁，逐条核对两次构建的 [139 个上游编译输入](evidence/wda-compiled-sources.tsv)和两份 IPA。新版 19 项中有 7 项来自 Apple 的 Runner、Testing 和支持库。 | 补齐下列随包说明。核准 Mobilerun 标识及 Apple 材料在 Windows 和 macOS 随桌面交付未签 IPA、由用户自行签装的依据。 |

### 已定位的源码与声明差异

1. **鸿蒙原生文件。** [桌面声明生成器](../../script/lib/vendor-notices.mjs)已列主机 libusb，但缺少与实际镜像 HDC 和静态依赖绑定的声明。视频资源的[说明](../../vendor/native-video/README.md)与许可只覆盖已取得的上游项目材料。当前代理的镜像 ZIP 没有许可证。不要把相似构建或同名发行物的授权写成当前文件的授权。
2. **WDA。** [构建脚本](../../script/build-ios-provisioning.mjs)的 WDA 段仅附根 BSD 原文。按实际文件补列 Facebook 2018 起的版权行、Droidrun 署名、LRUCache 和 Neo Visionaries 头文件的 Apache-2.0 依据及许可副本，记录 CocoaAsyncSocket 的原有声明。保留两处本仓修改的路径及摘要。未发现 LRUCache 头注提及的独立 NOTICE，不能自行补造。详见[编译输入](wda-distribution-provenance.md#从上游归档到实际编译文件)。

### 相邻交付材料

- **Android 服务端。** 重新比对 [Genymobile 3.3.3](https://github.com/Genymobile/scrcpy/tree/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1) 与本仓首次导入的 100 个文件，再重放至当前 101 个文件。仓内许可与上游 [v4.0 的原文](https://github.com/Genymobile/scrcpy/blob/2322868e9e256eb5fce0b3d659ab2a409f29bae1/LICENSE)相同，与 3.3.3 相差一处版权年份。具体导入依据仍待核准。见[Windows 复验](android-delivery-audit.md#windows-源码复验)。
- **Electron。** [官方 45.0.0 npm 包](https://registry.npmjs.org/electron/-/electron-45.0.0.tgz)通过锁文件 SHA-512 比对。包的 SHA-256 为 `99cb34bfd34836bf32dde8c251e5df94bf95cbf21619608dd5d7bc97841bc194`。`package/checksums.json` 与本机相同，SHA-256 为 `499f818a4a5e105778fdc5c83a51c5e473abcfb2b8c552e0a930ec9617517936`。Windows x64 与 macOS arm64 的完整 ZIP 摘要均与[两平台记录](electron-runtime.md#发行-zip-的许可原文)相同。本轮未重取运行库 ZIP 或重建 FFmpeg。
- **iOS Rust 组件。** 用 Python `tomllib` 按包名、版本、checksum 对应各自的 Cargo.lock，再按清单的 `files` 复算 SHA-256。[签名器补充清单](../../vendor/ios-sign/registry/manifest.json)的 10 个条目、10 份去重材料及 [USB 流库](../../vendor/ios-usb-stream/manifest.json)的 8 个条目、11 份去重材料匹配。这只覆盖清单列出的输入。签名器根包和桌面仍声明 AGPL-3.0，独立 CLI/MCP 继承根许可。

## 复验范围

| 操作 | 结果及限制 |
| --- | --- |
| [鸿蒙归档比对](harmony-device-provenance.md#离线复验) | Python 3.13.5 读取 18 份归档，核对 JAR、wheel、设备文件与历史记录。历史 dev.5 只使用已归档摘要。分别翻转临时代理与视频库副本的一位、换入错误的 ZIP，三次均被拒绝。 |
| Windows 资源 | `node script/audit-harmony-native.mjs resources win32-x64` 的 13 项摘要均吻合，但旧缓存另缺三份 libusb 材料且 DLL 为镜像版。在临时目录复制三个资源目录，调用 [installHostUsb](../../script/lib/host-libusb.mjs) 的 `win-x64` 分支，逐一复算 DLL 与三份材料摘要，再调用 [auditHarmonyNative](../../script/audit-harmony-native.mjs) 通过。原缓存未动。 |
| 定向回归 | Node 22.21.1 下 `android-server-delivery` 在干净导出通过 14 项。`audit-harmony-native`、`host-libusb`、`electron-runtime`、`ios-usb-stream-notices` 共通过 16 项，另有 2 项需要 POSIX。Python 的 `test_audit_wda_materials.py` 及 `test_package.py` 共通过 15 项。 |

原核查批次没有改动产品文件、随包许可或发行配置。后续改动见[本次处置](#本次处置)。未进行真机、完整安装、签名或公证验收。正式发行还需按[同一提交的验收要求](mit-runbook.md#mit-发行收口)核对桌面、CLI 和各类原生交付物。
