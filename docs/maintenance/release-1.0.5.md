# Scrcpy Plus 1.0.5 正式包验收

2026-12-18，验收范围为 Windows x64、macOS arm64 和独立 CLI/MCP。已发布为 [v1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5)。见[正式发布与线上复核](#正式发布与线上复核)、[发行说明](../releases/1.0.5.md)和[桌面 MIT 发行清单](mit-runbook.md#mit-发行收口)。

## 主干重新验收

2026-12-18，使用包含[布局修复](https://github.com/MonsterXia/scrcpy-plus/pull/383)、[日志管道修复](https://github.com/MonsterXia/scrcpy-plus/pull/385)和[鸿蒙恢复及停止修复](https://github.com/MonsterXia/scrcpy-plus/pull/386)的主干 [`eed06e2d`](https://github.com/MonsterXia/scrcpy-plus/commit/eed06e2d473c0bb18cb47a994081af766b90887e)。[正式构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193)、[附加 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227724771)和[原位升级](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50230208111)均通过，三组运行的提交与分支相同。下文保留 `7c354bc6` 的历史记录，两次构建的文件不可混用。

### 签名与本地验收

- [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193/job/154910326485) 应用与 DMG 的 Developer ID 签名、公证、安装启动和临时钥匙串清理通过。本机对 DMG、安装副本和更新 ZIP 中的应用复核签名时间戳、团队、已装订票据和 Gatekeeper。两份应用的 CDHash 一致，331 个文件及链接逐项一致，两个原生模块验签通过。正式包 USB 重链接探针也已通过。
- [Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193/job/154910326422) 的安装、启动和卸载在托管运行器通过。安装器 Authenticode 为 `NotSigned`。本机复核 NSIS 负载。没有 Windows 实机结果。
- 核对三个 Actions 归档及 14 份原始附件，另在本机生成 `release-validation.json` 和 `SHA256SUMS.txt`，15 项校验值全部一致。更新元数据、大小和 SHA-512 匹配。Mac 的两份 blockmap 逐字节一致，Windows 的 blockmap 仅 gzip 头的操作系统字节不同，解压后 6,319 块一致。
- 两平台 ASAR 的许可及署名、WDA 和签名器源码包均通过检查。两个签名器源码包各核对 223 项输入，托管作业均完成离线重建。CLI/MCP 两个入口与本地构建一致。WDA.ipa 的 SHA-256 为 `241e26e58c8db58cc63caa938a868576ad7a86540ef7011e4561b789c25badf2`。
- 附加 CI 单独覆盖 dev.5 升级、两平台 USB 重链接及 Windows 中文界面。另从同一提交导出源码，在隔离目录重建主进程、预加载和渲染层，桌面模拟回归四组 47 步与清理通过。

完整摘要见[公开附件](#公开附件)。

### 升级链路

[dev.7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352) 与本轮 1.0.5 安装器的摘要分别与公开清单和新构建回执一致。[Windows](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50230208111/job/154918194560) 和 [Mac](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50230208111/job/154918194769) 都在原位置升级。[升级脚本](../../script/check-plus-packaged-update.mjs#L360-L366)已断言语言、主题和 Beta 选择保留。每份报告 11 个场景均通过，包含稳定版、Beta、离线、取消、恢复及下载失败后重试。

本机以隔离的 dev.7 Mac 客户端通过回环地址获取本轮更新元数据和真实 ZIP。缓存摘要一致，出现「重启并安装」后选稍后安装。另用正式源码的下载器对 EXE、ZIP 分别验证 8 MiB 续传、HTTP 503 重试、完整校验及损坏一字节时拒收和清理。发布前，公开稳定版与预发布渠道分别为 1.0.4 和 1.0.5-dev.7，两平台均未向 1.0.5 提供降级。发布后的结果见[公开更新检查](#公开更新检查)。

### 普通窗口自动恢复与停止

在 macOS 上使用从正式 DMG 复制的应用和本轮 CLI/MCP，通过真实设备行启动鸿蒙投屏。仅操作项目的 SP Check。恢复过程中只观察 USB、会话和原窗口，未发送投屏请求、刷新设备或点重试。下列时间为采样值。

1. 初次测试在窗口可见前检查失败，未执行拔插。桌面正常退出后另行核实本次安装记录、前台、包名、版本、空闲状态，卸载样本并核对清单。后续脚本等待真实窗口可见。
2. 首次实际拔插，USB 首次接回约 4.3 秒后再次消失，最后接回约 10 秒后自动显示新帧。脚本要求恢复后仍为 JPEG，未通过编码检查。跳过点击，执行界面停止并观察 15.8 秒，清理通过。
3. 复测时连续读取工具栏编码。起始四次均为 JPEG。保持 USB 模式框不动，接回约 9.7 秒后出现新画面。随后选「传输文件」，USB 再次消失约 0.9 秒，重新枚举约 13.4 秒后再次呈现。原窗口、WebContents 和桌面进程未变，连接代次从 1 变为 3。工具栏连续四次显示 H.264。确认稳定后加入已有会话，帧序号从 39 增至 60，原测试进程的点击计数从 0 增至 1。释放观察租约后投屏仍在。
4. 点击真实停止按钮后约 98 毫秒，窗口消失、会话已停止且无租约。15.7 秒后仍为空闲，亮屏心跳已停，无新增清理告警。点击后约 0.89 秒记录到原生视频资源清理完成。一条原本活跃的回环连接仍在，约 10.1 秒内接收增量为零。匿名统计无法确定它是否承载视频。样本卸载、两份应用清单核对与桌面退出通过。

两次 USB 消失时，桌面均记录旧采集无法确认停止。连接恢复和用户主动停止时未新增此告警。普通窗口异步清理没有独立的设备停止回执日志。以上结果仅证明原窗口续播、交互及可观察的停止行为，首次恢复后未满足 JPEG 编码断言的记录仍保留。

### 三机真机回归

使用本轮 macOS 正式安装副本、随包 CLI/MCP、独立测试配置和三台 USB 测试机。鸿蒙为本轮另行确认的测试机。沿用原绑定与开发证书覆盖安装一次本轮 WDA。除 WDA 外仅对 SP Check 做应用操作。运行[原版脚本](../../test/device-regression/README.md)，按 Android、iPhone、鸿蒙依次加入，反序退出。37 步通过，1 步跳过，正常完成清理。

- Android 和鸿蒙安装、写标记、升级保留数据、清数据、取帧点按及 CLI/MCP 离线 WebView 通过。Android 概览通过，设备不支持单独清缓存，跳过该项。鸿蒙单独清缓存、五向遥控及卸载后面板刷新通过。
- iPhone 双向横屏及回正、横屏点按、滑动和滚动通过。系统界面遮挡时暂停输入，操作者处理后核对原进程，文字内容摘要、退格、回车和 Tab 检查通过。
- 两机与三机分别从独立和合并切回并排，即时和 1.1 秒后的状态、窗口位置及各路取帧均通过。三机并发时首先释放鸿蒙，整个步骤 203 毫秒。主进程记录 `close.request`、`close.queue-enter`、亮屏心跳停止和 `close.confirmed`，请求到确认相隔 44 毫秒。脚本未重复发送释放，也未出现结果未知。未人为丢弃设备的停止回执。
- 三台均已卸载样本，完整清单和用户应用清单均恢复，租约归零，桌面正常退出。iPhone 在控制和音视频会话归零后仍保留系统共享，由操作者停止，复核广播空闲。

### 自动化脚本重投

单独运行 `--platform harmony --run --replug`，原脚本 17 步和清理均通过。实测拔线及选择「传输文件」各触发一次 USB 消失。脚本遇到原测试页暂不可读后继续等待，确认稳定连接及两次原页面可见，才在同一桌面进程重新申请投屏。工具栏前后均确认 JPEG，新会话的取帧和单次点击通过。拔插步骤共 81 秒，包含等待操作者、USB 重连、页面复核及重新投屏。该时长不能当作普通窗口的自动恢复耗时。

重投后的释放步骤耗时 210 毫秒，后端从请求到确认 49 毫秒。仅在拔线时出现一次旧采集清理告警，主动停止时没有新告警。MCP 卸载、应用面板刷新、两份清单核对和无剩余租约检查通过。桌面正常退出。

## 正式发布与线上复核

2026-12-18 13:53:57（UTC+8），[v1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) 以正式版公开并设为 Latest，Release ID 为 `487449665`。保留 [v1.0.4](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.4) 和 [dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) 的原有发布类型。完成公开下载复核及双平台在线验收后，已释放发布锁并确认锁分支消失。

[验收文档 PR #387](https://github.com/MonsterXia/scrcpy-plus/pull/387) 的提交 [`6fa9d63a`](https://github.com/MonsterXia/scrcpy-plus/commit/6fa9d63a8137b794d0314f3e1223bec7bce1fcd8) 通过 [Codex 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/387#issuecomment-7831566928)和 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50234613015)，合入 [`bd031a15`](https://github.com/MonsterXia/scrcpy-plus/commit/bd031a150773107f04ed4d67c12fb965835bd4fb) 后[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50235106584) 通过。此次合入仅更新文档。[标签](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5)指向已构建并验收的 [`eed06e2d473c0bb18cb47a994081af766b90887e`](https://github.com/MonsterXia/scrcpy-plus/commit/eed06e2d473c0bb18cb47a994081af766b90887e)。

### 公开更新检查

- 在 dev.7 和 1.0.5 各自的源码上运行[更新源检查](../../script/check-release-source.mjs)。Windows x64、macOS arm64 分别检查稳定和 Beta 两种设置，8 个场景均返回 1.0.5。dev.7 能发现更新，1.0.5 无重复更新。
- [首次运行](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50235792779)误用了发布前的预期版本，Mac 等待旧提示超时。将两项预期均改为 1.0.5 后，[双平台安装验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50236119252)通过。运行脚本来自 `bd031a15`，使用与发布前相同的 dev.7 和 1.0.5 构建。两份报告中的安装器来源和 SHA-256 分别与 dev.7 清单和本次正式成品一致。
- 每个平台均通过 11 个场景。旧版在稳定、Beta 和恢复联网时均发现更新，发布页链接指向 v1.0.5。原位升级使用构建归档中的安装器。失败重试使用本地模拟服务，本轮未从公开更新入口执行「重启并安装」。

### 公开附件

14 份构建附件加上两份本地生成的验收及校验文件，共 554,171,804 字节。草稿与公开后分别下载核对全部 16 份文件，附件 ID、大小和 SHA-256 一致。[校验清单](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/SHA256SUMS.txt)覆盖其余 15 项，清单本身的摘要列在下表。

| 附件 | GitHub ID | 字节 | SHA-256 |
| --- | ---: | ---: | --- |
| [`Scrcpy-Plus-1.0.5-win-x64.exe`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-win-x64.exe) | 899593214 | 131976978 | `81eb535cbbd592267a71a42d078f90d8e6ea97b77da24f9d010cafc1411d536c` |
| [`Scrcpy-Plus-1.0.5-mac-arm64.dmg`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.dmg) | 899593211 | 145345652 | `2692c439317c1e4a82e088e3bec07f5dcb2ae700883fb8d8391d4096b5571aa8` |
| [`Scrcpy-Plus-1.0.5-mac-arm64.zip`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.zip) | 899593215 | 146088160 | `17cbcb86050b77f15e7059f5102b53bebe94c4d21cde2883166645420b4d6444` |
| [`scrcpy-plus-cli-1.0.5.tgz`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/scrcpy-plus-cli-1.0.5.tgz) | 899596543 | 148350 | `fecd25cb1352d408c37df7e6d77fa9a518fd385a8f388d55858cb55aac8d8851` |
| [`SHA256SUMS.txt`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/SHA256SUMS.txt) | 899596747 | 1460 | `8820a32da9269857e95968aa07dd2653f60b278f8bc041695e789ca0f667641f` |
| [`Scrcpy-Plus-1.0.5-mac-arm64.dmg.blockmap`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.dmg.blockmap) | 899596423 | 152723 | `59bc804ebae1dd47851b2c72cde495cc0414716aa7511f6e735fb779758b8496` |
| [`Scrcpy-Plus-1.0.5-mac-arm64.zip.blockmap`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-mac-arm64.zip.blockmap) | 899596175 | 153098 | `d1c7c6c34e048930c6557dba606e54a14610468b2cdd18e21972fe8d1da9b66d` |
| [`Scrcpy-Plus-1.0.5-win-x64.exe.blockmap`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/Scrcpy-Plus-1.0.5-win-x64.exe.blockmap) | 899596599 | 138376 | `7372db706a79be3fe65524074b9f421ec43b3f28259ec7e984359820cd04b2d2` |
| [`ios-sign-relink-aarch64-apple-darwin.tar.gz`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/ios-sign-relink-aarch64-apple-darwin.tar.gz) | 899593212 | 65432116 | `a348d8b789409a711903fad48e96b98088f05f8dfb0b51c02d98dae3633a30c3` |
| [`ios-sign-relink-x86_64-pc-windows-msvc.tar.gz`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/ios-sign-relink-x86_64-pc-windows-msvc.tar.gz) | 899595533 | 64725886 | `e0226139ae360a02519bfa7fa7f9edafc16d6e32af1096a03fc1f258c62b9cb9` |
| [`latest-mac.yml`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/latest-mac.yml) | 899596898 | 521 | `bb2bd9a88b696d80f369d5702ad18e0583660fdc56fc1bdbca9937886e2521b8` |
| [`latest.yml`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/latest.yml) | 899597182 | 355 | `43569ebac53f0133136fe9fd08f69da7a6366df6bb4abd4b7c7f5e810fa74f7d` |
| [`release-validation.json`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/release-validation.json) | 899596680 | 6590 | `7f7310ac865fc973a03908202b8ee325093ed1da3af7c08190c056d1f3628d27` |
| [`verification-mac-arm64.json`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/verification-mac-arm64.json) | 899596787 | 964 | `2783a752e9b52c3c4b8d3e753121155099b753baa363087829e45acbfbcfe2f9` |
| [`verification-notary-mac-arm64.json`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/verification-notary-mac-arm64.json) | 899597186 | 111 | `c9df784a6db8121ab56a11a64d903a375b6f27cd645643ced8b01b633e7911d3` |
| [`verification-win-x64.json`](https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/verification-win-x64.json) | 899596913 | 464 | `99ef7fcc8b5f38123c60d500243fd8116f1154feb6a5e4df3ffe16341be2e425` |

## 构建来源

以下保留首轮 `7c354bc6` 及其修复验证的记录。正式版数据见[主干重新验收](#主干重新验收)。

- [#381](https://github.com/MonsterXia/scrcpy-plus/pull/381) 的最终提交 [`c452a418`](https://github.com/MonsterXia/scrcpy-plus/commit/c452a4189ff0c7b0dcaace60816ab50d5c946713) 通过 [Codex 独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/381#issuecomment-7806194153)和 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50054708922)。合并提交 [`7c354bc6`](https://github.com/MonsterXia/scrcpy-plus/commit/7c354bc6cb1f3edd5e7d280135c976b527f12a36) 的 Git 树与审查提交相同，[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195354873) 通过。
- [Release Build 50195517284](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284) 在 `master` 上手动触发。两平台使用同一份 [WDA.ipa](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284/job/154803510895)。本机复核 IPA 结构、品牌图标、测试库和 [XCTRunner 摘要](wda-apple-materials.md#xctrunner-项目方确认)，WDA.ipa 的 SHA-256 为 `c6a11123b5d176173455a6d5b5f6832edee7a902f66454da9af49962d2ced523`。
- 从合并提交导出独立目录，依次运行 `npm ci`、`npm run init`、`npm run build` 和 `npm run verify:desktop`。环境检查、外观设置、设备概览、投屏窗口四组共 47 步及清理通过。这组使用隔离桌面与模拟输入。

## 同一提交的发布材料

本机按 GitHub Actions 归档摘要和合并提交核对两个平台的原始产物。按 dev.7 的命名方式在本机暂存 14 项原始文件，安装包名称中的空格替换为连字符。另生成 `release-validation.json` 和 `SHA256SUMS.txt`，复算清单中的 15 项均一致。此处的摘要仅对应本次构建。重新构建、重新签名或改动附件后需重新验收。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `Scrcpy-Plus-1.0.5-win-x64.exe` | 131979740 | `3d8e484fbcd6accc7eb51f34cdc189823abcf2bc3f0f6539295bf9a9fe5ed5e9` |
| `Scrcpy-Plus-1.0.5-mac-arm64.dmg` | 145338555 | `a5520e27a6bb3ce29d0d32315fdd182c3eb5e549efcfa52a2d74d87b3dc575c1` |
| `Scrcpy-Plus-1.0.5-mac-arm64.zip` | 146087688 | `92d589c51411fbc32c4924002acf044160e0785cc95c6c0ef961808911e34bd0` |
| `scrcpy-plus-cli-1.0.5.tgz` | 148350 | `fecd25cb1352d408c37df7e6d77fa9a518fd385a8f388d55858cb55aac8d8851` |

[macOS 正式作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284/job/154805073551)通过应用和 DMG 签名、公证、信任检查、安装启动、更新元数据校验与签名器源码离线重建。作业完成后已删除临时钥匙串。本机只读挂载 DMG，复制应用后卸载镜像。DMG、安装副本和更新 ZIP 中的应用均通过 Developer ID、签名时间戳、团队一致性、已装订票据及 Gatekeeper 检查。两份应用的 CDHash 相同，425 个路径逐一比对内容、可执行位与符号链接目标。两份 blockmap 逐字节重建一致。

[Windows 正式作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284/job/154805073573)通过安装、启动、卸载和签名器离线重建。安装器 Authenticode 为 `NotSigned`。本机按构建回执核对 NSIS 安装和卸载程序的插件及负载。Mac 重建的 EXE blockmap 与原文件只在 gzip 头的操作系统字节不同，分别为 19 和 10。解压后的 6,318 个分块及校验值逐字节一致，覆盖完整 EXE。保留 Windows 原件。

两平台的更新元数据均匹配版本、文件名、字节数和 SHA-512。复核 ASAR 与解包成员，Windows 共 227 个文件、其中 156 个解包，Mac 共 228 个文件、其中 157 个解包。桌面 MIT 正文、#87 和 #109 署名、Echo 署名和 AGPL 正文以及 WDA 均一致。两个 `ios-sign-relink` 源码包分别与安装包、签名器、锁文件、223 项源码输入和声明配对。独立 CLI 包通过[输入与声明检查](../../script/check-cli-notices.mjs)，两个入口与本机重建一致。

## 升级与更新

升级输入固定为 [dev.7 构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352) 与本次 1.0.5 构建。旧版 Scrcpy Harmony 1.0.4 的用户需要手动安装，旧配置不自动迁移。

[主干验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50198769511)中 macOS 通过，Windows 在 NSIS 返回 1 后超时取消，作业清理时仍有 HDC 进程。[dev.7 验收脚本](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50201678117)及 [#382 的验收脚本](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203921269)均通过两平台原位升级。Windows 托管机在旧版退出后用随包 HDC 释放文件。复核全部五份成功报告，安装器的提交和 SHA-256 与两版构建回执相符。新旧版本共用测试配置，升级后保留 Beta 选择。稳定版、Beta、离线、取消、恢复及模拟下载失败重试和发布页跳转均符合预期。

[主干附加检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50196700072)两次在 Mac 重链接时读到旧绑定。复现了 make 对同一秒内文件时间戳的判断问题。[#382](https://github.com/MonsterXia/scrcpy-plus/pull/382) 在探针的临时目录删除对应对象、静态库和绑定后重新构建。Mac 正式签名版实测标记从 0 变为 1，五个 C++ 对象摘要保持一致。该分支的[双平台附加 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203901202)也通过 dev.5 升级、USB 重链接、离线签名器重建及 Windows 中文界面检查。附加 CI 使用分支预检包。

本机使用 [ReleaseProvider 检查](../../script/check-release-source.mjs)查询公开渠道。Windows 和 macOS 的稳定版本均为 `1.0.4`，打开预发布后均为 `1.0.5-dev.7`，四种组合都未向 1.0.5 提供降级。

本机另用已验签的公开 dev.7 Mac 客户端、独立用户目录和独立缓存，在本机回环地址模拟发布列表。使用真实 `latest-mac.yml` 和正式更新 ZIP，下载后复算缓存的 SHA-512，确认界面出现「重启并安装」后退出。未点击该按钮。对 1.0.5 的[分段下载器](../../src/main/lib/updateDownload.ts)分别提供原始 EXE 和 ZIP，两个场景都在取消后复用 8 MiB 已下载内容、重试 HTTP 503、合并并通过校验。另一次各修改一个响应字节，两个文件都因摘要错误被拒收并清理。

## 正式包真机回归

主机为 macOS arm64。使用从签名 DMG 复制的应用、随本次构建交付的 CLI/MCP、独立测试配置和 USB 测试机。除按原绑定覆盖安装一次 WDA 外，应用增删和输入仅使用本轮 SP Check。用例和清理要求见[真机回归指南](../../test/device-regression/README.md)。Windows 使用 GitHub 托管运行器，未做 Windows 实机验证。

- Android 单机通过 15 步。安装、标记写入、升级保留数据、清数据、投屏、点击、离线 WebView、概览、卸载与清单核对均通过。该设备不支持单独清缓存，跳过 1 步。
- 鸿蒙通过安装、升级、清缓存和数据、投屏点按、离线 WebView 与遥控操作。与 iPhone 并排及 USB 拔插的结果见下文。
- iPhone 沿用原绑定和开发签名，覆盖安装本轮 WDA 一次。首次启动在手机确认自动化授权后成功。双向横屏、回正、滚动、文本与按键均通过。系统提示遮挡时等待操作者处理，随后核对原应用和进程再继续输入。

### 鸿蒙 USB 模式切换

前两次拔插均检测到旧投屏结束。目标刚上线时，第一次前台查询报 `NOT_FOUND`，第二次前台查询成功，读取界面报 `UNAVAILABLE`，随后目标再次消失。自动清理遇到断线。恢复后核对设备、样本身份和空闲状态，补做卸载并核对清单。第三次延后点选 USB 模式，连续六次能读到前台进程，读取界面时仍缺少测试页标记。脚本停止输入并清理。

对照时用 macOS USB 设备树和随包 HDC 分别采样。插回后保留选择框。约 76 秒后，操作者在保持接线的情况下选「传输文件」。系统记录到第二次 USB 消失和重新枚举，设备树条目及产品标识均变化。USB 两个采样点相隔 803 毫秒，HDC 从缺失到重新就绪相隔 2,016 毫秒。上述时长受采样间隔影响。首次上线后仍须等设备稳定并核实原测试页可见。

另一次对照在观察时限内未记录到完整拔插，清理通过。记录到上述二次枚举的对照中，测试驱动曾中断。遗留的原桌面进程在切换模式前已出现设备枚举超时，切换后两次健康检查失败。正常退出和终止信号均无效，核对身份后强制结束该实例。重新启动同一签名包后，新帧、单次点按、卸载和两份应用清单核对通过。本次中断未能验证原进程内重投。

桌面卡住时，主线程 1,432 个采样中有 1,142 个涉及未捕获异常处理及写日志。另用 Node 加载同版终端日志模块，模拟 Electron 边界。父进程关闭管道后直接写一次标准错误，三次复现连续的 `EPIPE`，每次达到 16 次时由探针退出。保持管道打开、仅调用 `console.error` 均未复现。现场未记录异常码，此实验只能说明驱动断开存在独立风险，无法将卡住归因于 USB 模式切换。

最后在同一正式签名包上用临时专项脚本重测，11 步通过。仅安装 SP Check 1.0.0。现场确认拔插和「传输文件」选择。脚本观察到旧投屏结束，等待操作者确认后，连续 9 次读到 HDC 就绪，首尾相隔约 8.4 秒。两次核实原测试进程和界面可见，再由脚本请求新投屏。桌面进程及 CLI/MCP 实例未变，工具栏确认前后均使用 JPEG，投屏会话已更换。连续新帧、点击计数恰好增加一次、停止投屏、卸载、应用列表刷新及两份清单比对均通过，桌面正常退出。此结果验证连接稳定后可在同一进程重新投屏。它未验证客户端自动续播，原脚本在首次上线即操作的失败仍保留。

### 多机布局

正式包在鸿蒙和 iPhone 上两次复现从合并切回并排后误报独立窗口。鸿蒙窗口高度从 990 变为 989，居中使顶部由 45 变为 46。两轮均在失败后完成清理。用 [#383](https://github.com/MonsterXia/scrcpy-plus/pull/383) 的主进程和 1.0.5 资源制成本地临时签名应用后，双机原脚本 25 步通过。两种起点切回并排后，立即及 1.1 秒后的布局、窗口分离与取帧检查全部通过。

同一修复版的三机全流程在鸿蒙首次释放投屏时返回 `OUTCOME_UNKNOWN`。等待 15 秒仍未确认，未重复发送释放。桌面退出后，核对原样本身份和空闲状态，补做清理，三台应用清单恢复。转为三机专项后，首次启动鸿蒙测试页仍收到 `layout.dump UNAVAILABLE`。再次清理后，经操作者授权，复核目标、进程号和启动时间不变，控制连接为零且没有原生投屏。使用项目 `ControlRecovery` 恢复一次该机 UITest 调试进程。

三机专项复跑 25 步通过。临时脚本仅安装各自的 SP Check 1.0.0，保留原取帧、点击、布局、清理和清单检查。先验证鸿蒙和 Android 双机，再加入 iPhone，连续两轮分别从独立和合并切回并排。三机在两种起点下窗口高度分别为 988 和 987，顶部均为 45。各轮初始和延后 1.1 秒的并排状态都正确，三个窗口可见、互不重叠且可继续取帧。三台均已卸载样本，应用清单与起点一致，租约归零，桌面正常退出。iPhone 系统共享由操作者停止，复核控制和音视频会话均为零，广播空闲。三机全流程的停止超时仍单独保留。

[#382 审查](https://github.com/MonsterXia/scrcpy-plus/pull/382#issuecomment-7827351571)及 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203999188)、[#383 审查](https://github.com/MonsterXia/scrcpy-plus/pull/383#issuecomment-7827585604)及 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50205725900)均已通过。两项改动依次合入 `master`，合并提交为 `a6e1870f` 和 `803908be`。两项改动均已纳入本轮重建。

## 后续

保留首轮问题和复测记录。Windows 真机投屏、Android 单独清缓存及设备停止回执人为丢失仍无本轮真机结论。后续若更换构建、签名或更新附件，应重新验收相关成品和升级路径。
