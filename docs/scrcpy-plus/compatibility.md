# 连接兼容性

在工作台打开「帮助 → 连接兼容性」，依次选择桌面系统、设备系统、连接方式和功能。清单可离线阅读。点「在 GitHub 查看依据」才会用浏览器打开相应仓库记录。若没有匹配项，按未测处理。用「重置筛选」恢复全部记录。

[Windows](#windows) · [macOS](#macos) · [连接前提](#连接前提) · [补充实测](#补充实测) · [English](#english)

[1.0.5 安装包](../releases/1.0.5.md)适用于 Windows x64、macOS 13 及以上的 Apple 芯片电脑。下列日期均为 2026 年。真机验证只覆盖记录中的设备、构建和操作。模拟验证仅覆盖相应夹具或模拟器。已知限制来自实现或系统要求。其他组合均未测。没有写明的系统小版本、设备型号和构建号未知，不能从另一次运行补全。

## Windows

例如，选择 Windows → Android → 无线 → 投屏，先确认本机 ADB 已列出唯一且就绪的无线连接。当前只有模拟器记录。选择 Windows → iOS → USB → 输入控制，可同时看到旧版滑动实测、1.0.5 的缺证及 WDA 约束。

| 设备与连接 | 构建与日期 | 结果及适用范围 |
| --- | --- | --- |
| Android 16，USB 清单标签 | 基于 `72022cf0`，12-29 | 模拟验证。[回环 ADB 下的恢复与首帧后点按](android-avd-checks.md#usb-清单标签下的重连复测)，未接物理 USB。 |
| Android 16，无线清单标签 | `b772ac19`，12-29 | 模拟验证。[独立投屏、点按、重选](android-avd-checks.md#投屏与重连)，未接真实无线网络。 |
| iPhone，USB | `025d3b79`，12-04 | 真机验证。[已安装基线的 CLI 往返滑动和取帧](../maintenance/ios-usb-wda.md#桌面拖动响应2026-12-04)。该记录中的后续解包构建另测了连续滑动。 |
| Android、鸿蒙、iPhone，USB | 1.0.5 `eed06e2d`，12-18 | 未测。[正式版 Windows 安装、启动、卸载](../maintenance/release-1.0.5.md#签名与本地验收)在托管运行器通过，不能据此确认三端设备发现、投屏或控制。 |

## macOS

例如，选择 macOS → iOS → USB → 输入控制。已有绑定的 iPhone 覆盖安装 WDA 后，通过横屏取帧、点按、滑动。首次绑定及 iOS 最低版本边界仍需单独验证。

| 设备与连接 | 构建与日期 | 结果及适用范围 |
| --- | --- | --- |
| Android，USB | 1.0.5 `eed06e2d`，12-18 | 真机验证。[概览、取帧及点按](../maintenance/release-1.0.5.md#三机真机回归)通过，单独清缓存跳过。 |
| 鸿蒙，USB | 同一正式版，12-18 | 真机验证。[取帧、点按及五向遥控](../maintenance/release-1.0.5.md#三机真机回归)通过。[拔插复测](../maintenance/release-1.0.5.md#普通窗口自动恢复与停止)原窗口恢复为 H.264，首次要求保持 JPEG 的断言失败。 |
| iPhone，USB | 同一正式版，12-18 | 真机验证。[已有绑定的 WDA 覆盖安装、旋转和输入](../maintenance/release-1.0.5.md#三机真机回归)通过。 |
| Android，无线 | `cbb37599`，12-29 核对 | 未测。[已有 ADB 无线行](android-wireless-mirroring.md)的 Windows 模拟器验证不覆盖 macOS。 |

## 连接前提

以下按源码 `cbb37599` 于 12-29 核对，适用于以上两种桌面系统。

- Android USB 需调试授权。Windows 还需可用驱动。[直接 USB 和已有本机 ADB 服务](integration.md)分别枚举。在「多端投屏」可用配对码配对，已配对的手机直接填写地址和连接端口。投屏前须在本机 5037 端口的 ADB 服务中就绪且唯一。已知限制包括[仅独立投屏、没有设备工具或自动化](android-wireless-mirroring.md#使用)。
- 鸿蒙 USB 需调试授权、HDC 可见和可用的 UITest。网络调试需另查系统、配对与 HDC 条件。[既有网络清单夹具](../maintenance/M2-5.md#已证实与待验收矩阵)无法确认 Plus 的真实网络发现、投屏或输入，两种桌面系统均未测。
- USB iPhone 需解锁并信任电脑，Windows 需 Apple 移动设备驱动及服务。[设备发现及概览无需 WDA](ios-usb-wda.md#系统要求与升级)，未单独验证无 WDA 的发现。投屏、截图和输入需开发者模式以及已签名、正运行的 WDA。已知限制包括 Xcode 27.2 构建的 Runner 至少需要 iOS 17.0 才能安装，USB 自动启动至少需要 17.4。不能用切换至截图模式规避该条件。

## 补充实测

1. 记录日期、桌面系统版本和架构、发布版本或完整提交、设备系统与机型、连接来源、服务版本、授权及 WDA 前提。不清楚的字段注明未知。
2. 逐项记录操作、预期、实际、跳过、失败与清理。删除序列号、地址、账号、原始输入及截图隐私信息后，将可公开的证据提交到仓库。独立保留每次结果。
3. 在[本地清单](../../src/renderer/main/components/help/compatibilityRecords.ts)中增加记录，固定指向包含证据的提交和章节，更新中英文词条与本页。只将已实测的组合记为真机验证。运行 `node --test test/connection-compatibility.test.cjs test/update-menu.test.cjs`、`npm run check:i18n`，复核两种语言下对应筛选、外链和关闭后的焦点。

## English

Open **Help → Connection compatibility**. Filter by desktop OS, device OS, connection and feature. The list works offline. Use **Evidence on GitHub** to open a source. Missing matches are untested.

- On [Windows x64](#windows), Android 16 used an emulator and a private ADB service. The USB and wireless labels provide simulated coverage. Physical USB iPhone swipes were recorded on an earlier Windows build.
- On [macOS 13+ with Apple silicon](#macos), release 1.0.5 has USB hardware results for all three platforms. The iPhone used an existing pairing. USB discovery and overview do not require WDA. Mirroring and input require a running, signed Runner. The Xcode 27.2 build needs iOS 17.0+ for installation and 17.4+ for automatic USB launch.

When adding results, publish redacted, dated observations with exact build, host, device, transport, prerequisites and outcomes. Keep failures and skips. Update both catalogs, the pinned evidence link in the local list and this page. Recheck both languages and each new filter combination.
