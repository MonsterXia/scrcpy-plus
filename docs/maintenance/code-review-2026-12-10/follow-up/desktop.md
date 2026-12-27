# 第二轮审查 · Electron 桌面、工作区与控件

十项桌面问题均已修复并完成下列定向回归。涉及原桌面行为的修复证据见[桌面 Runbook](../desktop.md)。真实设备和原生桌面交互仍需验收。

## UI2-01 进程 PID 复用会把已选中行移交给另一个应用

- **P2 · React 与生成的 Luna DataGrid 复现。** 进程面板按 PID 保存选中项，列表刷新后再按该 PID 查找当前进程。先选中合成应用 Alpha 的 PID 42，再刷新为 Beta 使用 PID 42。原行仍是选中状态，停止确认显示 Beta，点确认会对 Beta 发出操作。真实进程没有被操作。[进程选择及确认](../../../../src/renderer/main/components/process/Process.tsx#L38-L94)、[列表行身份](../../../../src/renderer/main/components/process/Process.tsx#L139-L154)、[网格数据更新](../../../../vendor/packages/ui-data-grid/src/data-grid/index.ts#L196-L225)
- **处理与验收。** 将选中项和确认绑定到设备代际、用户、包及可用的进程身份，刷新发现替换或无法核对时取消旧选择。提示实际是停止应用还是单个进程。覆盖 PID 复用、所选进程退出、菜单仍打开、正常刷新及正常确认。

## UI2-02 正常结束的 HarmonyOS HiLog 尾记录仍可能在桌面丢失

- **P2 · 生成的解析器和生产会话发布器端到端复现。** 第一轮 DEV-03 让解析器在正常结束前发送完整尾记录。如果末条 PID 未缓存，桌面发布函数先等待取进程名。随后到来的结束事件让该发布失效。合成实际解析器在 EOF 发出末行并启动 PID 查询，Renderer 只收到 `hilogEnded`，查询完成后也没有收到对应行。[结束前提交记录](../../../../vendor/packages/hdc-client/src/hdc/Hilog.ts#L71-L77)、[桌面发布与结束监听](../../../../src/main/lib/hdc/hilogSessions.ts#L40-L76)、[第一轮 DEV-03](../devices.md#dev-03-harmonyos-hilog-延迟或丢失最后一条记录并截断多行消息)
- **处理与验收。** 正常结束前用 PID 兜底提交已完成记录，或按有界规则排空最后一批并补齐标签。显式取消和换代继续撤回旧记录。测试 PID 未缓存、正常 EOF、查找失败及换代。

## UI2-03 并排布局会将未搬动的全屏窗口计为成功

- **P2 · 生产布局函数和合成窗口复现。** 平铺计算给全屏镜像分配单元格，实际跳过其位置更新。布局仍持久化为并排。用一个全屏和一个普通镜像执行并排，返回并排状态，但全屏窗留在原地，两窗口占用重叠区域。[平铺及跳过全屏](../../../../src/main/window/arrangeMirrors.ts#L6-L17)、[工作区布局保存](../../../../src/main/window/mirrorLayout.ts#L32-L44)、[桌面平铺入口](../../../../src/main/window/main.ts#L57-L61)
- **处理与验收。** 用户触发并排时在明确的原生全屏退出完成后再摆放，或在无法摆放时返回可见状态和失败原因。覆盖两种平铺入口、分屏与不同显示器，以及实际 macOS 和 Windows 全屏过渡。

## UI2-04 HarmonyOS 进程页的应用过滤不刷新已安装包

- **P2 · React 与生成的 Luna DataGrid 复现。** 进程页每次进入只取一次已装应用。定时和手动刷新只读进程。启动合成新应用 Beta 后，主机已收到其进程，但应用过滤仍用 Alpha 的旧包列表，显示无匹配。已验证在同一台选中设备点击刷新也不会再读包列表。[进程和应用清单](../../../../src/renderer/main/components/process/useProcessSnapshot.ts#L25-L64)
- **处理与验收。** 手动刷新同步更新应用清单，并通过安装通知或有限频率重读涵盖设备侧安装变化。保留上次有效清单和可见错误状态。测试同设备安装、移除、断连和临时查询失败。

## UI2-05 离开应用页后，旧右键菜单仍能触发原操作

- **P3 · 合成 React 回调复现。** 共享右键菜单延迟一段时间后才显示。已访问页在切换时保持挂载，应用回调只核对设备和目录版本。合成用例切换到概览后调用原菜单的打开操作，旧包的启动调用仍被发出。原生菜单延迟部分为静态链路证据。[菜单显示延迟](../../../../src/share/renderer/lib/contextMenu.ts#L25-L37)、[保留已访问页面](../../../../src/renderer/main/components/workspace/Panel.tsx#L9-L22)、[应用操作范围](../../../../src/renderer/main/components/application/useApplicationCatalog.ts#L85-L88)、[右键动作](../../../../src/renderer/main/components/application/Application.tsx#L122-L130)
- **处理与验收。** 在离开页面时取消待打开的菜单，并将菜单位操作绑到当前访问代际。测试打开前切页、菜单打开后切页和切回原设备再使用新菜单。

## UI2-06 iOS 截图覆盖保存失败可能损坏目的文件

- **P2 · 临时文件写入失败复现。** WDA 截图保存直接调用默认截断的 `writeFile`。对临时旧文件模拟写入上限，原目的文件被替换成一半内容后，写入才返回 `EFBIG`。用户已确认覆盖的旧文件在保存失败时无法保留。[iOS 保存入口](../../../../src/renderer/main/components/ios/IosWdaTools.tsx#L61-L73)、[preload 写文件接口](../../../../src/share/preload/node.ts#L23-L32)
- **处理与验收。** 将选择结果交给主进程，用同目录暂存后原子替换。确保无空间、权限变化和写入中断时原文件完整。测试用户同意覆盖的成功路径及取消时的零写入。

## UI2-07 布局工具可能把不同时刻的层级叠到旧截图上

- **P2 · 合成 React 界面复现。** 布局先截图并等待图片解码，再单独请求节点层级。只核对目标身份和 XML，不核对两份数据的几何代际。模拟先返回 100×200 竖屏图像，再返回横屏层级，超出旧图范围的节点被接受，显示和选择归属错误。[顺序捕获与核对](../../../../src/renderer/main/components/layout/Layout.tsx#L140-L169)
- **处理与验收。** 在两次读取之间核对显示代际、方向和坐标范围。在支持原子快照的设备上优先走配对接口。覆盖横竖屏切换、同尺寸内容切换和普通稳定截图。

## UI2-08 剪贴板写入失败后仍可能提示已复制

- **P3 · 合成 DOM 复现。** Licia 的兼容复制路径忽略 `execCommand` 返回的 false。应用详情在调用后无条件提示已复制。让合成 DOM 的复制返回 false，应用仍走成功路径。[兼容复制](../../../../vendor/packages/utilities/src/copy.ts#L22-L26)、[应用详情反馈](../../../../src/renderer/main/components/application/BundleInfoModal.tsx#L44-L54)、[现有剪贴板结果接口](../../../../src/share/renderer/lib/clipboard.ts#L4-L30)
- **处理与验收。** 将活跃调用迁移到已有的结果感知复制接口，只有成功才提示。覆盖权限拒绝、浏览器兼容路径、应用详情、HiLog 和 Shell 中的复制。

## UI2-09 共享网格排序及分隔条调整缺少键盘入口

- **P3 · 网格实装合成复现，分隔条静态确认。** Luna 可排序表头只有指针点击，实际进程表头不能用 Tab 到达，向表头派发 Enter 也不会更新排序状态，鼠标点击则可以。布局分隔条只监听指针拖动，无键盘尺寸调整。涉及使用相同网格的应用、进程、网页和端口列表。[表头 DOM 和事件](../../../../vendor/packages/ui-data-grid/src/data-grid/index.ts#L364-L398)、[分隔条交互](../../../../vendor/packages/ui-split-pane/src/split-pane/index.ts#L87-L94)
- **处理与验收。** 在可排序表头内使用有标签的按钮，保留表头上的 `aria-sort`。为分隔条提供语义、焦点与箭头调整。复核 Tab、Enter、Space、方向键及原有行操作。

## UI2-10 移动窗口后立即最大化或全屏，仍可能丢失普通窗口位置

- **P3 · Windows/macOS 条件的共享窗口合成复现。** 上轮 UI-02 添加了关闭前保存，但在一秒延迟内进入全屏或最大化时，待保存的普通尺寸被新状态覆盖或清空。移动窗口后立即最大化或全屏再关闭，下一次恢复读到更早的普通位置。[捕获待保存位置](../../../../src/share/main/lib/window.ts#L212-L240)、[关闭保存](../../../../src/share/main/lib/window.ts#L255-L263)、[第一轮 UI-02](../desktop.md#ui-02-紧接退出会丢失工作区设置或最后窗口位置)
- **处理与验收。** 分别保存最新普通尺寸和当前窗口模式，进入特殊模式时保留最后有效位置。测试 Windows 最大化、macOS 全屏、正常移动和快速关闭。

## 本轮修复证据

| 编号 | 已验证结果 | 定向测试 |
| --- | --- | --- |
| UI2-01 | 同一 PID 的名称、包或用户变化会撤销选择。轮询发现进程退出后关闭确认，传入停止操作的连接代际及 Android 用户来自已显示的进程快照。HarmonyOS 当前进程 API 无启动时间，完全相同的身份字段无法区分两次启动。 | [进程工作区](../../../../test/debug-workspaces.test.cjs) |
| UI2-02 | 未查到名称时有限等待，队列上限为 128 条，等待上限为 150 毫秒。正常结束前按顺序写入完整记录，未知归属使用 PID。主动取消、暂停、传输错误和换代继续丢弃尚未提交的旧批次。 | [HiLog 会话](../../../../test/hilog-lifecycle.test.cjs)、[解析器](../../../../test/hdc-client-hilog.test.cjs) |
| UI2-03 | 两个并排入口在任何选定镜像仍处于原生全屏时返回明确错误。验证拒绝发生在窗口移动和原布局清理之前。 | [并排布局](../../../../test/automation-layout.test.cjs) |
| UI2-04 | 显式刷新读取应用清单，安装通知立即使清单过期，在活动进程页以 30 秒上限重读。临时失败保留上次清单并显示读取错误。 | [进程工作区](../../../../test/debug-workspaces.test.cjs) |
| UI2-05 | 离开应用页会撤销访问代际，阻止延迟菜单显示及已经生成的旧菜单操作。切回应用页后新菜单可用。 | [应用目录与菜单](../../../../test/application-refresh.test.cjs) |
| UI2-06 | 主进程取得保存位置，用同目录独立临时区域写入并原子替换。模拟写到一半失败时原文件完整，取消不写文件，成功后仅有目标文件。 | [iOS WDA 工具 IPC](../../../../test/ios-wda-tools.test.cjs) |
| UI2-07 | 通过读取层级前后的相同画面验证组合快照。两张截图不同则保留之前可用的快照并显示双语重试提示。Android、HarmonyOS 接口分开采集，期间发生且恢复的画面变化仍可能无法检测。 | [布局工作区](../../../../test/layout-workspace.test.cjs) |
| UI2-08 | 应用详情仅在剪贴板回报成功时告知用户。HiLog 与 Shell 使用相同的结果接口，兼容复制的 `false` 分支按失败处理。 | [应用键盘与剪贴板](../../../../test/application-keyboard.test.cjs)、[Licia DOM](../../../../test/utilities-renderer-dom.test.cjs)、[日志与终端](../../../../test/debug-workspaces.test.cjs) |
| UI2-09 | 真实 Luna 生成包的表头以内置按钮提供键盘焦点和排序，语言切换保留按钮身份。分隔条具备焦点、尺寸和方向语义，方向键调整面板宽度。 | [DataGrid](../../../../test/data-grid-height.test.cjs)、[布局控件](../../../../test/ui-layout-runtime.test.cjs) |
| UI2-10 | 特殊窗口状态保留上次有效的普通窗口位置，关闭时写入该位置和 Windows 最大化状态。 | [共享窗口生命周期](../../../../test/shared-window-lifecycle.test.cjs) |

## 辅助窗口追加发现

- **UI2-11 · P2 · 应用日志导出失败可损坏已选文件。** 从应用日志保存 IPC 经原生选择器确认已有文件，再模拟写入部分内容后发生 I/O 错误。原实现返回错误时目标文件已被截断。应用日志与 WDA 截图现共用同卷原子导出。临时目录回归覆盖原文件保留、成功替换、不留下暂存物、取消不写入和请求归属。窗口关闭或主文档更换后拒绝继续处理已返回的选择器结果。Windows 的原生覆盖选择器仍待验收。[共享导出](../../../../src/share/main/lib/writeFileAtomically.ts) · [日志 IPC](../../../../src/share/main/window/terminal.ts) · [正常入口回归](../../../../test/shared-log-window.test.cjs)

桌面四个源目录的逐文件职责、实际核对边界和测试映射见[桌面文件审查表](../full/desktop-files.tsv)。

- **UI2-12 · P2 · 截断的 H.264 SPS 可污染解码配置。** Annex-B 包里相邻 NAL 之前的 SPS 缺少字节时，旧代码按整包长度验证，因此会借用下一段起始码拼出错误的 H.264 配置。单段截断也会在抛错前缓存损坏的 SPS。现在使用各 NAL 的实际长度，在所有参数集通过校验后才更新解码器；失败时保留上次确认过的配置。经合成 WebCodecs 测试，截断组合包和重复截断包均报错，合法的下一关键帧仍用有效配置恢复。实际 Android/HarmonyOS/iOS 编解码需真机验收。[解码器](../../../../src/renderer/screencast/lib/H264Decoder.ts) · [回归](../../../../test/h264-decoder.test.cjs)
