# Windows 和 macOS 虚拟摄像头

用户在「多端投屏」选中一台已运行的设备并同意共享，停止后才能重新选择来源。

## Sub-features

- 组件缺失、拒绝相机权限、相机占用时的提示。
- macOS 版本不支持时的提示，以及启用、批准和移除相机扩展的指引。
- 首次打开不选中任何来源。改选后需要再次同意。
- 共享期间标明设备，断线、撤销权限、手动停止和关闭对话框都会结束输出。

## How to get to it (user POV)

启动投屏，在「多端投屏」的会话区打开「虚拟摄像头」，选择设备、勾选同意并开始共享。点击「停止摄像头共享」后可重新选设备。按 Esc 关闭对话框。

## Driving it with Playwright

完成 [Launch](../SKILL.md#launch) 和 Doctor。无需相机组件或手机。Windows 界面在 Windows 上运行 `npm run verify:desktop -- virtual-camera`。macOS 界面在 macOS 或 Windows 上运行 `npm run verify:desktop -- virtual-camera-mac`。独立布局使用英文浅色，合并布局使用中文深色和较窄的主窗口。

1. 启动三台模拟投屏。从 `[data-action="virtual-camera"]` 打开缺组件提示，确认无法启动，Esc 后焦点回到入口。macOS 场景还检查版本不支持时的 `unsupported`，以及缺组件和空闲时的启用与移除指引。
2. 模拟组件可用。打开时无选中项，用 Shift+Tab 确认焦点留在对话框。选择 Pixel 并勾选同意，再改选 Harmony，应取消同意并禁用开始按钮。取消后没有输出请求。
3. 再次打开并分别模拟拒绝、占用。核对 `denied` 和 `busy` 截图及零写入。成功共享 Harmony 时查看 `active`，核对来源、指示、帧写入和会议软件选用摄像头的提示。手动停止后选择清空。
4. 共享 iPhone 并模拟同键重连。检查 `disconnected`，原连接停止且不会自动恢复。再次显式选择 Pixel 并成功输出后，模拟撤销权限，检查 `revoked`。最后共享 iPhone，按 Esc 关闭，检查 `closed` 和入口焦点。

## Gotchas

- `report.json` 的 `cameraPlatform` 记录宿主、渲染页平台和是否模拟平台。在 Windows 上验证 macOS 界面时，夹具只在临时 Electron 测试页面把 `navigator.platform` 设为 `MacIntel`。在 macOS 上沿用实际平台标识。两种环境均不会启动相机扩展或触发系统授权。
- `report.json` 各截图的 `audit.camera` 记录每次开始请求。核对 `pins` 的设备键和投屏 ID、`reads` 的唯一来源、`indicators` 的开启与关闭，以及每次成功打开后 `closes` 恰为 1。
- [夹具](../../../../test/fixtures/automation-electron/virtual-camera.cjs)向生产输出控制器提供不同颜色的合成帧，在模拟进程中比对完整帧字节。未经过真实设备解码、系统相机或会议软件，不能据此验收签名、安装、系统授权、实际预览、清帧或卸载。
