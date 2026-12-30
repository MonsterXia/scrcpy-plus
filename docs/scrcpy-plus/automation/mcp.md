# MCP stdio 接口

## 桌面版快速接入

从侧栏「AI 助手」或「设置 → AI 与自动化」打开同一份配置。也可按 Ctrl/Cmd+K 搜索「AI 助手」。查看配置、测试连接和复核草稿可在没有手机时完成。操作手机前先连接并授权，USB iPhone 还需在投屏窗口准备并运行 WebDriverAgent。打包版用[内置的 Electron 运行环境](https://www.electronjs.org/docs/latest/api/environment-variables#electron_run_as_node)执行 MCP，不需要另装 Node.js、npm 或插件。

1. 选择 AI 客户端，保留「简化模式」。只需要截图时，在「设备与权限」取消输入和启动应用，按需限制平台。
2. 点「测试连接」。应用按当前配置运行一次 stdio 握手，核对工具列表和桌面实例，不会访问手机，也不修改 AI 客户端。
3. 点「复制配置」，按下表将条目加入客户端，保留已有的其他服务。重启或重新加载客户端，允许使用 `scrcpy-plus`。移动程序、切换配置目录或更改权限后，请重新复制并替换旧条目。

页面显示本地服务状态。即使服务就绪，也要在客户端确认连接。客户端离线时仍可修改偏好和查看本次运行的活动。打开或切换入口不会发起 stdio 测试、执行手机工具或自动勾选权限。两处共享进行中的测试。助手页需要主动展开预览才显示本机路径，分享截图前请收起。

在「AI 助手」点击「审核草稿」可[复核、保存或拒绝提案](workflows.md#用现有-ai-客户端生成脚本草稿)。列表和正文按需读取。点击取消或按 Esc 返回助手，原稿在到期前仍可复核。展开近期活动查看脱敏操作和结果。限时探索仍从设置页开启。

| 客户端 | 配置位置与内容 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `~/.codex/config.toml` 中的 `[mcp_servers.scrcpy-plus]` 和环境变量子表 |
| [Claude Code](https://code.claude.com/docs/en/mcp) | 项目 `.mcp.json` 的 `mcpServers` 中加入 `scrcpy-plus`，路径仅适用于本机 |
| [Cursor](https://cursor.com/docs/context/mcp) | `~/.cursor/mcp.json` 的 `mcpServers` 中加入 `scrcpy-plus` |
| 其他 stdio 客户端 | 选择「其他客户端（JSON）」，保留 `command`、`args` 和 `env` 三项 |

可以先对助手说「用 phone_observe 看看手机，告诉我当前有哪些按钮，先不要操作」。若连接了多台设备，先让助手运行 `phone_list` 并选定目标。手机上显示的文字可能来自第三方，将其当作界面数据处理。

## 简化模式

| 工具 | 示例参数 | 行为 |
| --- | --- | --- |
| `phone_list` | `{}` | 列出允许平台的设备和状态。`{"statusOnly":true}` 只检查桌面服务 |
| `phone_observe` | `{"device":"返回的设备键"}` | 打开或复用投屏，返回 PNG、可点控件 `elements` 和页面文字 `text` |
| `phone_tap` | `{"id":3}` | 点击最新截图中编号 3 的控件。也可单独传 `{"x":120,"y":240}`，使用截图像素 |
| `phone_type` | `{"text":"hello"}` | 先按编号聚焦输入框，再输入一次，不主动清空 |
| `phone_swipe` | `{"direction":"up"}` | 手指向上滑动。也支持 `down`、`left`、`right` |
| `phone_back` | `{}` | Android 和鸿蒙返回。iPhone 请点击界面的返回按钮 |
| `phone_home` | `{}` | 返回主屏幕 |
| `phone_open_app` | `{"name":"设置"}` | 完整显示名或包标识。重名、缺少名称或查询慢时优先使用标识 |
| `phone_wait` | `{"text":"加载完成","timeoutMs":15000}` | 轮询界面层级中包含指定文字的标签，找到后返回新观察 |

除 `phone_list` 外均可传 `device` 和 `image:false`。同一连接记住选定的手机，切换时显式指定设备并重新观察。一次只执行一个操作。`image:false` 只返回结构化结果和文本，内部仍取帧校验。每次最多列出 80 个控件和 150 条去重标签，控件包含 `id`、`role`、`label`、`bounds` 及可获取的选中和焦点状态。控件信息来自 Android UI Automator、鸿蒙 UITest 或 iOS XCTest，不做 OCR。层级不可用或尺寸不匹配时返回提示，不能按旧编号点击。

编号只在本连接的最新一次观察中有效，最长 60 秒。点击前重新读取控件和位置，变化后需再次观察。同一矩形内的可操作控件共用一个编号。若中心被其他区域遮挡（例如按钮中间的输入框）、边界无法核实，或截图中心像素换算后落在控件外，按编号点击会在发送前失败。显式传入截图坐标仍按该位置点击，不检查控件命中。

输入类操作成功后自动尝试返回新画面。`action:"completed"` 表示收到执行回执，还需检查目标状态。若同时有 `observed:false`、超时或 `outcome:"unknown"`，先用 `phone_observe` 确认，不自动重发。Android 输入最多 64 个英文字母、数字或空格时直接发送按键，其他文本使用手机剪贴板粘贴，会覆盖手机剪贴板内容。

简化模式为每个 stdio 进程创建独立临时身份。切换设备、正常断开或空闲 90 秒后释放自己的投屏租约。进程异常终止时桌面端在该身份约 120 秒无请求后回收。其他客户端和用户打开的投屏不受此清理影响。

## 多设备自动化模式

选择此模式并重新复制客户端配置。默认有 17 个工具，每台设备独立管理会话和编号。单机调用必须显式传 `device`，另有 `phone_parallel` 同步执行一个步骤、`phone_test` 执行多步断言、`phone_record` 录制单机动作并可[提交选定录制待审](workflows.md#将-mcp-录制交给桌面)、`phone_replay` 回放当前连接或外部提供的脚本。`phone_explore` 仅在允许输入时提供，须独立连接并由用户[逐步确认限时探索](exploration.md)。`phone_draft` 只提交待人工复核的脚本，见[生成与另存草稿](workflows.md#用现有-ai-客户端生成脚本草稿)。`phone_review` 只复核用户在桌面向本连接确认分享的[检查点画面](workflows.md#复核跨平台页面)。`phone_analyze_failure` 只接收用户授权分享的[失败步骤与脱敏日志](workflows.md#用-ai-分析失败)，成功读取后本连接仅可调用该工具，直至断开。关闭输入和应用启动后剩余 10 个工具，运行前逐步校验权限。用法、限制和报告格式见[多设备自动化](workflows.md)。

`phone_test` 和 `phone_replay` 可以在工具参数顶层传 `"requireAssertions": true`，[要求每台设备都执行断言](workflows.md#要求每台设备都执行断言)。若 `preflight` 中有 `missing-assertion`，本批设备都没有开始执行。请先复核对应平台和业务检查，再决定是否运行。

两种工具都支持[平台起始链接](workflows.md#用应用链接启动场景)。`open_link` 需要 `launch` 权限。仅在用户核对设备、应用和链接并同意后，传 `linkConfirmed: true`，关闭 `image`。查询值只放在 `variables`，仅使用可交给客户端和测试设备的合成数据。分开核对 `link.receipt` 和 `link.state`。回执不明时请用户检查设备，不要再次调用。

## 核对最近的自动化操作

在「设置 → AI 与自动化 → 最近的自动化操作」中点一项的「请求详情」。一次工具调用可能产生多项底层请求。按调用代号关联这些请求，按设备代号区分同名设备，按会话代号核对中途是否重连。

- **桌面观察记录**列出底层操作、脱敏目标、所需权限和服务回执。采集到画面、读到控件层级、确认会话、验证输入所引用的画面分别显示。没有可核实的定位依据时会明确提示。画面代号相同可帮助核对引用关系，不能证明 AI 选对了控件。
- **客户端声明**单独显示工具名、模式、授权范围、平台和提供的定位方式或用途。MCP 客户端可在 `tools/call` 的 `params._meta["scrcpy-plus/purpose"]` 中选择 `inspect`、`navigate`、`verify`、`enter` 或 `manage`。不保存自由文本。声明不能授予权限。普通 CLI 或旧客户端未提供声明时，不根据当前设置推断当时的权限。
- **回执**中「已拒绝」表示服务拒绝授权。「已送达」表示服务报告操作成功，仍应核对页面。「结果未知」可能由取消、超时或连接中断引起，请先检查设备状态，避免重复操作。操作已经执行但后续处理失败会单独标明。

桌面仅在内存中保留本次运行最近 30 条操作，不存原始参数、标识符、剪贴板内容、图像、日志、错误原文或凭据。「清空操作记录」需确认，清空或重启会重置代号。清空不会取消正在执行的请求，其迟到的回执不会重新写入。仅记录通过本地服务认证并进入分发的请求，省略诊断、协议、服务状态和会话轮询。在客户端本地被拦截的调用不会为记录而发往桌面。

## 工具权限和运行方式

打包版默认在首次需要服务时启动同一配置的桌面应用，可在「设备与权限」关闭。开发版和独立 npm 包请手动保持桌面应用运行。设置页的就绪状态代表本地服务可用，接入是否完成还需在客户端检查工具。

各模式都按配置限制可列出及可调用的工具。简化模式默认允许查看、操作与启动应用。完整模式使用所有平台，查看权限还包含应用与进程信息、文件名、日志、网页内容和投屏会话管理。应用管理与任意 Shell 默认关闭。只将配置交给可信客户端，Shell 可绕过其他工具限制。配置不包含服务令牌，但会暴露本机路径。权限约束这条 MCP 命令，无法撤销旧配置、其他客户端或同一系统用户的访问能力。请留意 AI 客户端如何处理手机画面和数据。

## 独立 npm 包和完整模式

构建 `npm run build:cli` 同时生成 `dist/cli/index.cjs` 和 `dist/cli/mcp.cjs`。安装该目录的 npm 包后提供 `scrcpy-plus`、`scrcpy-plus-mcp` 两个 bin；Node 最低 22.12.0，MCP SDK 已打入包，无 Electron/USB 客户端依赖。

先运行桌面应用或显式使用 CLI 的 `service start`。独立命令访问同一绝对 profile。省略参数时沿用完整模式、全部权限和持久客户端名 `mcp`。独立 Agent 用不同 `--client`，相同名字表示同一逻辑调用者。

```sh
scrcpy-plus-mcp --profile /absolute/app-profile --client codex-device
scrcpy-plus-mcp --profile /absolute/app-profile --mode simple --platforms android,harmony --allow view,input
```

`--mode simple|automation|full` 选择工具集。`--allow` 用逗号分隔，必须含 `view`，可追加 `input`、`launch`，完整模式还支持 `manage` 和 `shell`。`--platforms android,harmony,ios` 用于简化模式和多设备自动化模式。`--auto-start` 仅限打包版的内置入口。

stdio stdout 仅供 JSON-RPC，不能用 `npm run` 包裹该命令并把 npm banner 送入宿主。

Codex 本机 `codex mcp add --help` 已确认支持以下注册语法，将路径替换为实际绝对路径。该命令写入用户配置；本次用户要求接入后已注册并以真实宿主验证，详情见下方记录：

```sh
codex mcp add scrcpy-plus -- /absolute/node /absolute/dist/cli/mcp.cjs --profile /absolute/app-profile --client codex-device
```

其他 stdio 宿主配置同样的 command/args，例如：

```json
{"mcpServers":{"scrcpy-plus":{"command":"/absolute/node","args":["/absolute/dist/cli/mcp.cjs","--profile","/absolute/app-profile","--client","agent-device"]}}}
```

完整模式将 CLI 操作中的点和连字符改为下划线；例如 `input.tap` → `input_tap`，`apps.clear-data` → `apps_clear_data`。参数与协议 schema 相同，使用 camelCase，另提供 timeoutMs（1—600000）。按权限列出允许的操作，具体平台可用性仍需 devices_capabilities；不支持能力返回错误。service.start 是显式 CLI 启动能力，不是 MCP 工具。

工作区查询直接调用 `overview_get`、`apps_list`、`webviews_list` 等工具并传入 device。独立截图 `screen_snapshot` 也只需 device，返回原生图片。三端的应用、日志、布局及网页工具共用名称。USB iOS 的 `layout_dump` 返回 XCTest JSON，Android 和 Harmony 返回 XML。使用同设备 `webviews_list` 返回的 id 调用 `webviews_dom`，HTML 在 resource 中；`files_list` 返回目录条目。shell 适用于 Android 和 Harmony。窗口级工具和各平台参数见[命令对照表](cli.md)。

调用顺序：devices_list → devices_capabilities → sessions_start（取得自己的 lease）→ sessions_wait → screen_capture → input_tap（引用 frameId、截图像素）→ screen_capture（afterAction=输入结果的 observationToken）→ 检查结果 → sessions_release。截图返回 image content；有限日志/布局返回嵌入 resource blob（urn:uuid，不是可重新下载的 URL），元数据在 structuredContent/data。普通结果和错误也附带文本 JSON；isError 映射本地服务错误。

取消通知和断管传播到请求 AbortSignal；不自动重发写操作。进程退出保留持久 lease，恢复时相同 profile/client 调用 sessions_leases，再明确 release；CLI 恢复时用 `--client codex-device`。关闭 MCP 不关闭桌面或其他人的会话。

依赖依据：2026-11-16 检查 [官方 SDK](https://github.com/modelcontextprotocol/typescript-sdk)、[v2 stdio](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio.html)、[低层服务](https://ts.sdk.modelcontextprotocol.io/v2/advanced/low-level-server.html)与[取消](https://ts.sdk.modelcontextprotocol.io/v2/servers/logging-progress-cancellation.html)。锁定 `@modelcontextprotocol/server` 与测试客户端 `@modelcontextprotocol/client` 2.4.0；v1 是维护线，新实现使用 v2 的 serveStdio，接受 2025 legacy 和 2026-07-28 协议。tools/list 和本地参数验证共用产品注册表；无需复制设备业务。

`node --test test/automation-mcp.test.cjs test/automation-phone.test.cjs` 启动真实 SDK 客户端/stdio 子进程和本地 HTTP fixture；设备响应明确模拟，不证明真机或 Codex 宿主实际调用。独立 Agent 使用 skill 位于 `.agents/skills/scrcpy-plus-automation/SKILL.md`，可复制整个目录到目标 Agent 的 skills 目录。

## 实际 Codex 宿主验收

2026-12-26，本机使用此分支的 macOS arm64 临时签名测试包。将设置页生成的默认 Codex TOML 放入独立的临时 CODEX_HOME 后，Codex CLI 0.180.0-alpha.5.1 的 app-server 发现了 9 个工具，并成功调用 `phone_list` 的 `statusOnly` 检查。同一宿主切换到多设备自动化配置后发现 13 个工具，`phone_record` 报告空闲，服务状态检查通过。这两次宿主检查都没有发起模型回合。另用 SDK 在 PATH 找不到 node 的环境确认工具清单、首次调用启动和再次调用复用。内置 CLI 也在相同环境下离线校验了三步示例。在 Android 真机上用专用 SP Check 验证了编号截图、按编号点击、输入后返回新图、断开回收与卸载后的应用清单，步骤见[真机指南](../../../test/device-regression/README.md#android-简化-mcp-专项)。

`node script/check-automation-codex.mjs /absolute/new-private-report simple` 对照当前 Codex 配置检查默认九工具和桌面服务，无需连接手机。用设置页生成的多设备自动化配置启动宿主，将末尾的 `simple` 改为 `automation`，核验 17 个工具、服务状态和空闲录制状态。每次指定新的私有报告目录。`npm run verify:desktop -- workflows` 在模拟设备上验证桌面入口。`node --test test/automation-workflow.test.cjs test/automation-phone.test.cjs test/automation-controller.test.cjs` 覆盖临时会话、8 台目标的调度、取消、输入时序、手动接管和 MCP 报告。

2026-12-26，使用 macOS arm64 本地测试包和 SP Check 完成鸿蒙与 USB iPhone 双机验证，以及 Android、鸿蒙与 USB iPhone 三机验证。三机实测中，内置 MCP 并行获取编号截图、点击同名按钮并执行断言。故意检查 Android 专属标题时，只有鸿蒙和 iPhone 返回 `ASSERTION_FAILED` 并跳过下一步，Android 继续执行完成。

每台分别录制一次点击，并发回放各自的原录制，再用同一个按文字定位的脚本回放，计数均从 0 逐次增加至 4。断开 MCP 后，内置 CLI 和桌面面板分别打开新投屏并通过并行断言。逐台在投屏画布上录制、回放点击，各自从 4 到 5 再到 6，未选中设备的计数保持不变。三台卸载 SP Check 后完整应用清单和用户应用清单均恢复，投屏释放成功。复测方式见[多台真机并行测试与录制回放](../../../test/device-regression/README.md#多台真机并行测试与录制回放)。

以下为完整模式的历史记录。

2026-11-16，本机Codex CLI 0.169.0-alpha.11.1的app-server实际发现35工具，调用两台真机的截图和Harmony XML，并验证独占lease释放及GUI共享时只释放自己的lease。不是SDK fixture；没有模型回合或持久新聊天。当前已运行聊天的工具列表热加载未验证；配置用于后续加载该配置的宿主。

可复跑（要求已配置scrcpy-plus、对应profile的桌面服务运行；真机参数为显式选择）：

```sh
node script/check-automation-codex.mjs /absolute/new-private-report
node script/check-automation-codex.mjs /absolute/new-private-device-report both
```

输出包含私有PNG和宿主stderr，禁止整目录提交；仅脱敏verification.json可归档。已有同客户端lease时脚本拒绝继续；遇到其他应用持有USB或Harmony捕获时先协调释放，不自动停止其他owner。若服务使用源码构建，显式通过CLI service start的 `--app <Electron可执行文件> --app-arg <仓库绝对路径/dist> --profile <与MCP相同路径>` 启动。MCP不会自动启动桌面服务；旧安装版没有新自动化服务时不能只注册客户端后期待可用。

本次源码/配置边界、失败与清理见[专项记录](../../maintenance/agent-automation-android-codex-2026-11-16.md)。移除本次注册使用 `codex mcp remove scrcpy-plus`，不要整份恢复用户配置覆盖后续改动。
