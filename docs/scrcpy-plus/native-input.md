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

在 Windows x64 上使用 `node --test test/plus-native-renderer.test.cjs test/native-input-flow.test.cjs test/plus-native-window.test.cjs test/plus-ios-mirror.test.cjs test/automation-workflow.test.cjs test/report-actions.test.cjs` 检查粘贴、失焦后回切、重连、回执丢失和记录脱敏。

构建渲染器后运行 `node script/check-native-ime.cjs`。脚本合成 Ctrl/Cmd+V 与纯文本粘贴事件，不向系统发送快捷键。右键由 Chromium 触发，使用应用的菜单处理器、Electron 菜单项和实际的命令回传 IPC，屏蔽原生弹出和窗口激活。剪贴板仅含内存测试数据。检查多行文字、表情、非文本与超限提示，延迟返回读取结果，核对切栏回切、同尺寸画面换代和快速重连后旧内容均未送出。

## 组合输入的验证范围

每个投屏页面使用独立的 [NativeKeyboard](../../src/renderer/native-mirror/NativeKeyboard.tsx)。Chromium 切换焦点时可能先用未确认的候选触发 `compositionend`，随后才通知页面失焦。页面暂存非空结束事件 16 毫秒。若先收到下一次有效按键、组合或粘贴，则按原顺序提交。失焦、断线、画面换代或打开工具时取消待发文字。组合提交在 `nativeMirrorInput` 中标记为 `composition: true`，主进程接收时还要确认发送视图仍有焦点。Android 会写入手机剪贴板并执行粘贴，iPhone 通过 WDA 输入。

在 Windows x64 上验证 [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490) 时使用以下步骤。

1. 运行上面的定向用例，检查按键、空提交、重复事件、切换焦点和快速重连，包括先结束组合、后失焦的事件顺序，以及主进程拒绝失焦视图的迟到提交。
2. 用上面的 Electron 脚本在临时配置中加载本地渲染器，先使用独立的隐藏窗口，再将两个 WebContentsView 移入同一宿主窗口。通过调试协议控制页面焦点，用 `Input.imeSetComposition` 和 `Input.insertText` 让 Chromium 生成组合事件，检查候选缩短、取消、确认“投屏测试 A1”仅一次、切栏、打开工具和换代。另用合成事件模拟 Windows 和 macOS 上最终输入先于或晚于组合结束的两种顺序。
3. 中英文各测两种布局和两个平台。Android 用 WebCodecs 编解码本地生成的 H.264，iPhone 用模拟 PNG。等画面绘制回执后，核对渲染器发出的完整请求、画面代次及另一栏无输入。Android 另模拟 USB 等待，确认旧页面无法恢复输入，重新载入页面并绘出新画面后可继续输入。

## Windows 与 macOS 托管验收

在 GitHub Actions 的 [CI](../../.github/workflows/ci.yml) 中选择待验分支，手动运行时只勾选 `verify_native_input`。也可在仓库内执行以下命令，将 `master` 换成待验分支。

```sh
gh workflow run ci.yml --ref master -f verify_native_input=true
```

除常规测试和 lint 外，检查 `native-input-win32-x64` 和 `native-input-darwin-arm64` 两个作业。每个作业只构建所需的本地依赖和渲染器。核对日志中的 Electron 版本、实际架构、临时配置确认及 8 组 `PASS`。两项均须成功退出。该开关不启动打包或签名，普通 PR 和推送也不会启动这两个作业。

两端均使用模拟设备、模拟输入传输、调试协议和合成事件。系统中文候选窗、原生弹出菜单、系统剪贴板与安装版需另验。实际手机上屏结果待用获授权的 Android 和 iPhone 分别复核。需在两种窗口布局下核对文本、退格、取消和切换时的目标，保留平台与连接方式记录。
