# Windows iOS 冻结助手的媒体依赖

2026-12-01 在 Windows 11 x64 复核。基线为 `87e36e54`（#152），实现为 `09273ba`。本地候选 EXE 的 SHA-256 为 `427c7a059f502ef5c3fbc7d57bb51bc8e391a102b3c317d611ba200b5ec3b310`，长度 168,418,711 字节。已验证冻结结果和实际像素解码，Windows USB 真机投屏待验。

## 冻结与回退

比较 `v1.0.5-dev.5` 和基线的构建脚本，两版都用 PyInstaller onedir、`--collect-all pymobiledevice3` 和递归元数据收集。Windows 上 `pymobiledevice3==11.57.1` 的 METADATA 要求 `av>=14.0.0`，其 `remote/core_device/hevc_av.py` 为上游 HEVC 查看器导入 PyAV。项目的 WDA 截图走 PNG，ReplayKit 请求 H.264 和 scrcpy 分帧协议，Electron 渲染器用 WebCodecs 解码。[冻结脚本](../../script/build-ios-provisioning.mjs) · [视频传输](../../src/main/lib/devices/ios-video.ts) · [投屏渲染](../../src/renderer/native-mirror/App.tsx)

候选仅在 Windows 的 PyInstaller 分析阶段加入 `--exclude-module av`。构建 venv 仍正常安装 av 19.0.2，`pip check` 通过；冻结目录保留递归收集的 `av-19.0.2.dist-info`（含 METADATA、RECORD 和许可材料）。下表单独核对可执行模块、原生库及导入表。冻结脚本本身参与缓存哈希。回退 `09273ba` 后按原入口重建即可恢复旧收集方式，无需迁移设备配对、WDA 或用户数据。

## 两份 Windows EXE 的解包结果

两份 EXE 均用 7-Zip 26.01 解出 NSIS 的 `$PLUGINSDIR/app-64.7z`，再解到独立目录。清单覆盖内层应用树内的所有文件，逐项记录路径、字节数、SHA-256。审核脚本对设备助手实物与其 manifest 逐文件校验，读取 `ios-device.exe` 的 PYZ 及每个助手 EXE、PYD、DLL 的普通和延迟 PE 导入表。[审核脚本](../../script/audit-windows-ios-media.py)

| 解包检查 | 历史 dev.5 | 本地组件候选 |
| --- | ---: | ---: |
| 应用树文件数（与 7-Zip 报告一致） | 7,652 | 7,578 |
| 助手 PE 数 | 250 | 177 |
| PYZ 内 av 包及子模块 / 全部条目 | 11 / 3,149 | 0 / 3,157 |
| `device/_internal/av.libs` 内 DLL | 23 | 0 |
| avcodec、libx264、libx265 文件 | 各 1 | 各 0 |
| 助手 PE 对上述三类 DLL 的导入 | avcodec 直接导入两种编码器 | 0 |
| 全文件 TSV 的 SHA-256 | `7f34aa1993efdd4c03b0f9ad864e5c99e2afee409aa0e59e60b8a9b8f5795bcf` | `05e392f2d467d8e8228605d569632677341c70955484493f9f3fe30f000102fe` |

dev.5 EXE 的 SHA-256 为 `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46`。23 个 DLL 的路径、长度和哈希全部吻合历史清单。旧 `avcodec-63-2756d4fffb772585dcdece87427716a4.dll` 的 SHA-256 为 `8e13fdedbeefb6a8b5d22b567122ec3c00384add569de9e589e53a86bd08422c`。其 PE 导入表有 16 个库，其中包括 `libx264-165-0f71f37cf3f3ee0e2ecac2b06829e9ff.dll` 和 `libx265-ee9d492f3fb55d0a3b564bb1bf4f6822.dll`，构建字符串含 `--enable-libx264 --enable-libx265 --enable-version3`。旧包运行候选的排除检查按预期退出 1。[历史逐文件清单](dev5-native.tsv) · [历史发行校验](../releases/1.0.5-dev.5-evidence.json)

候选包中 `resources/ios-provisioning/device/ios-device.exe` 的 SHA-256 为 `11fc07b7dcc4f926ad37dc2fe17e1d710053d5bb22c089a500784caba6f752ed`。根目录 Electron 的 `ffmpeg.dll` 仍在，SHA-256 为 `cdf2b70f0f0a97c9840af1466dd86a90e564c98f6892d783635cf9c3b303d613`。其供应商和构建输入按另一项审核。[Electron 原生记录](dev5-native.md)

## 构建输入与复验命令

本批用 CPython 3.13.12 x64、项目 requirements.lock、PyInstaller 6.22.3 和 hooks 2026.10 新建 venv 并冻结设备助手。main、preload、renderer 和 CLI 由候选源码构建。签名器、WDA IPA、Android server、HDC、uitestkit 和 native-video 从已校验的 dev.5 EXE 取出用于本地组件验收；签名器、WDA、scrcpy-server 和 native-video 的跟踪源码在两版间无差异。Python notices 重新生成，签名器和 WDA 随用原件的 notices。暂存通过项目的资源校验，使用 `npm run pack -- --no-publish` 生成 EXE。该暂存使用独立的组件验收 stamp，完整构建会重新构建 iOS 资源。

