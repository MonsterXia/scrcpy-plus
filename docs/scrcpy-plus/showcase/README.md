# Scrcpy Plus · 云杉湖步道 / Spruce Lake

[中文图集](../../../README_ZH.md#三端测试演示) · [English gallery](../../../README.md#three-device-walkthrough)

## 演示视频

**57.6 秒，从投屏到导出复现脚本。** 同一条步道，iOS 样机的保存按钮一直是黄色。跟着画面找到第 3 步失败的原因，对比同一步的三张截图，再把复现步骤保存为 JSON。

[![封面，三台样机并排，右侧 iOS 的保存状态与另两台不同。Cover showing the amber status on iOS beside two green buttons.](cover.png)](walkthrough.webm)

[查看或下载 WebM](walkthrough.webm) · [离线播放器](watch.html) · [中文字幕](zh.vtt) · [英文字幕](en.vtt) · [章节](chapters.vtt) · [封面](cover.png)

在仓库网页上可以下载原始 WebM。要跳转章节，请在本地用支持 VP8 WebM 的浏览器打开同目录的 `watch.html`，并保留上面六个文件的原始名称。GitHub 上的 HTML 文件链接显示源码。播放器无需联网，点击「中文」或「English」切换章节与逐句字幕。视频自带中英双语字幕和点击提示，无声音。

| 时间 / Time | 操作 | Action |
| --- | --- | --- |
| 00:00.0 | 在合并投屏里比较保存状态 | Compare the three mirror panes |
| 00:08.2 | 为三台样机运行同一份测试 | Run one test on all three devices |
| 00:26.4 | 展开失败的 iOS 结果 | Inspect the failed iOS check |
| 00:31.7 | 对比第 2 步的检查点 | Compare the three screenshots from step 2 |
| 00:37.1 | 记录问题并导出复现步骤 | Record the problem and export the steps |

使用 Windows x64 上的[开发构建 `d277dec8`](https://github.com/MonsterXia/scrcpy-plus/tree/d277dec8a252a1e9fba7dabb312536b1c9ed251f)，版本字段 1.0.5。实际窗口、测试执行、证据对比和 JSON 导出配合虚构的设备和步道页面。iOS 等待网络是预设情节。已发布能力见[正式版说明](../../releases/1.0.5.md)。

## Video

**Three devices, one failed check.** In 57.6 seconds, follow the amber button on iOS from the mirror panes to the failed test. Compare the screenshots, then export a three-step reproduction script.

[Watch or download WebM](walkthrough.webm) · [Offline player](watch.html) · [English captions](en.vtt) · [Chinese captions](zh.vtt) · [Chapters](chapters.vtt) · [Cover](cover.png)

GitHub shows the HTML source. For chapter and transcript navigation, keep all six files together and open `watch.html` locally in a browser with VP8 WebM support. Choose **English** or **中文**. The silent video includes captions in both languages and shows where each click lands.

Recorded on Windows x64 from [development build `d277dec8`](https://github.com/MonsterXia/scrcpy-plus/tree/d277dec8a252a1e9fba7dabb312536b1c9ed251f). The version field is 1.0.5. The windows, workflow, comparison and export run in the desktop app. The device responses and trail screens are simulated, including the iOS delay. Check the [release notes](../../releases/1.0.5.md) for shipped features.

## 重录视频

按下面的[重拍步骤](#重拍步骤)准备 Windows 桌面、安装依赖、构建三部分并通过 doctor 检查。使用包含[录制脚本](../../../test/fixtures/product/record.cjs)和[渲染脚本](../../../script/render-product-demo.cjs)的检出。保持 `src` 和依赖清单与当前提交一致。先检查已入库版本，再重新录制。最后一行的目录名换成第二条命令打印的 `Evidence` 路径。

```sh
node script/render-product-demo.cjs --check
npm run verify:desktop -- product-film
node script/render-product-demo.cjs .device-regression/evidence/product-film-XXXXXX
```

1. 先确认录制通过并完成清理。开场取自合并窗口，后续由 Chromium 采集应用主窗口帧。为取得实际分栏，Electron 在内存中枚举窗口缩略图，按原生窗口 ID 选取合并窗口。只保存测试窗口的画面。脚本避开本机生成的问题编号，在操作间调整停留时间，按[时间表](../../../test/fixtures/product/timeline.cjs)添加字幕和章节。使用 WebCodecs 和项目的 WebM 写入器生成 1440 × 1080、10 帧/秒的静音视频。
2. 打开本次输出的新 `video-*` 子目录。用播放器看完视频，用两种语言逐个跳转章节，并对照导出的 JSON 成功提示。检查原始画面和成片中没有账号、设备标识、通知、变量值、路径和日志。禁止上传录制目录、临时配置或未复核帧。
3. 仅在人工核对通过后替换本目录中的六个文件。同步更新两处构建链接、[来源记录](../../maintenance/image-provenance.md)和[校验表](../../maintenance/evidence/check-images.py)。重新执行 `--check`、`node --test test/product-demo.test.cjs` 和 `python docs/maintenance/evidence/check-images.py`。按文末的授权范围使用这些素材。

## Record the video

Use the Windows setup, builds and doctor check under [Capture instructions](#capture-instructions). Run the three commands above from a checkout containing the recording tools. Keep the application sources and package manifests clean. Replace the sample directory with the printed evidence path. The first command tests the checked-in player. The last one creates a fresh `video-*` folder after a successful capture.

The opening shot comes from the merged window. Electron enumerates window thumbnails in memory and selects the native window ID. Only the test window is saved. Chromium then records the desktop app window. The editor omits local issue IDs, adjusts reading time and adds click indicators, captions and chapter labels. Review the footage and the 1440 × 1080, 10 fps export. Check all five jumps in both languages and look for private content. Copy only the six reviewed files. Keep raw frames, reports and profiles local. Update both build links and the provenance and blob records. Repeat the playback, unit and image checks above. See the license notes below.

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
