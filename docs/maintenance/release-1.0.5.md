# Scrcpy Plus 1.0.5 正式包验收

2026-12-18，验收范围为 Windows x64、macOS arm64 和独立 CLI/MCP。版本尚未发布。见[发行说明草稿](../releases/1.0.5.md)和[桌面 MIT 发行清单](mit-runbook.md#mit-发行收口)。

## 构建来源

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

## 后续

[#382 审查](https://github.com/MonsterXia/scrcpy-plus/pull/382#issuecomment-7827351571)及 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203999188)、[#383 审查](https://github.com/MonsterXia/scrcpy-plus/pull/383#issuecomment-7827585604)及 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50205725900)均已通过。两项改动依次合入 `master`，合并提交为 `a6e1870f` 和 `803908be`。当前签名包仍基于 `7c354bc6`，未包含布局修复。已暂停重新构建、签名、公证、升级与真机复验及发布。公开附件和 1.0.5 线上更新发现留待发行后核对。
