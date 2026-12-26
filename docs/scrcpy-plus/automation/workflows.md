# 多设备自动化测试与录制回放

桌面、MCP 和命令行共用版本 1 的 JSON 脚本。包含这项功能的安装包内置运行环境，无需另外安装 Node.js。独立 npm 包仍需 Node.js。请使用同一构建的桌面与客户端。

## 在桌面录一个测试

1. 打开「多端投屏 → 自动化」，选择一台已授权的 Android、HarmonyOS 或 USB iPhone。iPhone 控制和层级读取需要运行中的 WDA。离线时也能编辑、保存和校验脚本。
2. 点「录制操作」。在打开或已有的投屏窗口里点击、滑动、滚动、输入或使用常用按键，回到主窗口点「完成录制」。录制只接收所选投屏窗口已确认的操作。直接在手机上触摸、系统级快捷键、其他设备和自动化工具的输入都不属于这个录制来源。
3. 在点击步骤旁选择「编辑」，选择比例坐标或完整控件文字。比例坐标可限制屏幕方向。若文字重名，可加控件类型（如 `Button`），仍不唯一或找不到时该设备停止执行。可修改点击前延迟（0 至 5000 整数毫秒）。取消保留原步骤，保存后可撤销，需重新填写运行变量。
4. 选择「等待文字出现」或「断言包含文字」，填入预期的文字，点「添加步骤」。可调整顺序、删除、撤销，或用「编辑 JSON」修改参数。用「脚本库」在本机命名保存、载入和删除脚本。重复录制会追加到当前步骤。
5. 选中要执行的设备，检查每台设备的起始页面，填写需要的运行变量，设置并行数，点「运行 / 回放」。选择「停止运行」会取消正在等待和排队的步骤。已经送达手机的操作不会撤销。
6. 在「测试结果」展开每台设备，查看失败步骤、已跳过的数量及耗时。复制报告时会包含设备标识，分享前请脱敏。

在 Android 和 HarmonyOS 录制时会尝试从当前投屏连接读取点击前的控件信息。Android 投屏无法核对旋转角度时（如部分横屏或倒置画面），只保留坐标。iOS 的层级读取与手动输入共用 WebDriverAgent 队列，为避免延迟触控，录制时只保留坐标。完成后，在标有推荐控件的点击旁选择「编辑」。核对文字和类型，点「使用此控件」再保存，也可「保留坐标」。只在脚本里保存选定的定位方式，推荐信息不会随 JSON 或脚本库传递。未取得可靠的点击前层级、控件重叠或重名、疑似输入内容、画面旋转或连接变化时可能没有推荐。布局可能在采集后自行变化，请对照实际操作确认。

录制按下和抬起的位置会按屏幕比例保存。长按保存为原地滑动，拖动按起止点直线回放，不保留复杂轨迹。横竖屏不一致时拒绝回放带方向限制的坐标。布局变化、弹窗、状态栏、键盘和不同机型都可能改变落点。跨设备运行前，建议把关键坐标改成唯一控件文字，并在操作前后加入等待或断言。录制会保留 300 毫秒以上的空闲间隔，最长 5 秒。长按与滑动从松手开始计算下次间隔。满 100 步、达到 10 分钟或投屏窗口断开时停止采集，请检查遗漏提示。

投屏文字输入自动替换为 `input1`、`input2` 等变量，连续键入会合并。脚本不存这次的变量值、设备清单、截图或临时控件编号。等待文字、断言、控件文字和应用名属于脚本正文，请勿写入敏感信息。手动点手机软键盘会录到按键坐标，请使用电脑键盘输入测试数据。录制时不要输入真实密码。部分 Android 输入会覆盖手机剪贴板。桌面脚本库位于当前配置的 `data/phone-workflows.json`。

## 对齐同一步的画面

在「成功后截图」里选择已有步骤。每台设备完成这一步后，先等待本机新帧，再继续脚本。默认关闭，仅对本轮生效。点击结果中的「对比画面」，按运行顺序查看最多三台设备的[截图与采集时间](../screen-comparison.md)。若选择了更多设备，可先调整勾选范围。关闭对比将丢弃本轮所有检查点画面。

提前失败的设备显示未到达。检查点本身失败、取消、断线或取图超时会分别标记。画面可能含有敏感信息，与断言失败截图共享本轮 32 MiB 限额。检查点、截图和变量值不会写入脚本或复制报告。

## 查看断言失败时的画面

运行前可勾选「本次断言失败时截图」。默认关闭，每次运行后重置。截图可能包含账号等敏感信息。断言失败后，桌面端尝试从同一设备的原投屏会话读取一帧，画面可能稍晚于断言。展开失败设备查看步骤、断言目标、原因和画面。截图不可用时保留原失败和清理提示。

