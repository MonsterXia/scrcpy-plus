# Scrcpy Plus 三端回归

在仓库根目录运行。新机器只需要本次检出、对应 SDK、本机开发签名和明确选定的测试机。所有设备命令经当前构建的桌面服务、CLI 和 MCP 发送。报告不会用历史结果作为输入。

## 先选验证范围

| 入口 | 设备和副作用 |
| --- | --- |
| `node --test test/device-regression.test.cjs` | 无手机，用临时目录和模拟输入检查包、坐标、网页和清理逻辑。也包含在 `npm test` 内。 |
| `npm run verify:desktop` | 真实 Electron，模拟设备、投屏和 HDC。验证启动、设置持久化、概览和多机工作区。单项可加 `-- overview` 等参数。见[桌面验证技能](../../.agents/skills/verify-scrcpy-plus/SKILL.md)。 |
| `node script/check-harmony-mirror.mjs` | 构建 preload 和 renderer 后，模拟鸿蒙双窗口，检查 JPEG 编码、主指针和次指针、坐标映射、画质切换及关闭重开。 |
| `npm run verify:devices -- --plan` | 离线列出默认计划，无需 SDK、签名和桌面构建。加 `--platform harmony` 可限定平台。 |
| `npm run build:test-apps -- --unsigned` | 编译并检查无签名包，无需连接设备。 |
| `npm run build:test-apps` | 使用本机开发签名生成可安装包，不连接手机。 |
| `npm run verify:devices` | 启动独立桌面进程，检查 CLI、MCP、已选设备、初始应用清单与能力。Android 首次连接可能要求授权，iPhone 需要现有 WDA。不会安装测试包或发送输入。 |
| `npm run verify:devices -- --run` | 真机写操作。安装 SP Check、投屏、输入、核对结果、卸载，再比对本轮设备清单。只用于获准操作的解锁测试机。 |

## 从干净检出开始

按[构建指南](../../docs/build-guide.md)安装仓库要求的 Node.js、原生工具和运行资源。以下命令依次运行，同一目录不要并行执行编译和测试。

```sh
npm ci
npm run init
npm run build
npm run build:cli
npm run verify:desktop
npm run verify:devices -- --plan
```

本机缺少 Electron 时执行 `npm run runtime`。桌面验证需要图形会话。真机默认使用本仓库 Electron 和 `dist` 构建，也可以在本地配置中填写由本次源码构建的同版本测试客户端可执行文件绝对路径 `app`。保持该测试配置空闲，不同时运行已有实例或其他自动化。

真机脚本为测试进程设置 `SCRCPY_PLUS_WDA_MODE=external`。该进程只使用已运行的 WDA，禁用自动准备、恢复和后台续签，包括同一配置中未选的 iPhone。脚本通过 CLI 和 MCP 的 `doctor` 校验模式及进程身份，缺少模式标记时停止。首次使用或更新脚本后请重新构建桌面和 CLI，旧版客户端不具备上述隔离行为。

运行 `npm test` 时，[Android 服务端完整性检查](../android-server-delivery.test.cjs)会核对整个 `vendor/scrcpy-server/server/` 目录，包括 Git 忽略的文件。若出现 `the vendored tree matches its pin` 失败，先检查该目录中是否有 IDE 产生的 `.gradle/` 等额外内容。使用干净检出复核，保留原有完整性校验。

## 构建测试应用

[构建入口](../../script/build-test-apps.mjs)使用 Python 3.9+ 标准库，macOS/Linux 查找 `python3`，Windows 查找 `py -3` 或 `python`，均可通过 `PYTHON` 指定可执行文件。默认构建三端，传入一次或多次 `--platform` 仅构建所选平台，不需要其他平台 SDK。

