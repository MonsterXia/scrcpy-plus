# 2026-12-17 三平台真机回归

基线为 `9f358cc4`，本轮验证该基线上的本地修复。macOS arm64 使用本机临时签名的 Scrcpy Plus 1.0.5-dev.7，连接 Android、USB iPhone 和鸿蒙各一台。**12 月 16 日记录的 10 个问题均已通过对应真机场景。** Windows 实机未纳入本轮。

第二次打包验证了鸿蒙、Android 和多机布局。iPhone 截图模式下的取帧复查暴露出重复编码超时，第三次打包补入修复，重新执行 iPhone 全部相关场景、Android 网页和概览、双机布局。三次打包都使用相同的 WDA 制品。各项以最后覆盖该路径的结果计数。

## 逐项结果

| 场景 | 基线与改动 | 真机验收 |
| --- | --- | --- |
| 鸿蒙网页 | CLI 和 MCP 解析不了 `Proto`、`State` 表头。[套接字列表](../../src/main/lib/hdc/webviewInspection.ts)兼容两种列名，保留前台进程及监听套接字检查。 | 两入口均读到 1 → 2 → 0 个目标，分别完成 3 次 DOM 读取。每份 382 字节，标题、中文和页面标记相符。 |
| iPhone 横屏点击与方向 | 基线横屏 10 次点按均未命中，12 次向右手势均转为竖向。[输入适配](../../src/main/lib/devices/ios.ts)在送入 XCTest 前按方向换算所有触点。 | 90°、270° 分别覆盖 WDA 截图和 ReplayKit 视频。桌面与 CLI 合计命中 8/8 个按钮，4/4 个空白点定位准确，最大偏差 0.5 个逻辑点。滑动、滚动、桌面滚轮共 12/12 次向右。 |
| 鸿蒙 USB 重连 | JPEG 旧连接失效后，未确认停止的采集会阻止下一次启动。[驱动恢复](../../src/main/lib/hdc/captureDriver.ts)核对服务、进程启动时间和唯一控制连接，经新通道确认旧采集停止。 | 三机投屏时只拔插鸿蒙一次。82 次轮询无查询错误，首次缺失至再次发现相隔 16.834 秒。旧会话停止，同一桌面进程首次重新申请投屏成功，帧序号 10 → 18，点按计数 0 → 1。另两台会话持续运行。 |
| iPhone 旋转后控制 | 转屏会使正在等待回执的输入返回 `OUTCOME_UNKNOWN`。[控制器](../../src/main/automation/controller.ts)区分画面重置、导航及后端断开，保留已发出的 WDA 操作回执，拒绝旧画面上尚未派发的操作。 | 竖屏 → 270° → 竖屏 → 90° → 竖屏，4 次输入都收到确认，4 次重新取帧后均能继续操作。无需重连控制。 |
| iPhone 文字与按键 | 原会话路由 `/keys` 返回未知命令。改用随包 WDA 的会话路由 `/wda/keys`。 | CLI 中英文混输与退格、MCP 英文数字与退格、合并窗口键入与退格、回车和 Tab 共 8 项。核对输入框、字符数、换行数和制表符数。 |
| Android 网页 | WebSocket 升级成功后，可选依赖的占位模块导致发送首条 DOM 命令失败。[桌面构建](../../script/lib/desktop-vite.ts)固定使用 `ws` 内置实现，同步发送失败立即报告。 | CLI 和 MCP 均读到 1 → 2 → 0 个目标，各读 3 份 242 字节 HTML。中文正确，未串页、未截断。 |
| 鸿蒙卸载同步 | MCP 卸载后桌面保留旧行。[卸载入口](../../src/main/lib/hdc/bundle.ts)仅在自动化操作成功后发送现有刷新事件。 | 过滤到唯一测试包后经 MCP 卸载。旧行自动消失，3.5 秒后和重新进入均未出现。恢复原版 1.0.1 后自动显示。全部应用数 209 → 208 → 209，用户应用数 9 → 8 → 9。 |
| 鸿蒙遥控器 | 无效的网格简写导致“下”遮挡其他按钮。[遥控器样式](../../src/renderer/main/components/overview/RemoteControllerModal.module.scss)分别声明区域、行和列。 | 在桌面逐个点击上、左、确定、右、下。五个按钮各自命中，手机对应计数各增加一次。 |
| Android 概览 | 中英文提示误称其余工具仅支持鸿蒙。更新两种语言的能力说明。 | 真机选中 Android 后，概览列出应用、文件、截图、Shell、Logcat、进程、布局和 WebView。中英文另经 [Electron 界面检查](../../script/check-plus-ui.mjs)。 |
| 多机并排状态 | 窗口调整视频比例时高度变化 1 个逻辑像素，查询误报独立。[布局判断](../../src/main/window/mirrorLayout.ts)按窗口 ID 比较原始边界，要求位置一致，宽高最多相差 1 个逻辑像素。 | 双机与三机各从合并、独立两种起点切至并排，每种重复 3 次。共 12/12 次即刻与 1.1 秒后均回报并排，窗口无重叠，切换后可取帧。 |

