# Android 和 USB iPhone 投屏输入

在独立窗口或合并窗口中点击目标手机的输入框，再用电脑输入法选词。确认后，只有当前画面会收到提交的文字。候选期间可以退格、选词或取消。切换到另一栏、打开工具、失去焦点或断线时，会丢弃未确认的内容。重新点选画面后可以继续输入。

普通英文和 Tab 沿用原来的按键操作。Android 支持方向键，iPhone 不转发方向键。Shift+Tab 将焦点移到投屏工具按钮。

## 粘贴电脑文字

点击目标画面，让手机输入框获得焦点，按 Ctrl+V 或 Cmd+V。也可以在画面上右键选择「粘贴电脑文本」，或在 macOS 的「编辑」菜单中选择「粘贴」。**Android 可能覆盖手机剪贴板**。iPhone 通过 WDA 输入。

每次只发送一份完整纯文本，保留换行和表情。空内容、非文本、含空字符或超过 16,384 个 UTF-16 码元的内容不会发送。出现错误时先查看手机上已输入的部分，应用不会自动重试。

快捷键和系统菜单共用浏览器的粘贴事件。右键菜单仅在选中粘贴命令后读取本机剪贴板。失焦、断开或重连会使未完成的读取失效，并丢弃尚未发出的粘贴。已经发往手机的操作无法撤回。

问题报告的动作记录只标示输入，自动化脚本使用变量占位。若界面把输入分行显示，录制时也会排除匹配各行开头的控件名称。超过 32 段时该次录制改用坐标，避免保留可能回显输入的推荐名称。分享前仍需检查自行附加的截图和视频。

### 粘贴验证范围

[#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) 沿用 `nativeMirrorInput`。文字请求带 `paste: true`，`cancelPaste` 使同一投屏会话先前排队的粘贴失效。Android 和 iPhone 在实际写入前再次核对焦点和会话。

在 Windows x64 上使用 `node --test test/plus-native-renderer.test.cjs test/native-input-flow.test.cjs test/plus-native-window.test.cjs test/plus-ios-mirror.test.cjs test/automation-workflow.test.cjs test/report-actions.test.cjs` 检查粘贴、失焦后回切、重连、回执丢失和记录脱敏。渲染器构建后用 `node script/check-native-ime.cjs` 检查两种语言及独立、合并窗口。脚本用合成的快捷键和粘贴事件、模拟的系统菜单回调和内存剪贴板，不读写电脑剪贴板。实际系统菜单、macOS、安装版和两台手机的上屏结果待复核。

## 组合输入的验证范围

每个投屏页面使用独立的 [NativeKeyboard](../../src/renderer/native-mirror/NativeKeyboard.tsx)。它只提交当前组合的非空结束事件，忽略候选键和重复的输入事件。提交沿用原有控制通道，Android 会写入手机剪贴板并执行粘贴，iPhone 通过 WDA 输入。

在 Windows x64 上验证 [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490) 时使用以下步骤。

1. 运行 `node --test test/plus-native-renderer.test.cjs`，检查按键、空提交、重复事件、切换焦点和快速重连。36 项通过，包括连接就绪时接续画布焦点和保留工具栏焦点。
2. 构建渲染器后运行 `node script/check-native-ime.cjs`。脚本在临时配置中加载本地渲染器，将两个独立窗口的 WebContentsView 移入同一宿主窗口，分别在中英文界面检查 Android 和 USB iPhone。通过 Chromium 设置组合文字、退格和确认，另用合成事件模拟 Windows 和 macOS 上最终输入事件先于或晚于组合结束两种顺序。确认“投屏测试 A1”只产生一次文字请求，并核对取消、工具、断线和跨栏后的请求记录。

以上测试使用模拟设备，未运行 macOS、系统中文候选窗或安装版。实际手机上屏结果待用获授权的 Android 和 iPhone 分别复核。需在两种窗口布局下核对文本、退格、取消和切换时的目标，保留平台与连接方式记录。
