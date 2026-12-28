# 按设备记住画质和 iPhone 投屏模式

独立投屏和合并分栏使用各自的投屏工具栏。重新打开投屏时按设备恢复上次选择。点击「恢复默认画质」或「恢复默认投屏模式」只重置当前设备的画质或模式，不改变另一台设备、声音、窗口透明度或置顶状态。

| 平台 | 保存内容 | 默认值与恢复 |
| --- | --- | --- |
| Android | 应用画质后，等新采集的首帧成功显示才保存预设 | 默认画质。编码器拒绝已保存的参数或启动超时时，失败卡片可直接恢复默认。 |
| 鸿蒙 | 原画或流畅 | 未保存或重置后沿用旧版全局比例及其取整规则。旧版未设置时使用原画。切换单台画质不改旧版设置。 |
| USB iPhone | 用户主动切换成功的视频或截图模式 | 视频。显式以截图启动和修复后的截图恢复优先，解码失败自动回退不会覆盖选择。视频不可用时可改用截图。 |

## 实现边界

[偏好存储](../../src/main/window/mirrorPreferences.ts)使用应用配置下独立的 `data/mirror-preferences.json`。只保存带平台的稳定标识及预设名、模式名或比例。窗口名称、分栏序号和连接代次都不作为存储键。临时、冲突、无法确认归属或连接已过期时忽略历史值，调整仅对当前会话有效。

- [原生投屏](../../src/main/window/nativeMirror.ts)沿用 `androidQuality`、`nativeMirrorVideo`，新增 `resetMirrorPreference()`。由主进程从当前文档确定归属，每次读写核对 Android 连接标识或 iPhone USB 代次。启动和自动回退不落盘，自动化单独打开的后台原生会话也不恢复桌面偏好。
- [鸿蒙投屏](../../src/main/window/screencast.ts)用 `harmonyQuality(documentGeneration, scale?)` 读写。省略比例读取，传入 `1` 或 `0.5` 保存，传入 `null` 重置。主进程校验发起窗口、文档代次和 HDC 连接。其他平台发现尚未完成时，鸿蒙界面可用最新的有效 HDC 快照恢复显示设置，设备命令仍使用原来的全量清单。

## 隔离验证

- 通过 `test/mirror-preferences.test.cjs`、`test/native-mirror-preferences.test.cjs` 和 `test/screencast-quality.test.cjs` 检查设备身份、过期回调、重新连接、单台重置、文件写入失败、旧版设置及不支持的模式。
- 构建预加载和渲染器后运行 `node script/check-mirror-preferences.cjs`。Windows Electron 使用临时配置、真实偏好文件和渲染器，模拟设备和传输。每个平台两台同名设备，覆盖独立窗口、合并分栏、英文保存、中文重启与单台重置、再次英文启动。
- `node script/check-harmony-mirror.mjs` 另用模拟 JPEG 检查旧版比例、双窗口隔离、重开和重置。以上测试不连接手机，未验证实际编码器、HDC 采集、WDA 和 ReplayKit，也未验证安装版或其他桌面系统。
