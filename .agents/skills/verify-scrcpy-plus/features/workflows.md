# 多设备自动化

用户可以从「测试项目」或「多端投屏」中的「自动化」打开同一份脚本，录制操作、保存脚本，再选多台设备并行回放并查看逐步结果。

## Sub-features

- `npm run verify:desktop -- workflows workflow-links` 在[三端模拟场景](../../../../test/fixtures/automation-electron/workflow-links.cjs)中检查起始链接编辑、运行前确认、系统回执和目的页面断言，核对 HTML 预览中保留两项结论，复制报告与本地历史不含运行变量值。

- `npm run verify:desktop -- workflows environment-suite` 在[两套模拟环境](../../../../test/fixtures/automation-electron/environment-suite.cjs)通过界面保存同一套件和独立基准，核对有效应用版本、检查点、缺失复核、通过与差异、单次历史和切换后恢复的关联。完整流程与前面的 `workflow-links` 共享临时配置，统一选择保留 200 条并核对原摘要未变，避免触发缩减历史的确认框。

- `npm run verify:desktop -- workflows workflow-suites` 用[冒烟、登录、订单脚本](../../../../test/fixtures/automation-electron/workflow-suites.cjs)核对顺序、子集、失败策略、取消、脚本更新后禁用及单次运行记录。

- `npm run verify:desktop -- workflows environment-data` 在[独立配置](../../../../test/fixtures/automation-electron/environment-data.cjs)创建组合和具名数据集，核对英文与中文的成员、行分配、切换与设备换代清空输入、报告和历史排除临时值。

- 可单独运行 `npm run verify:desktop -- workflows project-environments`。在[测试环境](../../../../test/fixtures/automation-electron/project-environments.cjs)中核对英文浅色和中文深色的一级导航、草稿保留、三端标识、两种 Android 资源、缺项阻断、切换前取消、恢复原始脚本与本机环境。模拟应用同名，记录启动请求和点击回执，不执行安装。

- `automation-ready` 继承已选择的设备，排除未授权设备，空脚本无法运行。
- `recording` 在模拟投屏窗口点击和键入，确认录制计数、停止、追加文字断言和文本变量。
- `mirror-en-US-light` 和 `mirror-zh-CN-dark` 检查独立的[模拟投屏窗口](../../../../test/fixtures/automation-electron/mirror.tsx)。标题栏只有一行，设备名与示例文字分开显示，底部主按钮居中且不裁切。用 Tab 在关闭、输入框和继续之间循环。用 Shift+Tab 回到主按钮，在 `mirror-focus-*` 中核对外侧焦点框。英文浅色下用鼠标点「Continue」，完成录制后点关闭。中文深色下用 Enter 激活「继续」，完成录制后按 Esc。模拟点击仍落在 1080 × 2400 屏幕的 (540, 1800)。
- `coordinate-risk-en`、`coordinate-risk-zh` 核对回放前的坐标和方向风险、原录制建议、逐步编辑与撤销。
- `checkpoints-select-zh`、`checkpoints-select-en` 验证原步骤号多选和撤销。`checkpoints-compare-zh`、`checkpoints-compare-en` 分别检查三台模拟设备的对应画面及超时、缺图原因。
- `assertion-suggestion-zh`、`assertion-edited-en`、`assertion-cancelled-en` 核对本次录制的下一页断言建议、逐条取舍和误入取消页时的失败。
- `library-saved`、`library-confirm`、`library-deleted` 保存、加载和确认删除，核对脚本库文件。
- `invalid-script`、`script` 导入导出 JSON，拒绝错误版本，检查多台设备、并行数和运行变量。
- `strict-no-assertions` 和 `strict-missing-ios` 核对「每台设备都须执行断言」默认关闭。开启后，仅暂停时列出两台设备，只有 Android 断言时只列出 iPhone，均禁用运行。关闭后保留原有运行行为。补齐两端断言后重新开启，`platform-mixed` 应显示两端都通过。
- `timeline-failure-en`、`timeline-wait-zh` 和 `timeline-retry-zh` 在[独立场景](../../../../test/fixtures/automation-electron/run-timeline.cjs)核对三台并行、iPhone 提前失败、平台跳过、延时和只重跑失败设备。按键和点击选中事件后核对设备请求数不变，关闭后焦点返回时间线按钮。
- `entries-edit-zh`、`entries-zh`、`entries-unreached-zh` 和 `entries-en` 在[预期入口样例](../../../../test/fixtures/automation-electron/project-entries.cjs)核对离线编辑、脚本库保存和加载、两页多端的同义、缺席、例外、重名和页面未到达。复核和忽略保留原判断，返回先前页面不读设备，关闭后清除标记，临时脚本删除后库和历史与原先一致。
- `timeline-logs-en`、`timeline-logs-zh`、`timeline-stack-en` 和 `timeline-stack-zh` 检查 iPhone 缺少日志、Pixel 设备时钟快 5 秒、缓冲淘汰提示、完整堆栈与其他进程隔离。展开后编辑并勾选，核对隔离剪贴板中只有所选文字。按 Esc 或返回按钮应回到原步骤。
- [检查点场景](../../../../test/fixtures/automation-electron/multi-checkpoint.cjs)的 `timeline-frame-zh` 和 `timeline-frame-en` 核对选中步骤的截图像素和有符号时间差。`timeline-discarded-zh` 和 `timeline-rerun-en` 检查关闭对比与重跑。模拟投屏提供回溯开关、过期、越界及定位结果，检查设备命令没有增加。另用 `node --test test/automation-run-rewind.test.cjs test/rewind-buffer.test.cjs` 检查授权、取消、时钟变化与淘汰。实际投屏解码须单独核验。
- `timeline-performance-en` 和 `timeline-performance-zh` 在运行时间线验证一次 Android 前台采样与未勾选设备并行。检查基准点、延迟采样的读取区间、进程切换、未测设备和重跑。选择内存峰值后应回到第 4 步，左方向键返回第 1 步。核对预览与本轮采样分别结束，查看和关闭均不增加设备请求。
- `passed`、`report-copied`、`partial-failure`、`cancelled` 核对两台通过、报告内容、仅一台未通过和同时停止。确认变量清理和租约释放。
- `checkpoint`、`checkpoint-failed` 核对步骤成功后采集、单台失败、顺序、复制报告排除图像、关闭释放与下次运行默认关闭。
- `automation-zh-dark` 切换中文深色，确认所选目标不变。导入仓库的只读 SP Check 示例，确认默认窗口能同时展示页面标题、三个步骤和运行按钮。
- `example-passed`、`example-failure`、`example-preview`、`example-retry` 验证内置只读示例、失败截图、脱敏预览和仅重跑失败设备。

