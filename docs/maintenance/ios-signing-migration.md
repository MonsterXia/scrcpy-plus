# iOS 签名与续签组件验收（更新至 2026-12-02）

基线为 master `87e36e54`（#152），[PR #156](https://github.com/MonsterXia/scrcpy-plus/pull/156) 的实现提交为 `f3f5920`。PR #156 补齐 isideload 0.5.2 的 MIT 署名，并从两个 dev.5 安装包、发行构建日志和 Cargo.lock 重建签名器输入清单。根助手 `scrcpy-plus-ios-sign` 0.1.0 仍按 AGPL-3.0 登记。macOS arm64 已完成 apple-codesign-quick 的本地替换库重链接。Windows x64 已从实际 NSIS 安装目录配对并验证离线源码附件，详见下节。下一次正式发行须核对两个公开附件及对应安装包；根助手授权仍待确认。

## 根助手的贡献和授权

| 文件 | 可追溯的来源 | 尚需确认 |
| --- | --- | --- |
| `native/ios-sign/src/main.rs` | `9fa9e7cd` 引入协议、账号、存储、签名和安装。其 197 行保留至基线。`5521612f` 贡献现存 17 行，调整 2FA 挑战字段及 Apple 拒绝凭据的错误映射。两个提交的 Git 作者均为 MonsterXia。 | 请权利人针对该文件和提交给出明确的 MIT 授权及适用署名，说明受雇或委托贡献的权属，以及是否取用了上游示例片段。两份 PR 的说明及讨论记录了实现、验收与历史设备操作授权，未见源代码改授条款。[PR #97](https://github.com/MonsterXia/scrcpy-plus/pull/97) · [PR #104](https://github.com/MonsterXia/scrcpy-plus/pull/104) |
| `Cargo.toml`、`Cargo.lock` | 均来自 `9fa9e7cd`。前者明确声明 AGPL-3.0，后者锁定 388 个包（含根包）。发行标签 `8c6d9b5` 与基线对这两个文件和 `main.rs` 的 blob ID 逐一相同。 | 核对根包改授范围和重新生成元数据的依据。仓库的 `LICENSES/MIT.txt` 另用于已迁移组件，本目录没有将它用于根助手的声明。各依赖仍按各自来源登记。 |

```sh
git log --format='%h %an %s' 87e36e54 -- native/ios-sign
git blame -s 87e36e54 -- native/ios-sign/src/main.rs
git diff --exit-code 8c6d9b5 87e36e54 -- native/ios-sign
```

若拿不到改授权依据，可按下表的私有 stdio 接口独立实现或替换整份 `main.rs`。以调用方、依赖的公开 API 和黑盒结果为输入，保留既有设备绑定、keyring 服务名及键值格式。采用其他签名库时需重验 profile、扩展、团队选择、注册设备及安装应答。原助手仍可在其原许可下用于回退。

## 两个平台实际分发了什么

对照公开附件 SHA-256 后取出 `ios-provisioning/ios-sign[.exe]` 和同目录 `THIRD_PARTY_NOTICES.txt`。发行构建来源为 `8101b7d`，Rust 1.95.0。逐包表列出两个 notices 中一致的许可字段，以及各平台日志中是否出现该版 crate 的 `Compiling` 记录。编译记录包括主机运行的构建依赖和过程宏，最终保留的对象成员仍需链接映射。[发行附件及校验值](../releases/1.0.5-dev.5-evidence.json) · [实际构建日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46350485773) · [388 项对照表](evidence/dev5-ios-sign-inputs.tsv)

| 平台 | 签名器 / notices 的 SHA-256 | 编译和动态链接证据 |
| --- | --- | --- |
| Windows x64 | `3f18e067ad354f3c3665fd1bb440a3668390c7c050ae8bbe3c07d79f8f84abfa` / `7c18e4b53f631e35ec94aee53bdb9b5390427b1fbef017afe546c03e8edf1843` | `x86_64-pc-windows-msvc` 编译 316 个锁定包，含 schannel、native-tls。PE 普通导入 19 个系统或 MSVC/UCRT DLL，延迟导入 0 个，复验脚本列出每个名称。 |
| macOS arm64 | `91ca09feeb863076ad74b838b3a335eeae19bb5488c3d936b4b4e40a9536650e` / `b8312ca05213ae23d2b3d518ff3bc13a50acc35e7203ddfc1ec7a0aacdba8c67` | `aarch64-apple-darwin` 编译 310 个锁定包，含 security-framework、system-configuration。单架构 Mach-O 加载 Security、SystemConfiguration、CoreFoundation、libiconv.2 和 libSystem.B。 |

- **isideload 和 idevice。** 两端均编译 MIT 的 isideload 0.5.2（Git `326e5622`）和 idevice 0.1.68。根包启用 idevice 的 usbmuxd、installation_proxy、afc，isideload 的默认 features 为 install、keyring-storage、tokio-mt。Windows 另启用 reqwest 的 native-tls。[根 manifest](../../native/ios-sign/Cargo.toml) · [固定上游 manifest](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/Cargo.toml)
- **本批修复。** 两端历史 notices 的 isideload 段只有包名、版本、MIT 和仓库地址，全文中 `Copyright (c) 2025 nab138` 出现 0 次。Cargo 子包位于 `isideload/`，LICENSE 位于上游工作区根。构建现将固定提交的完整 LICENSE 写入该包段落，并将原文计入缓存指纹。导入原文的 SHA-256 为 `c6e929e3490b6475e382b4f74aaddd068deb3bf27cca2109821591e692dfcb3b`。生产构建脚本的夹具验证了原文、manifest 哈希、缓存失效和来源变化时的处理。[上游原文](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/LICENSE) · [随构建保存的原件](../../vendor/ios-sign/isideload-0.5.2-LICENSE)
- **apple-codesign-quick 0.1.0。** Cargo.lock 中的路径为根包 → isideload → apple-codesign-quick，固定上游的 `sign.rs` 直接调用该库。两端日志均记录编译，两个可执行文件中均能定位该版本的 `src/macho.rs`、`src/signature.rs`，动态导入表均无此库。证据支持其签名代码已编入两个助手。crates.io 原始归档 SHA-256 与锁文件一致，为 `519defc726db80b8a43836bbd6f69eb606a42783db799716a103436042593f0b`，归档记录的源码修订为 `91fad87099663252dec23e4b5332a8ca979986f4`。归档没有独立 LICENSE，两个 notices 的该包段落只列 LGPL-2.1-or-later 和仓库地址。需针对选用的条款备齐许可原文、对应源码、修改和足以重新链接可执行文件的材料，并试做重新链接，或独立替换这条签名路径。[上游签名调用](https://github.com/nab138/isideload/blob/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/src/sideload/sign.rs) · [固定 crate](https://static.crates.io/crates/apple-codesign-quick/apple-codesign-quick-0.1.0.crate)
- **r-efi 5.3.0 / 6.0.0。** 锁文件与两端 notices 都包含这两个版本，两个目标的实际编译日志都没有它们。声明为 `MIT OR Apache-2.0 OR LGPL-2.1-or-later`。最终链接验收按目标、features 和对象映射逐项核对。

## 发行构建的重链接附件

[#199](https://github.com/MonsterXia/scrcpy-plus/pull/199) 合入 `387701b9` 后，两个平台的 Release Build 从锁文件运行 `cargo vendor`，以同一份完整源码、实际 host target 和 Rust 1.95.0 离线构建打包用助手。发行入口在两个平台现有的安装烟测中，从本次安装目录取回 signer 和 notices。Windows 比对 signer 字节；macOS 对两个 Mach-O 临时副本移除旧签名，再用相同标识加无时间戳的 ad-hoc 签名，逐字节比对。仅移除签名会留下不同的 `__LINKEDIT.vmsize`。源码附件内的 `build-info.json` 记录 Git 提交、锁文件、打包前及安装后助手、安装包和 notices 的 SHA-256，并附原始链接映射、rustc 报告的最终链接命令、Cargo feature 树、许可和离线构建入口。

Release Build 分别上传 `ios-sign-relink-x86_64-pc-windows-msvc.tar.gz` 和 `ios-sign-relink-aarch64-apple-darwin.tar.gz`，由发行维护者随同一次构建的安装包交付。CI 从附件重新解包到新目录，用空 Cargo 缓存替换签名库的一条诊断文本，离线编译，核对标记并以未知 op 验证协议退出。接收者可按[附件说明](../../script/ios-sign/README.md)修改库后重建；编译器、平台 SDK 和 C 工具链由接收者提供。

本地验证使用 macOS arm64、Rust/Cargo 1.95.0 和 SDK 27.2，安装目录与安装包用夹具提供。Windows x64 的真实 MSVC 构建、NSIS 安装、附件解包、空缓存替换库编译及协议检查已通过，源码附件 SHA-256 为 `8e43517f4133e98b9bd3b4b9d3e5efe65849c7d4e2f281cdd431edb17db082b2`。[Windows 验收日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845662229/job/143341512165) · [双平台 PR 与最终检查](https://github.com/MonsterXia/scrcpy-plus/pull/211)

正式 Developer ID 签名包及公开附件的配对待下一次授权发行后读回复验。根助手授权、设备签装和真实七天续签仍开放。

## 签名库的随包许可原文

资源构建将 LGPL 2.1 全文写入 `THIRD_PARTY_NOTICES.txt` 的 apple-codesign-quick 0.1.0 段，并保留 crate 声明的 `LGPL-2.1-or-later`。原文字节计入资源缓存指纹。复验命令 `node --test test/ios-build-cache.test.cjs` 使用生产构建脚本核对全文及来源变化后的处理。历史 dev.5 制品仍按上表登记；下一次发行须从两个安装包提取新 notices 比对。[GNU 原文](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.txt) · [随包副本](../../vendor/ios-sign/LGPL-2.1.txt)

## macOS arm64 替换签名库后重新链接（2026-12-02）

在基线 `0a0c8667` 的独立工作树上，用 Rust/Cargo 1.95.0、Apple clang 21.0.0、ld-27106.1、macOS SDK 27.2 重建 `aarch64-apple-darwin` 助手。与发行构建提交 `8101b7d` 比对，`native/ios-sign` 的 Git tree 同为 `47ff0ba67e656b4ea465e83f8dd0c088f3d6de1d`。本次在全新 target 目录显式选择架构、设置最低系统版本 11.0 并生成链接映射。

| 取证位置 | 本次观测 |
| --- | --- |
| Cargo 与 rustc | `cargo tree -e features -i` 显示 isideload 请求 apple-codesign-quick 的 default。该 crate 没有声明命名 feature，实际 rustc 参数含 `--check-cfg 'cfg(feature, values())'`，没有启用任何 `--cfg feature=…`。release 使用 `-C opt-level=3 -C embed-bitcode=no -C strip=symbols`。 |
| 最终链接 | clang 收到 18 个显式 `.o`、283 个 `.rlib`（含 Rust 标准库）、`-arch arm64`、`-mmacosx-version-min=11.0.0` 和 `-Wl,-dead_strip`。原始映射中 `libapple_codesign_quick-86c8f1dc0b7f317a.rlib` 的 16 个成员各有符号保留；例如成员 [222] 的 `macho::sign_macho_file` 在 live 区，同成员的独立 `sign_macho_data` 符号列入 dead-stripped 区。 |
| 替换库 | 只在 crate 源码副本的 `src/macho.rs` 修改一条错误消息。复用原编译参数生成新 rlib，复用原助手对象、其他库和链接顺序生成第二个 Mach-O。原库 SHA-256 为 `f062d52def58ddc05672fb39e4e107d22281180ec73fb51045251a201cc88bf1`，替换库为 `98c15080045030dfb3767c0abf293cddcc4599265f118a1c4f65680dde4762a0`。 |
| 验收结果 | 本次初建助手 SHA-256 为 `2a05da195bc9e1c243e71a85dbc7ea89c019043480803371b0f2b9c311a6849c`，重链接后为 `fd1490384d565c3e18b6eba9d9a99649a38e2d383fe5e93dd8e829f2f319bff3`。仅后者含新诊断标记。两者对未知 op 均输出一行 `{"error":"protocol"}`，退出 1，stderr 为空。 |

摘要标识本次本地样本。复验以成员归属、诊断标记和协议应答为准，临时目录及 SDK 等输入可能改变摘要。演练依赖本机的 Rust sysroot、Cargo 缓存、target 目录及系统 SDK。发行时仍须封存与实际交付助手对应的输入和命令，整理许可原文、源码及修改，在干净环境验证交付材料。Windows MSVC 的最终链接和替换库演练、根助手授权及设备验收仍开放。

<details>
<summary>在 macOS arm64 独立工作树复验</summary>

从仓库根目录用 Bash 执行，需 rustup 的 1.95 工具链、Apple 命令行工具、Python 3，以及锁定依赖的本机 Cargo 缓存。首次缺依赖时可先运行 `cargo fetch --locked --manifest-path native/ios-sign/Cargo.toml`。每次使用新的临时目录；其中 `crate.json`、`link.json` 保留实际参数，`objects/` 保存 rustc 链接后会清理的输入，两个 `.map` 文件可查看符号和对象的对应关系。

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

实现与回退边界见[原助手](../../native/ios-sign/src/main.rs)、[子进程及安装预约](../../src/main/lib/ios-provisioning/helper.ts)、[准备与续签](../../src/main/lib/ios-provisioning/manager.ts)和[协议解析](../../src/main/lib/ios-provisioning/protocol.ts)。本批运行 Windows 历史 EXE，以未知 op、无效 scope、缺 IPA、非法团队、缺换行和超长行六个公开合成输入分别启动进程，六次均仅输出 `{"error":"protocol"}`、退出 1、stderr 为空，均在访问账号/设备前结束。

## 复验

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

## 关闭条件与回退

1. 取得覆盖所列源码的授权，或验收独立替换。按两个 Rust target 保存 features、编译器和实际链接器参数、对象映射、最终已签名制品哈希，演练适用的源码与重新链接交付。逐供应方核对仍缺的 notices。
2. 在 Windows x64 和 macOS arm64 的干净构建中复核新 notices 原文和 manifest，再从各自最终安装包中提取比对。使用专用账号和 iPhone 验证登录/2FA、团队与证书复用、首次安装、安装拒绝或拔线后重连、真实七天窗口的续签和旧绑定回退。历史 macOS 的受控时钟真机续签及重启恢复见[桌面准备记录](ios-desktop-provisioning.md)和 [PR #97](https://github.com/MonsterXia/scrcpy-plus/pull/97)。
3. 回退本候选的实现提交可恢复原 notices 生成路径，旧包会再次缺少 isideload 原文。该回退无需迁移设备绑定、钥匙串或手机上的 Runner。整体发包和三份同源制品联验由集成批次登记。

## 根助手的 stdin 输入边界

基线 `38e99a4f`。根据桌面父进程、协议验证器、本页历史 Windows 样本和本地旧助手的黑盒结果，独立编写 `main.rs` 中的 `input` 模块，按仓库 MIT 正文提供。根 crate 及其余代码继续使用现有声明。保留单一生产源码入口，使既有资源构建指纹覆盖每处变更。该批可整批回退，无需变更用户票据或设备绑定。

macOS arm64 上，旧助手 SHA-256 为 `cdc76d99bf2d05b8a226ff4c69caaef5664a23920960e200181aba74026fcae6`。用 Rust 1.95 从只读 release 依赖缓存编译候选根包。两者分别通过 `tests/stdio.rs` 中 11 个无账号子进程样本，逐字节断言 stdout、stderr 和退出码。含 LF 在内的 65,536 字节完整行可以进入 JSON 解码，超过上限或缺 LF 返回 `protocol`。完整行的 JSON 或 UTF-8 损坏返回旧版的 `signing-failed`。多次协议读取共享 stdin，覆盖 CRLF 和紧随首行的同管道回复。7 项 Rust 单测及父进程协议、预约、准备、取消相关的 41 项 Node 测试通过。标准复验命令为 `cargo test --locked --release --manifest-path native/ios-sign/Cargo.toml`。

下一批核对账号、存储及签装业务的独立来源。双平台发行材料按 #211 联验；专用账号、证书复用、真机安装及真实七天续签仍待验收。

## 根助手账号、票据与签装实现（2026-12-03）

[输入边界 #263](https://github.com/MonsterXia/scrcpy-plus/pull/263) 合入 `a08d2267`，最终头 `3f233762` 已通过独立审查、Windows x64 与 macOS arm64 打包 CI。本批接续该输入模块。根据 TS 调用、协议测试、旧构建票据字段和固定依赖的公开 Rust 接口编写账号状态、2FA、团队选择和签装。复核旧实现用于核准存储服务名、认证客户端配置、证书机器名称、阶段事件及错误码。账号、密码、完整号码、token 和 provider 错误文本均不出现在协议诊断中。[调用方](../../src/main/lib/ios-provisioning/helper.ts) · [固定 isideload API](https://github.com/nab138/isideload/tree/326e56229d0727cb6e7b34c8cf03e37e2cd3e17d/isideload/src) · [根源码及单测](../../native/ios-sign/src/main.rs)

| 验证 | 结果 |
| --- | --- |
| 旧票据与回退 | macOS arm64 使用 Rust 1.95 及只读依赖缓存，仅在两个临时测试构建中以私有临时目录替代系统存储。用候选的保存函数写入合成票据，`38e99a4f` 的原调度器与候选分别完成 7 次 stdio 往返，覆盖读取、过期、授权缺失和重复退出。内存存储单测逐字段比较旧格式和新写入格式，验证无团队时旧票据完整、退出不删除签名私钥或 Anisette 字节。 |
| 协议与错误 | 8 项 Rust 单测通过，包括 2FA 脱敏、四种挑战回复、错误映射和安装许可。与旧二进制分别通过 11 个失败子进程样本，逐字节检查终态及 stderr。生产候选本地编译样本 SHA-256 为 `39c6293cd6ca4603997502e6d66bc0c3f7870a6ba81ed9a79f58f922153e5d5b`。旧构建写入的团队字段保持原形，候选仅返回团队公开字段。 |
| 桌面集成 | 资源缓存、资源验证、父进程协议、预约、取消、续签和账号生命周期的 47 项定向 Node 测试通过。静态复核固定签名库对显式团队、证书额度和扩展配置的处理；实际注册与签名安装仍需专用账号、签名凭据和 iPhone。 |

根生产源码标记 MIT。Cargo 包继续保留当前 AGPL-3.0 声明，历史二进制和各依赖沿用各自声明。回退本业务批可恢复 #263 的原签装业务，无需转换票据。双平台离线重链接随 #211 单列。专用环境的 Apple 登录、真实钥匙串和证书复用、成功安装、拔线恢复及真实七天续签均待验收。
