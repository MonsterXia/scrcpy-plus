# Scrcpy Plus · 云杉湖步道 / Spruce Lake

[中文图集](../../../README_ZH.md#三端测试演示) · [English gallery](../../../README.md#three-device-walkthrough)

## 重拍步骤

Windows x64，Node.js 22.22.2，Electron 45.0.0。界面取自[主干 `afed1f80`](https://github.com/MonsterXia/scrcpy-plus/tree/afed1f803c13bd8040855e0abc93aa1d7f7ae067)。开发构建与 [1.0.5 正式版](../../releases/1.0.5.md)使用相同的版本号，正式版功能以发行说明为准。请从包含本目录和[展示夹具](../../../test/fixtures/product/index.cjs)的同一次检出运行。

1. 在有图形桌面的 Windows 会话中打开仓库根目录。准备一个可容纳 1280 × 860 内容区的显示器，使用 100% 缩放。按[桌面验证指南](../../../.agents/skills/verify-scrcpy-plus/SKILL.md#launch)准备依赖和运行时。
2. 逐条运行下列命令。每个验证场景都使用独立的临时配置。不要在同一检出同时构建。拍摄期间保持测试窗口可见。
3. 核对终端中每个场景的 `PASS … after cleanup` 和退出码 0。打开各自输出的 `Evidence` 目录，在 `report.json` 中确认 `passed` 和 `cleaned` 都为真，`unexpectedHdcCommands` 为 0。每个画面都有同名的无障碍快照。
4. 检查下表中的原图。只选用这五个场景，按语言加 `zh-` 或 `en-` 前缀。界面时间随重拍变化。不要复制临时配置、原始报告、可访问性快照或路径。更新素材后逐张人工复查并更新[来源记录](../../maintenance/image-provenance.md)和[文件校验表](../../maintenance/evidence/check-images.py)中的新增项。保留历史清单和发行证据。

```sh
npm run build:main
npm run build:preload
npm run build:renderer
npm run verify:desktop -- doctor
npm run verify:desktop -- product-zh
npm run verify:desktop -- product-en
```

| 画面 / Scene | 中文浅色 | English dark | 核对内容 / Expected result |
| --- | --- | --- | --- |
| 投屏 / Mirroring | [原图](zh-mirrors.png) | [Original](en-mirrors.png) | 真正的合并窗口中，前两栏为绿色，右栏为黄色。Three live panes show the sample trail, with an amber button on iOS. |
| 运行 / Running | [原图](zh-running.png) | [Original](en-running.png) | 三台均已完成第一步。Each progress bar reads 1/3. |
| 失败 / Failure | [原图](zh-failure.png) | [Original](en-failure.png) | 两台通过，仅 iOS 第 3 步失败。Only the final iOS assertion fails. |
| 对比 / Comparison | [原图](zh-comparison.png) | [Original](en-comparison.png) | 三张第 2 步检查点图像均为 1080 × 2400。All three checkpoint images decode at the original resolution. |
| 复现 / Reproduction | [原图](zh-reproduction.png) | [Original](en-reproduction.png) | 脚本已导出，临时 JSON 与预览逐项一致。The exported file matches the preview, including all three selected steps. |

[步道画面](../../../test/fixtures/product/trail.cjs)由测试程序在本地绘制。设备发现、投屏数据、应用页面和设备响应均为模拟。桌面端使用实际构建的窗口和分栏、工作流引擎、问题预览与 JSON 导出。原生保存框由测试程序指定临时文件，退出时随配置一起清理。三个目标都先检查步道名称，等待 2.5 秒并保存检查点，然后查找「已离线保存」。iOS 故意显示「等待网络」。这个结果只说明桌面端如何处理断言失败，不反映 iOS 设备或真实应用的行为。

## Capture instructions

Use a checkout that includes this directory and the [fixture](../../../test/fixtures/product/index.cjs). The screenshots show [master `afed1f80`](https://github.com/MonsterXia/scrcpy-plus/tree/afed1f803c13bd8040855e0abc93aa1d7f7ae067) on Windows x64 with Node.js 22.22.2 and Electron 45.0.0. The development build shares the 1.0.5 version field with the [stable release](../../releases/1.0.5.md). Check the release notes for shipped features.

1. Use a graphical Windows session at 100% display scale with room for a 1280 × 860 content area. Follow [desktop setup](../../../.agents/skills/verify-scrcpy-plus/SKILL.md#launch), then run the commands above one at a time from the repository root. Keep the test windows visible.
2. Each run uses a temporary profile. Check for exit code 0 and `PASS … after cleanup`. In each printed evidence directory, verify that `report.json` has `passed` and `cleaned` set to true and zero unexpected HDC commands.
3. Inspect the five images in the table at full size and again in the gallery. Check for account details, device identifiers, notifications, paths and logs. Copy only the reviewed PNGs with the language prefix. Times can vary. Keep the reports and accessibility snapshots local. Record new blobs in the [image check](../../maintenance/evidence/check-images.py) and update the [provenance record](../../maintenance/image-provenance.md). Leave past release evidence intact.

The [trail screen](../../../test/fixtures/product/trail.cjs) is an original local drawing. The sample supplies discovery, phone frames, page structure and device responses. The app renders the windows and merged panes, runs the workflow, builds the issue preview and writes the JSON. The fixture chooses a temporary save location that is removed on exit. The test checks the trail name, waits 2.5 seconds, saves a checkpoint and looks for **Saved offline**. The simulated iOS screen deliberately says **Waiting for network**. This illustrates how the desktop app reports a failure. It makes no claim about a physical device or a real app.

Scrcpy Plus contributors · [MIT](../../../LICENSES/MIT.txt) for project-owned material. Third-party components, trademarks, operating system elements and fonts retain their own terms. See [NOTICE](../../../NOTICE.md).
