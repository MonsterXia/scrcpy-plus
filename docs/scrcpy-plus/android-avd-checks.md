# Android 模拟器投屏与应用验收

2026-12-29 在 Windows x64 上验证 [b772ac19](https://github.com/MonsterXia/scrcpy-plus/commit/b772ac19d70e888a2e6b509877ac01329d1d3c00)。桌面端使用本地构建的 Electron 45.0.0 和 scrcpy 服务 3.3.3。下列结果覆盖 Android 16 模拟器的实际画面、操作和应用状态。设备清单使用测试适配器，真机、物理 USB、无线网络和安装版仍待验证。

## 测试连接

- 使用 Android Emulator 36.3.10、WHPX 和原厂 `android-36.1/google_apis_playstore/x86_64` 修订版 4 新建空白 AVD。使用独立的 AVD 目录、临时密钥和回环端口。核对无窗口模拟器进程、端口归属、实例名称及 Android 用户 0 后，使用仓库 Tango 直连该实例的 adbd。
- 用 JDK 21、SDK Platform 36 和 Build Tools 36.1.0 临时构建 [SP Check](../../test/device-apps/android/MainActivity.java) 1.0.0。原版输入框固定单行，临时副本改为最少 2 行、最多 4 行，高 96 dp，继续隐藏软键盘。安装后比对 APK 的 SHA-256。未更改仓库测试应用。
- 每次启动 Electron 都使用独立配置。测试入口屏蔽宿主 USB、iOS 和剪贴板，HDC 接入空清单夹具，将应用的本机 ADB 连接指向私有回环服务。该服务提供 ADB 主机协议和测试传输 ID，设备命令、文件、视频和控制流按 ID 转发给同一个 AVD。没有访问用户的 ADB 服务。
- [产品的清单解析器](../../src/main/lib/devices/androidServer.ts) 会排除回环地址。实测清单列出 `127.0.0.1:5973` 时桌面没有设备行。投屏和演示改用文档保留地址 `192.0.2.1:5973` 作为清单标签，未向该地址发起连接。项目脚本另用普通序列号夹具进入 USB 设备协议路径，两种标签分开使用。没有修改发现规则或放宽无线自动化限制。

## 投屏与重连

[#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 从「多端投屏」的无线行手动打开独立窗口。下表时间从点击开始到验收脚本在运行中的画布读到含明暗像素的 720 × 1280 图像为止。仅记录本轮观察值，不作为性能基准。

| 桌面界面 | 首次打开 | 重新选择后 | Android 按钮计数 |
| --- | ---: | ---: | --- |
| 简体中文深色 | 775 ms | 664 ms | 0 → 1 → 2 |
| 英文浅色 | 1,062 ms | 686 ms | 0 → 1 → 2 |

1. 读取 SP Check 上 `Tap 0` 的控件边界，按画布比例点击。UI Automator 回读 `Tap 1`。
2. 关闭私有服务的旧套接字并断开底层 ADB 传输，重新认证同一 AVD。空清单刷新后，旧投屏会话已消失。
3. 在相同标签下重新列出目标，传输 ID 和桌面连接代次均已变化。用旧代次请求启动被拒绝，未建立设备通道，也没有自动投屏。手动重选后会话 ID 不同，再次点击得到 `Tap 2`。
4. 只停止新会话。会话清空，设备仍就绪、连接代次不变，同一底层 ADB 连接仍能读回 AVD 名称。同机 USB 与无线并存、真实无线中断及其他会话保留仍见[真机复核清单](android-wireless-mirroring.md)。

## 演示期间接入

[#501](https://github.com/MonsterXia/scrcpy-plus/issues/501) 在 Electron 启动时拦截外网请求，打开[三端订单页演示](screen-comparison.md)前将 Chromium 置为离线并检查 `navigator.onLine`。在三栏联动放大到 125% 后，私有服务开始向桌面列出运行中的 AVD。简体中文和英文界面分别在 3,383 ms 和 3,903 ms 后自动显示一条可单独投屏的无线行。

- 样例仍在，批量操作不可用。CLI 的 `devices list` 返回零个自动化目标。演示页和 2528 × 1886 拼图预览分别拦截一次内存空 APK 拖放。
- 连按两次 Esc，先关闭预览再退出演示。每种语言均释放了三张样例和一张拼图的对象 URL。刷新后无线行仍就绪，投屏会话为零。私有服务在演示期间只收到清单查询，桌面没有向 AVD 打开任何设备通道。
- 本场景初始选择为空，无线行没有复选框。既有多选恢复由原有模拟用例覆盖。物理断网和演示中插入手机尚未验证。

## 项目脚本

[#510](https://github.com/MonsterXia/scrcpy-plus/issues/510) 在简体中文桌面上通过 CLI 分别执行 `workflow validate` 和 `workflow run`，仅指定本次 Android 协议夹具。启动前确认 SP Check 无进程。前台应用和控件层级均来自模拟器。

| 脚本 | 结果 |
| --- | --- |
| [原始项目示例](automation/sp-check-project.json) | `open_app` 启动 SP Check，`assert_app` 确认前台，`wait` 命中 `SPProof`。三步通过，无跳步。 |
| 只读反例 | 先确认前台和 `SPProof Android`，再断言另一个未启动的应用别名。第 3 步返回 `ASSERTION_FAILED`，跳过末尾等待。 |

两份报告均未标记会话清理失败。此处未通过无线行运行自动化，也没有同时运行鸿蒙或 iOS。三端范围见[项目脚本说明](automation/workflows.md)。

## 中文与多行输入

[#490](https://github.com/MonsterXia/scrcpy-plus/issues/490) 和 [#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) 在中英文独立投屏窗口分别点击 SP Check 空输入框，用 UI Automator 逐次核对同一前台 Activity 的 EditText。

1. Chromium 组合串从 `toup` 缩短为 `tou` 时，未确认的文字仍在桌面，设备输入框为空。提交后设备内容恰为“投屏测试 A1”，仅出现一次。
2. 派发内存粘贴事件，纯文本为一个空格接“中文🙂”、换行和“第二行 B2”，另附 HTML。设备最终文本逐字匹配下面两行，共 19 个 UTF-16 码元。

```text
投屏测试 A1 中文🙂
第二行 B2
```

中文组合通过 Chromium 调试协议注入，粘贴使用合成的 `ClipboardEvent`。只允许更改空白 AVD 内的剪贴板，未读写宿主剪贴板。系统输入法候选窗、真实快捷键与菜单、合并窗口和手机落地仍见[原生输入验收范围](native-input.md)。

## 清理

最终复跑的七个隔离 Electron 实例均以退出码 0 结束。已关闭私有服务与模拟器，确认专用端口释放，并删除本次创建的 AVD、SDK 副本、临时密钥、测试配置、安装包和模拟器原始日志。
