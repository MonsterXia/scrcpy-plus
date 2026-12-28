# Android 本机播放偏好

在 Android 投屏工具栏主动开启设备声音后，可以调节本机播放音量、静音或重置本设备的播放设置。默认音量为 100%，不开启静音。静音期间仍可调节解除静音后的音量。断开或重启后，必须再次主动开启转发才会恢复设置。

## 边界

- [本机播放器](../../src/renderer/native-mirror/DevicePlayer.ts)为每个窗口单独控制 Web Audio 增益和静音，不修改系统音量，不发送手机音量键。关闭时清空排队的音源，断开增益节点并关闭音频上下文。
- [声音转发](../../src/main/lib/devices/androidAudio.ts)仍把原始 PCM 交给已开启的录制。调整本机音量和静音不会改变录制音轨或自动启动录制。
- [偏好 IPC](../../src/main/window/androidPlaybackPreferences.ts)通过投屏文档查找所属设备，逐次核对当前连接和设备身份。`androidPlaybackPreferences()` 读取，传入 `{ volume, muted }` 保存 0 至 100 的整数百分比和静音开关，传入 `null` 仅重置当前设备。只在本机配置中保存这两个偏好。
- 独立文件 `data/android-playback.json` 与通用窗口配置分开，不向其他窗口广播。无法唯一识别设备或缺少连接标识时返回 `null`，从默认值开始，本次调整不覆盖已存偏好。保存失败时提示用户，当前本机播放仍可调整。读取期间取消或断连会放弃迟到的结果。

## 无设备验证

- `node --test test/android-playback*.test.cjs test/android-recording.test.cjs test/plus-native-renderer.test.cjs test/plus-native-window.test.cjs test/shared-preload.test.cjs test/desktop-lifecycle.test.cjs` 覆盖两路模拟音源、录制分流、身份冲突、连接更换、存储异常、断线和启动取消。
- 构建渲染器后运行 `node script/check-android-playback.cjs`。脚本在独立临时配置中加载中英文投屏窗口，模拟两台同名 Android 设备和音频输出，使用实际偏好 IPC 和文件存储。连续启动三次，依次核对主动开启、静音与音量恢复、单台重置及断开释放。

以上只涉及模拟音源和设备。真实 USB 设备、系统音频硬件、实际录制文件的听感和安装版均未验证。