| 平台 | 本机准备 | 包和签名 |
| --- | --- | --- |
| Android | JDK 17+、Android SDK Platform、Build Tools。可指定 `JAVA_HOME`、`ANDROID_HOME` 或 `ANDROID_SDK_ROOT`。编译平台默认 35，与投屏服务共用 `ANDROID_PLATFORM`。例如只安装了 Platform 36 时，设置 `ANDROID_PLATFORM=36`。缺少所选平台会停止构建。`SP_ANDROID_BUILD_TOOLS` 默认取已安装的最新稳定版。 | `io.scrcpyplus.verify.android`，最低 API 26。1.0.0 和 1.0.1 共用本次临时签名，结束自动删除私钥。 |
| iOS | macOS、完整 Xcode、iPhoneOS SDK。必要时设置 `DEVELOPER_DIR` 指向 Xcode 的 Contents/Developer。签名构建设置 `SP_IOS_TEAM` 为自己的团队 ID，提前在 Xcode 准备覆盖测试机和包名的开发描述文件。 | `io.scrcpyplus.verify.ios`，iPhone、iOS 17+。使用已有开发签名，不申请证书、更新描述文件或注册设备。真机另需[已运行的 WDA](../../docs/scrcpy-plus/ios-usb-wda.md)。建议使用 iOS 17.4+。 |
| 鸿蒙 | DevEco Studio、HarmonyOS SDK 6.1.1 API 24、Hvigor。设置 `DEVECO_HOME` 指向含 tools、sdk 和 jbr 的目录，macOS 默认取应用的 Contents。可用 `DEVECO_SDK_HOME` 指定 SDK。 | `io.scrcpyplus.verify.harmony`，最低 API 19。签名时设置 `SP_HARMONY_PROFILE` 为本机已有的 build-profile.json5 绝对路径。使用严格 JSON 格式、名为 default 的签名配置和绝对材料路径。须已有匹配包名与测试设备的调试签名。 |

例如只验证鸿蒙的可编译性，或只生成 Android 安装包，可分别执行以下命令。

```sh
npm run build:test-apps -- --platform harmony --unsigned
npm run build:test-apps -- --platform android
```

构建器检查应用标识、版本、签名和离线网页，分别写入 `.device-regression/apps/<平台>/` 和 `.device-regression/unsigned/<平台>/`。每组旁边的 `manifest.json` 记录相对文件名及 SHA-256。真机脚本只使用 `apps`，会在开始和实际安装前核对签名构建清单与包摘要。只使用本机可信源码构建的包，清单不能替代签名信任。修改样本代码后重新构建对应平台，不要并行覆盖正在使用的包。

## 选定测试机并运行

1. 连接 USB，解锁测试机。用 `npm run verify:devices -- --list` 在本机查看设备键。输出包含标识，请勿粘贴到公共报告。
2. 建立已忽略的 `.device-regression/local.json`，只填实际要验证的平台。把示例值换成上一步完整输出的键。鸿蒙键以现场值为准。可用 `--config <文件>` 读取其他位置的本地配置。
3. `profile` 填已完成调试授权的 Scrcpy Plus **测试配置目录**绝对路径。关闭使用该目录的客户端后再运行。首次准备可用 `SCRCPY_PLUS_PROFILE` 指向专用目录启动桌面，完成 USB 授权与 WDA 准备后退出。省略时每次使用新的临时配置，不会继承 Android USB 密钥或 iOS 绑定。Windows 路径在 JSON 中使用双反斜杠或正斜杠。
4. 先运行预检。确认所有目标正确、安装包来自本次构建，且允许测试应用被清空和卸载，再追加 `--run`。Android 可能在首次安装 1.0.0 和升级到 1.0.1 时分别短暂提示，请提前解锁并核对应用名 **SP Check**。iPhone 首次打开键盘时若出现系统提示，用户在手机上处理，脚本仅等待原进程恢复。不允许点击其他应用或自动确认权限。
5. 保持设备亮屏、USB 连接及桌面窗口可用。Windows 实机和正式签名发行包另行验收。

```json
{
  "profile": "/absolute/path/to/test-profile",
  "devices": {
    "android": "android:YOUR_ANDROID_KEY",
    "ios": "ios:YOUR_IOS_KEY",
    "harmony": "YOUR_HDC_KEY"
  }
}
```

```sh
npm run verify:devices
npm run verify:devices -- --run
npm run verify:devices -- --run --platform harmony
```