截图仅供当前结果查看，每张最多 8 MiB，一次运行总计最多 32 MiB。修改步骤、重新运行或离开自动化页面时清除。复制报告不会包含截图、输入值或界面层级。

## 导出离线报告

在「测试结果」点「导出 HTML」，核对预览后选择「保存 HTML」并指定文件。取消不会写入文件。报告按设备出现顺序编号，列出每步操作类型、耗时、失败位置、跳过数量和清理异常。无需联网即可打开。

导出使用主进程保存的本次脱敏摘要。设备名、原始标识、步骤参数、输入值、账号、路径、层级和图片均不写入。桌面 `phoneWorkflow` 的 `preview-report` 和 `save-report` 只接收运行编号，保存使用上一次预览内容，文件位置由系统对话框指定。「复制报告」仍包含设备标识。

## 重跑失败设备

报告下方单独列出可重跑的设备、失败步骤和原因。恢复起始页面，重新填写运行变量，勾选要重跑的设备并核对后点击「重跑所选设备」。这会从第 1 步重新执行，先前成功的操作也会重复。上方的普通「运行 / 回放」仍以设备列表为准。

旧报告只在当前脚本未变时有效。通过、已取消、离线、身份不明确、操作结果未知、已执行但丢失画面或清理失败的设备不能直接重跑。请先手动核对。新报告标明本次和来源运行编号，复制报告中的 `runId` 和 `retryOf` 仅用于区分本次窗口内的运行。

## 可直接试用的脚本

将下列内容粘贴到「编辑 JSON」并应用。这个[示例](sp-check.json)只检查当前页面。在已获授权的测试机上打开 [SP Check](../../../test/device-apps/) 首页，或把 `SPProof` 改成你的应用中能从界面层级读取的文字。

```json
{
  "version": 1,
  "steps": [
    { "action": "wait", "text": "SPProof", "timeoutMs": 10000 },
    { "action": "assert_text", "text": "SPProof" },
    { "action": "assert_not_text", "text": "WRITE ERROR" }
  ]
}
```

每个步骤可带 `delayMs`，范围为 0 至 5000 毫秒。仅支持下表中的字段。脚本不可执行代码、Shell、文件读写或应用安装。

| 操作 `action` | 参数与语义 |
| --- | --- |
| `observe` | 取得当前画面。MCP 批量查看可使用 `phone_parallel` |
| `wait` | 等待界面层级包含 `text`，`timeoutMs` 默认为 15000，最多 60000 |
| `assert_text`、`assert_not_text` | 检查当前可见文字包含或不含 `text`，忽略大小写。不做 OCR。没有可靠文字或层级被截断时不会判定文字不存在 |
| `assert_app` | 前台应用标识必须与 `name` 完全一致 |
| `open_app` | `name` 为完整应用名或包标识。跨语言环境优先使用包标识 |
| `tap` | 三选一。填写完整的 `label`，可用 `role` 限定类型。或填写 `x`、`y` 比例。Android 还可填写完整的 `resourceId` |
| `swipe` | 指定 `direction` 为 `up`、`down`、`left` 或 `right`。也可指定 `x`、`y`、`toX`、`toY` 和 `durationMs`（1 至 10000） |
| `scroll` | `x`、`y` 和范围为 −1 至 1 的 `dx`、`dy`，至少一个增量不为零。可用性取决于设备 |
| `type` | `variable` 指向运行时提供的文字，最长 16384 个字符。变量名以英文字母开头，允许字母、数字和下划线，最长 48 个字符。先聚焦输入框 |
| `key` | `key` 为 `enter`、`tab`、`backspace`、`up`、`down`、`left`、`right`，取决于平台支持 |
| `home`、`back` | 返回主屏幕或上一页。iPhone 没有系统返回键，请选择界面中的返回按钮 |
| `pause` | `ms` 为 1 至 30000 的整数，优先使用等待页面文字 |

在「点击控件」里选「Android 资源 ID」，填写前台应用的完整资源 ID，例如 `com.example.app:id/confirm`。请从测试应用或 Android 布局中确认包名和 ID。按显示文字查找和按资源 ID 查找可以放在同一份脚本的不同步骤。下面的按钮即使显示文字改为英文或移到另一行，只要 ID 不变且唯一，仍会按新位置点击。

```json
{"version":1,"steps":[{"action":"tap","resourceId":"com.example.app:id/confirm"}]}
```

桌面、CLI 和 MCP 都先校验脚本。运行时核实前台包名、节点包名、屏幕尺寸和旋转，要求层级完整、目标唯一、可见、启用且可点击。发送前再读前台应用和层级。控件丢失、重复列表项、中心重叠或两次层级不同都会终止该设备的回放，不尝试其他坐标。持续动画也可能导致检查失败。HarmonyOS、iOS 和不支持必要读取操作的服务会报告不支持。旧版编辑器或客户端可能在校验时拒绝新字段，请使用支持此定位方式的版本。此字段只用于脚本步骤，`phone_tap` 的临时编号规则不变。

