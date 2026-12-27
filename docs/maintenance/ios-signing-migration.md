# iOS 签名与续签组件验收（更新至 2026-12-13）

## MIT-4 签名器现状

2026-12-12，基线 `c1078a43`。依据本次对 Scrcpy Plus 自有实现的授权，[主包](../../native/ios-sign/Cargo.toml)、测试和[重建脚本](../../script/ios-sign/README.md)按[项目 MIT 原文](../../native/ios-sign/LICENSE)提供。四个本地依赖及其他第三方组件各自保留原条款。旧版与既有安装包声明不变。

- [入口](../../native/ios-sign/src/main.rs)只负责初始化和分派。请求解析、协议读写、错误映射、账号、票据、交互确认和签装各有独立模块。保留原有四个操作、旧票据格式、安装前确认和中断恢复。
- [构建](../../script/build-ios-provisioning.mjs)按整个 `src/`、`forks/`、清单、锁和许可计算输入摘要。只接受一个本地的 `scrcpy-plus-ios-sign 0.1.0 — MIT`，正文须与 `LICENSES/MIT.txt` 一致。[制包脚本](../../script/ios-sign/kit.py)记录 `signerInputs`，预制助手复用前同时比对当前检出、构建记录和附件源码，防止同一 HEAD 下复用不同实现。安装版与重链接包继续提供 LGPL 原文。
- 官方 Rust 1.95.0 Linux x64 容器内，`cargo test --locked --offline` 通过 20 项，`cargo fmt -- --check` 通过，Cargo metadata 返回 `MIT`。Windows 侧使用模拟工具覆盖双目标构建和预检查。Python 3.13.5 在隔离副本核对 222 项输入，以测试文件通过封装并拒绝 7 种缺件或篡改。该测试未执行发行版链接、签名或真机操作。

在 Windows x64 导出副本使用 Cargo 1.95.0 的 `metadata --offline --locked --format-version 1`，实际解析 376 个包。以[构建测试](../../test/ios-build-cache.test.cjs)模拟两平台编译、IPA 和冻结步骤，使用真实的 222 个输入摘要、Cargo 输出及许可文件。两次生成的 Rust 声明均含本地主包 MIT 全文，[预检](../../script/lib/installer-license.mjs)均只报 `desktop (AGPL-3.0)`。该次模拟未执行原生编译。旧版 Windows `dist` 缺平台清单，不作为本次候选。

随后在 Windows x64 安装 C++ Build Tools 2022 与 Windows SDK 26100，使用 Rust 1.95.0 完成原生 Release 编译。仓库根目录运行 `cargo +1.95.0 test --release --locked --offline --manifest-path native/ios-sign/Cargo.toml`，20 项通过，格式检查通过，锁文件未变。`node --test test/ios-helper-protocol.test.cjs test/ios-install-reservation.test.cjs test/ios-provisioning.test.cjs` 的 47 项模拟测试也通过。未接入 Apple 账号或真机，macOS 原生构建及双平台正式安装、重链接和续签仍待复验。

### Apple 公共证书