默认依次运行配置中的设备，传多次 `--platform` 时以命令行顺序为准。各调用独立，单机复测无需其他手机。构建时未选中的 SDK 不影响单平台运行。真机入口可通过 `--help` 查看参数。

### 多台真机并行测试与录制回放

先确认至少两台已授权的测试机亮屏、解锁、竖屏，分别准备本项目签名的 SP Check 包。iPhone 需要已在工作的专用 WDA。桌面测试配置须空闲，投屏布局使用独立窗口。下面的示例可以再加 `--platform ios`。

```sh
npm run verify:devices -- --plan --workflows --platform android --platform harmony
npm run verify:devices -- --platform android --platform harmony
npm run verify:devices -- --run --workflows --platform android --platform harmony
```

本项只操作各目标上本轮安装的 SP Check 1.0.0。全部设备通过预检后同时安装、启动，请留意各端的系统安装提示，进入应用前保持解锁。若有安装未确认，等其他设备结束准备后再清理，不重复发送安装命令。通过 Electron 运行空 PATH 下的内置自动化 MCP，并行验证编号截图、按唯一标签点击和各自的 Tap 计数。脚本用首台设备的专属标题制造一次预期的不匹配，要求其他设备只出现断言失败并跳过后续步骤。实际断连、超时或误触都不能算通过。每台分别录制一次点击，回放前核对原进程、横竖屏及按钮中央区域，并发原样回放。最后以文字定位在全部目标上回放同一个脚本，避免直接跨机型套用像素坐标。

每台计数应为 0 → 1 → 2 → 3 → 4。关闭 MCP 投屏后，再用内置 CLI 和桌面界面并行执行只读检查。随后逐台打开独立的投屏窗口，核对目标、画布尺寸和测试按钮坐标，在画布上录制一次点击，并在原设备回放。每台计数应从 4 到 5 再到 6，未选中的设备计数须保持不变。脚本主动关闭本次投屏、卸载本轮样本，再逐台对比用户应用清单和完整清单。报告仅记录平台、步骤、计数期望、结果和耗时，不保存设备键或手机图片。Android 出现 USB 安装确认时，请本人在设备上核对应用名和请求。

### Android 简化 MCP 专项

`npm run verify:devices -- --plan --platform android --phone-mcp` 离线列出范围。先按上文重新构建 Android SP Check（含原生输入框），再运行只读预检。仅在明确获准的测试机上使用下列命令。

```sh
npm run verify:devices -- --run --platform android --phone-mcp
```

本项限定 Android 单台已解锁测试机。通过 Electron 在空 PATH 下运行简化 MCP，仅开放 Android 查看与输入。检查本轮桌面实例和设备，安装、启动 SP Check 1.0.0。按编号点一次 Tap，核对计数与新画面。按新编号聚焦测试输入框，输入一次短英文数字，并由 CLI 独立核对。每次输入前检查用户、前台应用与进程。断开 MCP 后确认投屏关闭，卸载本轮安装的应用并比对两份清单。报告不保存手机截图或界面文本。不会执行升级、清数据或其他应用的操作。

### iPhone 连续旋转与长时间投屏

```sh
npm run verify:devices -- --plan --platform ios --ios-stability
npm run verify:devices -- --run --platform ios --ios-stability
```

只选择一台已解锁的专用 iPhone，提前准备好包含连接释放修复的 WDA 和签名后的 SP Check。预留约 45 分钟并让电脑保持唤醒。测试期间保持 USB 连接，若系统提示遮住输入框，只在核对后处理 SP Check 的提示。长测允许等待最多 5 分钟，期间只读检查前台，原测试进程返回后才继续输入。

脚本先观察两分钟竖屏，再做六轮左右横屏和回正，共 24 次方向变化。每次横屏检查画面方向、点击、滑动和滚动。输入结束后持续观察 30 分钟，再核对一次点击。脚本监听投屏窗口的状态事件，短暂断线后自行恢复也会判失败。每次采样要求出现更新的竖屏画面。脚本在取得每帧时记录时间。相邻两次取帧间隔或单次窗口状态检查耗时超过 15 秒时，本次验证无效。报告按分钟记录，交互终端输入 `q` 可在当前步骤完成后清理。

