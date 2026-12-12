# Android 设备端服务交付核验

检查范围是桌面包里的 `android/scrcpy-server`、来源声明、许可原文和 ASAR 内的署名。主机端 USB binding 继续按[分发检查](android-usb-distribution.md)和[重链接记录](android-usb-relink.md)验收。

## 任务 F 交接

2026-12-13，工作树 `a844/scrcpy-harmony`，本地分支 `codex/mit-f-android-runtime`，基线 `10fcf956cfa9c56514207d279e474036fed1626b`。各专题保留复验命令和样本摘要。Windows 只读核对已装 dev.5 及公开 dev.7 EXE 的解包数据，Mac 取 dev.7 arm64 ZIP 在 Windows 检查。未构建同提交的签名安装包。

| 本地提交 | 复核范围 | 未验或待核准 |
| --- | --- | --- |
| `075d4dde` | [Android 服务端重放、标记与重建](#逐文件标记和重建) | 在正式包重验新声明与二进制。 |
| `1a408633` | [Android USB 源码附件](android-usb-relink.md#随包源码和安装检查)和 [HDC 动态库](harmony-native-audit.md#主机-libusb-的声明与替换) | 以锁定 npm 输入和仓内源码 ZIP 复验。未重取两份 libusb 上游全树，GCC 试验未复现 LLVM-MinGW 随包 DLL。待验 Mac 原生重链接、签名和真机。 |
| `448b4f9f` | [StdUtils 的 75 个源码成员、5 份声明、6 个对象和替换试编](nsis-distribution.md#stdutils-和-vc6-对象复核) | 需确认实际 CRT 链接及再分发依据，或核准替换构建并验安装、升级和卸载。 |
| `3ee5ed0a` | [Electron、FFmpeg 和 D3DCompiler](electron-runtime.md#实物源码与替换) | 需确认 SDK 许可及下游条款，或在支持的 Windows 环境完成系统 DLL 回退验收。Mac 签名和替换仍需原生复验。 |

Windows x64 使用 Node 24.24.0 和 npm 11.6.1。按锁安装后执行下列命令。定向 Node 88 项通过、2 项需 POSIX。Python 两组共 18 项通过、2 项跳过。`npm test` 最终应用 2,926 项通过、25 项跳过，Licia 两种模式各通过 606 项、4 项待测。一次全量运行的回环测试出现 `ECONNRESET`，单跑 `test/automation-server.test.cjs` 通过 10 项、跳过 1 项，整套重跑通过。lint、国际化、类型和差异格式检查通过。

```sh
node --test test/android-server-delivery.test.cjs test/android-server-build.test.cjs test/android-usb-sources.test.cjs test/host-libusb.test.cjs test/device-archive-preparation.test.cjs test/build.test.cjs test/release-pack.test.cjs test/electron-runtime.test.cjs test/audit-harmony-native.test.cjs
python -B test/test_electron_runtime.py
python -B test/test_nsis_stdutils.py
npm test
npm run lint
npm run check:types
git diff --check 10fcf956
```

## 逐文件标记和重建

2026-12-13，任务 F，基线 `10fcf956`。直接浅取 [Genymobile 固定提交](https://github.com/Genymobile/scrcpy/tree/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1)。其 `server` 树和首次导入的目录同为 `099dc61507f741708df8fc3637ff6a92d746de5d`。该提交有根 LICENSE，无独立 NOTICE。按 [Apache-2.0 第 4 条](https://www.apache.org/licenses/LICENSE-2.0)保留许可及原署名，在下列文件第二行写明 Scrcpy Plus 的修改或新增内容。替换原空行或注释分隔行，保留脚本首行和 Java 行号。

| 相对上游的变化 | 文件及用途 |
| --- | --- |
| 修改 6 项 | `build_without_gradle.sh` 隔离输出并收集生成类，`Server.java` 关闭连接，`AudioDirectCapture.java` 处理录音失败，`DesktopConnection.java` 清理套接字，`CameraCapture.java` 限制启动等待，`SurfaceEncoder.java` 释放采集资源。 |
| 新增 1 项 | `WorkspaceApps.java` 读取应用面板的元数据。 |

[集中署名](../../vendor/scrcpy-server/ATTRIBUTION.txt)列出完整相对路径。交付脚本从上游和候选逐文件摘要得出变化清单，在补丁重放后的副本检查每个文件的标记及集中清单。新增、修改分开校验，删除须重新审查。缺项、重复、只在文件末尾追加标记均会失败。完整路径和说明写入 `verified.json` 的 `changeNotices`。

Windows x64、Node 24.24.0、npm 11.6.1 按锁安装。[Temurin 17.0.21.1+2](https://github.com/adoptium/temurin17-binaries/releases/tag/jdk-17.0.21.1%2B2)、[Android Platform 35 r02](https://dl.google.com/android/repository/platform-35_r02.zip) 和 [Build Tools 35.0.0](https://dl.google.com/android/repository/build-tools_r35_windows.zip) 对应 [CI 的主版本](../../.github/actions/platform-toolchain/action.yml)。直接构建后，以当前生成器的声明和本机锁定的 USB 输入搭建临时 ASAR，执行[交付核验](#复验命令)。100 个上游文件重放为 101 个，重建 ZIP 与直接构建逐字节相等。另用 JDK 21 和 Android 36 构建的输出不同，复验需保留工具链。

| 项目 | SHA-256 |
| --- | --- |
| 上游树 / 补丁后树 | `3b2e355ffcab2fa8ebe8382c1b8287066511e749b514462ba111bad84f7ff739` / `1b284ebc72bbdda5f1d5749a07742c06351510f5ca473acb23efba124ad488a2` |
| Windows 生成的 server.patch | `223e4f4ec3880e927fe4ae45f73f8155ffa8df8b9566f01de9ddcff403fdca66` |
| 本批 ATTRIBUTION.txt | `bb6b3db267351798c84dfcd88def763c663452127908a750778c11ecb5c4f0ee` |
| scrcpy-server 全部 92,582 字节 | `7209111243f7926c5203481b55fc57a3a7b2fe342899cb4afc530758759f71b1` |

**历史成品。** 按[公开 dev.7 清单](../releases/prereleases.md#v105-dev7)核对 Windows EXE 和 macOS arm64 ZIP，再解开资源目录。两包来自 `889245ceb737c34f9e80354acaf4fe686778d368`。两份服务端均与上表相同，`SOURCE.json` 均为 `cf9b1891…`。ASAR 分别为 `fe01bafc…` 和 `fc5f3f74…`。两包的 LICENSE 仍为首次导入的 `01c12035…`，声明中只有旧 LICENSE 段，均被当前安装检查拒绝。未改写历史包。临时 ASAR 只验证组件装配，仍须对同提交的正式安装目录执行下方全套命令。

### 无安装包时复验源码

按下文先准备 `UPSTREAM`、SDK 与 JDK。在仓库根目录的 Git Bash 中运行。仅为核对服务端，临时 ASAR 只装入实际生成的声明。用 `sha256sum` 将报告的 `rebuiltSha256` 与另行解出的两份历史 `android/scrcpy-server` 比较，保留原安装包检查结果。

```sh
set -e
npm run build:backends
mkdir -p release/android-audit
STAGE=$(mktemp -d release/android-audit/stage-XXXXXXXX)
node --input-type=module - "$STAGE" <<'JS'
import fs from 'node:fs/promises'
import path from 'node:path'
import asar from '@electron/asar'
import { stagePlatformBackends } from './script/platform-backend-resources.mjs'
import { vendorNotices } from './script/lib/vendor-notices.mjs'
import { harmonyNativeNotices } from './script/lib/harmony-native-notices.mjs'
const root = process.cwd()
const stage = path.resolve(process.argv[2])
const input = path.join(stage, 'input')
await fs.mkdir(input)
await stagePlatformBackends('resources', stage)
await fs.writeFile(path.join(input, 'THIRD_PARTY_NOTICES.txt'),
  await vendorNotices(root) + '\n' + await harmonyNativeNotices(root))
await asar.createPackage(input, path.join(stage, 'app.asar'))
JS
node script/check-android-server-delivery.mjs "$STAGE" "$UPSTREAM" release/android-audit
```

## 固定版本的许可与署名

2026-12-12，基线 `c1078a43`。按 [SOURCE.json](../../vendor/scrcpy-server/SOURCE.json) 选择 Genymobile 3.3.3。重新取得[固定提交归档](https://codeload.github.com/Genymobile/scrcpy/tar.gz/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1)，摘要与下方 Windows 记录相同。归档中只有根目录的 LICENSE，未发现独立 NOTICE。上游 `server/` 与首次导入的 100 个文件逐项相同。重放 7 个路径的变更后，101 个文件与基线及工作区对应文件一致，补丁摘要仍为 `52f2f11e…`。

| 材料 | SHA-256 | 用途 |
| --- | --- | --- |
| [3.3.3 LICENSE](https://github.com/Genymobile/scrcpy/blob/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1/LICENSE) | `5e6597827749877cca06765747bf29ed9205ed5021c6aec1ad42373711bcda05` | [仓内 LICENSE](../../vendor/scrcpy-server/LICENSE)、随包 `android/LICENSE` 和 ASAR 同名段均使用这份 Apache-2.0 原文。Git blob 为 `1196b3dae0a3b16c21457f7a923417a3ee6fbc58`。 |
| 首次导入的 LICENSE | `01c12035bf35af37241298dc7ad538eb2a07e5c940437bc6876feeaa9d1951d0` | 第 191 行 Romain Vimont 的年份为 2018–2026，3.3.3 为 2018–2025。这是唯一字节差异。旧副本与 [v4.0](https://github.com/Genymobile/scrcpy/blob/2322868e9e256eb5fce0b3d659ab2a409f29bae1/LICENSE) 相同，无法据此推断首次导入的下载来源。 |
| [ATTRIBUTION.txt](../../vendor/scrcpy-server/ATTRIBUTION.txt) | `e600873f1f7a0db9ac2b587297e1a83d12c798be719fa653e4edba77e7792e18` | 单独保留首次导入的两条署名、两份 Android 开源项目 AIDL 的版权行和本地修改清单。作为 ASAR 独立段收录，保持 `android/` 的三个成员不变。 |

**验证范围。** Windows x64、Node 22.21.1，在干净副本运行 `node --test --test-skip-pattern="the CLI refuses a missing upstream commit" test/android-server-delivery.test.cjs test/android-server-build.test.cjs`，20 项交付测试与 2 项编译器测试通过。对会初始化裸仓库的 CLI 用例，另用缺少上游对象的本地仓库只读验证，命令按预期拒绝且未留下成功报告。

使用合成服务端和真实暂存逻辑验证了缺少署名时安装检查会失败。[共享声明生成器](../../script/lib/vendor-notices.mjs)接入两份材料后，重新用其实际输出与原生声明生成测试 ASAR。`inspectAndroidServer` 通过，`checkUpstream` 对固定归档返回 `licenseIdentical: true`。此轮未编译服务端或验收正式安装包。下一步用干净源码重建并复验 Windows x64 和 macOS arm64 成品。

本批只校正许可来源和交付材料，后续记录见[逐文件标记和重建](#逐文件标记和重建)。

## Windows 源码复验

2026-12-12，主干 `bd2aa676`，Git for Windows 2.51.0。重新下载 Genymobile v3.3.3 对应归档，465,194 字节，SHA-256 为 `6cfeed420b106e8449415c8e9adc2724fcc367f8a25822e3397d17f1195b15c7`。上游 100 个文件与 `5dc17797:vendor/scrcpy-server/server` 逐字节相同。v4.0 的 LICENSE 与当时仓内副本的 Git blob 均为 `3325e9f36a470805cf20e3088d63669bf2a527b9`。

本机直接扫描工作目录会额外计入 `server/.gradle/` 的 12 个忽略文件，113 项摘要检查会失败。本次保留本地缓存，分别用 `git -c core.autocrlf=false archive --format=zip` 导出 `5dc17797:vendor/scrcpy-server` 和 `bd2aa676:vendor/scrcpy-server` 下的 `server` 至临时根的 `upstream` 和 `candidate`。工具仍按精确目录核查，不忽略任何多余文件。

Windows 下 Git 拒绝了 Node 提供的空设备路径。将[核验脚本](../../script/check-android-server-delivery.mjs)的 `GIT_CONFIG_GLOBAL` 改用 Git 识别的 `/dev/null`，不改变用户配置。调用 `replayServerPatch(root)` 和 `checkVendorTree(result.after)`，新增 1 项、修改 6 项，重放后的 101 个文件完全匹配。Windows 补丁 SHA-256 为 `52f2f11e332754907ca2b62f67b95ff355bc4317c30061fe53b2e48ce21235fb`。仅在内存中将补丁第一条 index 行的文件模式从 `100644` 还原为 Git 记录的 `100755`，就得到[此前 macOS 补丁](#本地实物与对照2026-12-12)的 `f1d9566c…`。干净副本使用本次脚本复跑 `node --test test/android-server-delivery.test.cjs`，14 项通过。没有重新编译 Android 服务端或验收安装包。

## 两层检查

1. [安装检查](../../script/check-android-usb-package.mjs)调用[服务端检查](../../script/lib/android-server-delivery.mjs)。在原有成员和内容校验之上，要求 `platform-backends.json` 的 `sourceCommit` 和随包 `SOURCE.json` 指向固定的 Genymobile 修订。随包 LICENSE 和仓内 ATTRIBUTION.txt 各有独立固定摘要，ASAR 中以各自仓内路径为标题的段落必须各出现一次，正文须逐字节一致。日志输出来源、服务端和声明摘要。这一步无需 SDK，不能证明二进制由所列源码构建。
2. [交付核验](../../script/check-android-server-delivery.mjs)从本地 Git 对象导出固定提交。上游 LICENSE 与随包原文不一致时立即失败。核对上游和仓内两棵 `server/` 文件树，生成差异补丁，在独立副本上应用补丁，逐文件复核结果，用现有[构建入口](../../script/build-platform-backends.mjs)和[编译器调用脚本](../../script/lib/android-server-build.mjs)从头构建。复核重建输入的许可和署名、重建输出的 LICENSE，完整 ZIP 字节的 SHA-256 必须与随包服务端一致。失败时退出非零并清理本次输出。此步骤需单独执行。

### 复验命令

在仓库根目录按锁文件安装依赖。准备 Git、与待核对包一致的 JDK 和 Android SDK。本地样本使用 JDK 21，当前 [CI 工具链](../../.github/actions/platform-toolchain/action.yml)使用 JDK 17。首次获取上游对象需要联网，也可以直接指定已有的本地 Git 仓库。

```sh
UPSTREAM=$(mktemp -d)
git init --bare "$UPSTREAM"
git -C "$UPSTREAM" fetch --depth=1 --no-tags https://github.com/Genymobile/scrcpy.git e5e58b1b307d92cbe3432431a9e22cd648f8d4d1
```

将 `APP_RESOURCES` 设为 macOS 的 `.app/Contents/Resources` 或 Windows 的安装目录 `resources`，将 `TARGET` 设为 `darwin-arm64` 或 `win32-x64`。使用本地对象和已安装工具即可离线执行。保存结果的目录须已存在。

```sh
node script/check-android-usb-package.mjs "$APP_RESOURCES" "$TARGET"
mkdir -p release/android-audit
node script/check-android-server-delivery.mjs "$APP_RESOURCES" "$UPSTREAM" release/android-audit
node --test test/android-server-delivery.test.cjs test/android-server-build.test.cjs test/build.test.cjs test/release-pack.test.cjs
```

每次成功产生独立的 `android-server-*/` 目录。将整个目录与目标安装器、安装器摘要和对应仓库提交一起封存。

- `verified.json` 包含两个来源树的逐文件 SHA-256、变化路径、补丁摘要、ASAR 和随包材料摘要、重建结果、构建脚本及 SDK 文件摘要、Node 和 Java 版本。树摘要取相对路径按字典序排列、以正斜杠分隔的路径到文件摘要映射，经 `JSON.stringify` 后计算 SHA-256。忽略空目录和权限位，拒绝链接。升级上游或修改补丁时应重新核对两棵树的差异后更新固定值。
- `upstream/` 保留导出的原始 server 和 LICENSE。`server.patch` 只涉及 `server/`。将 `upstream/server` 复制到空目录下的 `server/`，在包含 `server/` 的父目录执行 `git -c core.autocrlf=false apply -p1 /绝对路径/server.patch` 可独立重放。
- `rebuild/` 包含重放后源码、仓内 SOURCE.json、LICENSE 和 ATTRIBUTION.txt、两个构建脚本及输出。使用相同的 `JAVA_HOME`、`ANDROID_HOME`、`ANDROID_BUILD_TOOLS` 和 `ANDROID_PLATFORM`，进入该目录执行 `node script/build-platform-backends.mjs` 可再编译。JDK、SDK 和桌面安装器需另行保留。

## 来源与差异

[上游 3.3.3 固定提交](https://github.com/Genymobile/scrcpy/tree/e5e58b1b307d92cbe3432431a9e22cd648f8d4d1)的 `server/` Git 树为 `099dc61507f741708df8fc3637ff6a92d746de5d`，与本仓首次导入 `5dc17797` 的同目录相同。当前 101 个常规文件相对上游 100 个文件新增 `WorkspaceApps.java`，修改 `Server.java`、`AudioDirectCapture.java`、`DesktopConnection.java`、`CameraCapture.java`、`SurfaceEncoder.java` 和 `build_without_gradle.sh`。变更来自 `89a3b742` 和 `6cc0f6dd`。桌面构建运行 Node 脚本，未调用该 shell 脚本。

## 本地实物与对照（2026-12-12）

以下为 `e0779695` 基线的历史验证。旧样本随包和 ASAR 内的许可均为首次导入的版本，旧工具记录了 `licenseIdentical: false` 并警告。该样本无法通过当前校验。

macOS 27.2.1 arm64，Node 22.22.3，Git 2.54.0，OpenJDK 21.0.11，Android 35、build-tools 35.0.0。使用已有 `local-master-8a99f671` 构建目录与其中的 `Scrcpy Plus-1.0.5-dev.6-mac-arm64.zip`。该目录标记的提交至本次基线之间，设备端源码和两个编译脚本无差异。本地样本不代表同名公开附件。

| 核对项 | SHA-256 |
| --- | --- |
| 本地 ZIP | `3980c542e5c1757fca0acb5bdb925e176926d9f8358f6c6157f3b97d6e71cb06` |
| app.asar | `48f5422ed305b17b0983977da05381bf39b490ebf60f4b525a656b6629a19af8` |
| THIRD_PARTY_NOTICES.txt | `0e534f9f14e84151d4ac7ff9d17f9410d400f5664c2336ee364bd9483e15c515` |
| 本次生成的 server.patch | `f1d9566c0d7637b3c6826872dff53d5ca658b7bf3b67c66293796489d044a8c3` |
| 随包和重建的 scrcpy-server，92,722 字节 | `13a028e7cff3bebd4399d2a41feec476621dfbcdeb7049c7e70d70ac517738d6` |

构建目录通过 USB 安装检查。从 ZIP 单独解出的 ASAR、`platform-backends.json` 和 `android/` 三个文件与构建目录逐项一致。使用解出的文件独立通过补丁重放和服务端重建。另在临时副本中翻转服务端一个字节并同步重算清单摘要，随包元数据检查仍通过，重建比对拒绝该副本并清理输出。52 项定向回归通过，含合成 ASAR、伪造修订和许可、补丁增删改、错误上游和编译参数夹具。

`npm run lint`、`npm run check:types` 和文档链接检查通过。本机沙箱内 `npm test` 的应用测试 2,478 项通过、339 项失败、6 项跳过，未进入 Licia 两种模式。323 项直接报告本机回环监听权限错误，另有浏览器启动、端口映射、视频和时序等失败。允许回环监听后单独复跑 `node --test test/android-local-server.test.cjs` 通过 8/8。全量结果需在独立 CI 环境核实。

本轮未操作设备，未验证 Windows 原生包、正式签名包、公开附件或跨 JDK 复现。重建差异须在相同工具链下排查，不应放宽为只比较文件名或解压后的单个成员。
