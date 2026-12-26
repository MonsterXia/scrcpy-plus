# 多设备自动化

用户可以在多端投屏里录制操作，保存为测试脚本，再选多台设备并行回放并查看逐步结果。

## Sub-features

- `automation-ready` 继承已选择的设备，排除未授权设备，空脚本无法运行。
- `recording` 在模拟投屏窗口点击和键入，确认录制计数、停止、追加文字断言和文本变量。
- `library-saved`、`library-confirm`、`library-deleted` 保存、加载和确认删除，核对脚本库文件。
- `invalid-script`、`script` 导入导出 JSON，拒绝错误版本，检查多台设备、并行数和运行变量。
- `passed`、`report-copied`、`partial-failure`、`cancelled` 核对两台通过、报告内容、仅一台未通过和同时停止。确认变量清理和租约释放。
- `checkpoint`、`checkpoint-failed` 核对步骤成功后采集、单台失败、顺序、复制报告排除图像、关闭释放与下次运行默认关闭。
- `automation-zh-dark` 切换中文深色，确认所选目标不变。导入仓库的只读 SP Check 示例，确认默认窗口能同时展示页面标题、三个步骤和运行按钮。

## How to get to it (user POV)

在「多端投屏」页勾选一台设备，打开「自动化」，点「录制操作」。在新窗口操作，回到主窗口点「完成录制」。添加断言，在「脚本库」命名保存，再选两台设备，填写变量，点「运行 / 回放」。展开结果或复制报告。可在执行长步骤时点「停止运行」。通过「编辑 JSON」导入已有脚本。

## Driving it with Playwright

Preconditions:

- 先完成 [Launch](../SKILL.md#launch)，需要两台可用模拟设备、一台待授权设备、仓库中的 `test/fixtures/automation-electron` 和 `docs/scrcpy-plus/automation/sp-check.json`。

运行 `npm run verify:desktop -- workflows`，限定 `#panel-devices[aria-hidden="false"] [data-automation]`。以下 `flow-*` 按钮均按 `data-action` 定位。

- **录制**　在设备列表勾选 Pixel 后点击 `[data-action="automation"]`。`automation-ready` 应继承 Pixel、排除待授权设备。监听新窗口并点 `flow-record`，在新窗口点 `Continue` 并填写测试文字。等 `recording` 显示两步，点 `flow-finish`。
- **编辑点击**　打开「编辑」，检查 1080 × 2400 上的原始比例和方向。拒绝越界坐标、空目标和小数延迟，检查 Tab、Esc、取消和撤销。在 `tap-suggestion` 核对推荐的 `Continue` 和 `Button`。先使用推荐再保留坐标，保存后验证比例不变，撤销后重新选择推荐并设置 25 毫秒。模拟按钮和取消按钮上移 200 像素后，只接受新中心 (540, 1600)。
- **Android 资源 ID**　在 `tap-android-id` 核对拒绝短 ID，编辑完整 ID 并存入脚本库。重载后 `tap-android-id-en`、`tap-android-id-zh` 分别检查英文和中文布局，两次只允许命中 (540, 1600) 与 (540, 1400)，第二次原落点为取消按钮。
- **保存与加载**　追加 `assert_text` 断言 `Ready`，打开 `flow-library`，以 `Smoke test` 保存。`library-saved` 应有同名行，磁盘重读结果包含点击、输入变量 `input1` 和文字断言，没有输入原文、运行绑定或设备键。清空、载入后复制 JSON，`script-copied` 应显示成功提示，复制内容应与保存的脚本相同。
- **校验导入**　在 `[data-flow="json"]` 填写 `{"version":2,"steps":[]}`，点 `flow-apply`。`invalid-script` 应显示脚本格式错误并禁用运行。恢复原脚本，再选 iPhone，设并行数为 2。填写 `input1` 后检查 `script`。
- **回放和报告**　点 `flow-run`，两台均应通过且变量已清空。展开 Pixel 结果核对三步，点 `flow-report`。`report-copied` 应有两台设备标识。追加仅 Pixel 满足的 `Android` 断言并重跑，再复制报告。`partial-failure` 应只有 iPhone 在第 4 步返回 `ASSERTION_FAILED`。
- **停止运行**　清空后添加 10000 毫秒暂停步骤。两台都开始后点 `flow-cancel`，两条结果都应显示已停止。复制报告，`cancelled` 应为两台在第 1 步暂停时返回 `CANCELLED`。核对 `audit.commands` 中两台各释放三次会话，没有多余输入。
- **删除和返回**　在脚本库点 `flow-delete`，`library-confirm` 时磁盘仍有脚本。点 `flow-delete-confirm` 后，`library-deleted` 中列表为空，报告的 `savedNames` 应为 `[]`。切换到中文深色后返回，确认两台仍选中。以中文重载修改后的脚本并回放。删去类型使文字重名，再改为不存在的目标，分别核对失败原因、后续跳过和零输入。导入 SP Check 示例，检查三个步骤和运行按钮。点「返回设备」后检查 `back-to-devices`。

## Gotchas

- 三次复制均按设备逐步检查，留存 `passedDevices` 和 `failedSteps`。`partial-failure` 和 `cancelled` 是有意触发的结果。原因、设备或步骤不符，出现跳过、清理失败或输入原文时必须报告失败。
- 使用临时配置的 `data/phone-workflows.json`，清理后用报告核对保存与删除。操作记录和无障碍快照包含测试输入，只使用示例值。
- 仅在验证进程模拟设备、投屏窗口及系统剪贴板边界。脚本库走实际 IPC 和临时配置，编排使用生产实现及测试设备服务。此流程不证明真机触摸、视频、WDA、跨设备坐标适配或真实并发延迟。