本项沿用外部 WDA 模式，不签名、安装或重启 Runner。普通桌面端的受管会话需单独验证。在独占测试机上只使用本轮的 SP Check，核对清单、绑定和会话归属，结束后释放投屏并清理样本。

- 验证**连续视频**时，进入 ReplayKit 后保持竖屏 30 分钟。记录窗口状态和视频模式，定期取得新帧，核对序号递增。中途切回截图时需单独记录，截图能更新不足以证明视频持续。
- 验证**左右横屏直接互转**时，先按 `Wide → Right → Wide → Tall`，下一轮交换 `Wide` 和 `Right` 的顺序，交替共六轮。每步只点一次，等待新帧并核对方向。左右横屏间的 180° 变化需要比较旋转角度，宽高相同。
- 分别验证 USB 拔插和 Runner 退出后的**断线恢复**。先确认没有安装或文件传输，主动停止 Runner 还需确认测试机独占、目标进程和本次授权。记录原窗口从 USB 重新就绪或请求停止进程到新帧、连续视频恢复的时间。不要点桌面重试。点击 `Tap` 验证计数只加一。

### 鸿蒙开发签名与包名

默认包名为 `io.scrcpyplus.verify.harmony`。若已有开发签名绑定项目专用测试包名 `com.example.testhap`，构建前设置 `SP_HARMONY_BUNDLE=com.example.testhap`，并在本地配置顶层设置 `"harmonyBundle": "com.example.testhap"`。两个版本均由本仓库的 SP Check 源码生成，无需其他样本工程或预装包。使用独立签名配置时，只需提供含 `app.signingConfigs` 的本机文件，保持证书、密钥库和描述文件的绝对路径有效。

例如，在 macOS 上把现有测试签名配置单独保存在用户目录，按实际路径和开发签名绑定的包名调整以下命令。

```sh
export SP_HARMONY_PROFILE="$HOME/.config/scrcpy-plus/verification/harmony/build-profile.json5"
export SP_HARMONY_BUNDLE=com.example.testhap
npm run build:test-apps -- --platform harmony
npm run verify:devices -- --platform harmony
```

任何平台只要发现同名应用已安装，预检立即停止。先核对该应用的归属，选择空闲的专用测试机。脚本只升级和卸载本轮确认安装的应用，结束后核对设备上的应用清单与起点一致。Android 从预检开始记录当前用户，所有应用清单、详情、安装和管理调用都传入这个用户 ID，后端实际调用时再次核对。若用户切换，停止并检查原用户下的安装状态。

## 验收内容和收尾

| 范围 | 可观察的通过条件 |
| --- | --- |
| 三端 | 安装确认后核对包名、版本、名称及前台进程。真实 PNG 能解码，帧序号有前进，按布局换算的 Tap 命中一次。 |
| Android 和鸿蒙 | 文件、缓存和偏好三个标记从 `F0 C0 P0` 变为 `F1 C1 P1`，升级后仍在。单独清缓存后为 `F1 C0 P1`，清数据后为 `F0 C0 P0`。设备未提供单独清缓存能力时明确记录跳过。 |
| WebView | 两端打开同一组[本地 HTML](../device-apps/shared/)。CLI 和 MCP 分别检查 1 → 2 → 0 个目标，读取 DOM，对比中文、标题和独立标记并拒绝截断。 |
| iPhone | 按钮切到左右两个横屏方向，核对旋转回执、横屏点击、向右滑动和滚动。输入中英文、数字、退格、回车和 Tab，每步核对焦点、字符数、换行、制表符及文本 UTF-8 字节的 SHA-256。请重新构建含此校验的 IPA。 |
| 桌面联动 | Android 概览显示支持的操作。鸿蒙五向遥控器每个按钮只触发对应按键。通过 MCP 卸载后桌面中的应用行自行消失。多机从独立和合并切到并排，立即及 1.1 秒后确认状态，核对真实窗口位置及各自取帧。 |
| 可选拔插 | 加 `--replug`，仅在确认鸿蒙 JPEG 投屏后提示拔插。脚本检查旧会话停止、原桌面首次重新申请 JPEG 投屏成功、新帧与单次点击。并发的其他投屏须始终保持原会话和运行状态。 |