脚本中的坐标都是 0 至 1 的屏幕比例，原点在左上角，可附 `orientation` 为 `portrait` 或 `landscape`。简化工具 `phone_tap` 的 `x`、`y` 仍使用截图像素。

## 让 AI 操作

在「设置 → AI 与自动化」选择「多设备自动化」，测试连接并重新复制配置。默认 13 个工具。先用 `phone_list` 获取设备标识，核对平台和状态。此模式中每次调用单机工具都要传 `device`。每台设备独立保存最近的观察，不能跨设备使用编号。

- `phone_parallel` 传 `{"devices":["A","B"],"step":{"action":"observe"}}`。结果按请求顺序返回，`results[i].screen.imageIndex` 指向 MCP `content` 中的图片，下标 0 是文字报告。换成 `{"action":"tap","label":"Tap 0"}` 就能在两个已授权的测试应用内分别点击同名控件。遇到重名时失败，支持再用 `role` 限定。传 `image:false` 可省略图片。
- `phone_test` 传 `{"devices":["A","B"],"steps":[{"action":"wait","text":"SPProof"},{"action":"assert_not_text","text":"WRITE ERROR"}]}`。可指定 `parallelism` 和整体 `timeoutMs`。默认不返回画面，`image:true` 会尝试附加最终画面或断言失败后的诊断截图，可能含界面敏感信息。脚本返回的画面用于诊断，后续交互需重新观察。
- `phone_record` 传 `{"command":"start","device":"A"}`，然后在同一 MCP 连接中观察并执行单机操作。`{"command":"status"}` 查询进度，`{"command":"stop"}` 返回 `recording` 和变量名，`{"command":"cancel"}` 丢弃本次录制。只记录目标设备成功的单机动作和等待，不记录查询、批量操作或其他连接。收到 `full:true` 时先检查截断位置。
- 例如，`phone_observe` 返回「提交」按钮编号 7，调用 `phone_tap` 并传 `{"device":"A","id":7}`。停止时向 `phone_record` 传 `{"command":"stop","preferLabels":true}`。若点击前的完整层级中按钮的文字和类型组合唯一，脚本保存 `{"action":"tap","label":"提交","role":"Button"}`。回放会重新定位，找不到、匹配多个或层级不完整时终止该台设备的后续步骤。分享前检查控件文字是否适合公开。
- 默认仍按比例保存点击。即使启用 `preferLabels`，显式坐标点击、输入框、疑似回显本次输入或无法可靠识别的控件也会保留比例坐标。控件没有文字时，观察列表里用作提示的标识符或类型名不能充当可回放的文字。停止结果中的 `coordinateTaps` 列出这些步骤的序号，从 1 开始。布局变化可能导致误点，请先核对这些步骤。跨连接只需转交 `recording` 对象，输入值在回放时另行提供。
- `phone_replay` 传 `{"devices":["A","B"],"variables":{"input1":"demo"}}` 使用当前连接上次停止的录制。根据脚本提供全部变量，无输入步骤时省略 `variables`。若要跨连接使用，请把返回的 `recording` 对象保存在你控制的地方，或粘贴到桌面编辑器。回放桌面脚本时可直接传 `{"devices":["A"],"recording":{"version":1,"steps":[{"action":"observe"}]}}`。

以上 `A`、`B` 均需替换成实际设备标识。一次选择 1 至 8 台设备，最多同时运行 4 台。每台按步骤顺序独立执行，同一份变量供所有目标共用。MCP 批量请求默认超时 120 秒，最多 600 秒。权限、参数、变量和重复设备会在执行前检查。关闭输入和应用启动后仅能执行查看、等待、暂停和断言。MCP 的配置只约束使用该命令启动的客户端。

## 通过命令行运行

