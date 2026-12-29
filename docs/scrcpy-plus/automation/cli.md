# CLI v1 命令参考

以 `scrcpy-plus` 表示安装后的 bin；开发时替换为 `node dist/cli/index.cjs`。`schema --json` 是当前构建的机器契约，不依赖服务。

| 命令 | 参数 | 当前行为 |
| --- | --- | --- |
| `--help` | 无 | 离线帮助 |
| `schema` | 通用选项 | 离线输出已实现的服务操作 schema |
| `workflow validate` | `--file <脚本路径或 ->` | 离线校验[自动化脚本](workflows.md)，返回步数及变量名 |
| `workflow run` | `--file`、可重复的 `--device`、可选 `--parallelism`、`--variables-stdin`、`--require-assertions` 和 `--junit <新文件路径>` | 按设备运行同一脚本。可[要求每台设备都执行断言](workflows.md#要求每台设备都执行断言)。使用独立临时身份，不能指定 `--client`。测试未通过或运行后未能保存 [JUnit 报告](workflows.md#在-ci-中发布-junit-报告)时退出码为 1 |
| `service start` | `--app <绝对可执行路径>`、可重复 `--app-arg <单个参数>` | 复用现有服务，或启动应用并等握手；默认 60 秒 |
| `service status` | 通用选项 | 协议、实例、应用版本和 PID |
| `doctor` | 通用选项 | 服务是否可达及版本；无服务时返回结构化错误 |
| `devices list` | 通用选项 | 设备列表、状态、能力与分平台错误；可能清理断连会话 |
| `devices capabilities` | 必需 `--device <key>` | 指定设备的状态及能力；不自动选第一台 |

通用选项：`--json`、`--profile <绝对路径>`、`--client <名称>`、`--timeout-ms <1..600000>`、`--help`。默认 client 名称为 default；名称只含 1—64 个字母、数字、下划线或连字符。普通命令默认 30000ms。未知选项、重复选项和缺少参数退出 2；仅 `--app-arg` 可以重复。值以两个短横线开头时使用等号，例如 `--text=--hello`。传给应用的 `--app-arg --json` 只影响子进程。

JSON 模式 stdout 只有一个结果对象；人类输出失败信息写 stderr。自动化应检查 `ok`、`error.code` 和退出码，不匹配英文错误文字。Ctrl+C 返回退出码 130 并关闭活动请求；已发往设备的写操作可能不能撤销，必须查看 outcome。CLI 不自动重发操作。

| 退出码 | 意义 |
| --- | --- |
| 0 | 命令成功 |
| 2 | 参数或协议版本错误 |
| 3 | 不支持 |
| 4 | 未找到、不可用或资源忙 |
| 5 | 未授权或本地文件权限不安全 |
| 6 | 超时 |
| 7 | 操作失败、响应无效或结果不确定 |
| 130 | 用户取消 |

## 会话、观察与输入

| 命令 | 参数 | 行为 |
| --- | --- | --- |
| `sessions start` | `--device <key>` | 复用设备后端，返回 sessionId/leaseId/state/created；不等首帧 |
| `sessions list` | 无 | 列出实例会话；停止记录保留 5 分钟 |
| `sessions get` | `--session <id>` | 查询实际状态 |
| `sessions wait` | `--session <id>`、可选 `--state <状态>` | 默认等 running；窗口存在不代表有帧 |
| `sessions leases` | 无 | 仅返回当前命名 client 的 lease |
| `sessions release` | `--lease <id>` | 按 lease 恢复清理 |
| `sessions stop` | `--session <id> --lease <id>` | 释放自己的 lease；无其他 owner 才关闭后端 |
| `screen capture` | `--session <id> --output <路径>` | 原子保存 PNG；可用 `--overwrite` 显式覆盖 |
| `input tap` | `--session <id> --frame <frameId> --x <px> --y <px>` | 截图像素坐标，自动抬起 |
| `input swipe` | 同 tap，加 `--to-x <px> --to-y <px> --duration-ms <1..10000>` | 完整手势串行执行 |
| `input scroll` | 同 tap，加 `--dx <-1..1> --dy <-1..1>` | Android 原生滚轮；Harmony 模拟滑动 |
| `input text` | `--session <id>` 加三选一：`--text <内容>`、`--text-file <UTF-8路径>`、`--text-stdin` | 不清空当前输入框；Android 使用粘贴并改变设备剪贴板 |
| `input key` | `--session <id> --key <名称>` | home/back/enter/backspace/tab/up/down/left/right/power/volume-up/volume-down |

截图可选 `--max-age-ms <0..600000>`（默认 2000）、`--allow-stale` 和 `--after-action <observationToken>`。after-action 必须取得动作后更晚的呈现序号，静止/断流会超时，allow-stale 不能绕过。token 和截图坐标引用最多有效 60 秒；尺寸或解码代际改变后须重新截图。frameId 不能证明控件位置或业务成功，需要观察新图。

Harmony scroll 使用 250ms 滑动，端点限制在画布内；正 dx/dy 为手指右/下移动，位移为画布尺寸的 delta/2。GUI 手势与自动化动作不会交错；BUSY 时等 GUI 手势结束。未确认释放会阻止后续输入，应释放会话并重新启动。

USB iPhone 的新版内置 WDA Runner 需要 **iOS 17.0 或更高版本**才能安装，通过 USB 自动启动需要 **iOS 17.4 或更高版本**。设备发现和概览读取无需 WDA。投屏、截图、输入、`apps top` 和 `layout dump` 均需先按 [iOS USB 配置](../ios-usb-wda.md#系统要求与升级)签名并启动 Runner。USB WDA 支持手势和部分按键，写入结果不明时隔离后续输入，不自动重试。

```sh
scrcpy-plus sessions start --device '<key>' --client agent-a --json
# 保存返回的 sessionId 和 leaseId，以下以 SID/LEASE 表示。
scrcpy-plus sessions wait --session "$SID" --client agent-a --json
scrcpy-plus screen capture --session "$SID" --output before.png --client agent-a --json
# 观察 before.png，使用返回的 frameId 和确认过的坐标。
scrcpy-plus input tap --session "$SID" --frame "$FRAME" --x 100 --y 200 --client agent-a --json
scrcpy-plus screen capture --session "$SID" --after-action "$TOKEN" --output after.png --client agent-a --json
scrcpy-plus sessions stop --session "$SID" --lease "$LEASE" --client agent-a --json
```

普通 CLI 退出保留 lease；GUI 关窗时若有 lease 则隐藏并保留 renderer，再次 GUI 打开会认领 GUI owner。输入需要当前 client 的 lease。若 start 响应丢失，先用同一 `--client` 查询 `sessions leases`，再继续或 release；不要凭另一 client 的 session ID 停止它。应用显式退出终止全实例资源。

已释放 lease 至少保留 5 分钟用于重复 stop/release，即使同客户端已重新获取新 lease，也不会误释放新 lease。关闭仍在途时不接受新的 start/GUI 认领；原 lease 可重试清理。

文本上限 16384 UTF-16 code units，文件/stdin 额外有 64KiB UTF-8 输入上限。不要把敏感文本放在命令参数中。MCP 使用相同的操作和设备参数。

## 设备工作区查询

以下命令均按显式 `--device <key>` 查询。Android、Harmony 和 USB iPhone 均支持下表查询。USB iOS 的前台应用查询需启动匹配版本的 WDA。

| 命令 | 额外参数 | 返回 |
| --- | --- | --- |
| `overview get` | 无 | 设备参数、CPU、内存、屏幕等现有概览字段 |
| `apps list` | 可选 `--user-only`、`--match-label 名称` | 默认返回含系统应用的标识数组。按显示名筛选时忽略首尾空白和大小写，可能有多个匹配。Android 可加 `--with-android-user` 同时返回 `bundles` 和当前 `androidUserId` |
| `apps info` | `--bundle <名称>` | 单项设备元数据；不查询线上商店 |
| `apps top` | 无 | 前台应用 name/pid，Harmony 仅返回非系统应用，无匹配时为空/0 |
| `processes list` | 无 | 进程快照 |

使用 `--json --timeout-ms <期限>`；取消/截止会关闭有界设备查询，不自动重试。平台支持范围见[能力矩阵](capabilities.md)。

## Android、Harmony 与 USB iPhone 应用管理

以下命令均要求 `--device <key>`。`--bundle` 仅接受合法应用标识，Android 和 Harmony 启动时通过 `--ability` 指定入口，USB iOS 仅传 bundle ID。Android 使用 `apps info` 返回的完整 `mainAbility`（如 `com.example.app/.MainActivity`）。不会自动重试。

| 命令 | 额外参数 | 副作用 |
| --- | --- | --- |
| `apps start` | `--bundle <名称>`，Android/Harmony 另需 `--ability <名称>` | 启动指定应用入口 |
| `apps stop` | `--bundle <名称>` | 强制停止应用 |
| `apps install` | `--path <绝对包路径>` | 安装或替换应用，默认 120 秒；成功返回 completed 和独立的 cleanupConfirmed |
| `apps uninstall` | `--bundle <名称>` | 卸载并删除应用数据 |
| `apps clear-data`（Android/Harmony） | `--bundle <名称>` | 删除应用数据 |
| `apps clear-cache`（Android/Harmony） | `--bundle <名称>` | 删除应用缓存 |

Android 使用 APK，Harmony 使用 HAP，USB iOS 使用已签名的 IPA，均须为 4 字节至 512 MiB 的普通文件并具有 ZIP 文件头；这不替代设备安装器对包完整性/签名的校验。服务从已打开的文件描述符创建私有暂存副本。Android 复用桌面端的 ADB 安装队列，Harmony 调用已配置的 HDC 服务器。Android 清缓存需要设备支持 `pm clear --cache-only`，可先查看应用信息中的 `supportsCleanCache`。完成或失败后清理暂存文件。

超时/取消会终止本次创建的 HDC 客户端进程，不停止其他程序或共享 HDC 服务器。设备端可能已经执行，outcome=unknown 时先查询实际状态，不能据此推断回滚。成功结果 `{completed:true}` 表示命令返回已确认的完成标记，不代表安装后的业务流程成功。

## 日志、布局、端口与 shell

`layout dump --with-display` 在 Android 和鸿蒙的 XML 结果元数据中附加显示宽高，Android 还需结合 XML 中的 rotation。USB iPhone 的 JSON 已有 `screenWidth` 和 `screenHeight`。直接体验编号截图请使用桌面设置中的 [MCP 简化模式](mcp.md)。

Android 支持 Logcat、UI Automator XML 和单次 shell。USB iOS 支持有限设备日志与 WDA XCTest JSON。Android 和 USB iOS 的正向 TCP 映射绑定主机回环地址，端点形如 `tcp:8080`。Android 的反向 TCP 需要 adbd 支持回环监听及禁止覆盖已有规则。Android 和 iOS 的 USB 映射清单仅列出本服务创建的映射，正常退出或检测到断连时清理。共享 ADB 服务下强制终止桌面进程可能留下反向规则。外部 ADB 客户端应避免在删除期间改写同一监听端口。Harmony 的实现和限制见[工具登记](harmony-tools.md)。

```sh
scrcpy-plus logs capture --device DEVICE --duration-ms 5000 --output device.log --json
scrcpy-plus layout dump --device DEVICE --output layout.xml --json
scrcpy-plus ports list --device DEVICE --direction forward --json
scrcpy-plus ports add --device DEVICE --direction forward --local tcp:8701 --remote tcp:8702 --json
scrcpy-plus ports remove --device DEVICE --direction forward --local tcp:8701 --remote tcp:8702 --json
scrcpy-plus shell run --device DEVICE --command-file ./read-only-script.sh --json
```

## 独立截图、WebView 与窗口布局

| CLI 命令 | MCP 工具 | 行为 |
| --- | --- | --- |
| `screen snapshot --device KEY --output FILE` | `screen_snapshot` | 无需投屏会话。Android 和 USB iOS 输出 PNG，Harmony 输出 JPEG。USB iOS 需要已签名且正在运行的 WDA。MCP 直接返回图片，CLI 支持 `--overwrite`。触摸需要的 frameId 来自 `screen capture`。 |
| `webviews list --device KEY` | `webviews_list` | 列出 Android/Harmony 前台应用或 iPhone Safari/WKWebView 可检查的页面。使用返回的 id 继续读取 DOM。无可用页面时返回空数组。 |
| `webviews dom --device KEY --target-id ID --output page.html` | `webviews_dom` | 读取同一设备刚枚举的页面并导出 HTML，返回 truncated。页面过期时重新列举。 |
| `files list --device KEY [--path PATH]` | `files_list` | 列出目录条目。鸿蒙默认读取 HDC 可访问的 /data/local/tmp，Android 和 iOS 默认读取各自的根目录。iOS 默认使用媒体目录，加 `--bundle ID` 访问开放文件共享的应用文稿。 |
| `processes stop --device KEY --pid PID --bundle ID` | `processes_stop` | 针对 USB iOS，在终止前重新核对用户应用 bundle 与 PID。 |
| `mirrors layout` | `mirrors_layout` | 读取当前桌面投屏布局。 |
| `mirrors arrange --layout merged` | `mirrors_arrange` | 对所有活动投屏窗口应用 independent、side-by-side 或 merged，包括其他客户端持有的窗口。 |
| `mirrors capture --output comparison.png` | `mirrors_capture` | 截取当前合并窗口，PNG 包含原生标题栏、可见设备画面、栏头与分隔。无需设备或会话参数。MCP 直接返回图片。 |
| `mirrors focus --device KEY` | `mirrors_focus` | 显示并聚焦已有设备窗口或合并栏，同时让 GUI 持有该窗口。 |

先在多端投屏中选择「合并」并显示窗口。使用 `scrcpy-plus mirrors capture --output comparison.png --json` 保存 PNG 并取得实际像素尺寸，或用 `scrcpy-plus mirrors capture --output - > comparison.png` 将原始 PNG 送往标准输出。独立窗口模式、合并窗口已关闭或最小化时返回 `UNAVAILABLE`。macOS 若提示屏幕录制权限，按提示授权并重新打开应用。图像记录桌面上同一时刻可见的各栏，各手机的投屏延迟可能不同。