执行 `--replug` 时，看到终端提示后只拔鸿蒙约 8 秒，再插回并解锁。如果出现 USB 选择框，按原方式选择，回到 SP Check。选择「传输文件」可能使同一设备再次断开。脚本不会代选 USB 权限，无需在终端确认，也不要手动重开投屏。

脚本在两分钟观察期内先核对目标连续两次不在 HDC 列表。旧会话停止后，同一连接须连续就绪至少 5 秒，并连续两次确认原 SP Check 进程和页面。再次掉线、连接代次变化、页面被遮挡或暂时读不到前台和控件时，重新计时。设备发现报错、目标冲突、原应用进程或包身份变化、其他会话中断均判失败。报告只能证明 HDC 断连后脚本在同一桌面进程重新投屏成功。物理拔插和 USB 模式由操作者确认，普通桌面自动续播需另外验证。

手机输入前检查测试页、前台包和进程，坐标输入绑定本次会话的新鲜画面。转屏后重新观察。失去回执时不重放输入、安装或卸载。看见失败先核对手机当前页面、测试包和投屏状态。不要通过删掉前置检查绕过异常。

发现投屏由他人创建或释放后仍有活动会话时，脚本释放自己的租约并停止对该设备的应用操作，保留现场供核实。正常退出时释放本次 CLI/MCP 客户端持有的租约，移除已确认属于本轮的应用，恢复先前的面板和设备选择，等待概览读取完成后再退出。释放回执不明时，清理流程会只读等候原会话停止和租约消失，保留原始失败，不重复发送释放命令。只有退出码为 0 且终端显示 `PASS live run and cleanup` 才表示已执行的步骤和收尾通过。核对报告中的 `skipped` 项，预检和跳过均不计为真机通过。

交互终端显示取消提示时，输入 `q` 并按回车。脚本等当前步骤结束后跳过后续验证，尝试释放投屏、清理本轮样本和关闭桌面。当前步骤可能仍有操作或等待系统提示。请等终端退出并核对清理结果。取消会返回非零退出码。重定向输入时不监听 `q`。

**Ctrl+C、SIGTERM 和强行退出都可能中断清理。** Playwright 也会处理系统信号，可能提前关闭桌面或退出进程。报告在启动桌面前创建，每步前后原子更新。`finished: false` 表示运行没有正常收尾，`running: true` 表示该步骤没有最终结果。遇到中断先看报告中的首次失败和清理结果，勿直接重放写操作。若同名应用仍在，确认安装记录、设备、应用名、包名、版本和会话归属，再决定是否清理。鸿蒙若能读到概览却一直无法读取布局，分别核对显示尺寸和 UITest 的 `Captures.captureLayout` 响应。重插 USB 可能保留原调试服务。不要批量结束设备进程，先排除其他控制连接和正在进行的投屏。

若 WDA 在并发阶段失去响应，先看失败步骤、各平台会话和租约状态。释放未确认时可能保留 SP Check。确认原测试进程已退出、测试包确属这次安装、无人共用后再清理。仅在测试机使用者确认没有其他控制端后，才单独恢复对应的 Runner。保持失败报告，重新执行预检。用 `--platform android --platform harmony --platform ios` 可将 iPhone 放在最后，缩短它等待其他设备的时间。变更顺序后通过不代表原来的中断已解决。

真机报告在 `.device-regression/reports/`，只记录平台、步骤、结果和耗时。截图、布局和 DOM 只在独立临时目录中处理。桌面模拟验证的截图和报告在 `.device-regression/evidence/`。这两个目录、本地设备配置、签名材料和安装包均不提交。公开问题前请检查终端输出中是否存在个人路径或设备标识。