独立副本中的验收包位于 `release/windows-media/Scrcpy Plus-1.0.5-dev.5-win-x64.exe`。以下 PowerShell 命令在副本根目录执行；`$seven` 指向支持 NSIS 的 7-Zip。dev.5 与候选的完整 TSV、PE/PYZ JSON、冻结日志、本机暂存脚本和模拟结果均保存在 `build/ios-provisioning/media-audit/`。其中 `stage-inputs.mjs` 记录本次复用的确切边界。

```powershell
$a = 'build/ios-provisioning/media-audit'
$py = 'build/ios-provisioning/venv/Scripts/python.exe'
$seven = (Get-Command 7z.exe).Source  # 也可指定本机 7z.exe 的完整路径
$exe = 'release/windows-media/Scrcpy Plus-1.0.5-dev.5-win-x64.exe'
Get-FileHash -Algorithm SHA256 -LiteralPath $exe
& $seven x $exe "-o$a/recheck-outer" '$PLUGINSDIR/app-64.7z'
$inner = Join-Path "$a/recheck-outer" '$PLUGINSDIR/app-64.7z'
& $seven x $inner "-o$a/recheck"
& $py script/audit-windows-ios-media.py "$a/recheck" "$a/recheck-files.tsv" --expect-no-pyav
Get-FileHash -Algorithm SHA256 "$a/recheck-files.tsv"
```

在新检出上重建全量候选，可按 Windows packaging CI 准备 Android、Rust 1.95.0、CPython 3.13 及同一源码的 unsigned WDA IPA，设置 `IOS_PYTHON` 和 `IOS_WDA_IPA`，执行 `npm ci`、资源准备、`npm run build`、`npm run pack -- --no-publish`，再对新 EXE 执行上述解包与审核。历史 dev.5 复核使用同一脚本并省略 `--expect-no-pyav`，JSON 的 `avcodecImports` 给出完整导入名称。[Windows 构建步骤](../../.github/workflows/ci.yml) · [iOS 工具链](../../.github/actions/ios-toolchain/action.yml)

## 模拟输入与实际解码

手动运行 `CI` 并启用 `verify_dev5_upgrade` 时，macOS 作业从本次源码编译 WDA，Windows 作业使用该 IPA 构建助手和安装包，同目录安装 dev.5 再升级到候选 EXE。在已安装目录运行同一份 PE/PYZ 审核，结果列在 Windows 安装烟测日志里。该步骤可复查后续合入的助手或打包改动。[安装验收脚本](../../script/check-windows-install.ps1)

- 解包后的 `app.asar`（SHA-256 `bf7446f79a67771f06e473010907b4cf31aea2cf2eab13ffc06e74191673bd3a`）在同版 Windows Electron 45.0.0 中打开生产投屏页。探针使用与候选同哈希的 `ffmpeg.dll` 和模拟设备 IPC。取样点 (16,16) 的实际 RGBA 依次为 PNG 的 `[21,190,84,255]`、Annex B H.264 的 `[221,37,36,255]` 和切回 PNG 的 `[21,190,84,255]`，回退帧报告 180°。从上述解包目录重跑 `node script/check-windows-ios-renderer.cjs "$a/recheck"`。
- 仓库渲染器验收入口已补 SVG 资源加载。运行 `node script/check-ios-ui.mjs "$a/ui"`，中英双语、H.264 实际绘制、PNG 回退和旋转元数据通过，`ui/ui.json` 的 errors 为空。
- 解包后的助手在 PATH 仅含 Windows System32 时启动。用空设备列表的本机 usbmux 模拟端点运行 `& $py script/check-windows-ios-frozen.py "$a/recheck"`。默认 inspect 和 workspace apps 各发送一次 ListDevices，分别得到预期的 `device-unavailable` 和 `disconnected`。此探针需要 127.0.0.1:27015 空闲。
- `node --test test/plus-ios-usb.test.cjs test/plus-ios-wda.test.cjs test/plus-ios-video.test.cjs test/plus-ios-mirror.test.cjs test/h264-decoder.test.cjs` 通过 45/45。构建 venv 运行 `& $py -m unittest discover -s native/ios-device -p 'test_*.py'` 通过 59/59。屏蔽 av 后，Lockdown、DDI、RSD、CoreDevice 和 DVT 启动所需 Python 类均可导入。`node --test test/ios-build-cache.test.cjs` 在主机 Git 工具链下通过两项，macOS framework 符号链接用例按平台跳过。

## 真机与交接

本机检查到 Apple Mobile Device Service、usbmux 监听端口 27015 及已连接 iPhone 均为 0。此次 Windows 真机投屏未验。下一步在已启动 Apple Mobile Device Service 的 Windows x64 主机连接已信任、已启用开发者模式的 iPhone，使用候选助手验证 WDA 首张 PNG、ReplayKit 连续画面、切回截图、物理拔插和重新投屏，登记设备/iOS 版本与验收提交。最终同源制品和项目许可由集成批次复核。