## How to get to it (user POV)

从侧栏打开「测试项目」，可定位脚本库、项目、部署、运行数据和历史。也可在「多端投屏」里打开「自动化」并编辑 JSON。先按 Enter 切到「测试项目」，再在侧栏的「多端投屏」按钮上按空格，原先的编辑器仍展开，未应用的内容会保留。

在「多端投屏」页勾选一台设备，打开「自动化」，点「录制操作」。在新窗口操作，回到主窗口点「完成录制」。添加断言，在「脚本库」命名保存，再选两台设备，填写变量，点「运行 / 回放」。展开结果或复制报告。可在执行长步骤时点「停止运行」。通过「编辑 JSON」导入已有脚本。也可以点「只读示例」载入文字检查。要保留本次失败画面，运行前勾选「本次断言失败时截图」。在结果区点「导出 HTML」预览，或在「重跑失败设备」勾选设备并确认后重跑。

要从应用链接开始，打开「测试项目」，在「应用映射」保存三端标识，再到「起始链接」选择别名、填写链接模板和目标页面文字。回到工作流后选择设备，填写运行变量，点「运行 / 回放」。在确认框核对每台设备、目标应用和地址，确认后再展开设备结果查看回执和页面状态。

## Driving it with Playwright

Preconditions:

- 先完成 [Launch](../SKILL.md#launch)，需要仓库中的 `test/fixtures/automation-electron` 和 `docs/scrcpy-plus/automation/sp-check.json`。默认场景使用两台可用模拟设备、一台待授权设备。`project-environments` 使用 Android、iPhone 和鸿蒙三台可用模拟设备。

运行 `npm run verify:desktop -- workflows`，在多端投屏中限定 `#panel-devices[aria-hidden="false"] [data-automation]`，切到测试项目后改用 `#panel-projects[aria-hidden="false"] [data-automation]`。以下 `flow-*` 按钮均按 `data-action` 定位。

- **测试项目导航**　在 `project-environments` 的英文首次导入和中文恢复基础脚本后，分别填入未应用的 JSON。对 `[data-navigation="projects"]` 按 Enter，核对 `projects-en` 和 `projects-zh` 的标题及 `[data-project-nav]` 五个入口。编辑时仅历史入口可用。对 `[data-navigation="devices"]` 按空格，核对 `projects-draft-en` 和 `projects-draft-zh`。两次切换都应只有一个编辑器，文本框节点、草稿与勾选保持不变。隔离配置的 `main.json` 中 `panel` 依次保存为 `projects` 和 `devices`，模拟设备没有收到额外命令。
- **录制**　在设备列表勾选 Pixel 后点击 `[data-action="automation"]`。`automation-ready` 应继承 Pixel、排除待授权设备。监听新窗口并点 `flow-record`，在新窗口点 `Continue` 并填写测试文字。等 `recording` 显示两步，点 `flow-finish`。
- **编辑点击**　打开「编辑」，检查 1080 × 2400 上的原始比例和方向。拒绝越界坐标、空目标和小数延迟，检查 Tab、Esc、取消和撤销。在 `tap-suggestion` 核对推荐的 `Continue` 和 `Button`。先使用推荐再保留坐标，保存后验证比例不变，撤销后重新选择推荐并设置 25 毫秒。模拟按钮和取消按钮上移 200 像素后，只接受新中心 (540, 1600)。
- **保存与加载**　追加 `assert_text` 断言 `Ready`，打开 `flow-library`，以 `Smoke test` 保存。`library-saved` 应有同名行，磁盘重读结果包含点击、输入变量 `input1` 和文字断言，没有输入原文、运行绑定或设备键。清空、载入后复制 JSON，`script-copied` 应显示成功提示，复制内容应与保存的脚本相同。
- **校验导入**　在 `[data-flow="json"]` 填写 `{"version":2,"steps":[]}`，点 `flow-apply`。`invalid-script` 应显示脚本格式错误并禁用运行。恢复原脚本，再选 iPhone，设并行数为 2。填写 `input1`，将「成功后截图」选为第 3 步，检查 `script`。
- **回放和检查点**　点 `flow-run`，两台均应通过，变量清空，截图选择复位为关闭。展开 Pixel 核对三步。为下次运行选择第 1 步，再点 `flow-compare`。在 `checkpoint` 中按 Pixel、iPhone 的顺序查看本次第 3 步的两幅画面，历史截图不能重试。按 Esc 丢弃画面，第 1 步仍选中。点 `flow-report` 复制，`report-copied` 应有两台标识，不含截图。
- **AI 一致性检查**　在第 3 步双端成功时，用隔离模拟客户端配对。英文浅色下检查 `review-mask-en` 中 Android 顶部 300 像素为纯黑、`review-preview-en` 两图分别确认，确认前客户端无法读取。模拟客户端逐张独取，iOS 保持原像素。用 `review-human-en` 核对 AI 存疑与人工预期差异并列，Esc 后焦点返回入口，重开并复制到隔离剪贴板，未泄露图像、标识或变量。核对无新增设备命令。中文深色在平台跳过时检查 `review-missing-zh` 禁止勾选缺失画面。该场景只验证模拟客户端，不连接外部模型。
- **部分失败**　追加仅 Pixel 满足的 `Android` 断言，截图改为第 4 步，重填变量并运行。打开对比，`checkpoint-failed` 应有一张截图和一栏失败。按 Esc 丢弃后再复制报告，`partial-failure` 应只有 iPhone 在第 4 步返回 `ASSERTION_FAILED`。
- **停止运行**　清空后添加 10000 毫秒暂停步骤。两台都开始后点 `flow-cancel`，两条结果都应显示已停止。复制报告，`cancelled` 应为两台在第 1 步暂停时返回 `CANCELLED`。核对 `audit.commands` 中两台各释放三次会话，没有多余输入。
- **删除和重载**　在脚本库点 `flow-delete`，`library-confirm` 时磁盘仍有脚本。点 `flow-delete-confirm` 后，`library-deleted` 中列表为空，报告的 `savedNames` 应为 `[]`。切换到中文深色后返回，确认两台仍选中。以中文重载修改后的脚本并回放。删去类型使文字重名，再改为不存在的目标，在 `tap-ambiguous` 和 `tap-missing` 分别核对失败原因、后续跳过两步和零输入。
- **Android 资源 ID**　拒绝短 ID，编辑完整 ID 并存入脚本库。重载后，`tap-android-id-en`、`tap-android-id-zh` 分别使用英文和中文的模拟手机控件，桌面保持中文。两次各点击一次，坐标依次为 (540, 1600) 和 (540, 1400)。脚本不含断言，结果应为「已执行」。
- **只读示例**　先导入仓库 SP Check JSON，在 `automation-zh-dark` 检查三步和运行按钮。再点 `flow-example`，填写 `Ready`，勾选先等待和替换当前步骤。确认替换前不能载入。运行后 `example-passed` 应为两台通过。
- **失败截图和报告预览**　再次载入示例，改用 `Android` 且不等待。勾选本次失败截图再运行，`example-failure` 中只有 iPhone 失败，现场图为 1080 × 2400，截图选项已复位。点 `flow-html`，`example-preview` 应按设备 1、2 展示，不含设备名称、标识、步骤参数或图片。按 Esc 后焦点回到导出按钮。本流程只验预览，不保存 HTML。
- **重跑和返回**　只能勾选 iPhone，确认前不能重跑。确认并点 `flow-retry`，`example-retry` 指向原运行且只展示该台的断言失败，无截图。核对重跑只申请并释放了 iPhone 会话。两次示例及重跑均无输入或应用启动请求。点「返回设备」检查 `back-to-devices`。

- **问题草稿分析**　英文浅色的 `analysis-preview-en` 仅选择模拟 iOS 失败步骤，`analysis-result-en` 显示资料不足和原步骤引用。中文深色的 `analysis-preview-zh` 在模拟 Android 失败后只选两行，核对遮挡、未选行未传、预览前后默认无授权。`analysis-result-zh` 核对事实、假设、建议与日志引用。两次都用独立本机模拟客户端验证读取一次、关闭恢复焦点、无额外设备请求。只使用测试文本。

- **控件修复**　在同一临时配置中重新启动，选模拟 iPhone，用旧名称 Next 找不到按钮。中文深色的 `repair-local-zh` 比较本地候选 Continue，拒绝后检查原稿和输入计数不变。英文浅色下只勾选 Continue，`repair-share-en` 中复制的请求不得含其他控件、设备、变量值或脚本。模拟客户端回传候选 ID 和理由，核对 `repair-diff-en`。重名应阻止保存。改名另存副本，单独载入并重新勾选目标和填写变量，点击运行后 `repair-trial` 才能出现输入和通过结果。最后从脚本库载入原稿核对定位不变。

- **等待控件可点击**　在控件修复后的模拟 iPhone 上，`wait-clickable-timeout-en` 用两个同类型按钮验证超时跳过点击。`wait-clickable-add-en` 在英文浅色下添加别名等待，切换中文深色后编辑并校验上限，检查 `wait-clickable-invalid-zh`，按 Esc 恢复焦点。`wait-clickable-executed-zh` 核对仅 iOS、3000 毫秒、已执行且未验证，复制报告并检查两次运行均零输入。

- **等待文字或控件消失**　`wait-gone-add-zh` 在中文深色下添加控件别名，`wait-gone-present-zh` 核对遮罩仍在时超时，跳过后续点击。切换英文浅色，在 `wait-gone-edit-en` 改为文字，保留 iOS 限定，`wait-gone-executed-en` 核对首次可见、随后消失，至少读取两次层级，零输入且未验证业务结果。

- **坐标风险**　在控件修复后重新启动，选择模拟 Pixel，导入带项目、控件别名、iOS 限定点击和横屏坐标的脚本，追加录制一次 Continue。点「运行 / 回放」，英文浅色和中文深色下列表都应仅显示第 3、4 步，分别提示方向冲突和 Continue 按钮建议。用 Tab、Esc 与取消按钮检查焦点和原稿。编辑第 4 步采用建议，核对项目与别名不变，撤销后重新采纳。移除横屏和别名步骤后，确认没有设备命令。再次运行，`coordinate-repaired` 只应点击上移后的 (540, 1600)，原坐标 (540, 1800) 已是 Cancel。另导入指向新中心的坐标，确认无原录制建议，明确保留后才多一次点击，`coordinate-kept` 核对坐标不变。

- **多个检查点**　在独立的 `multi-checkpoint` 场景中，用可用的模拟鸿蒙设备替换待授权设备。在「成功后截图」选第 2 步后切换多选，新增勾选并按 Esc，确认仍为第 2 步。再勾选三步，以并行数 3 运行，按 1、3、2 切换「查看检查点」，核对列序和每台设备蓝色标记的像素位置。关闭第 2 组对比和第 1 组基准图，第 3 组仍可用。检查离开时释放其余图片。英文界面再运行，检查平台跳过、超时和缺图，重跑时不要重新勾选。三次运行共 13 次取图，不能因切换或关闭而补拍。

- **录制后建议断言**　在多个检查点场景后重新启动，切换为中文深色，选择模拟 Pixel，导入带应用、控件别名和一步暂停的脚本。确认推荐默认关闭，勾选后录制点击 Continue，等下一轮轮询再结束。开关应复位，仅在第 2 步后推荐 Ready Android，显示确认文字所用的等待时间。拒绝后 JSON 保留原坐标和项目，撤销后恢复建议。切英文浅色，改写为 Ready 后采纳，核对第 3 步的文字和等待时间后撤销。再采纳 Ready Android，把第 2 步换成录制的 Continue 按钮，核对未发出设备命令。运行时只点击一次 (540, 1600)，模拟设备误入 Cancelled 页，复制报告核对第 3 步先等待再返回 `ASSERTION_FAILED`。

- **页面地图**　在 [page-map 场景](../../../../test/fixtures/automation-electron/page-map.cjs)使用 760 × 640 窗口。`page-grant-en` 和 `page-grant-zh` 检查精确授权、无效输入和开启前无额外读取。英文浅色 `page-path-en` 从首页到搜索和详情，返回搜索再停留。`page-corrected-en` 将最后一次采样拆出再合并，从来源回到第 3 步。复核下一次运行无页面请求、清除的取消与确认、Esc 焦点恢复以及脚本库未改变。中文深色 `page-recorded-zh` 从模拟投屏追加一次点击，核对第 2 步与编辑器中的脚本版本一致，切页后路径和授权消失。
- **页面覆盖**　同一场景先核对未设置范围时不显示统计。英文浅色 `page-coverage-en` 包含 4 个预期页面，访问 3 页、验证 1 页、未覆盖 1 页、曾异常 1 页。全部路径访问 6 次，其中重复 3 次，平台跳过 2 步。从首页进入来源，核对 5 个步骤共 8 次采样，按 Tab 仍在来源列表。用 `page-failure-en` 核对重跑成功后还能回到原失败步骤及脚本版本。中文深色 `page-coverage-zh` 核对手动录制访问两页、验证零页。

- **三端起始链接**　单独执行 `npm run verify:desktop -- workflows workflow-links`。导入三条平台限定的起始链接和一步暂停，检查英文浅色与中文深色下的 `links-invalid-*`，链接带片段时应阻止保存。修正模板后，勾选三台设备并启用每台设备都须执行断言。输入临时变量，在 `links-confirm-*` 核对地址不带查询值、取消按钮默认聚焦、Tab 留在弹窗内。按 Esc 返回运行按钮，确认无设备命令或新增历史。重新点击并确认后，`links-matched-en` 应有三台通过。换中文深色，再分别确认两次，`links-wrong-app-zh` 应显示 iPhone 请求已接受但前台应用不符，`links-unknown-zh` 应提示回执未知。两轮都应只有 iPhone 停在第 3 步且不能直接重试，其他两台完成第 4 步。核对每轮先完成三端只读预检，每台只派发一次并释放一次会话。

## Gotchas

- `workflow-links` 只模拟已就绪的设备服务和已有的 iPhone WDA 会话。模拟端检查查询值编码，运行变量用密码框显示，文本快照过滤变量值，命令记录只保留操作和设备键。不得填写真实令牌。真实系统分发、应用跳转和页面识别仍需授权的设备和测试应用验收。

- `history-enabled` 在全新配置确认历史默认关闭，选择保留 20 条并检查 Esc 后的焦点。中文深色下的 `history-version` 按当前脚本版本核对首次与重跑、断言通过率及失败步骤。仅看重跑后取消清空，核对磁盘上全部摘要仍在，再确认清空并核对保留上限未变。设备服务使用上述模拟边界，摘要写入临时配置的 `data/phone-workflow-history.json`。

- 三份复制报告均按设备逐步检查，留存 `passedDevices` 和 `failedSteps`。`partial-failure` 和 `cancelled` 是有意触发的结果。这三份报告如有原因、设备或步骤不符，出现跳过、清理失败或输入原文，必须报告失败。
- 使用临时配置的 `data/phone-workflows.json`，清理后用报告核对保存与删除。操作记录和无障碍快照包含测试输入，只使用示例值。
- 仅在验证进程模拟设备、投屏窗口及系统剪贴板边界。脚本库走实际 IPC 和临时配置，编排使用生产实现及测试设备服务。此流程不证明真机触摸、视频、WDA、跨设备坐标适配或真实并发延迟。