在授权测试机上复现编号截图、点击计数、单机失败隔离和录制回放，见[SP Check 多机真机测试](../../../test/device-regression/README.md#多台真机并行测试与录制回放)。

命令行读取同一份 JSON。`workflow validate` 在本地离线检查脚本，返回步骤数量和变量名。`workflow run` 需要同机的 Scrcpy Plus 已经启动。使用与桌面应用一致的配置目录，可传 `--profile` 绝对路径。脚本路径为 `-` 时从标准输入读取，不可同时从标准输入读取变量。文件按 UTF-8 解码，每份最多 1 MiB。运行超时默认 600000 毫秒，可通过 `--timeout-ms` 调小。

使用安装版时，macOS 可在终端建立一个仅限当前会话的函数。应用路径按实际安装位置调整。

```sh
scrcpy_plus() {
  local bundle="/Applications/Scrcpy Plus.app/Contents"
  ELECTRON_RUN_AS_NODE=1 "$bundle/MacOS/Scrcpy Plus" "$bundle/Resources/app.asar/cli/index.cjs" "$@"
}
scrcpy_plus workflow validate --file sp-check.json --json
scrcpy_plus devices list --json
scrcpy_plus workflow run --file sp-check.json --device A --device B --parallelism 2 --json
```

Windows 可将安装位置中的 `Scrcpy Plus.exe` 和同目录下的 `resources\app.asar\cli\index.cjs` 配对使用。下面的 PowerShell 例子仅在命令运行期间设置 Electron 环境变量。

```powershell
$AppDirectory = 'C:\Path\To\Scrcpy Plus'
$PreviousMode = $env:ELECTRON_RUN_AS_NODE
try {
  $env:ELECTRON_RUN_AS_NODE = '1'
  & "$AppDirectory\Scrcpy Plus.exe" "$AppDirectory\resources\app.asar\cli\index.cjs" workflow validate --file sp-check.json --json | Out-Host
} finally {
  $env:ELECTRON_RUN_AS_NODE = $PreviousMode
}
```

使用独立 npm 包时直接调用 `scrcpy-plus`。输入步骤所需的绑定通过 `--variables-stdin` 接收 JSON，不要把真实密码放进命令、环境变量示例或代码库。CI 可从受控的机密输入源管道传入。

```sh
printf '%s' '{"input1":"demo"}' | scrcpy-plus workflow run --file form.json --device A --variables-stdin --json
```

## 在 CI 中发布 JUnit 报告

给 `workflow run` 加上 `--junit <新文件路径>`，可同时使用 `--json`。请先创建父目录，每次运行使用新文件名。目标已存在或路径为 `-` 时，命令在发送设备操作前返回 2。如果运行后写入失败，标准错误会提示检查结果，标准输出仍保留工作流报告，退出码为 1。取消时仍为 130。请先确认设备上的操作结果，避免自动重试。

以下 GitLab CI 示例使用专用 Shell Runner。预先启动同一账户下的桌面服务，在受保护的流水线中提供已授权的设备键 `DEVICE_KEY`，并把含断言的 `sp-check.json` 放在项目根目录。CI 只收集本次的 XML。标准输出的 JSON 含设备键，示例将其丢弃。

```yaml
device-check:
  tags: [scrcpy-plus]
  script:
    - mkdir -p reports
    - scrcpy-plus workflow run --file sp-check.json --device "$DEVICE_KEY" --junit "reports/$CI_JOB_ID.xml" --json > /dev/null
  artifacts:
    when: always
    reports:
      junit: reports/$CI_JOB_ID.xml
```

每台设备对应一个测试用例，按 `--device` 顺序命名为 `Device 1`、`Device 2` 等。耗时单位为秒。XML 只记录首个失败步骤的序号、动作、错误码和已知执行状态，省略设备键、变量、截图及自由文本。断言未满足计为 `failure`，执行异常、取消（`CANCELLED`）和单独的清理失败（`CLEANUP_FAILED`）计为 `error`。步骤和清理同时失败时，保留步骤分类并在消息中追加清理失败，同一设备只计一次。

## 如何判断成功

桌面结果中，「已执行，未验证」表示所有步骤得到回执，脚本没有检查操作结果。即使屏幕尺寸不变，按钮移动后也可能误点。请在操作后添加文字或前台应用断言，检查预期页面。等待、观察和暂停不算断言。只有整次执行成功且脚本中的断言全部满足，设备才显示「断言已通过」。未执行的断言和清理失败会单独提示。

MCP 和 CLI 的 `ok` 表示请求是否产生了有效报告，`data.passed` 表示脚本执行成功（包括其中的断言）。无断言的脚本也可能返回 `passed: true`。每台设备有独立的 `passed`、`steps`、`skipped` 和 `elapsedMs`，步骤从 1 编号。CLI 全部执行成功时退出码为 0，产生未通过报告时为 1，参数错误时为 2，取消时为 130。

- 一台设备断线、断言失败或超时只停止该设备的后续步骤。其他设备可以继续。取消整次运行会阻止队列中的后续动作。
- 脚本占用期间，另一脚本在同一台设备上会收到 `BUSY`。在投屏窗口尝试手动接管会中断该设备的后续自动操作。若当前手势尚未结束，请等它释放后再手动操作。若服务连接中断、收到 `outcome:"unknown"` 或 `outcome:"completed"`，先查看手机，不要直接重跑有副作用的步骤。
- 会话清理失败时报告标出 `cleanupFailed`。脚本只释放自己的租约，保留用户和其他连接持有的投屏。服务异常或宿主强制退出时，临时租约由桌面端的超时机制回收。
