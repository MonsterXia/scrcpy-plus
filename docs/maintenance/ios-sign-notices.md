# iOS 签名器的注册表依赖声明

2026-12-12，以 `e0779695` 的[签名器清单](ios-signing-migration.md#暂存样本与-notices-缺口)为基线。11 个缺口中，7 个能取到该修订自带的全文，3 个可依据固定清单中的 Apache-2.0 选项附上基金会原文。**剩余的 plist-macro 0.1.6 已从两平台的锁定依赖图移除。** 该版本的许可正文和版权行仍无法证实。 桌面、CLI、签名器根包和第三方的许可声明都未变更。

## 逐包证据

[原锁文件](https://github.com/MonsterXia/scrcpy-plus/blob/e0779695/native/ios-sign/Cargo.lock) SHA-256 为 `ddcceee82da858cd9dda9d536d033654ed4d5e3ffa83fe0db2fa158a0de437c1`。[补充清单](../../vendor/ios-sign/registry/manifest.json)记录仍使用的 10 个 .crate 各自 的 SHA-256、Cargo 字段、Git 提交、仓内路径和每份原文的 SHA-256。逐包校验归档摘要后，按归档里的 `.cargo_vcs_info.json` 获取对应提交。11 份 `Cargo.toml.orig` 和归档中共 173 份 `src/**/*.rs` 与各自提交的对应文件逐字节相同。

下表的链接指向固定提交。最后一列为本机 macOS arm64 链接映射里有保留符号的归档成员数 / 映射中的归档成员数。基线的前五包同时出现在 macOS arm64 和 Windows x64 的 normal、build 依赖图中。后六包仅在本次不裁剪目标平台的 Cargo metadata 中核对。

| 包 | 该修订的来源与处理 | macOS |
| --- | --- | --- |
| [asn1-rs-impl 0.2.0](https://github.com/rusticata/asn1-rs/tree/a20e5f7319c896737ad0f2557037817b91ad854f) | `impl` 所在工作区的 LICENSE-MIT、LICENSE-APACHE，保留 Pierre Chifflier 署名。 | 过程宏，0/0 |
| [isideload-p12-keystore 0.3.0-rc4](https://github.com/ancwrd1/p12-keystore/blob/3c1debcdccda047fa3ba1ccfe7e50f887cd03301/README.md#license) | README 明确列出 MIT 或 Apache，链接到 OSI。保留 `MIT/Apache-2.0` 及 Cargo 作者 Dmitry Pankratov，附 Apache-2.0 官方全文。 | 16/16 |
| [isideload-vfs 0.0.1](https://github.com/nab138/isideload-apple-platform-rs/blob/9212a79ca947374c2f1a4adfc02a2827e5226f47/isideload-vfs/Cargo.toml) | 该包无 repository 字段。按 [isideload 的路径提示](../../native/ios-sign/forks/isideload/Cargo.toml)找到仓库并核对提交、目录、清单和源码。保留 `MIT OR Apache-2.0` 及 Cargo 作者 Nicholas Sharp，附 Apache-2.0 官方全文。未借用同仓其他 crate 的许可。 | 5/7 |
| [plist 1.10.4](https://github.com/ebarnard/rust-plist/blob/322f0497b513d8aadc129068724b3059782ecb16/LICENCE) | 归档的 LICENCE 与上游相同，保留 Edward Barnard 的完整版权行。 | 7/7 |
| [plist-macro 0.1.6](https://github.com/jkcoxson/plist_macro/tree/d1d48559ddc8e9bd263f36180bbe1d4f2a3d55e5) | 归档 SHA-256 为 `82c39e020f2d8d361e91a434cfe26bc7c3e21ae54414379816d0110f3f7ca121`。Cargo.toml 和 README 声明 MIT，未从 Cargo 作者名推定权利人或年份。旧版本材料仍待[上游 #3](https://github.com/jkcoxson/plist_macro/issues/3)确认。 | 6/6 → 0/0 |
| [jni 0.22.4](https://github.com/jni-rs/jni-rs/tree/5ae9458a4ec44c5318f37ddc7569c1d4ae8a69e7) | 工作区的 LICENSE-MIT、LICENSE-APACHE，保留 Prevoty, Inc. 和 jni-rs contributors 署名。 | 未列入 |
| [jni-macros 0.22.4](https://github.com/jni-rs/jni-rs/tree/33045a124105c939d1e2cbdcb5a39e5d868ffa03) | 与 jni 分别核对不同提交。两份原文逐字节一致。 | 未列入 |
| [jni-sys-macros 0.4.1](https://github.com/jni-rs/jni-sys/tree/64d77b7a5f119d7b55b4e2c169a4668067ff59e6) | 工作区的 LICENSE-MIT、LICENSE-APACHE，保留 The rust-jni-sys Developers 署名及 Apache 文件末尾空行。 | 未列入 |
| [linux-keyutils 0.2.5](https://github.com/landhb/linux-keyutils/blob/7b508d396669fd046136e9928283b2eca4bd7bf6/README.md#license) | README 直接链接 Apache 基金会。保留 `Apache-2.0 OR MIT` 及 Cargo 作者 landhb，附 Apache-2.0 官方全文。 | 未列入 |
| [r-efi 6.0.0](https://github.com/r-efi/r-efi/blob/7e1b0322d31d625f81a5656096330934f9cd835d/AUTHORS) | 归档的 AUTHORS 与上游相同。保留整个文件，含 MIT 正文、Apache 和 LGPL 声明、版权行和贡献者名单。 | 未列入 |
| [rustls-platform-verifier-android 0.2.0](https://github.com/rustls/rustls-platform-verifier/tree/252e25161a91af476cbea620e29d277592d27ec7) | `android-release-support` 所在工作区的 LICENSE-MIT、LICENSE-APACHE，保留 1Password 署名。 | 未列入 |

三个没有项目许可文件的双许可包分别标明 Apache-2.0 选项及[基金会原文](https://www.apache.org/licenses/LICENSE-2.0.txt)的来源，文件 SHA-256 为 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`。[OSI](https://opensource.org/licenses/Apache-2.0)和 [SPDX](https://spdx.org/licenses/Apache-2.0.html)列出该标识符对应的版本。Cargo 作者与上游版权行分开显示。原文附录中的示例字段保持原状。

## 替换缺证依赖

2026-12-12 核对 [crates.io 索引](https://index.crates.io/pl/is/plist-macro)，没有比 0.1.6 更新的版本。两个本地 fork 在 Cargo.toml 中保留调用方的 `plist-macro` 导入别名，明确将包名和路径指向自有 [scrcpy-plus-plist 0.1.0](../../native/ios-sign/forks/scrcpy-plus-plist/src/lib.rs)。该包使用[项目 MIT 正文](../../native/ios-sign/forks/scrcpy-plus-plist/LICENSE)。[新锁文件](../../native/ios-sign/Cargo.lock) SHA-256 为 `d6474770f0c099a834fd34c30c9619f4a0b90ff2ba2ac39705931be2b76a11ca`。Cargo metadata 的 376 个包和两平台 normal、build 依赖图只替换这一项。macOS 链接映射中的新包为 5/5，旧包无成员。

依据公开用法、仓内调用和旧版黑盒输出独立实现签名器使用的字典、可选字段、顺序合并、数组、字节数据和按键读取。沿用已锁定的 `plist 1.10.4` 输出 XML。诊断只报告结构和大小，避免输出配对记录内容。这个适配层仅面向签名器启用的特性，未验收两个 fork 的其他可选服务。源码附件的 `forks` 目录包含本地实现及许可，不需要在附件外下载另一个宏包。

[合成请求](../../native/ios-sign/tests/fixtures/request.plist)由旧锁定依赖输出，LF 版本 SHA-256 为 `201119be9167c813b113cdcf48523625b2a8f00129ca5e9e78c1156ffbe61ffc`。[回归](../../native/ios-sign/tests/plist.rs)对照 XML 字节、空数组与空数据、嵌套配对数据和安装选项，另用内存双工流核对真实安装代理客户端发出的查询帧。夹具没有账号或设备输入。

## 构建和交付

[构建脚本](../../script/build-ios-provisioning.mjs)在检查缓存前读取补充清单，逐条比对 Cargo.lock v4 中的包名、版本、注册表和校验值，验证正文为普通文件且摘要相符。清单字节参与缓存指纹。更改正文而未同步摘要会报错，更新已核准的清单会失效旧缓存。热缓存仍由[资源校验](../../script/ios-provisioning-resources.mjs)核对产物成员和摘要，命中时不调用 Cargo。

所有构建在复用缓存前检查锁文件，拒绝重新引入 `plist-macro 0.1.6`，清单不再接受无正文条目。现行安装包预检仍会阻止 AGPL 根包作为 MIT 候选交付。

设置 `IOS_SIGN_RELEASE_DIR` 时，构建脚本在复用缓存前读取 [kit.py](../../script/ios-sign/kit.py) 生成的 `source/build-info.json`。`sourceCommit` 必须与当前检出的 `git rev-parse --verify HEAD` 一致，`target` 必须对应 macOS arm64 的 `aarch64-apple-darwin` 或 Windows x64 的 `x86_64-pc-windows-msvc`。字段缺失、目标不符或无法确认提交均中止构建。脚本仍核对原始锁文件和签名器的 SHA-256，暂存同一份已验证的二进制。提交号无法识别同一 HEAD 下的未提交改动，发行验收仍须核对源码附件与安装版。不提供预编译签名器时，这一步无需 Git。

同一工作树的并发构建在写入 WDA 缓存前互斥。进程异常终止且无法执行退出清理时，锁在一小时后失效。先校验签名器材料，再在构建缓存下的独立目录生成并校验全套资源，最后通过目录改名替换旧输出。最后一步失败会尝试回滚，若回滚也失败，保留暂存中的 `previous` 目录。替换需要缓存和资源目录在同一文件系统，两个改名操作间中断仍可能需要手动恢复。

重建时，`cargo metadata --locked` 返回的来源、版本、仓库、许可及作者须与清单相同。再核对各包的 Git 提交、路径及未标脏状态。清单中的包缺失、同名包重复或来源漂移均中止构建。原有 LICENSE、COPYING、NOTICE 文件照常收录。清单以外的注册表包必须有以 LICENSE 或 COPYING 开头且含非空白字符的文件，单独的 NOTICE 不足以通过检查。此项检查不能判断文本是否完整。根包仍输出 `scrcpy-plus-ios-sign 0.1.0 — AGPL-3.0`。[重链接制包脚本](../../script/ios-sign/kit.py)的 seal 步骤从安装版复制整份 THIRD_PARTY_NOTICES.txt，不改变 Cargo vendor 的目录。

## 验证与复算

macOS 27.2.1 arm64、Node 22.22.3、Python 3.13.9、Cargo 1.95.0。前一轮在临时项目用签名器、复制的 Python 依赖和仅含 Info.plist 的 WDA 测试夹具完成 PyInstaller 冻结。此次在合入 #337 前复用该 Python 冻结目录，替换为本次离线编译的签名器并提供锁文件及签名器摘要夹具。资源构建和缓存复用通过。逐段比对 376 个 Cargo 头、原有声明及 10 包的 15 份补充正文，核对新包 MIT 正文、旧包退出和产物清单中的 SHA-256。

- 链接映射对应签名器 SHA-256 为 `d2fd9ac17ffc49c5c8721f76299cd6f971bd29643cdcb04c51af1df881c8b086`。
- THIRD_PARTY_NOTICES.txt SHA-256 为 `68b16a19b63f3ffef505dc39c948f7803aadeb31aa46b57b7186fbe86127b6c5`。其中 Rust 段 SHA-256 为 `8473f203478c12b14a32fc202e7c223505cc906751df214e1965a73f0be3304d`。完整摘要包含本机 Python 声明和当时的 USB 模块清单。

[构建回归](../../test/ios-build-cache.test.cjs)在修正前复现旧预编译签名器与已移除依赖仍可通过的问题。修正后 42 项定向测试通过，覆盖热缓存、声明缺失、二进制错配、并发写入及最终改名失败。签名器离线测试 14 项通过。此前全量检查的具体提交与结果见 [PR #336](https://github.com/MonsterXia/scrcpy-plus/pull/336)。以下命令在已准备本地依赖的仓库根目录运行。

后续以 `fe59f3f3` 为基线，夹具复现了锁文件和二进制相同、仅 HEAD 改变时仍命中旧缓存的问题。增加提交与目标校验后，下列三份 Node 定向测试以 `--test-concurrency=1` 运行，49 项通过。覆盖模拟的 macOS 与 Windows 构建、提交变化、Git 查询失败、字段缺失和目标错配。未生成真实发行材料。

[根属性](../../.gitattributes)对 `vendor/**` 设为 `-text`。本机通过 `git check-attr text` 确认清单及正文全部为 `unset`，再用 `git -c core.autocrlf=true checkout-index` 检出到空目录，逐文件核对所有字节。这项回归覆盖换行设置，Windows 原生构建仍待验收。

```sh
cargo test --frozen --release --manifest-path native/ios-sign/Cargo.toml
node --test test/ios-build-cache.test.cjs test/ios-helper-resources.test.cjs test/release-pack.test.cjs
npm test
npm run lint
npm run check:types

for target in aarch64-apple-darwin x86_64-pc-windows-msvc; do
  cargo tree --frozen --manifest-path native/ios-sign/Cargo.toml --target "$target" \
    -e normal,build --prefix none --format '{p}' | sed 's/ (\*)$//' | sort -u | wc -l
done
# 仅在 macOS arm64 上复算链接映射。两个目标依赖图分别为 303、308 项。
export audit="$(mktemp -d)"
cargo rustc --frozen --release --manifest-path native/ios-sign/Cargo.toml \
  --target aarch64-apple-darwin --target-dir "$audit/target" -j 4 -- \
  --print link-args -C link-arg="-Wl,-map,$audit/sign.map" > "$audit/link.txt"
python3 - <<'PY'
import os, re
from pathlib import Path
objects, rest = (Path(os.environ['audit']) / 'sign.map').read_bytes().split(b'# Symbols:', 1)
live = rest.split(b'# Dead Stripped Symbols:', 1)[0]
owners = set(re.findall(rb'^0x\w+\s+0x\w+\s+\[\s*(\d+)\]', live, re.M))
for name in (b'asn1_rs_impl', b'isideload_p12_keystore', b'isideload_vfs', b'plist', b'plist_macro', b'scrcpy_plus_plist'):
    members = set(re.findall(rb'^\[\s*(\d+)\] .*lib' + name + rb'-[^\n]+\.rlib\(', objects, re.M))
    print(name.decode(), len(members & owners), len(members))
PY
```

Windows 只解析依赖图。未操作设备、账号或钥匙串，未生成安装包或重链接附件。旧版 plist-macro 未取得额外授权。仍须核对 Windows 实际链接映射，以及同一发行提交的两平台安装版和源码附件。根包授权、fork 与证书的后续工作见[原验收清单](ios-signing-migration.md#mit-4-剩余工作)。
