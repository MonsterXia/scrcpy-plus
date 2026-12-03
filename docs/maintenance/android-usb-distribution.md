# Android USB 桌面分发裁剪

2026-12-01，[PR #160](https://github.com/MonsterXia/scrcpy-plus/pull/160) 从 `87e36e54`（#152）拆出封装改动 `1f3f3c2`。Windows x64 本地组件 NSIS 解包通过。`4e49d39` 的原生 CI 从同一提交构建 Windows x64 和 macOS arm64 候选包，两端均通过 dev.5 升级后的载荷和启动检查。macOS arm64 已用 Mi 10 Ultra 验证直连、复用外部 ADB 和拔插重连；Windows x64 的三项真机验收仍待完成。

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

本节至小米真机验收使用第一轮裁剪规则。复验这些历史样本时使用 `4dfc33fb` 检出的检查器；后续规则还会检出当时保留的测试文件和非目标预构建。

[检查器](../../script/check-android-usb-package.mjs)分别扫描整个 ASAR 索引和磁盘上的 unpacked 目录，按文件名检出三个示例，即使被移动到另一子目录也会失败。它还读取 JS 入口、libusb 编译清单和核心源码，对照 USB MIT、libusb LGPL 全文与桌面 notices，并检查目标平台 binding 的索引标志和实际文件。Windows 安装脚本在 NSIS 安装后运行，macOS 安装脚本在从 DMG 复制应用后运行。

| 实际输入 | ASAR SHA-256 | 验证结果 |
| --- | --- | --- |
| dev.5 Windows x64 EXE | `53ee42b0aeb65287009b3d0c496cf36e85068a80a06e2321c6d6184281c11c69` | 预期失败，两处各检出三个名字 |
| dev.5 macOS arm64 DMG | `b742722db3f4d7a787138b7040c065c91ea6c4f5fc7f9585b1e74484bf749dfa` | 预期失败，两处各检出三个名字 |
| Windows x64 组件 NSIS | `7d589f1b4cc61ae762bfc331cc3607fb2a1caf5a3da86faa9326bd09f10fd180` | 成品解包与 builder 输出两次均通过。与 dev.5 对比，`usb` 的 ASAR 文件数和 unpacked 文件数各由 187 降至 184；其余 184 个文件的哈希及 unpacked 标志逐一相同 |
| [Windows x64 CI NSIS](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46679381096/job/142757581674) | `d235a5641645206fd763328972198dbf733c13dbf6f502d2a0d9f6c3bc8491b7` | 原目录升级后两处无示例，binding、核心及 notices 通过。EXE SHA-256 为 `66af245779eefceed8dd815f1432289f48c77b94fea55adef1e12e7f4f74e7ad` |
| [macOS arm64 CI DMG](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46679381096/job/142757581464) | `5f2b1158ed388c05042793952bbae393d42b63378c328e538252313ff3601500` | 整包替换后两处无示例，通用 binding、核心及 notices 通过。DMG SHA-256 为 `326a4992cd35fc641ab1836b4ca43f1e2404cc895a367adf61da3deeb1687d4c` |

Windows 组件 EXE 的 SHA-256 为 `665d8e355a3cfe3aa3d5e1abfc76652855db8dd2fabf4723fa0d4744d03c1e27`。12 个预构建均保留，Windows x64 binding 的 SHA-256 为 `1c4231402fc718a65535c64c2ca032f53cb421b43c55bacfee2c756cc81c0b6d`。libusb 1.0.30.12037 核心和对应 LGPL 文本仍随包分发。node-usb 与锁定 libusb 上游的逐文件比对、macOS 原对象重链接及跨平台复验命令见[重新链接记录](android-usb-relink.md)。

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

## macOS arm64 无 Android 手机运行验收（2026-12-02）

在 macOS 27.2.1（26B131）上，从只读挂载的本地组件 DMG 运行其中的 Electron 45.0.0。随包 `usb@2.19.1` 成功枚举，当前源码的 ADB 发现函数也能重复查询独立 SDK 服务。现场已有鸿蒙和 iPhone，本次只枚举 USB，未选择设备、认领接口或启动桌面投屏。

| 同为 1.0.5-dev.5 的样本 | 来源与 SHA-256 | 本次观察 |
| --- | --- | --- |
| 裁剪前本地包 | `release/ios-stalled-retry-GpCCYB` 的 `pack-e643fe3.log`、更新元数据和 blockmap。DMG `00818d62bc0ee0e34930fa6db0b8fb8c0d04c82bafaf31f0f0083b20652d45a6`，区别于[公开 dev.5 清单](../releases/1.0.5-dev.5-evidence.json)中的 DMG | 已安装应用与同目录 builder 输出的 ASAR 均为 `14fe3f14799dfcbf029b7b2af556dc16097250986e97ae9e209bf78fd1e03b28`。检查 builder 输出时，ASAR 与 unpacked 各报三个旧示例。该输出的 Electron 默认加载随包 binding，枚举到 6 个 USB、0 个 Android。 |
| 裁剪后本地组件包 | `0a0c8667`，DMG `4fc38426f301ce9dc33f9ad9e9028f8f082dc0bca23e7cad2b04298446569e22`，ASAR `3cedd4e6d654415ec4c514c7ab64379d8e5fc5c7a67f6ccfbb9f2b7bcd24f49a` | DMG 内应用通过 `codesign --verify --deep --strict` 与仓库载荷检查。默认和强制预构建两次独立进程均枚举到 6 个 USB、0 个 Android。 |

上表 CI 对应的运行 `46679381096` 和组合运行 `46690721362` 的 Actions 制品列表本次均只返回 `unsigned-wda`。本地组件样本取自 `git archive 0a0c8667`，复制已有依赖及共享检出的 `dist` 到独立目录，重建 main、preload、renderer、许可证及 notices，沿用 staging 中的生产依赖和其他平台资源，再执行 `npm run pack -- --no-publish --adhoc-sign`（electron-builder 26.15.3）。本轮运行结论仅覆盖该本地组件 DMG。专用工作树的 `release/android-mac-jJLqgTNZ/packed/` 保留了 DMG。解包应用与只读挂载镜像的文件及链接目标逐项一致，清理了重复副本。

| 加载模式 | 从包内 usb 目录解析到的 binding | unpacked 文件 SHA-256 |
| --- | --- | --- |
| 默认 | `build/Release/usb_bindings.node` | `d54f920374ddf9cfacc0514e4a62e6f91c244d2aceedaf42564129a39efd83ae` |
| `PREBUILDS_ONLY=1` | `prebuilds/darwin-x64+arm64/node.napi.node` | `441318f67109c85be3cb6e9a7189fa25e5b17183efd6039325619c12fe6a5045` |

两份文件的 `lipo -archs` 均含 x86_64 和 arm64，本机只执行 arm64。每次进程用从同一源码构建的 Tango 管理器筛选 Android，再用生产 `discoverLocalAdb` 对已监听的 SDK ADB 37.0.0-14910828 连查两次，均返回空列表。两次进程退出后，SDK 客户端仍能执行 `devices -l`，原 PID 继续监听。服务用随机的 `--one-device` 限定为不存在的目标，空列表只验证查询和复用。测试前后 5037 均无监听；清理只终止探针创建的前台进程。

**复验。** 在 `0a0c8667` 仓库根目录准备好开发依赖并运行 `npm run build:tango`。只读挂载候选 DMG，将 `APP` 和 `ADB` 导出为镜像内应用及 Android SDK adb 的绝对路径。先按上文运行载荷检查器并比对 DMG/ASAR 哈希，再在 Bash 子进程执行下列探针。Electron 和 USB 来自应用，Tango 与 ADB 查询函数来自该检出；此入口覆盖运行库和协议查询，桌面 UI 及真机传输另验。

```bash
set -eu
: "${APP:?请指定 DMG 内 .app 的绝对路径}" "${ADB:?请指定 SDK adb 的绝对路径}"
D=$(mktemp -d)
adb_pid=
cleanup() {
  if [ -n "$adb_pid" ]; then
    kill "$adb_pid" 2>/dev/null || true
    wait "$adb_pid" 2>/dev/null || true
  fi
  rm -rf "$D"
}
trap cleanup EXIT
node_modules/.bin/esbuild src/main/lib/devices/androidServer.ts \
  vendor/tango/adb-daemon-webusb/esm/index.js --bundle --platform=node \
  --format=cjs --outbase=. --outdir="$D"
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
ADB_MDNS_AUTO_CONNECT=0 ANDROID_USER_HOME="$D" ANDROID_SDK_HOME="$D" \
  "$ADB" -L "tcp:$port" --one-device "absent-$(uuidgen)" \
  server nodaemon >"$D/adb.log" 2>&1 &
adb_pid=$!
owns_listener() { lsof -nP -a -p "$adb_pid" -iTCP@"127.0.0.1:$port" -sTCP:LISTEN >/dev/null; }
for i in $(seq 1 50); do owns_listener && break; sleep 0.1; done
owns_listener
unset NODE_PATH NODE_USB_PATH PREBUILDS_ONLY
for mode in default prebuild; do
  if [ "$mode" = prebuild ]; then export PREBUILDS_ONLY=1; fi
  ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/Scrcpy Plus" - "$APP" "$D" "$port" "$mode" <<'JS'
const assert = require('node:assert/strict')
const path = require('node:path')
const {createRequire} = require('node:module')
const [app, probe, port, mode] = process.argv.slice(2)
const archive = path.join(app, 'Contents/Resources/app.asar')
const fromApp = createRequire(path.join(archive, 'main/index.js'))
const usb = fromApp('usb')
const binding = Object.keys(require.cache).filter(f => f.endsWith('.node'))
assert.equal(binding.length, 1)
assert.ok(binding[0].startsWith(archive + '/node_modules/usb/'))
if (mode === 'prebuild') assert.ok(binding[0].endsWith('/darwin-x64+arm64/node.napi.node'))
const {AdbDaemonWebUsbDeviceManager} = require(path.join(probe, 'vendor/tango/adb-daemon-webusb/esm/index.js'))
const {discoverLocalAdb, LocalAdbConnector} = require(path.join(probe, 'src/main/lib/devices/androidServer.js'))
async function run() {
  const manager = new AdbDaemonWebUsbDeviceManager(new usb.WebUSB({allowAllDevices: true, deviceTimeout: 5000}))
  const targets = await manager.getDevices()
  console.log(process.versions.electron, process.arch, binding[0], usb.getDeviceList().length, targets.length)
  for (let i = 0; i < 2; i++) assert.deepEqual(await discoverLocalAdb(new LocalAdbConnector(Number(port))), [])
}
run().catch(error => { console.error(error); process.exitCode = 1 })
JS
  owns_listener
done
"$ADB" -H 127.0.0.1 -P "$port" devices -l
owns_listener
```

同一源码下，`node --test test/plus-devices.test.cjs test/android-local-server.test.cjs test/release-pack.test.cjs` 在 macOS 通过 64/64。此轮无手机，仅覆盖组件加载、设备枚举与 ADB 查询。后续 macOS 真机结果见下节。

## macOS arm64 小米真机验收（2026-12-02）

本轮使用上节组件 DMG 对应的 builder 输出。启动前复核 ASAR 为 `3cedd4e6d654415ec4c514c7ab64379d8e5fc5c7a67f6ccfbb9f2b7bcd24f49a`。候选桌面使用独立 profile、已有桌面 ADB 授权密钥及命名 CLI 客户端，仅对 Mi 10 Ultra 执行概览和投屏。桌面运行时通过 `doctor` 核对实例 PID。以下设备 key 与会话 ID 以变量表示。

| 路径 | 操作与通过依据 |
| --- | --- |
| USB 直连 | `lsof -nP -iTCP:5037 -sTCP:LISTEN` 在读取前后均无监听。候选桌面 `devices list` 发现一个 ready 的 Android USB 目标。`overview get --device "$KEY"` 返回 M2007J1SC、Android 13（API 33）、1080×2340。 |
| 复用外部 SDK ADB | 在空闲的 5037 上启动 `ADB_MDNS_AUTO_CONNECT=0 adb -L tcp:5037 --one-device "${KEY#android:}" server nodaemon`。用 `lsof` 核对本次前台 PID 监听 127.0.0.1，SDK 报告目标为 device。桌面仍只列出一个 Android 目标，key 相同，概览三项与直连一致。随后 SDK `shell getprop ro.product.model` 返回 M2007J1SC。桌面 `sessions start` 后，`sessions wait --state running` 成功，候选主进程与该 SDK 服务间有 4 条 ESTABLISHED TCP 连接。 |
| 物理拔插 | 保持上述投屏 running，现场拔下小米 USB 线。IOKit 节点消失，桌面设备列表中该 key 数量降为 0；旧投屏记录转为 stopped，本次命名客户端在该会话的租约数为 0，主进程到 5037 的连接已释放。插回同一台手机后，IOKit 再次枚举，原 SDK 服务 PID 仍在监听并报告 device。桌面只列出一个 Android，原 key 恢复 ready；概览再次返回上述三项，重新启动投屏并等到 running。释放新租约后，SDK 仍可读出相同型号。 |

收尾核对本次命名客户端租约数为 0，再按 PID 结束独立候选桌面和本次启动的前台 ADB，确认 5037 恢复空闲。macOS arm64 的直连、已有 ADB 和物理拔插三项均已有真机证据。Windows x64 的相同三项仍待在 Windows 主机上验收。

## 按封装目标筛选 USB 预构建（2026-12-02）

以 `4dfc33fb` 为基线，electron-builder 在收集生产依赖时排除 `usb/test` 和 `usb/libusb/tests`。macOS 保留通用 `darwin-x64+arm64` 预构建；Windows 使用封装目标的 `${arch}` 保留对应的 `win32-<arch>`。默认优先加载的 `build/Release`、运行时 JS、核心源码和许可证继续随包。安装检查器同时检查 ASAR 索引和 unpacked 目录。

本地对照使用上节组件的同一份 dist 副本，经新规则和 ad-hoc 签名生成 DMG。在 macOS arm64 上只读挂载，运行 `codesign --verify --deep --strict` 和 `node script/check-android-usb-package.mjs "$APP/Contents/Resources" darwin-arm64 "$DMG"` 均通过。DMG SHA-256 为 `20d2b2c1667ec54ab5a003965cd44cef03177a4a3cc9b332113d93e4c0d0eb5e`，ASAR 为 `2973e7aef34f0177bafecef77fe068c0d99441e908457dff27090f3f3d7207b0`。

- `usb` 的 ASAR 文件数从 185 减至 157，少了 11 个预构建和 17 个测试文件，逐项比对保留文件的 SHA-256 均相同。用新检查器扫描前一组件样本，ASAR 与 unpacked 均报出非目标预构建和测试 shim。
- 在 DMG 自带的 Electron 中分别使用默认模式和 `PREBUILDS_ONLY=1`，各自从 ASAR 的 usb 包加载对应 binding，Tango 两次均枚举到 Mi 10 Ultra。概览、投屏及实物拔插的结果对应上节的包哈希。
- `node --test test/release-pack.test.cjs` 通过 11/11，覆盖 builder 对 Windows x64、ia32、arm64 和 macOS 两种架构的实际文件匹配。Windows 真机仍需在 Windows 主机连接已授权 Android 手机。静态链接材料按[原生材料表](dev5-native.md)跟踪。

[双平台升级 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46844606890) 在实现提交 `9b1f3dec` 上从公开 dev.5 原地升级后检查安装目录。Windows x64 EXE SHA-256 为 `21f4a1b9a367bf6522c235e3b9c6fc30288fe80fa38f983d357698b363673d1e`，安装后 ASAR 为 `6dd89a75542697ab4ce230b13207f44fb37c3165e048ff14ce57c2ff70fc72bd`。macOS arm64 DMG 为 `dc3357e25c73cc80acdadecf648b7cf19e63dc3163bf574b2058923b1f015c41`，安装后 ASAR 为 `0b25d315035e8ae4e2f7947b267a146205bbc65af8210844113d99552587d037`。两端的载荷和启动检查均通过。
