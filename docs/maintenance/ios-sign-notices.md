# iOS 签名器的注册表依赖声明

2026-12-12，以 `e0779695` 的[签名器清单](ios-signing-migration.md#暂存样本与-notices-缺口)为基线。11 个缺口中，7 个能取到该修订自带的全文，3 个可依据固定清单中的 Apache-2.0 选项附上基金会原文。**plist-macro 0.1.6 仍缺该版 MIT 正文和版权行，macOS 链接映射确认它进入了产物。** 桌面、CLI、签名器根包和第三方的许可声明都未变更。

## 逐包证据

[锁文件](../../native/ios-sign/Cargo.lock) SHA-256 为 `ddcceee82da858cd9dda9d536d033654ed4d5e3ffa83fe0db2fa158a0de437c1`。[补充清单](../../vendor/ios-sign/registry/manifest.json)记录每个 .crate 的 SHA-256、Cargo 字段、Git 提交、仓内路径和每份原文的 SHA-256。逐包校验归档摘要后，按归档里的 `.cargo_vcs_info.json` 获取对应提交。11 份 `Cargo.toml.orig` 和归档中共 173 份 `src/**/*.rs` 与各自提交的对应文件逐字节相同。

下表的链接指向固定提交。最后一列为本机 macOS arm64 链接映射里有保留符号的归档成员数 / 映射中的归档成员数。前五包同时出现在 macOS arm64 和 Windows x64 的 normal、build 依赖图中。后六包仅在本次不裁剪目标平台的 Cargo metadata 中核对。

| 包 | 该修订的来源与处理 | macOS |
| --- | --- | --- |
| [asn1-rs-impl 0.2.0](https://github.com/rusticata/asn1-rs/tree/a20e5f7319c896737ad0f2557037817b91ad854f) | `impl` 所在工作区的 LICENSE-MIT、LICENSE-APACHE，保留 Pierre Chifflier 署名。 | 过程宏，0/0 |
| [isideload-p12-keystore 0.3.0-rc4](https://github.com/ancwrd1/p12-keystore/blob/3c1debcdccda047fa3ba1ccfe7e50f887cd03301/README.md#license) | README 明确列出 MIT 或 Apache，链接到 OSI。保留 `MIT/Apache-2.0` 及 Cargo 作者 Dmitry Pankratov，附 Apache-2.0 官方全文。 | 16/16 |
| [isideload-vfs 0.0.1](https://github.com/nab138/isideload-apple-platform-rs/blob/9212a79ca947374c2f1a4adfc02a2827e5226f47/isideload-vfs/Cargo.toml) | 该包无 repository 字段。按 [isideload 的路径提示](../../native/ios-sign/forks/isideload/Cargo.toml)找到仓库并核对提交、目录、清单和源码。保留 `MIT OR Apache-2.0` 及 Cargo 作者 Nicholas Sharp，附 Apache-2.0 官方全文。未借用同仓其他 crate 的许可。 | 5/7 |
| [plist 1.10.4](https://github.com/ebarnard/rust-plist/blob/322f0497b513d8aadc129068724b3059782ecb16/LICENCE) | 归档的 LICENCE 与上游相同，保留 Edward Barnard 的完整版权行。 | 7/7 |
| [plist-macro 0.1.6](https://github.com/jkcoxson/plist_macro/tree/d1d48559ddc8e9bd263f36180bbe1d4f2a3d55e5) | Cargo.toml 和 README 声明 MIT。仅附提交和 Cargo 作者 Jackson Coxson，构建时告警。未从作者名推定权利人或年份。待[上游 #3](https://github.com/jkcoxson/plist_macro/issues/3)确认适用该修订的原文与署名，或单独替换。 | 6/6 |
| [jni 0.22.4](https://github.com/jni-rs/jni-rs/tree/5ae9458a4ec44c5318f37ddc7569c1d4ae8a69e7) | 工作区的 LICENSE-MIT、LICENSE-APACHE，保留 Prevoty, Inc. 和 jni-rs contributors 署名。 | 未列入 |
| [jni-macros 0.22.4](https://github.com/jni-rs/jni-rs/tree/33045a124105c939d1e2cbdcb5a39e5d868ffa03) | 与 jni 分别核对不同提交。两份原文逐字节一致。 | 未列入 |
| [jni-sys-macros 0.4.1](https://github.com/jni-rs/jni-sys/tree/64d77b7a5f119d7b55b4e2c169a4668067ff59e6) | 工作区的 LICENSE-MIT、LICENSE-APACHE，保留 The rust-jni-sys Developers 署名及 Apache 文件末尾空行。 | 未列入 |
| [linux-keyutils 0.2.5](https://github.com/landhb/linux-keyutils/blob/7b508d396669fd046136e9928283b2eca4bd7bf6/README.md#license) | README 直接链接 Apache 基金会。保留 `Apache-2.0 OR MIT` 及 Cargo 作者 landhb，附 Apache-2.0 官方全文。 | 未列入 |
| [r-efi 6.0.0](https://github.com/r-efi/r-efi/blob/7e1b0322d31d625f81a5656096330934f9cd835d/AUTHORS) | 归档的 AUTHORS 与上游相同。保留整个文件，含 MIT 正文、Apache 和 LGPL 声明、版权行和贡献者名单。 | 未列入 |
| [rustls-platform-verifier-android 0.2.0](https://github.com/rustls/rustls-platform-verifier/tree/252e25161a91af476cbea620e29d277592d27ec7) | `android-release-support` 所在工作区的 LICENSE-MIT、LICENSE-APACHE，保留 1Password 署名。 | 未列入 |

三个没有项目许可文件的双许可包分别标明 Apache-2.0 选项及[基金会原文](https://www.apache.org/licenses/LICENSE-2.0.txt)的来源，文件 SHA-256 为 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`。[OSI](https://opensource.org/licenses/Apache-2.0)和 [SPDX](https://spdx.org/licenses/Apache-2.0.html)列出该标识符对应的版本。Cargo 作者与上游版权行分开显示。原文附录中的示例字段保持原状。

## 构建和交付

[构建脚本](../../script/build-ios-provisioning.mjs)在检查缓存前读取补充清单，逐条比对 Cargo.lock v4 中的包名、版本、注册表和校验值，验证正文为普通文件且摘要相符。清单字节参与缓存指纹。更改正文而未同步摘要会报错，更新已核准的清单会失效旧缓存。热缓存仍由[资源校验](../../script/ios-provisioning-resources.mjs)核对产物成员和摘要，命中时不调用 Cargo。

`plist-macro 0.1.6` 的缺证仅在桌面沿用当前 `AGPL-3.0` 元数据时保留原构建路径并告警。桌面改为 MIT 等其他声明时，在读取资源缓存前即拒绝构建。这项迁移期兼容处理不代表已取得该包的分发授权。现行安装包预检仍会阻止 AGPL 根包作为 MIT 候选交付。

同一工作树的并发构建在写入 WDA 缓存前互斥。进程异常终止且无法执行退出清理时，锁在一小时后失效。先校验签名器材料，再在构建缓存下的独立目录生成并校验全套资源，最后通过目录改名替换旧输出。最后一步失败会尝试回滚，若回滚也失败，保留暂存中的 `previous` 目录。替换需要缓存和资源目录在同一文件系统，两个改名操作间中断仍可能需要手动恢复。

重建时，`cargo metadata --locked` 返回的来源、版本、仓库、许可及作者须与清单相同。再核对各包的 Git 提交、路径及未标脏状态。清单中的包缺失、同名包重复或来源漂移均中止构建。原有 LICENSE、COPYING、NOTICE 文件照常收录。清单以外的注册表包必须有以 LICENSE 或 COPYING 开头且含非空白字符的文件，单独的 NOTICE 不足以通过检查。此项检查不能判断文本是否完整。根包仍输出 `scrcpy-plus-ios-sign 0.1.0 — AGPL-3.0`。[重链接制包脚本](../../script/ios-sign/kit.py)的 seal 步骤从安装版复制整份 THIRD_PARTY_NOTICES.txt，不改变 Cargo vendor 的目录。

## 验证与复算

macOS 27.2.1 arm64、Node 22.22.3、Python 3.13.9、Cargo 1.95.0。离线编译真实签名器，在临时项目副本使用该二进制、复制的本地 Python 依赖和仅含 Info.plist 的 WDA 测试夹具运行资源构建。PyInstaller 冻结和缓存复用成功。逐段比对 376 个 Cargo 头、原有声明及 10 包的 15 份补充正文，核对产物清单的 SHA-256，并以空后端清单夹具确认安装预检仍单列根签名器阻断。

- 签名器 SHA-256 为 `c1f8dc0226949a3dd65203a0035ed6e1b3916d28524d8b0489cc60c6db2610a1`。
- THIRD_PARTY_NOTICES.txt SHA-256 为 `d2f70357e9aba5f41fc803afaaaecbbfe89cfa812d79c403f0bfe21d54b04227`。该摘要包含本机 Python 环境中的声明。

[新增回归](../../test/ios-build-cache.test.cjs)先在原构建脚本上复现 4 组失败。首轮应用测试 2,810 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定，lint、国际化及类型检查通过。[PR #336](https://github.com/MonsterXia/scrcpy-plus/pull/336) 复审另加 4 组，覆盖冷、热缓存的 MIT 拒绝、校验失败、并发写入及最终改名失败。定向 42 项通过。以下命令在已准备本地依赖的仓库根目录运行。

[根属性](../../.gitattributes)对 `vendor/**` 设为 `-text`。本机通过 `git check-attr text` 确认清单及正文全部为 `unset`，再用 `git -c core.autocrlf=true checkout-index` 检出到空目录，逐文件核对所有字节。这项回归覆盖换行设置，Windows 原生构建仍待验收。

```sh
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
for name in (b'asn1_rs_impl', b'isideload_p12_keystore', b'isideload_vfs', b'plist', b'plist_macro'):
    members = set(re.findall(rb'^\[\s*(\d+)\] .*lib' + name + rb'-[^\n]+\.rlib\(', objects, re.M))
    print(name.decode(), len(members & owners), len(members))
PY
```

Windows 只解析依赖图。未操作设备、账号或钥匙串，未生成安装包或重链接附件。仍须核对 plist-macro 授权材料、Windows 实际链接映射，以及同一发行提交的两平台安装版和源码附件。根包授权、fork 与证书的后续工作见[原验收清单](ios-signing-migration.md#mit-4-剩余工作)。
