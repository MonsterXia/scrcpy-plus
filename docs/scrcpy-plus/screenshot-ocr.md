# 从截图选区提取文字

在 Android、鸿蒙或 iPhone 的「截屏」面板取得静态图后，点「提取文字」。默认选择整张图。拖动框选一块横排文字，也可以按原图像素填写左边距、上边距、宽度和高度。缩放只影响预览。

点「识别选区」，按从上到下、同行从左到右的顺序核对结果，直接在文本框中更正，再点「复制文字」。多栏、竖排、小字号和低对比度可能影响识别及顺序，建议分块处理。更换选区或重新识别会清除上一次的编辑，Esc 关闭窗口并丢弃草稿。

- 只把选区的 PNG 像素送给本地引擎。应用不上传图文，不将结果写入文件、日志或设备，也不会自动复制。无文字、取消、失败或资源缺失时保留原图与剪贴板。识别无需再次截屏。
- 单边上限 16,384 像素，选区最多 1,200 万像素，PNG 最多 16 MiB。引擎运行超过 30 秒或输出与诊断合计超过 1 MiB 将终止。取消会丢弃迟到结果，立即重试会等前一个进程退出。关闭窗口、切换设备或应用退出也会终止任务。

## 桌面平台与本地资源

**Windows** 需预先从可信来源安装 [Tesseract 5](https://github.com/tesseract-ocr/tesseract/releases/tag/5.5.3) 和 [tessdata_fast 简体中文及英文模型](https://github.com/tesseract-ocr/tessdata_fast/tree/87416418657359cb625c412a48b6e1d6d41c29bd)。微软的 [Windows.Media.Ocr](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr) 要求桌面应用具有包标识，项目当前使用 NSIS。识别仅使用下列位置的本地文件及引擎配套运行库。应用不搜索 PATH，不自动下载安装。若缺少任一语言或只加载成功一种语言，请补齐资源后重试。

```text
%ProgramFiles%\Tesseract-OCR\tesseract.exe
%ProgramFiles%\Tesseract-OCR\tessdata\chi_sim.traineddata
%ProgramFiles%\Tesseract-OCR\tessdata\eng.traineddata
```

核对过 [Tesseract 5.5.3 许可](https://github.com/tesseract-ocr/tesseract/blob/5.5.3/LICENSE) 和 [tessdata_fast 许可](https://github.com/tesseract-ocr/tessdata_fast/blob/87416418657359cb625c412a48b6e1d6d41c29bd/LICENSE)，两者均为 Apache-2.0。其他配套库各自适用其许可。应用不随包分发引擎、运行库或模型。Windows 验收将 [WinGet 清单](https://github.com/microsoft/winget-pkgs/blob/master/manifests/t/tesseract-ocr/tesseract/5.5.3/tesseract-ocr.tesseract.installer.yaml) 所列安装包解压至隔离目录，使用 Tesseract 5.5.3.20260724 和上述固定版本的两份模型。

| 验收资源 | SHA-256 |
| --- | --- |
| Windows x64 安装包 | `BEE9E3434BD94FD65387D9BE28CD467A41F61B1275383B55B0F59A1331270AE4` |
| chi_sim.traineddata | `A5FCB6F0DB1E1D6D8522F39DB4E848F05984669172E584E8D76B6B3141E1F730` |
| eng.traineddata | `7D4322BD2A7749724879683FC3912CB542F19906C83BCC1A52132556427170B2` |

**macOS** 使用系统的 [Vision](https://developer.apple.com/documentation/vision/recognizing-text-in-images?changes=_3_3)。由系统脚本桥查询准确识别模式下的 `zh-Hans` 和 `en-US` 支持情况，缺任一语言则提示不可用。系统框架及资源适用对应版本的 [Apple 软件许可](https://www.apple.com/legal/sla/)，均不随应用分发。当前只有接口模拟测试，仍需在 Mac 上验证系统桥、语言可用性和混排效果。其他桌面系统未接入识别引擎。

## 离线验证

关联 [#502](https://github.com/MonsterXia/scrcpy-plus/issues/502)。按[构建指南](../build-guide.md)准备依赖、资源和 Electron。Windows 验收时在已忽略目录 `.device-regression/ocr-fixture` 下准备完整的 `Tesseract-OCR` 目录，然后在仓库根目录执行以下 PowerShell 命令。

```powershell
node --test --test-concurrency=1 test/screenshot-ocr.test.cjs test/screenshot-ocr-renderer.test.cjs test/shared-preload.test.cjs test/desktop-lifecycle.test.cjs test/ios-wda-tools-renderer.test.cjs test/everyday-tools.test.cjs test/screenshot-stitch.test.cjs test/scroll-capture-renderer.test.cjs test/layout-screenshot.test.cjs test/screenshot-annotations.test.cjs test/screenshot-clipboard.test.cjs test/utilities-screenshot-codecs.test.cjs
npm run check:types
npm run lint
npm run build:main
npm run build:preload
npm run build:renderer
npm run verify:desktop -- doctor
node script/check-scroll-capture.mjs
node script/check-screenshot-ocr.mjs --program-files (Resolve-Path .device-regression/ocr-fixture).Path
```

[验收脚本](../../script/check-screenshot-ocr.mjs)使用独立配置、模拟 Android USB 发现和合成截图，拦截剪贴板写入。通过实际预加载和主进程调用本地 Tesseract，另以空目录检查缺少资源的提示。为稳定复现取消，单独模拟一个延迟的 IPC 响应。子进程终止、取消后立即重试、等待时再取消和迟到结果由主进程测试覆盖。三端静态图入口均有渲染器测试。报告、窗口截图和无障碍树保存在 `.device-regression/evidence/`。

2026-12-28 在 Windows x64、Node 22.22.2、Electron 45.0.0 上复测。首次重试测试复现了旧进程尚未退出时新请求失败的问题。修复后上述 65 项定向用例、类型、lint、词条检查、三项构建和桌面自检均通过。长截图双语回归每轮逐像素核对 126,000 个像素，取消保存未写文件。

英文深色 960 × 780 和中文浅色 1180 × 780 均在缩小后反向框选，实际裁剪分别为 552 × 203 和 551 × 203。第一行识别出「中文测试 Hello」，第二行「World 2026」，选区外的「EXCLUDED」未进入结果。将第二行改为「Corrected 2026」后，仅点击复制时记录一次完整写入。空白选区和取消均未新增写入。中文深色 960 × 780 缺资源时没有可复制结果。三轮均保留原图，只取图一次，Electron 默认会话未观察到 HTTP 或 HTTPS 请求，各进程均正常退出并清理。未进行系统级网络抓包、真机、macOS 或安装版验证。