2026-12-13，基线 `f872aef9`。两个 fork 在 `641a7d93` 引入四份 DER 文件，共两张公开 CA 证书。两组均与 [isideload 的上游修订](https://github.com/nab138/isideload/tree/a733f536f4f24611a9971a62285bfbff869f92c9/isideload/src/assets)及 [apple-codesign-quick 的上游修订](https://github.com/Dadoum/apple-crates/tree/91fad87099663252dec23e4b5332a8ca979986f4/apple-codesign-quick/assets)中的相应 Git blob 一致。文件不含私钥或用户身份。

| Apple 公共证书 | 两个 fork 中的文件 | SHA-256 | 到期时间（UTC） |
| --- | --- | --- | --- |
| Apple Root CA | [apple-codesign-quick](../../native/ios-sign/forks/apple-codesign-quick/assets/AppleIncRootCertificate.cer) · [isideload](../../native/ios-sign/forks/isideload/src/assets/apple_root.cer) | `b0b1730ecbc7ff4505142c49f1295e6eda6bcaed7e2c68c5be91b5a11001f024` | 2035-02-09 21:40:36 |
| WWDR G3 | [apple-codesign-quick](../../native/ios-sign/forks/apple-codesign-quick/assets/AppleWWDRCAG3.cer) · [isideload](../../native/ios-sign/forks/isideload/src/assets/AppleWWDRCAG3.cer) | `dcf21878c77f4198e4b4614f03d696d89c66c66008d4244e1b99161aac91601f` | 2030-02-20 00:00:00 |

**来源复验。** [Apple PKI](https://www.apple.com/certificateauthority/) 列出这两个下载地址，本次直接请求两份 `.cer` 均返回 HTTP 403。另取 [Apple Security 固定修订](https://github.com/apple-oss-distributions/Security/tree/db15acbe6a7f257a859ad9a3bb86097bfe0679d9/OSX/shared_regressions/si-20-sectrust-policies-data)的 `AppleRootCA.cer`、`AppleWWDR-G3.cer`，与 [SwiftPM 资源目录](https://github.com/swiftlang/swift-package-manager/tree/e9609fef9f394d0cf0dfa1093f783ce4690bd04e/Utilities/Certificates)的原件交叉比对。再从 [SwiftPM 签名源码](https://github.com/swiftlang/swift-package-manager/blob/e9609fef9f394d0cf0dfa1093f783ce4690bd04e/Sources/PackageSigning/embedded_resources.swift#L14-L19)按十进制字节读取 `AppleWWDRCAG3_cer` 和 `AppleIncRootCertificate_cer` 两个数组。各来源与对应的仓内文件逐字节相同。离线验证了 Root 自签名及 Root 对 G3 的签名，未查询吊销状态。

**使用与声明。** [isideload](../../native/ios-sign/forks/isideload/src/sideload/cert_identity.rs)将两张证书作为证书链候选，[账号客户端](../../native/ios-sign/forks/isideload/src/auth/grandslam.rs)也加载 Root。[桌面签名流程](../../native/ios-sign/forks/isideload/src/sideload/sign.rs)直接传入已构造的链。[另一份链构建入口](../../native/ios-sign/forks/apple-codesign-quick/src/rustcrypto_cms.rs)供该 fork 自己的命令行等调用。两处均在编译时引用文件，保留目录和字节，以支持独立重建和替换。

[独立声明](../../native/ios-sign/forks/APPLE-CERTIFICATES.txt)列出 Apple 权属、证书指纹、文件路径及两个 fork 的来源。SwiftPM 仅用于比对，未引入其代码。[SwiftPM 的 Apache-2.0 及运行库例外](https://github.com/swiftlang/swift-package-manager/blob/e9609fef9f394d0cf0dfa1093f783ce4690bd04e/LICENSE.txt)不能单独证明独立证书的许可。证书保留 Apple 条款，不随本项目或 fork 改授 MIT 或 LGPL。

**再分发授权已由维护方确认。** 2026-12-13，维护方确认已另行核实上表两张证书的再分发授权，覆盖本项目的三种交付方式。

| 交付方式 | 已确认的范围 | 交付检查 |
| --- | --- | --- |
| 公开源码 | 两个 fork 各保留原始 Root 和 G3 的 DER 文件 | 四份文件与上表指纹一致，随附独立声明。 |
| 签名器重链接附件 | 附件内随两个 fork 提供四份 DER，支持离线重建 | 已从模拟封装的归档读回证书和声明。正式附件仍需与安装版配对复验。 |
| 桌面成品 | 随桌面产品交付内嵌两张证书的 iOS 签名器 | 已核对 Windows 本机 Release 签名器及双目标模拟声明。正式安装包仍待验收。 |

授权依据为维护方确认。本次未查阅或收录授权原件。此记录仅适用于上表指纹和交付范围，WDA、开发者身份和其他 Apple 材料另行核对。[Apple 证书政策](https://images.apple.com/certificateauthority/pdf/Apple_Certificate_Policy_v7.0.pdf)第 2.7.2、3.3、5.4 节及 [WWDR CPS](https://images.apple.com/certificateauthority/pdf/Apple_WWDR_CPS_v3.0.pdf)第 3.3、5.3、5.4 节供查阅公开分发渠道和证书权属。

**工作区验证。** [构建](../../script/build-ios-provisioning.mjs)在复用缓存前核对四份 DER 和声明的 SHA-256，写入一份证书声明。[制包](../../script/ios-sign/kit.py)在封装重链接附件前检查安装版声明。

- Windows x64、Node 24.24.0 下，iOS 与发布回归通过 105 项，跳过 2 项 macOS Framework 符号链接测试。[构建测试](../../test/ios-build-cache.test.cjs)涵盖两种目标的模拟装配、证书链、文件缺失和内容变动。Rust 1.95.0 离线 Release 测试通过 20 项。
- 本机 Windows Release 签名器中可找到两处 Root 和一处 G3 的完整 DER。用该签名器、模拟安装器和声明测试封装，223 个输入中包括 4 份证书和 1 份声明，归档读回一致。缺失、重复及改写声明均被拒绝。未使用账号、私钥或真机，未验正式安装包。

### 改授前的记录

以 `56eb1481` 为准。**根签名器的输入、账号、票据和签装已有独立重写记录，包级许可仍待核准。** [Cargo.toml](../../native/ios-sign/Cargo.toml) 和 Cargo metadata 仍将 `scrcpy-plus-ios-sign 0.1.0` 列为 `AGPL-3.0`。[安装包预检](../../script/lib/installer-license.mjs)读取 notices 的 Rust 段，已在本机暂存目录复现独立阻断 `scrcpy-plus-ios-sign 0.1.0 (AGPL-3.0)`。本次仅核对仓内记录、源码、本机缓存和暂存样本，未变更许可。

### 根包源码与授权边界

| 路径 | 沿革和当前声明 |
| --- | --- |
| [src/main.rs](../../native/ios-sign/src/main.rs) | 根包唯一生产入口。[#263](https://github.com/MonsterXia/scrcpy-plus/pull/263)（`3f233762` → `a08d2267`）先标明 [stdin 模块](#根助手的-stdin-输入边界)的 MIT 来源。[#278](https://github.com/MonsterXia/scrcpy-plus/pull/278)（`c2b76ae8` → `c1ca4472`）重写[账号、票据与签装](#根助手账号票据与签装实现2026-12-03)，将文件头改为 MIT，署名 `2026 Scrcpy Plus contributors`。[#333](https://github.com/MonsterXia/scrcpy-plus/pull/333)（`72389f88` → `56eb1481`）接入带设备记录的 AFC 暂存。 |
| [tests/stdio.rs](../../native/ios-sign/tests/stdio.rs)、[tests/staging.rs](../../native/ios-sign/tests/staging.rs) | 分别由 #263、#333 引入，均标 `SPDX-License-Identifier: MIT`。前者带同一贡献者署名，后者只有 SPDX 行。两者是集成测试目标，随源码附件交付。 |
| `Cargo.toml`、[Cargo.lock](../../native/ios-sign/Cargo.lock) | `9fa9e7cd` 引入，[#327](https://github.com/MonsterXia/scrcpy-plus/pull/327)（`641a7d93` → `f1fd0de7`）修改依赖和锁文件。根许可字段仍追到 `9fa9e7cd`。锁文件记录解析结果，不授予源码许可。 |
| [附件说明](../../script/ios-sign/README.md)、[rebuild.py](../../script/ios-sign/rebuild.py)、[kit.py](../../script/ios-sign/kit.py) | [#211](https://github.com/MonsterXia/scrcpy-plus/pull/211) 引入，#327 更新说明和制包脚本。附件带 README 和 rebuild.py，kit.py 在构建端运行。三者无独立 SPDX 行。说明稿仍只提 stdin 模块的 MIT 范围，尚未反映 #278 和 #333。附件还复制仓库 [LICENSE](../../LICENSE) 和 [LICENSES/MIT.txt](../../LICENSES/MIT.txt)，应分开核对自有脚本、稿件、根包与第三方授权。 |

`git blame -s` 对当前 `main.rs` 的 699 行分别归到 `3f233762` 71 行、`c2b76ae8` 594 行、`72389f88` 12 行，以及旧 `9fa9e7cd` 20 行、`5521612f` 2 行。旧 22 行为留白、闭合符号及 `#[tokio::main]`。用 `-w -M` 还会匹配函数签名、客户端配置、证书额度策略和 TLS 初始化等接口用法。行归属随算法变化，须结合重写记录和实际贡献复核。相关提交的 Git 作者均显示 MonsterXia。作者字段、历史设备操作授权、文件头和预发布记录均不足以单独确认整包改授范围。

### 四个本地 fork 与锁文件

自 #327 起，根包通过 `path` 引入 isideload，它再通过 `path` 引入 srp。根清单的 `[patch.crates-io]` 将 idevice 和 apple-codesign-quick 指向本地。根锁文件 SHA-256 为 `ddcceee82da858cd9dda9d536d033654ed4d5e3ffa83fe0db2fa158a0de437c1`。376 项中，本机缓存的 371 个注册表归档的 SHA-256 均与锁文件一致，根包和四个路径包均无注册表校验值。两个目标都解析到 `rsa 0.10.0`、`zip 9.9.0`，另有独立的注册表包 `idevice-srp 0.6.0`。

下表按 Git 跟踪文件与本机缓存逐字节比对。三个 crate 先核对 `UPSTREAM.md` 中的归档 SHA-256 和归档内的源码修订，清单对照 `Cargo.toml.orig`。isideload 使用固定提交的子目录及仓库根 README、LICENSE。共 208 个本地文件，185 个相同。其余含各自的 `UPSTREAM.md`、补入的许可、修改和夹具。

| 本地包及来源 | 声明 | 当前 Git tree 前缀 | 相同 / 跟踪 | 本地差异要点 |
| --- | --- | --- | --- | --- |
| [isideload 0.5.2](../../native/ios-sign/forks/isideload/UPSTREAM.md) · `a733f536` | MIT | `b36acc85` | 35 / 39 | 清单、证书身份适配、#333 的 `install_staged`。dev.5 使用的 `326e5622` 已退出当前依赖图。 |
| [idevice 0.1.68](../../native/ios-sign/forks/idevice/UPSTREAM.md) · `d32c8189` | MIT | `a51c077a` | 128 / 139 | 清单、配对证书和错误处理、远程配对与兼容夹具，另有两个文件仅改动行尾空白。`LICENSE.txt` 按来源记录另取，2026-12-13 已[对照上游复核](evidence/vendor-sources.md#来源与处置)。 |
| [apple-codesign-quick 0.1.0](../../native/ios-sign/forks/apple-codesign-quick/UPSTREAM.md) · `91fad870` | LGPL-2.1-or-later | `a32ec3e4` | 10 / 14 | 清单和 `rustcrypto_cms.rs` 有修改。新增的 LICENSE 与 [LGPL 正文](../../vendor/ios-sign/LGPL-2.1.txt)字节相同。 |
| [srp 0.7.0-rc.3](../../native/ios-sign/forks/srp/UPSTREAM.md) · `d40665b4` | MIT OR Apache-2.0 | `31ace17e` | 12 / 16 | 客户端与服务端证明比较适配，README 行尾空白变化。保留两份许可。 |

isideload 和 apple-codesign-quick 各以 `include_bytes!` 引用两张 Apple 证书。上表记录代码包的声明，证书另见[来源及使用范围](#apple-公共证书)。

### 暂存样本与 notices 缺口

本机已有 `dist/resources/ios-provisioning`（darwin arm64）中的 `ios-sign` 和 `THIRD_PARTY_NOTICES.txt` 均与其 manifest 摘要一致，SHA-256 分别为 `22c24b99b06259d92b95cb7cb4d7d4397f7286f199dcc215764344fbb587856e` 和 `cf36d62c64751c4acc4454f2a1d09c7ecca871c404b2bca84713ccf25d56d302`。这是本地样本，未确定构建提交。Rust 段 376 个包名、版本及许可表达式与当前 metadata 一致，四个 fork 的五份许可原文均在对应段内。根包段仅列 AGPL 声明，前面 USB 服务段的 MIT 正文另有明确适用对象。

[资源构建](../../script/build-ios-provisioning.mjs)收集每个 crate 顶层文件名以 `LICENSE`、`COPYING`、`NOTICE` 开始的普通文件。**11 个注册表包未匹配到文件**，本机 notices 对应段只有元数据。按 `cargo tree -e normal,build` 的包名和版本去重，含根包的 macOS arm64 图有 303 项，Windows x64 图有 308 项。

- 两图共有 `asn1-rs-impl 0.2.0`（过程宏）、`isideload-p12-keystore 0.3.0-rc4`、`isideload-vfs 0.0.1`、`plist 1.10.4` 和 `plist-macro 0.1.6` 这五项缺口。逐包追溯相应版本的许可原文与署名，再对照实际构建和链接映射。
- 两图均未列 `jni 0.22.4`、`jni-macros 0.22.4`、`jni-sys-macros 0.4.1`、`linux-keyutils 0.2.5`、`r-efi 6.0.0`、`rustls-platform-verifier-android 0.2.0`。`cargo vendor` 未按目标裁剪，仍须核对交付源码附件中的实际成员和对应材料。依赖图、编译输入和最终链接成员应分别计数。

### dev.7 已验证的范围

[预发布记录及附件摘要](../releases/prereleases.md#v105-dev7)将 `v1.0.5-dev.7` 固定到 `889245ce`，与 #327 合入点的 `native/ios-sign` 和 `script/ios-sign` 完全相同。[发行构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352)已通过两平台安装、启动和签名器离线重链接。Mac 应用及 DMG 通过 Developer ID 签名、公证和 Gatekeeper 检查，Windows 安装包未签名。[草稿验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48716227344)核对了签名器配对。16 项附件已有草稿下载和公开后 ID、大小、摘要回读记录。以下为该记录中的源码附件 SHA-256，本次未下载或重验公开文件。

| 配对安装包 | 源码附件 | SHA-256 |
| --- | --- | --- |
| macOS arm64 DMG | `ios-sign-relink-aarch64-apple-darwin.tar.gz` | `f19f54cc911b23c498304edec36759bda76ba0513bfcc25fe8dde0c6e246a56b` |
| Windows x64 EXE | `ios-sign-relink-x86_64-pc-windows-msvc.tar.gz` | `6da8fb7e3416f7a57a7a08304ae4e9d88fdde07c31a176b3eda73b373fc34429` |

**dev.7 的重链接证据止于该标签。** #333 保持根清单、锁文件和重链接脚本不变，但修改了 `src/main.rs`、`forks/isideload/{UPSTREAM.md,src/sideload/install.rs}` 并新增 `tests/staging.rs`。`native/ios-sign` 的 Git tree 从 `bf6ac6d4` 变为 `83e677ad`。即使版本和锁文件相同，也要为新候选重建附件。[#333 的本地打包与空请求验证](code-review-2026-12-12/fixes.md)未覆盖新候选的双平台公开附件。

### MIT-4 剩余工作

1. 在两平台正式安装包内读回签名器主包的 MIT 段及许可原文，核对安装包预检和随包路径。保留旧版许可和第三方声明。
2. 结合[后续补充清单](ios-sign-notices.md)复核实际注册表依赖、四个 fork 的来源与修改、随附证书。按[重链接路径](#发行构建的重链接附件)从同一候选提交生成双平台附件，配对安装版和公开文件，保存哈希、对象映射及空缓存重建结果。
3. 使用专用账号和 iPhone，在 Windows x64、macOS arm64 上补验 Apple 登录和 2FA、钥匙串与证书复用、首次签装、拒绝或拔线后重连、#333 的暂存与绑定恢复、旧票据回退和真实七天续签。历史[受控时钟真机续签](ios-desktop-provisioning.md)只覆盖当时的构建及指定时间点。

### 本轮离线复验

2026-12-12，macOS arm64，Rust/Cargo 1.95.0、Node 22.22.3、Python 3.13.9。根包 release 测试 10/10（8 项单测、1 项 stdio 集成测试含 11 个合成样本、1 项模拟 AFC 与安装服务测试），基线 Node 定向 87/87。并行批次在 `ios-build-cache` 新增一项工作区模块缓存测试后，同一组命令在共享工作区复跑 88/88。Windows 目标仅在 macOS 上解析依赖图并用夹具验证相关路径。未调用 Apple 账号、钥匙串或真机，未制作安装包。

在 `56eb1481` 的仓库根目录用 Bash 或 zsh 运行，离线步骤需要预先具备锁定依赖和 Node 模块。

```sh
git log --no-merges --format='%h %an %s' 56eb1481 -- native/ios-sign script/ios-sign
git blame -s 56eb1481 -- native/ios-sign/src/main.rs
git blame -s -w -M 56eb1481 -- native/ios-sign/src/main.rs
git ls-tree 56eb1481:native/ios-sign/forks
git rev-parse 'v1.0.5-dev.7^{commit}'
git diff --exit-code f1fd0de7 v1.0.5-dev.7 -- native/ios-sign script/ios-sign
git diff --name-status v1.0.5-dev.7 56eb1481 -- native/ios-sign script/ios-sign
shasum -a 256 native/ios-sign/Cargo.lock native/ios-sign/forks/*/LICENSE* vendor/ios-sign/*
shasum -a 256 native/ios-sign/forks/{isideload/src,apple-codesign-quick}/assets/*.cer
cargo test --offline --locked --release --manifest-path native/ios-sign/Cargo.toml --target-dir "$(mktemp -d)" -j 4
node --test --test-reporter=spec test/ios-build-cache.test.cjs test/ios-helper-resources.test.cjs \
  test/ios-helper-protocol.test.cjs test/ios-helper-recovery.test.cjs test/ios-install-reservation.test.cjs \
  test/ios-provisioning.test.cjs test/release-pack.test.cjs test/release-workflows.test.cjs
```

<details>
<summary>只读复算归档、目标依赖、fork 差异与暂存 notices</summary>

以下按本机默认 crates.io 缓存布局执行。fork 比对另需三份原始 crate 和 isideload 的 Git 缓存，末段需要已有的未封装 `dist`。若缺少这些本地输入，可在对应注释前结束 Python 代码块。

```sh
python3 - <<'PY'
from pathlib import Path
import hashlib, json, os, re, subprocess, tomllib

base = Path("native/ios-sign")
home = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
def cargo(cmd, *args):
    return subprocess.check_output(["cargo", cmd, "--offline", "--locked",
        "--manifest-path", base / "Cargo.toml", *args], text=True)
def archive(name, version):
    return next((home / "registry/cache").glob(f"index.crates.io-*/{name}-{version}.crate"))
lock = tomllib.loads((base / "Cargo.lock").read_text())["package"]
pkgs = json.loads(cargo("metadata", "--format-version", "1"))["packages"]
assert {(p["name"], p["version"]) for p in pkgs} == {(p["name"], p["version"]) for p in lock}
for p in lock:
    if "source" in p:
        assert hashlib.sha256(archive(p["name"], p["version"]).read_bytes()).hexdigest() == p["checksum"]
missing = set()
for p in pkgs:
    directory = Path(p["manifest_path"]).parent
    if not p["source"]:
        print(p["name"], p["license"], directory.relative_to(Path.cwd()))
    elif not any(f.is_file() and re.match("^(LICENSE|COPYING|NOTICE)", f.name, re.I)
                 for f in directory.iterdir()):
        missing.add((p["name"], p["version"]))
print(len(lock), len(missing), sorted(missing))
for target in ["aarch64-apple-darwin", "x86_64-pc-windows-msvc"]:
    tree = cargo("tree", "--target", target, "-e", "normal,build", "--prefix", "none")
    keys = set(re.findall(r"^([\w-]+) v(\S+)", tree, re.M))
    print(target, len(keys), sorted(keys & missing))
    print(cargo("tree", "--target", target, "-i", "rsa"))

# 核对四个 fork 的本地文件。
import tarfile
def git(*args):
    return subprocess.check_output(["git", *args])
for d in sorted((base / "forks").iterdir()):
    source = (d / "UPSTREAM.md").read_text()
    if d.name == "isideload":
        repo = next((home / "git/checkouts").glob("isideload-*/a733f53"))
        rev = "a733f536f4f24611a9971a62285bfbff869f92c9"
        assert rev in source
        paths = git("-C", repo, "ls-tree", "-r", "--name-only", rev, "isideload").decode().splitlines()
        upstream = {f.removeprefix("isideload/"): git("-C", repo, "show", rev + ":" + f) for f in paths}
        for f in ["README.md", "LICENSE"]:
            upstream[f] = git("-C", repo, "show", rev + ":" + f)
    else:
        a = archive(d.name, tomllib.loads((d / "Cargo.toml").read_text())["package"]["version"])
        assert hashlib.sha256(a.read_bytes()).hexdigest() in source
        with tarfile.open(a) as tar:
            upstream = {m.name.split("/", 1)[1]: tar.extractfile(m).read() for m in tar if m.isfile()}
        assert json.loads(upstream[".cargo_vcs_info.json"])["git"]["sha1"] in source
        upstream["Cargo.toml"] = upstream["Cargo.toml.orig"]
    files = git("ls-files", str(d)).decode().splitlines()
    local = {Path(f).relative_to(d).as_posix(): Path(f).read_bytes() for f in files}
    delta = sorted(f for f in local if local[f] != upstream.get(f))
    print(d.name, len(files) - len(delta), len(files), delta)

# 核对本机既有的暂存样本。
d = Path("dist/resources/ios-provisioning")
files = {e["file"]: e.get("sha256") for e in json.loads((d / "manifest.json").read_text())["files"]}
for f in ["ios-sign.exe" if os.name == "nt" else "ios-sign", "THIRD_PARTY_NOTICES.txt"]:
    assert hashlib.sha256((d / f).read_bytes()).hexdigest() == files[f]
    print(f, files[f])
text = (d / "THIRD_PARTY_NOTICES.txt").read_text(encoding="utf-8")
rust = text.split("\nRust signing component dependencies\n")[1].split("\nWDA\n")[0]
headers = list(re.finditer(r"^([\w-]+) ([\w.+-]+) — (.+)$", rust, re.M))
assert len(headers) == len(pkgs)
assert {h.groups() for h in headers} == {(p["name"], p["version"], p["license"]) for p in pkgs}
for i, h in enumerate(headers):
    section = rust[h.end():headers[i+1].start() if i+1 < len(headers) else None]
    for f in (base / "forks" / h[1]).glob("LICENSE*"):
        assert f.read_text(encoding="utf-8") in section
    if (h[1], h[2]) in missing or h[1] == "scrcpy-plus-ios-sign":
        print(h[1], section.strip())
PY
node --input-type=module -e 'import { checkInstallerLicense } from "./script/lib/installer-license.mjs"
await checkInstallerLicense("dist")'
```

最后一条为负向检查，预期抛出的阻断清单含签名器根包条目。它只读暂存目录，不会发起封装。

</details>

## 历史基线与 dev.5 取证

以下记录以 master `87e36e54`（#152）为基线。[PR #156](https://github.com/MonsterXia/scrcpy-plus/pull/156) 的实现提交 `f3f5920` 补齐 isideload 0.5.2 的 MIT 署名，并从两个 dev.5 安装包、发行构建日志和当时的 Cargo.lock 重建签名器输入清单。下表的行数和授权待核范围对应重写前版本。

### 根助手的贡献和授权

| 文件 | 可追溯的来源 | 尚需确认 |
| --- | --- | --- |
| `native/ios-sign/src/main.rs` | `9fa9e7cd` 引入协议、账号、存储、签名和安装。其 197 行保留至基线。`5521612f` 贡献现存 17 行，调整 2FA 挑战字段及 Apple 拒绝凭据的错误映射。两个提交的 Git 作者均为 MonsterXia。 | 请权利人针对该文件和提交给出明确的 MIT 授权及适用署名，说明受雇或委托贡献的权属，以及是否取用了上游示例片段。两份 PR 的说明及讨论记录了实现、验收与历史设备操作授权，未见源代码改授条款。[PR #97](https://github.com/MonsterXia/scrcpy-plus/pull/97) · [PR #104](https://github.com/MonsterXia/scrcpy-plus/pull/104) |
| `Cargo.toml`、`Cargo.lock` | 均来自 `9fa9e7cd`。前者明确声明 AGPL-3.0，后者锁定 388 个包（含根包）。发行标签 `8c6d9b5` 与基线对这两个文件和 `main.rs` 的 blob ID 逐一相同。 | 核对根包改授范围和重新生成元数据的依据。仓库的 `LICENSES/MIT.txt` 另用于已迁移组件，本目录没有将它用于根助手的声明。各依赖仍按各自来源登记。 |

```sh
git log --format='%h %an %s' 87e36e54 -- native/ios-sign
git blame -s 87e36e54 -- native/ios-sign/src/main.rs
git diff --exit-code 8c6d9b5 87e36e54 -- native/ios-sign
```

后续已按[调用契约](#替换签名器须保持的调用契约)分两批独立实现根助手。旧版仍按当时的声明登记，本表仅用于追溯重写前的授权问题。

### 两个平台实际分发了什么

对照公开附件 SHA-256 后取出 `ios-provisioning/ios-sign[.exe]` 和同目录 `THIRD_PARTY_NOTICES.txt`。发行构建来源为 `8101b7d`，Rust 1.95.0。逐包表列出两个 notices 中一致的许可字段，以及各平台日志中是否出现该版 crate 的 `Compiling` 记录。编译记录包括主机运行的构建依赖和过程宏，最终保留的对象成员仍需链接映射。[发行附件及校验值](../releases/1.0.5-dev.5-evidence.json) · [实际构建日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46350485773) · [388 项对照表](evidence/dev5-ios-sign-inputs.tsv)

| 平台 | 签名器 / notices 的 SHA-256 | 编译和动态链接证据 |
| --- | --- | --- |
| Windows x64 | `3f18e067ad354f3c3665fd1bb440a3668390c7c050ae8bbe3c07d79f8f84abfa` / `7c18e4b53f631e35ec94aee53bdb9b5390427b1fbef017afe546c03e8edf1843` | `x86_64-pc-windows-msvc` 编译 316 个锁定包，含 schannel、native-tls。PE 普通导入 19 个系统或 MSVC/UCRT DLL，延迟导入 0 个，复验脚本列出每个名称。 |
| macOS arm64 | `91ca09feeb863076ad74b838b3a335eeae19bb5488c3d936b4b4e40a9536650e` / `b8312ca05213ae23d2b3d518ff3bc13a50acc35e7203ddfc1ec7a0aacdba8c67` | `aarch64-apple-darwin` 编译 310 个锁定包，含 security-framework、system-configuration。单架构 Mach-O 加载 Security、SystemConfiguration、CoreFoundation、libiconv.2 和 libSystem.B。 |

- **isideload 和 idevice。** 两端均编译 MIT 的 isideload 0.5.2（Git `326e5622`）和 idevice 0.1.68。根包启用 idevice 的 usbmuxd、installation_proxy、afc，isideload 的默认 features 为 install、keyring-storage、tokio-mt。Windows 另启用 reqwest 的 native-tls。[dev.5 根 manifest](https://github.com/MonsterXia/scrcpy-plus/blob/v1.0.5-dev.5/native/ios-sign/Cargo.toml) · [固定上游 manifest](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/Cargo.toml)
- **本批修复。** 两端历史 notices 的 isideload 段只有包名、版本、MIT 和仓库地址，全文中 `Copyright (c) 2025 nab138` 出现 0 次。Cargo 子包位于 `isideload/`，LICENSE 位于上游工作区根。#156 将固定提交的完整 LICENSE 写入该包段落，并将原文计入缓存指纹。#327 之后读取[本地 fork 的 LICENSE](../../native/ios-sign/forks/isideload/LICENSE)，其内容与当时的副本相同。导入原文的 SHA-256 为 `c6e929e3490b6475e382b4f74aaddd068deb3bf27cca2109821591e692dfcb3b`。生产构建脚本的夹具验证了原文、manifest 哈希、缓存失效和来源变化时的处理。[上游原文](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/LICENSE) · [随构建保存的原件](../../vendor/ios-sign/isideload-0.5.2-LICENSE)
- **apple-codesign-quick 0.1.0。** Cargo.lock 中的路径为根包 → isideload → apple-codesign-quick，固定上游的 `sign.rs` 直接调用该库。两端日志均记录编译，两个可执行文件中均能定位该版本的 `src/macho.rs`、`src/signature.rs`，动态导入表均无此库。证据支持其签名代码已编入两个助手。crates.io 原始归档 SHA-256 与锁文件一致，为 `519defc726db80b8a43836bbd6f69eb606a42783db799716a103436042593f0b`，归档记录的源码修订为 `91fad87099663252dec23e4b5332a8ca979986f4`。归档没有独立 LICENSE，两个 notices 的该包段落只列 LGPL-2.1-or-later 和仓库地址。后续补入的[许可正文](#签名库的随包许可原文)与[重新链接材料](#发行构建的重链接附件)单列。[上游签名调用](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/src/sideload/sign.rs) · [固定 crate](https://static.crates.io/crates/apple-codesign-quick/apple-codesign-quick-0.1.0.crate)
- **r-efi 5.3.0 / 6.0.0。** 锁文件与两端 notices 都包含这两个版本，两个目标的实际编译日志都没有它们。声明为 `MIT OR Apache-2.0 OR LGPL-2.1-or-later`。最终链接验收按目标、features 和对象映射逐项核对。

## 发行构建的重链接附件

[#211](https://github.com/MonsterXia/scrcpy-plus/pull/211)（`1c1488b2`）接入重链接附件。#327 后的流程如下。

1. [iOS 工具链](../../.github/actions/ios-toolchain/action.yml)固定 Rust 1.95.0，运行 [kit.py](../../script/ios-sign/kit.py) 的 `prepare`。它复制根包 `src/`、`tests/`、`forks/`（跳过嵌套 `target` 和 `Cargo.lock`）、根清单与锁文件，以及许可和重建材料。`cargo vendor --locked --versioned-dirs` 准备注册表源码。[rebuild.py](../../script/ios-sign/rebuild.py)按实际 host target 用 `--frozen` 编译并输出 `ios-sign.map` 和 `link-command.txt`。`kit.py` 另存 `cargo tree -e features` 的结果为 `features.txt`。
2. [资源构建](../../script/build-ios-provisioning.mjs)从 `IOS_SIGN_RELEASE_DIR` 取用已核验的签名器。本地重建时，[Cargo 构建模块](../../script/lib/ios-cargo.mjs)以 `--release --locked` 构建当前主机的 `scrcpy-plus-ios-sign`。脚本按清单、名称和类型匹配唯一的 `bin` 记录，确认 `executable` 与 `filenames` 中的路径一致后立即读取文件，兼容自定义输出目录。缓存指纹包含构建模块、根生产源码、清单、锁文件及 fork 路径和文件摘要，发行构建还包括签名器字节。notices 来自仓库清单的 `cargo metadata --locked`，因此须同时核对检出源码、源码附件和安装后的文本。
3. [Windows 安装检查](../../script/check-windows-install.ps1)与 [macOS 安装检查](../../script/check-macos-install.mjs)在设置该变量时运行 `seal`。Windows 逐字节比对构建和安装后的助手。macOS 若摘要不同，对两个 Mach-O 临时副本移除签名，再加同一标识的无时间戳 ad-hoc 签名后比较，避免残留的 `__LINKEDIT.vmsize` 差异。`seal` 还检查安装后的 notices 含 LGPL 正文。`build-info.json` 记录 `sourceCommit`、目标和工具链，以及 `lockSha256`、`buildSignerSha256`、`installedSignerSha256`、`installerSha256` 和 `noticesSha256`。
4. [Release Build](../../.github/workflows/build.yml) 对各自的 `ios-sign-relink-<target>.tar.gz` 运行 `python3 script/ios-sign/kit.py verify <附件路径>`。它用新目录和空 `CARGO_HOME`，在 `forks/apple-codesign-quick` 的临时副本改一条诊断，通过 `rebuild.py --library` 离线覆盖路径，检查新标记和未知 op 的协议应答。原始附件与安装器的摘要、源码树和 notices 仍需另行配对，`verify` 不检查全部授权材料。接收者按[附件说明](../../script/ios-sign/README.md)提供匹配的编译器、平台 SDK 和 C 工具链。

在 #211 中，本地验证使用 macOS arm64、Rust/Cargo 1.95.0 和 SDK 27.2，安装目录与安装包用夹具提供。Windows x64 的真实 MSVC 构建、NSIS 安装、附件解包、空缓存替换库编译及协议检查已通过，源码附件 SHA-256 为 `8e43517f4133e98b9bd3b4b9d3e5efe65849c7d4e2f281cdd431edb17db082b2`。[Windows 验收日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845662229/job/143341512165) · [双平台 PR 与最终检查](https://github.com/MonsterXia/scrcpy-plus/pull/211)

随后已有 [dev.7 双平台交付和公开回读记录](#dev7-已验证的范围)。

## 签名库的随包许可原文

[#199](https://github.com/MonsterXia/scrcpy-plus/pull/199)（`387701b9`）补入 LGPL 2.1 正文。#327 后，资源构建从 [apple-codesign-quick 的 LICENSE](../../native/ios-sign/forks/apple-codesign-quick/LICENSE)收录正文，保留 `LGPL-2.1-or-later` 声明。对该包和 isideload 都检查本地路径、版本、许可及 LICENSE 存在性。`node --test test/ios-build-cache.test.cjs` 用夹具核对原文及来源变化后的处理。`seal` 比对的是独立保留的 [LGPL 副本](../../vendor/ios-sign/LGPL-2.1.txt)。[GNU 原文](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.txt)

## macOS arm64 替换签名库后重新链接（2026-12-02）

在基线 `0a0c8667` 的独立工作树上，用 Rust/Cargo 1.95.0、Apple clang 21.0.0、ld-27106.1、macOS SDK 27.2 重建 `aarch64-apple-darwin` 助手。与发行构建提交 `8101b7d` 比对，`native/ios-sign` 的 Git tree 同为 `47ff0ba67e656b4ea465e83f8dd0c088f3d6de1d`。本次在全新 target 目录显式选择架构、设置最低系统版本 11.0 并生成链接映射。

| 取证位置 | 本次观测 |
| --- | --- |
| Cargo 与 rustc | `cargo tree -e features -i` 显示 isideload 请求 apple-codesign-quick 的 default。该 crate 没有声明命名 feature，实际 rustc 参数含 `--check-cfg 'cfg(feature, values())'`，没有启用任何 `--cfg feature=…`。release 使用 `-C opt-level=3 -C embed-bitcode=no -C strip=symbols`。 |
| 最终链接 | clang 收到 18 个显式 `.o`、283 个 `.rlib`（含 Rust 标准库）、`-arch arm64`、`-mmacosx-version-min=11.0.0` 和 `-Wl,-dead_strip`。原始映射中 `libapple_codesign_quick-86c8f1dc0b7f317a.rlib` 的 16 个成员各有符号保留；例如成员 [222] 的 `macho::sign_macho_file` 在 live 区，同成员的独立 `sign_macho_data` 符号列入 dead-stripped 区。 |
| 替换库 | 只在 crate 源码副本的 `src/macho.rs` 修改一条错误消息。复用原编译参数生成新 rlib，复用原助手对象、其他库和链接顺序生成第二个 Mach-O。原库 SHA-256 为 `f062d52def58ddc05672fb39e4e107d22281180ec73fb51045251a201cc88bf1`，替换库为 `98c15080045030dfb3767c0abf293cddcc4599265f118a1c4f65680dde4762a0`。 |
| 验收结果 | 本次初建助手 SHA-256 为 `2a05da195bc9e1c243e71a85dbc7ea89c019043480803371b0f2b9c311a6849c`，重链接后为 `fd1490384d565c3e18b6eba9d9a99649a38e2d383fe5e93dd8e829f2f319bff3`。仅后者含新诊断标记。两者对未知 op 均输出一行 `{"error":"protocol"}`，退出 1，stderr 为空。 |

摘要标识当时的本地样本。复验以成员归属、诊断标记和协议应答为准，临时目录及 SDK 等输入可能改变摘要。演练依赖本机的 Rust sysroot、Cargo 缓存、target 目录及系统 SDK。Windows 后续证据见[发行构建的重链接附件](#发行构建的重链接附件)。

<details>
<summary>在 macOS arm64 独立工作树复验</summary>

以下是 `0a0c8667` 的历史命令，仅适用于当时的注册表签名库布局。当前 fork 用上文的 `kit.py verify`。从历史仓库根目录用 Bash 执行，需 rustup 的 1.95 工具链、Apple 命令行工具、Python 3，以及锁定依赖的本机 Cargo 缓存。首次缺依赖时可先运行 `cargo fetch --locked --manifest-path native/ios-sign/Cargo.toml`。每次使用新的临时目录，其中 `crate.json`、`link.json` 保留实际参数，`objects/` 保存 rustc 链接后会清理的输入，两个 `.map` 文件可查看符号和对象的对应关系。

```bash
set -eu
export SIGN_AUDIT="$(mktemp -d /tmp/ios-sign-map.XXXXXX)"
export MACOSX_DEPLOYMENT_TARGET=11.0
export CARGO_TARGET_DIR="$SIGN_AUDIT/target"
export RUSTC="$(rustup which --toolchain 1.95 rustc)"
export RUSTC_WRAPPER="$SIGN_AUDIT/capture"
cargo95="$(rustup which --toolchain 1.95 cargo)"
manifest=native/ios-sign/Cargo.toml
target=aarch64-apple-darwin
cat > "$SIGN_AUDIT/capture" <<'PY'
#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

cmd = sys.argv[1:]
if "--crate-name" in cmd and cmd[cmd.index("--crate-name") + 1] == "apple_codesign_quick":
    Path(os.environ["SIGN_AUDIT"], "crate.json").write_text(json.dumps(cmd))
os.execvp(cmd[0], cmd)
PY
cat > "$SIGN_AUDIT/linker" <<'PY'
#!/usr/bin/env python3
import json, os, shutil, sys
from pathlib import Path

root = Path(os.environ["SIGN_AUDIT"])
args = sys.argv[1:]
(root / "link.json").write_text(json.dumps(args))
for i, arg in enumerate(args):
    if arg.endswith(".o"):
        saved = root / "objects" / f"{i}-{Path(arg).name}"
        saved.parent.mkdir(exist_ok=True)
        shutil.copyfile(arg, saved)
        args[i] = str(saved)
(root / "replay.json").write_text(json.dumps(args))
os.execv("/usr/bin/clang", ["clang", *sys.argv[1:]])
PY
chmod +x "$RUSTC_WRAPPER" "$SIGN_AUDIT/linker"
"$cargo95" tree --offline --locked --manifest-path "$manifest" --target "$target" -e features -i apple-codesign-quick
"$cargo95" rustc --offline --locked --release --manifest-path "$manifest" --target "$target" -vv -- -C linker="$SIGN_AUDIT/linker" -C link-arg="-Wl,-map,$SIGN_AUDIT/original.map" > "$SIGN_AUDIT/build.log" 2>&1
python3 - <<'PY' 2>"$SIGN_AUDIT/relink.log"
import json, os, shutil, subprocess
from pathlib import Path

root = Path(os.environ["SIGN_AUDIT"])
cmd = json.loads((root / "crate.json").read_text())
entry = next(i for i, v in enumerate(cmd) if v.endswith("/src/lib.rs"))
src = root / "changed"
shutil.copytree(Path(cmd[entry]).parent.parent, src)
before = "invalid fat arch alignment"
after = "RELINK_VERIFIED fat arch alignment"
macho = src / "src/macho.rs"
s = macho.read_text()
assert s.count(before) == 1
macho.write_text(s.replace(before, after))
cmd[entry] = str(src / "src/lib.rs")
out = src / "out"
out.mkdir()
cmd[cmd.index("--out-dir") + 1] = str(out)
subprocess.run(cmd, check=True)

args = json.loads((root / "replay.json").read_text())
slot, = [i for i, a in enumerate(args) if Path(a).match("libapple_codesign_quick-*.rlib")]
base = root / "target/aarch64-apple-darwin/release/scrcpy-plus-ios-sign"
assert before.encode() in base.read_bytes() and after.encode() not in base.read_bytes()
args[slot] = str(out / Path(args[slot]).name)
result = root / "relinked"
args[args.index("-o") + 1] = str(result)
args[args.index("-Wl,-map," + str(root / "original.map"))] = "-Wl,-map," + str(root / "relinked.map")
subprocess.run(["/usr/bin/clang", *args], check=True)
assert after.encode() in result.read_bytes()
print(result)
PY
python3 - <<'PY'
import hashlib, json, re, subprocess
from pathlib import Path
import os
root = Path(os.environ["SIGN_AUDIT"])
args = json.loads((root / "link.json").read_text())
print("clang inputs:", sum(a.endswith(".o") for a in args), "objects,",
      sum(a.endswith(".rlib") for a in args), "rlibs")
for name, exe in [("original", root / "target/aarch64-apple-darwin/release/scrcpy-plus-ios-sign"),
                  ("relinked", root / "relinked")]:
    data = (root / (name + ".map")).read_bytes()
    objects, rest = data.split(b"# Symbols:", 1)
    live = rest.split(b"# Dead Stripped Symbols:", 1)[0]
    members = re.findall(rb"^\[\s*(\d+)\] .*libapple_codesign_quick-[^\n]+\.rlib\(", objects, re.M)
    owners = set(re.findall(rb"^0x\w+\s+0x\w+\s+\[\s*(\d+)\]", live, re.M))
    assert members and set(members) <= owners
    print(name, "live archive members:", len(members), "SHA-256:", hashlib.sha256(exe.read_bytes()).hexdigest())
    proc = subprocess.run([exe], input=b'{"op":"unknown","scope":"' + b'a'*64 + b'"}\n',
                          capture_output=True, timeout=10)
    assert (proc.returncode, proc.stdout.splitlines(), proc.stderr) == (1, [b'{"error":"protocol"}'], b'')
PY
```

</details>

## 替换签名器须保持的调用契约

| 阶段 | 从调用方观察到的行为 |
| --- | --- |
| 账号与授权 | 每次调用启动一个 helper 子进程，通过换行 JSON 收发，单次输入上限 65,536 字节，凭据只走 stdin。四个入口为 `account`、`login`、`logout`、`install`。作用域为 Electron userData 路径的 SHA-256，keyring 服务名为 `io.scrcpyplus.signing.<scope>`。登录的 challenge 支持 code、sms、resend、devices，返回脱敏号码。退出仅删除 session，保留同一 scope 的签名 identity、Anisette 状态和设备绑定。 |
| 签名与首次安装 | 主进程补上本包 `WDA.ipa` 路径，传入确定的 UDID、teamId。助手复查会话与团队，按 UDID 选 USB 设备、注册该设备，复用主包的扩展签名配置。达到证书额度即报错。签完先发 `install-ready`，桌面按同一设备和团队 bundle 复查 WDA。忙或状态未知时中止，已运行且空闲时先预约，确认可安装才回 `{"action":"install"}`。成功返回团队专属 `bundleId`，再次 inspect 确认安装且 profile 未过期，保存绑定和 IPA SHA，按需启动。 |
| WDA 暂存 | 签名助手每次新建 `PublicStaging/scrcpy-plus-<UUID>/<原名>.app`。主进程用 `SCRCPY_PLUS_WDA_STAGING` 指定配置目录下的 `ios-reservations/wda-staging/<UDID 的 SHA-256>/`。上传前写入 `.uploading` 记录，派发前改为 `.pending`。未派发或已收到终态时只清理本次成功创建的父目录，确认清理后移除记录。安装回执丢失时保留暂存与记录供核对，重试使用新目录。 |
| 绑定持久化 | 选择团队和设备绑定在配置保存成功后生效。已有绑定在重新安装前先写入 `installPending`。助手向签名进程写出安装许可前同步报告 `install-authorized`。授权前失败或取消只撤销本次添加的标记，授权后结果未知时保留标记。若新绑定未能落盘，重启后仍暂停该设备的自动续期，须在 iPhone 设置中重新准备。当前进程可复核刚安装的包标识、IPA 版本与到期时间，匹配时仅重试保存。首次绑定失败的设备不进入自动续期列表。 |
| 续签 | 桌面每分钟取在线就绪的 USB iPhone，后台只操作已绑定、空闲、未在退避期的设备，沿用该设备的团队。安装缺失、IPA 修订改变、到期时间缺失或剩余 ≤ 24 小时时进入同一签装流程。准备任务结束后至少间隔 15 分钟再做后台检查。重复准备合并，共享任务的等待方可单独取消。 |
| 应答和错误 | 成功为单个终态 `result`、退出码 0。助手失败为单个终态 `error`、退出码 1。桌面只接受约定事件和错误码。凭据拒绝为 `invalid-credentials`，授权过期为 `auth-required` 并回到登录；团队不符、设备消失、证书额度、钥匙串错误各有独立码。安装后 profile 无效则 `profile-invalid`，停止启动。忙、未知、取消、超时都应阻止继续安装。 |

实现与回退边界见[当前助手](../../native/ios-sign/src/main.rs)、[子进程及安装预约](../../src/main/lib/ios-provisioning/helper.ts)、[准备与续签](../../src/main/lib/ios-provisioning/manager.ts)和[协议解析](../../src/main/lib/ios-provisioning/protocol.ts)。#156 曾运行 Windows 历史 EXE，以未知 op、无效 scope、缺 IPA、非法团队、缺换行和超长行六个公开合成输入分别启动进程，六次均仅输出 `{"error":"protocol"}`、退出 1、stderr 为空，均在访问账号或设备前结束。

## dev.5 历史复验

在仓库根目录执行。静态取证使用 Python 3.13.5、LIEF 0.16.4、7-Zip 26.01。下例使用 Bash 和支持 NSIS/HFS 的完整版 7-Zip；Windows 下可将 `seven` 设为该程序的绝对路径。[两平台安装包路径和摘要](dev5-native.tsv)

```sh
e=build/ios-provisioning/dev5
seven=7z
gh release download v1.0.5-dev.5 -R MonsterXia/scrcpy-plus -D "$e" -p '*-win-x64.exe' -p '*-mac-arm64.dmg' --skip-existing
sha256sum "$e"/*.exe "$e"/*.dmg
gh api repos/MonsterXia/scrcpy-plus/actions/runs/46350485773/logs > "$e/release-logs.zip"
"$seven" e -aos "-o$e/windows-x64" "$e/Scrcpy-Plus-1.0.5-dev.5-win-x64.exe" '$PLUGINSDIR/app-64.7z'
"$seven" e -aos "-o$e/windows-x64" "$e/windows-x64/app-64.7z" 'resources/ios-provisioning/ios-sign.exe' 'resources/ios-provisioning/THIRD_PARTY_NOTICES.txt'
mac='Scrcpy Plus 1.0.5-dev.5-arm64/Scrcpy Plus.app/Contents/Resources/ios-provisioning'
"$seven" e -aos "-o$e/macos-arm64" "$e/Scrcpy-Plus-1.0.5-dev.5-mac-arm64.dmg" "$mac/ios-sign" "$mac/THIRD_PARTY_NOTICES.txt"
python script/inventory-dev5-ios-sign.py "$e/windows-x64" "$e/macos-arm64" "$e/release-logs.zip" "$e/inputs.tsv"
git diff --no-index --ignore-space-at-eol docs/maintenance/evidence/dev5-ios-sign-inputs.tsv "$e/inputs.tsv"
```

Windows 协议样例可在已核对上述摘要后直接运行，使用 Python 标准库。

```python
import json, subprocess
from pathlib import Path

exe = Path("build/ios-provisioning/dev5/windows-x64/ios-sign.exe").resolve()
req = dict(op="install", scope="a"*64, udid="01234567", teamId="TEAM123456")
cases = [dict(req, op="unknown"), dict(req, scope="bad"), req, dict(req, teamId="bad", ipa="dummy.ipa")]
for line in [json.dumps(case).encode() + b"\n" for case in cases] + [b"{}", b"x"*65536 + b"\n"]:
    p = subprocess.run([exe], input=line, capture_output=True, timeout=10)
    assert p.returncode == 1 and p.stdout.splitlines() == [b'{"error":"protocol"}'] and p.stderr == b""
```

```sh
node --test test/ios-build-cache.test.cjs test/ios-helper-resources.test.cjs test/ios-helper-protocol.test.cjs test/ios-helper-recovery.test.cjs test/ios-install-reservation.test.cjs test/ios-provisioning.test.cjs
```

Windows x64、Node 22.21.1，39 通过、0 失败、1 项 macOS framework 符号链接测试按平台跳过。新增署名断言先在原构建脚本上失败，再在候选上通过。安装握手测试用子进程替身验证重新检查和最终写入许可，续签测试用受控时钟跨过 24 小时边界，并验证登录失效停止流程。本机没有执行原生 Cargo 重建、Apple 登录、生产签名或设备写入。

## 历史批次回退

以下回退说明只适用于相应批次。当前验收条件见 [MIT-4 剩余工作](#mit-4-剩余工作)。

回退 #156 的实现提交会恢复当时的 notices 生成路径，再次缺少 isideload 原文。该批次不迁移设备绑定、钥匙串或手机上的 Runner。

## 根助手的 stdin 输入边界

基线 `38e99a4f`。根据桌面父进程、协议验证器、本页历史 Windows 样本和本地旧助手的黑盒结果，独立编写 `main.rs` 中的 `input` 模块，按仓库 MIT 正文提供。根 crate 及其余代码继续使用现有声明。保留单一生产源码入口，使既有资源构建指纹覆盖每处变更。该批可整批回退，无需变更用户票据或设备绑定。

macOS arm64 上，旧助手 SHA-256 为 `cdc76d99bf2d05b8a226ff4c69caaef5664a23920960e200181aba74026fcae6`。用 Rust 1.95 从只读 release 依赖缓存编译候选根包。两者分别通过 `tests/stdio.rs` 中 11 个无账号子进程样本，逐字节断言 stdout、stderr 和退出码。含 LF 在内的 65,536 字节完整行可以进入 JSON 解码，超过上限或缺 LF 返回 `protocol`。完整行的 JSON 或 UTF-8 损坏返回旧版的 `signing-failed`。多次协议读取共享 stdin，覆盖 CRLF 和紧随首行的同管道回复。7 项 Rust 单测及父进程协议、预约、准备、取消相关的 41 项 Node 测试通过。标准复验命令为 `cargo test --locked --release --manifest-path native/ios-sign/Cargo.toml`。

账号、存储及签装业务随后由 #278 合入，见下节。

## 根助手账号、票据与签装实现（2026-12-03）

[输入边界 #263](https://github.com/MonsterXia/scrcpy-plus/pull/263) 合入 `a08d2267`，最终头 `3f233762` 已通过独立审查、Windows x64 与 macOS arm64 打包 CI。本批接续该输入模块。根据 TS 调用、协议测试、旧构建票据字段和固定依赖的公开 Rust 接口编写账号状态、2FA、团队选择和签装。复核旧实现用于核准存储服务名、认证客户端配置、证书机器名称、阶段事件及错误码。账号、密码、完整号码、token 和 provider 错误文本均不出现在协议诊断中。[调用方](../../src/main/lib/ios-provisioning/helper.ts) · [固定 isideload API](https://github.com/nab138/isideload/tree/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/src) · [根源码及单测](../../native/ios-sign/src/main.rs)

| 验证 | 结果 |
| --- | --- |
| 旧票据与回退 | macOS arm64 使用 Rust 1.95 及只读依赖缓存，仅在两个临时测试构建中以私有临时目录替代系统存储。用候选的保存函数写入合成票据，`38e99a4f` 的原调度器与候选分别完成 7 次 stdio 往返，覆盖读取、过期、授权缺失和重复退出。内存存储单测逐字段比较旧格式和新写入格式，验证无团队时旧票据完整、退出不删除签名私钥或 Anisette 字节。 |
| 协议与错误 | 8 项 Rust 单测通过，包括 2FA 脱敏、四种挑战回复、错误映射和安装许可。与旧二进制分别通过 11 个失败子进程样本，逐字节检查终态及 stderr。生产候选本地编译样本 SHA-256 为 `39c6293cd6ca4603997502e6d66bc0c3f7870a6ba81ed9a79f58f922153e5d5b`。旧构建写入的团队字段保持原形，候选仅返回团队公开字段。 |
| 桌面集成 | 资源缓存、资源验证、父进程协议、预约、取消、续签和账号生命周期的 47 项定向 Node 测试通过。静态复核固定签名库对显式团队、证书额度和扩展配置的处理；实际注册与签名安装仍需专用账号、签名凭据和 iPhone。 |

根生产源码标记 MIT。Cargo 包继续保留当前 AGPL-3.0 声明，历史二进制和各依赖沿用各自声明。回退本业务批可恢复 #263 的原签装业务，无需转换票据。双平台离线重链接随 #211 单列。专用环境的 Apple 登录、真实钥匙串和证书复用、成功安装、拔线恢复及真实七天续签均待验收。
