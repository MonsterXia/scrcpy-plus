# Accessibility · 无障碍说明

Scrcpy Plus aims to make device selection, desktop controls and error recovery usable with a keyboard and assistive technology. The current desktop targets are Windows x64 and macOS on Apple Silicon. We use keyboard access, visible focus and meaningful control names as review criteria, drawing on WCAG 2.2. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Scrcpy Plus 的目标是让使用键盘或辅助技术的用户能够选择设备、操作桌面控件，并从错误中恢复。当前桌面平台为 Windows x64 和 Apple Silicon Mac。界面审查关注键盘操作、焦点可见性和控件名称。

## Using the workbench · 如何操作

- **Android mirror.** When the mirrored canvas has focus, Tab goes to the phone. Press Shift+Tab to reach the desktop mirror toolbar. / Android 投屏画布获得焦点时，Tab 会发送到手机。按 Shift+Tab 可回到桌面投屏工具栏。[Mirror controls](docs/scrcpy-plus/integration.md)
- **Application details.** In the workspace, use Tab to move between controls and Escape to close the app details drawer. Keyboard focus and dismissal have been checked in specific dialogs. / 工作台中使用 Tab 移动焦点，按 Escape 可关闭应用详情抽屉。部分弹窗已有焦点及关闭行为的验证记录。[Workspace guide](docs/user-guide-1.0.5.md) · [UI validation](docs/maintenance/v1.0.5-ui-completion.md)

The mirrored phone screen is displayed as an image or video. Its app controls are not exposed individually through the desktop canvas. End-to-end coverage with NVDA and VoiceOver and an assessment of WCAG conformance are still outstanding.

手机投屏以图像或视频呈现。桌面读屏软件无法通过投屏画布逐个访问手机应用中的控件。NVDA、VoiceOver 的完整工作流验证和 WCAG 符合性评估仍待完成。

## Report a barrier · 反馈障碍

Use the bug report form. Describe the task, the control where progress stopped and what you expected to hear or see. If relevant, include your input method, assistive technology and display scaling. If the barrier prevents access to logs or produces no relevant entry, say so in the log field. A text description is sufficient.

请通过故障表单描述任务、受阻控件和预期反馈，可补充输入方式、辅助技术及显示缩放。若障碍使你无法访问日志，或操作没有产生相关记录，在日志栏说明即可，无需截图。[Report an accessibility barrier · 反馈无障碍问题](https://github.com/MonsterXia/scrcpy-plus/issues/new?template=bug_report.yml)
