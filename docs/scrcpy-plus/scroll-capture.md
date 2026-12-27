# 手动滚动长截图

在工作区选择已就绪的设备，进入「截图」，点击顶栏的「长截图」。应用会重新截取第一屏。请在设备或独立投屏窗口内手动滚动，等画面稳定后再点「截取下一屏」。每次保留约三分之一的上一屏内容，尽量包含有区别的文字或图案。应用不会代为滑动。

1. 如果页面有固定标题、状态栏或导航栏，按原图像素填写「固定顶部」和「固定底部」。所有截图共用这两个值。合成图仅保留首屏顶部和末屏底部。
2. 从第二屏开始，「重叠」表示本屏滚动区域开头与上一屏末尾重复的像素行数。可以输入整数修正，填 0 表示直接相接，点「自动」恢复估算。调整固定栏会清除手动值。移除或重新截取一屏时只重算受影响的接缝。
3. 在预览中滚动检查接缝，切换到原始尺寸可检查细节。确认后选择「另存为 PNG」。取消系统保存对话框保留预览，按 Esc 关闭长截图会丢弃本次草稿。

## 停止条件与限制

- 只在同一设备和已确认的连接上工作。Android 使用随发现更新的连接标识，鸿蒙使用 HDC 路由代次，USB iPhone 使用 usbmux DeviceID。设备更换、重连或失去可确认的连接后需重新开始。迟到的图片不会加入下一组。
- 拒绝与第一屏宽高不同的截图。iPhone 还核对 WDA 的旋转角度。Android 和鸿蒙的单张截图没有独立角度信息，无法单凭尺寸识别 180° 翻转。请保持方向不变。
- 自动匹配至少需要 8 行且不少于滚动区域的 10%。算法先按行比较色带，再核对候选区域的原始像素。空白、重复图案、反向滚动、动画和悬浮遮挡均可能导致匹配失败。此时暂停追加和保存，可手调、移除或重采。
- 原图像素总量和预览各限 4,000 万像素，单边上限 16,384 像素。保存沿用 32 MiB PNG 限制。合成不缩放。草稿只在内存中，鸿蒙单次取图沿用已有的临时文件与清理流程。

## 离线验证

关联 [#503](https://github.com/MonsterXia/scrcpy-plus/issues/503)。在仓库根目录按[构建指南](../build-guide.md)准备依赖、资源和 Electron，依次执行以下命令。

```sh
node --test test/screenshot-stitch.test.cjs test/scroll-capture-renderer.test.cjs test/android-inspection.test.cjs test/harmony-snapshot-transaction.test.cjs test/ios-wda-tools.test.cjs test/workspace-navigation.test.cjs test/plus-ios-mirror.test.cjs
npm run build:main
npm run build:preload
npm run build:renderer
npm run verify:desktop -- doctor
node script/check-scroll-capture.mjs
```

[桌面脚本](../../script/check-scroll-capture.mjs)在隔离配置中模拟 Android USB 发现、取图和系统保存对话框。用带固定标题、底栏和重复行的三屏样例检查重叠估算、手调、删除、重采、转屏拒绝、断连、键盘操作和取消保存。对实际写出的 180 × 700 PNG 逐像素比对独立生成的参考图。截图、无障碍快照与退出报告在 `.device-regression/evidence/` 内，使用模拟数据，未接入真机。

2026-12-27 在 Windows x64、Node 22.22.2 和 Electron 45.0.0 上复测。上列 116 项定向用例全部通过。应用全量通过 3,722 项、跳过 20 项、失败 0 项，工具库两种模式各通过 606 项、待外部夹具 4 项。类型、lint、词条检查、三项构建和桌面自检通过。

首次验收在进程关闭后读取 Playwright 句柄失败。改为关闭前保留进程引用，核实原进程已退出并清理首轮临时目录。复测英文深色 960 × 780 与中文浅色 1180 × 780，各取图 8 次，自动识别 104 和 96 像素重叠，保存的 126,000 个像素全部匹配。两次取消均保留空输出目录，两轮退出码均为 0，意外 HDC 命令数均为 0。未在真机、macOS 或安装版验证。
