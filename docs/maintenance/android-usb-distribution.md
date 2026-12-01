# Android USB 桌面分发裁剪

2026-12-01，[PR #160](https://github.com/MonsterXia/scrcpy-plus/pull/160) 从 `87e36e54`（#152）拆出封装改动 `1f3f3c2`。Windows x64 本地组件 NSIS 解包通过。`4e49d39` 的原生 CI 从同一提交构建 Windows x64 和 macOS arm64 候选包，两端均通过 dev.5 升级后的载荷和启动检查。两平台 Android 真机连接仍待验收。

## 三个示例怎样进入旧包

按[原生材料记录](dev5-native.md)重新下载 dev.5 的 Windows x64 EXE 与 macOS arm64 DMG。两份附件 SHA-256 均与[发行清单](../releases/1.0.5-dev.5-evidence.json)一致。用 7-Zip 26.04 从 NSIS 内层 `$PLUGINSDIR/app-64.7z` 取出 `resources/`，从 DMG 取出 `Scrcpy Plus.app/Contents/Resources/`。

`vite.main.ts` 将 `usb` 列为 external。桌面构建在 `dist` 安装生产依赖 `usb@2.19.1`，electron-builder 从该依赖收集文件。两份原包的 `app.asar` 都有以下三个 `node_modules/usb/libusb/examples/` 条目，均标记为 `unpacked`。实际字节在旁边的 `app.asar.unpacked/node_modules/usb/libusb/examples/`，逐个与本次 npm 安装的源文件同哈希。

| 文件 | dev.5 Windows、macOS 及 npm 源文件的 SHA-256 |
| --- | --- |
| `ezusb.c` | `3b1b69ee07170b3586c84dc96727f338416cadd4285bb9b326c9ad84773f8a06` |
| `ezusb.h` | `2d0e597bb7a0cac0e8108d08227945914f931f164a459359e2f4f8551f3bd090` |
| `fxload.c` | `e74a2dd98407875a96d8410a5b03b51dba3b4c9310a272af9d9939181056c785` |

三份文件头均写明 GPL 第 2 版或后续版本。`usb/libusb.gypi` 的静态库输入选择核心与相应平台后端，三个示例均未列入。[桌面封装配置](../../script/pack.mjs)在生产依赖收集阶段按完整路径排除三者。回退 `1f3f3c2` 可恢复旧封装行为。

## 产物验证

[检查器](../../script/check-android-usb-package.mjs)分别扫描整个 ASAR 索引和磁盘上的 unpacked 目录，按文件名检出三个示例，即使被移动到另一子目录也会失败。它还读取 JS 入口、libusb 编译清单和核心源码，对照 USB MIT、libusb LGPL 全文与桌面 notices，并检查目标平台 binding 的索引标志和实际文件。Windows 安装脚本在 NSIS 安装后运行，macOS 安装脚本在从 DMG 复制应用后运行。

| 实际输入 | ASAR SHA-256 | 验证结果 |
| --- | --- | --- |
| dev.5 Windows x64 EXE | `53ee42b0aeb65287009b3d0c496cf36e85068a80a06e2321c6d6184281c11c69` | 预期失败，两处各检出三个名字 |
| dev.5 macOS arm64 DMG | `b742722db3f4d7a787138b7040c065c91ea6c4f5fc7f9585b1e74484bf749dfa` | 预期失败，两处各检出三个名字 |
| Windows x64 组件 NSIS | `7d589f1b4cc61ae762bfc331cc3607fb2a1caf5a3da86faa9326bd09f10fd180` | 成品解包与 builder 输出两次均通过。与 dev.5 对比，`usb` 的 ASAR 文件数和 unpacked 文件数各由 187 降至 184；其余 184 个文件的哈希及 unpacked 标志逐一相同 |
| [Windows x64 CI NSIS](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46679381096/job/142757581674) | `d235a5641645206fd763328972198dbf733c13dbf6f502d2a0d9f6c3bc8491b7` | 原目录升级后两处无示例，binding、核心及 notices 通过。EXE SHA-256 为 `66af245779eefceed8dd815f1432289f48c77b94fea55adef1e12e7f4f74e7ad` |
| [macOS arm64 CI DMG](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46679381096/job/142757581464) | `5f2b1158ed388c05042793952bbae393d42b63378c328e538252313ff3601500` | 整包替换后两处无示例，通用 binding、核心及 notices 通过。DMG SHA-256 为 `326a4992cd35fc641ab1836b4ca43f1e2404cc895a367adf61da3deeb1687d4c` |

Windows 组件 EXE 的 SHA-256 为 `665d8e355a3cfe3aa3d5e1abfc76652855db8dd2fabf4723fa0d4744d03c1e27`。12 个预构建均保留，Windows x64 binding 的 SHA-256 为 `1c4231402fc718a65535c64c2ca032f53cb421b43c55bacfee2c756cc81c0b6d`。libusb 1.0.30.12037 核心和对应 LGPL 文本仍随包分发。静态链接的源码差异与重新链接材料继续由[原生材料记录](dev5-native.md)跟踪。

**本地组件构建输入。** Windows 使用 Node 22.21.1、Electron 45.0.0、electron-builder 26.15.3。完整 `npm run build` 停在 iOS 步骤，缺少本基线 macOS 构建的 unsigned WDA IPA。本批从当前源码分别构建 main、preload、renderer 和 notices，在 `dist` 安装生产依赖，使用正常 `npm run pack -- --no-publish` 生成 NSIS。Android 设备端 server、HDC、UITest、native-video 和 iOS 助手复用了已校验的 dev.5 Windows 原生资源。此 EXE 供本组件验证。

在干净检出上，可按[CI 工作流](../../.github/workflows/ci.yml)的 windows-package 或 macos-package-arm64 任务准备工具链、原生资源与 unsigned WDA，执行 `npm run build` 和对应平台的非发布封装。在 NSIS 安装目录的 `resources` 或从 DMG 复制出的 `.app/Contents/Resources` 执行 `node script/check-android-usb-package.mjs <resources> <win32-x64 或 darwin-arm64> <安装器路径>`。安装验收日志给出该次安装器及已安装 ASAR 的 SHA-256。

本地取证副本的 `release/usb-audit/` 另保留了原附件、`windows-component/`、从新 EXE 再解出的 `verified/resources/`、`stage.mjs`、逐文件 `inventories.json` 及测试日志。以下命令依赖该副本中的本地材料。六个负例每次只在 ASAR 或磁盘一处放回一个示例，均按预期报出该名字。

```powershell
node script/check-android-usb-package.mjs release/usb-audit/verified/resources win32-x64
node script/check-android-usb-package.mjs release/usb-audit/dev5/win/resources win32-x64
node script/check-android-usb-package.mjs 'release/usb-audit/dev5/mac/Scrcpy Plus 1.0.5-dev.5-arm64/Scrcpy Plus.app/Contents/Resources' darwin-arm64
node release/usb-audit/negative-controls.mjs
node release/usb-audit/inventory.mjs
```

保留原解包输入的这份副本也可以重新生成 Windows 组件包。下面的输出目录与上述验收样本分开。

```powershell
npm run build:main
npm run build:preload
npm run build:renderer
node release/usb-audit/stage.mjs
Push-Location dist
npm install --omit=dev --no-audit --no-fund
Pop-Location
$env:SCRCPY_PLUS_PACK_OUTPUT = Join-Path $PWD 'release/usb-audit/windows-rebuild'
npm run pack -- --no-publish
node script/check-android-usb-package.mjs "$env:SCRCPY_PLUS_PACK_OUTPUT/win-unpacked/resources" win32-x64
```

## 连接回归与待验条件

- Windows 本机执行 `node release/usb-audit/probe.cjs`。组件包的 Electron 从自己的 ASAR 载入 `usb` 和 `prebuilds/win32-x64/node.napi.node`。主机枚举到 13 个 USB 设备，Tango WebUSB 枚举返回 0 个 Android 目标。默认 `127.0.0.1:5037` 返回 `ECONNREFUSED`。探针另在临时回环端口启动 Android SDK 36.0.2 的前台 ADB，生产 `discoverLocalAdb` 连续两次从已运行的服务得到空设备列表，随后探针结束了自己的子进程。
- `node --test test/plus-devices.test.cjs test/android-local-server.test.cjs test/release-pack.test.cjs` 在 Windows 通过 64/64。回环服务夹具覆盖同序列号去重、固定 transport ID、shell 与视频/控制通道。USB 夹具覆盖无可用服务时直连、断连释放以及通知立即或延迟到达时重连。真机读写和物理拔插仍未验证。
- macOS arm64 可在具备项目工具链的主机执行 `npm ci`、`npm run init`、`npm run build`、`npm run pack -- --no-publish --adhoc-sign`，从候选 DMG 复制应用。回到仓库根目录运行 `node script/check-android-usb-package.mjs "/path/to/Scrcpy Plus.app/Contents/Resources" darwin-arm64 "/path/to/candidate.dmg"` 可复验上表检查。
- 两平台各用一台开启 USB 调试的已授权 Android 手机。在无 ADB 服务占用接口时，从桌面选择设备并打开概览或投屏；结束会话，再让 SDK ADB 持有设备，通过同一序列号验证桌面能读取概览或投屏且外部 ADB 仍可用。物理拔线后确认旧会话释放，插回同一手机并再次读取或投屏。记录平台、包哈希和三条路径的实际结果后更新 runbook。