## iPhone 取帧与恢复边界

转屏时视频可以回落至截图。最终 4 次转屏都在输入确认后切换了画面，旧 `observationToken` 因此失效。依照[会话契约](../scrcpy-plus/automation/protocol.md#截图与会话契约)重新取帧，核对方向和计数，不重放输入。180° 倒置只做了自动化验证。

第二版在窗口可见且聚焦时，画布重新编码 PNG 一次最长实测约 6.7 秒，超过默认 2 秒的新鲜度要求。第三版仅在 WDA 图像成功绘制后复用当前帧的 PNG，转为视频或重置时清除缓存。四组连续读取共 28 次，CLI 耗时 71–130 毫秒，全部返回新鲜画面，各组帧序号均有前进。短间隔读取可能返回同一帧。

**另有待定位的 Broadcast 中断。** 首轮手机提示直播停止并显示 `Error in connect() function`，用户关闭提示后控制恢复。后两版各观察到一次 WDA 轮询 `EPIPE`，同一桌面会话自动恢复，第三版确认 Runner 进程发生替换。未发现对应的 WebDriverAgent 崩溃报告，不能据此判定退出原因，也不能推断每次断开都会弹窗。下次复现时应核对 Runner 和广播扩展的退出时间、系统终止原因与桌面恢复事件。未修改手机端组件或签名设置。

第三版恢复后，连续观察窗口约 7 分 53 秒。57 次采样的帧序号从 8636 增至 23807，期间 Runner 和广播扩展的进程标识保持稳定。距该次中断约 11 分钟时，桌面点击让真机按钮计数从 33 增至 34。该结果证明本次恢复后控制仍可使用，长期稳定性仍需继续观察。

## 复验入口

- 完整构建、本机临时签名打包、类型检查、ESLint、国际化、桌面第三方清单及 44 个自动化工具的离线安装检查通过。设置 `LICIA_TEST_CHROME` 为本机 Chrome 可执行文件后运行 `npm test`，Node 通过 3053 项、失败 0 项，6 项 Windows 专属用例跳过。Licia 默认和回退路径各通过 606 项，各保留 [4 项外部依赖排除](../../script/test-licia.mjs)。
- 两套 Electron 界面脚本通过，覆盖中英文概览、五向按键，以及使用模拟设备 IPC 的 PNG、H.264 与 180° 元数据。独立验证技能的启动、外观、概览和多端投屏场景均通过。
- [WebView 传输和打包](../../test/automation-webviews.test.cjs)、[鸿蒙应用事件](../../test/bundles.test.cjs)、[真实 TCP 断连与拒绝恢复场景](../../test/echo-uitest-bootstrap.test.cjs)。
- [iPhone 路由和坐标](../../test/plus-ios-mirror.test.cjs)、[输入排队与确认](../../test/automation-controller.test.cjs)、[截图生命周期](../../test/automation-frame-source.test.cjs)、[合并与并排](../../test/plus-mirror-modes.test.cjs)。
- 执行 `npm test`、`npm run check:types`、`node_modules/.bin/tsc -b tsconfig.node.json`、`npm run lint`。完整构建后运行 `npm run check:desktop-notices` 和 `npm run check:automation-package`。用独立证据目录分别运行 `node script/check-ios-ui.mjs <目录>` 和 `node script/check-plus-ui.mjs <目录>`。

## 收尾

Android 和 iPhone 上的临时应用均已卸载，相关进程和 IPA 暂存为零。鸿蒙原版样本已恢复安装并保持未运行，按授权丢弃的样本数据未还原。三台设备的应用标识清单与起点相同。Android 和 iPhone 的转发状态与起点一致，鸿蒙退出前仅有桌面控制服务转发，未留下测试网页转发。

三次客户端退出后投屏租约均为零，原设备选择和面板已复原，WDA 安装与签名绑定保留。未全局停止 iOS 系统广播。测试安装包、临时 macOS 制品和校验文件已移除。日志、屏幕和设备身份信息不随源码提交。本轮真机结果限于上述设备和场景，正式签名发行需单独验收。
