# 首次投屏

首次打开多端投屏时，用户可以体验本地演示，或选择手机平台，按引导连接设备、查看画面并尝试操作。

## Sub-features

- 在 960 × 640 的窗口中，用键盘操作英文浅色与中文深色界面。
- 检查无设备演示、三端连接准备、拒绝授权后的诊断、手动启动、首帧与首次操作。
- 验证 Android 断线重连后的旧进度失效，以及跳过后重启、重开与完成。

## How to get to it (user POV)

在「多端投屏」选择 Android、USB iPhone 或鸿蒙。没有手机时打开演示，查看三端样例并退出。接入手机并允许调试或信任电脑，遇到问题时打开诊断。手动启动投屏，看到画面后在投屏窗口操作，再回到引导完成。也可以先跳过，以后从多端投屏重新打开。

## Driving it with Playwright

先完成[桌面构建和 Doctor 检查](../SKILL.md#launch)。场景使用临时空配置、模拟设备与会话。运行 `npm run verify:desktop -- first-mirror`。

1. 首次启动时，在当前多端投屏页找到 `[data-first-mirror]`。切换英文浅色，检查 `empty-en`。用 Enter 打开演示，按等号放大全部三栏样例，在底部退出。核对 `demo-en` 和 `demo-closed-en`，焦点应回到入口，进度仍为 `choose`。
2. 在 Android 按钮上按空格。刷新出未授权设备，不能启动投屏。用 Enter 打开诊断，应直接选中 Android。按 Esc 关闭，检查焦点回到诊断按钮。更新为已授权后，核对 `android-ready` 和 `audit.commands`，此时没有启动请求。
3. 按 Enter 启动。核对 `android-waiting`、`android-painted`、`android-operated`。仅有运行中的会话仍要等待首帧。聚焦投屏窗口不能代替操作，收到操作回报后才可完成。
4. 断开模拟设备，再用相同设备键和新连接代次接入。核对 `android-disconnected`、`android-stale`、`android-recovered`，旧代次操作应失效，收到本次首帧后仍需操作。按空格跳过，核对 `main.json` 中的 `firstMirrorDismissed` 为真。
5. 重启后核对 `ready-first-mirror-relaunch`，引导保持关闭。切换中文深色，用 Enter 重开。在 USB iPhone 下检查信任提示和诊断，授权后手动启动，检查首帧与操作进度，再手动停止。换到鸿蒙，重复授权、诊断和投屏检查，按空格完成。核对 `first-mirror-finish` 和磁盘上的关闭状态。

## Gotchas

- 两轮共用临时配置，每个进程限时 45 秒。重复运行命令会创建新配置。
- 核对 `report.json` 中的 `audit.diagnoses`、`audit.commands` 和 `audit.session.firstMirror`。本地样例由应用绘制，三端发现、诊断、首帧和操作回报由夹具模拟。实际 USB 授权、投屏窗口绘制、控制与物理断线恢复尚需对应真机验证。
