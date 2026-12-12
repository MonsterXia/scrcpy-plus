# iOS 冻结助手：启动 Runner 前复用已挂载的 DDI

2026-12-01。[PR #158](https://github.com/MonsterXia/scrcpy-plus/pull/158)（实现 `6293b65`、回退修正 `0aebc7b`）从 `87e36e54`（#152）拆出一个 DDI 接口。在 iOS 17–26 已挂载个性化开发者磁盘镜像的情况下，助手可直接通过已配对 USB 连接确认镜像，省去一次旧 lockdown 客户端创建和整次 `auto_mount`。基线的个性化挂载流程可能先读取或下载 DDI，再报告镜像已经挂载。本批减少这条启动路径的运行依赖，Windows 候选 EXE 的 PYZ 中仍有全部 11 个包。

## 接口、来源与回退

- `device.operate` 先执行原有的 Runner 身份、占用、安装和开发者模式检查。需要进入 `mounting` 阶段时，`usb_services.has_mounted_personalized_image(udid)` 使用系统配对记录、选定的 USB 设备与已核对证书的会话读取 lockdown 的 `ProductVersion`。已就绪的 Runner 仍可提前返回。[准备入口](../../native/ios-device/device.py) · [已配对服务](../../native/ios-device/usb_services.py)
- 对 17–26 的版本，向 `com.apple.mobile.mobile_image_mounter` 发送 `LookupImage(ImageType=Personalized)`。成功需要无 `Error`，且签名为非空二进制数据或由非空二进制数据组成的非空列表。设备可以只返回签名。若同时给出 `Status`、`ImageType` 或 `ImagePresent`，各字段必须分别为 `Complete`、`Personalized` 和布尔真。随后进入既有的 `start_runner`，由它再次核对 WDA 状态和身份。
- 未挂载、版本不匹配、应答未确认、查询超时或应答中断时，旧后端仍可完成挂载。额外查询限时 5 秒。配对证书核对失败和取消会终止本次操作。iOS 27 及以后继续由旧后端判定是否返回 `RSDRequiredError`，并在启动 Runner 的同一隧道内挂载。桌面使用原随包助手和 stdio 协议，用户无需准备 DDI、安装 Python 或启动代理。
- 新查询独立写入已有 MIT 模块 `usb_services.py`，复用仓内的配对传输和已有 `GetValue` 请求约定。公开服务说明用于核对服务名及查询含义。构建戳已覆盖该文件和 `device.py`，构建脚本已收录该模块的 MIT 文本。回退本 PR 的合入提交，或在候选分支先回退 `0aebc7b` 再回退 `6293b65`，随后重建助手，即恢复原挂载调用。查询仅出现在本次启动中，不写镜像、配对记录、续签状态或暂存 journal。[仓内 lockdown 调用](../../src/main/lib/devices/ios-usbmux.ts) · [Image Mounter 服务说明](https://idevice.wiki/docs/service-reference/files-apps/mobile-image-mounter/) · [模块许可](../../LICENSES/MIT.txt)

## 从桌面与工作区到冻结输入

| 实际入口 | 已覆盖的行为 | 仍调用的后端 |
| --- | --- | --- |
| USB 发现、首次配置、续签 | 桌面 `ios-usbmux.ts` 自行枚举 USB、读基础 lockdown 值。`ios-provisioning/manager.ts` 用 `device inspect` 检查精确 Runner、开发者模式、过期时间和 WDA 状态。#123 已实现配对 TLS、Installation Proxy 查询、misagent 描述文件、镜像服务的开发者模式查询和 8100 状态探测。 | Python 已配对会话读取主机已有记录。首次信任仍须由系统和用户完成。登录、设备注册、签名及 Runner 安装/续签由 `ios-sign`、unsigned WDA IPA 和安装前确认承担。工作区的 IPA 写入迁移不覆盖签名器的安装调用。 |
| `device start / recover / restart` 的 DDI 阶段 | 本批只接入已挂载个性化 DDI 的确认。 | 其余情况用 `pymobiledevice3.lockdown.create_using_usbmux(autopair=False)` 和 `mobile_image_mounter.auto_mount`。旧后端处理传统 Developer 镜像、个性化镜像的查找/下载/个性化与挂载、已挂载的异常，以及要求 RSD 的 cryptex 路径。 |
| 上述三个命令的 WDA 启动与实际投屏 | 同一用户与设备的恢复及重启从首次检查到确认替换均持有互斥锁。8100 探测与身份检查独立。桌面的 WDA HTTP、PNG、ReplayKit H.264 接收分别在 `ios-wda.ts`、`ios.ts`、`ios-video.ts`。 | [配对 USB 隧道](ios-usb-rsd.md)由 `usb_rsd.py` 管理，旧系统可直连。iOS 26 由仓内 [CoreDevice 启动器](ios-core-launch.md)发起请求，其他版本走[仓内 DTX 会话](ios-dtx.md)。普通服务目录走[仓内 RSD](ios-rsd-session.md)。普通连接使用[仓内 RemoteXPC 和原始流](ios-xpc-route.md)。镜像挂载入口的旧 RSD 和 RemoteXPC、用户态 TCP 仍保留。WDA/ReplayKit 扩展仍随 IPA 提供。 |
| `--workspace apps / files / install / uninstall / cleanupStaging` | 桌面和自动化经 `ios-workspace-operations.ts` 共用助手。#123 的 Installation Proxy、AFC、House Arrest 负责已配对读取。#125 的 AFC 上传、安装/卸载和原格式恢复记录负责工作区写入与清理。 | 这些操作直接使用 `usb_services.py`。源码仍用 `cryptography` 加载配对身份，用 `asn1crypto` 解析已安装的 CMS 描述文件。Windows 已配对读写的实机验收继续在 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 跟踪。 |
| `--workspace processes / launch / terminate` | 保留用户 App 分类以及按 bundle 与 PID 复核终止目标。 | `workspace.py` 通过仓内 Installation Proxy 查用户应用。仓内 DTX 会话处理进程查询、终止和普通启动，iOS 26 启动走仓内 CoreDevice。[已配对开发者连接](ios-developer-lockdown.md)和普通 RSD 目录由仓内实现。常用路径由仓内 RemoteXPC 和服务流收发，iOS 14 之前的 [Instruments 配对握手](ios-developer-lockdown.md#旧版-instruments-启动握手)由 USB 服务层完成。用户态 TCP 仍用旧依赖。开发者服务不可用时通过已配对的 `com.apple.os_trace_relay` 发送 `PidList`。开发者服务依版本直连或建 USB 用户态隧道，17.0–17.3 的 USB 开发者服务仍受原限制。 |
| `--workspace logs / webPages / webDom` | 保留日志订阅成功应答、流取消、可检查页面和有界 DOM 读取。 | 日志通过仓内配对传输向 `com.apple.os_trace_relay` 发送 StartActivity，由仓内 [trace_record.py](../../native/ios-device/trace_record.py) 解码。Web 入口由仓内 [web_inspection.py](../../native/ios-device/web_inspection.py) 使用已配对服务和 plist 帧。 |

调用入口见[桌面准备管理器](../../src/main/lib/ios-provisioning/manager.ts)、[助手选择与资源校验](../../src/main/lib/ios-provisioning/helper.ts)、[工作区分派](../../native/ios-device/workspace.py)和[签名器](../../native/ios-sign/src/main.rs)。

## 11 个包如何进入 Windows 助手

该历史 Windows 样本的构建安装整份锁文件，以 `device.py` 为 PyInstaller 入口，对 `pymobiledevice3`、`developer_disk_image`、`certifi` 使用 `--collect-all`，并对 `pymobiledevice3` 使用 `--recursive-copy-metadata`。下表按固定版本 wheel 中的导入点及本次 Windows PYZ 核对。整包收集也会收录产品未调用的服务。[锁文件](../../native/ios-device/requirements.lock) · [冻结参数、notices 与构建戳](../../script/build-ios-provisioning.mjs) · [dev.5 双平台许可和成品证据](mit-migration.md#python-和原生库的逐项结果)

| 锁定发行包 | 在冻结输入中的位置 |
| --- | --- |
| `pymobiledevice3==11.57.1` | 此样本供自动挂载、RSD、CoreDevice/DVT、工作区进程、日志、Web Inspector 使用。当前接入见[DTX 实物核对](ios-dtx.md#接入与实物核对)。PYZ 和随包 Python 源码均存在。 |
| `developer_disk_image==0.3.0` | 旧 `services.mobile_image_mounter` 和 `services.cryptexd` 导入镜像仓库。独立命中时省去旧挂载流程对它的调用，冷挂载仍需它。该包也有单独的全量收集规则。 |
| `pmd-net-addr==0.0.3`、`pmd-pytcp==0.3.9`、`pmd-net-proto==0.0.3` | 当前由仓内 `usb_rsd.py` 引入地址类型和用户态 TCP 栈，`pmd_pytcp` 再导入 `pmd_net_proto` 的报文与类型。旧的 `remote.userspace_tunnel` 已退出。 |
| `opack2==0.2.0` | 历史上由 `remote.tunnel_service` 引入。新的[配对 USB 隧道](ios-usb-rsd.md)已排除该依赖。 |
| `ioregistry==0.0.6` | `osu.posix_util` 的 Darwin 分支导入 IOKit 服务。本次 Windows PYZ 也含模块，但随包没有对应的 dist-info/METADATA。 |
| `ipsw-parser==1.9.1` | 旧 restore、DVT 符号支持等模块导入 `ipsw_parser`。项目助手未公开固件恢复或拉取符号的命令。 |
| `pycrashreport==2.0.0` | 由旧 `services.crash_reports` 导入。工作区实时日志调用 os_trace，崩溃报告服务通过整包收集进入成品。 |
| `pygnuutils==0.1.1` | 旧 `services.afc` 导入其 ls 功能，旧 `services.installation_proxy` 又导入该 AFC 模块。已迁移的文件浏览直接使用本仓 AFC 实现。 |
| `pyiosbackup==0.2.4` | 旧 `services.mobilebackup2` 导入。助手没有备份命令，该模块仍在收集范围内。 |

## 可复验结果

Windows 11 x64，CPython 3.13.5，PyInstaller 6.22.3，Node 22.21.1。旧版 59/59、候选 65/65 项 Python 助手测试通过。配对 TLS 环回从 `operate(start)` 读到已安装 Runner、8100 端口的拒绝连接应答与个性化镜像签名，走到启动调用边界。该测试禁止导入旧设备库，在启动边界用替身接收调用。负例覆盖版本边界、错误/空签名、镜像服务端口拒接、非字典及损坏的 plist、超时、取消、锁机与配对失败，以及回到旧 lockdown 或 RSD 挂载。桌面准备、协议、恢复及 WDA 设置共 33/33 项通过。

按生产脚本的 Windows 参数单独冻结设备助手，得到 `build/ios-provisioning/frozen/ios-device/ios-device.exe`，SHA-256 为 `10e7cecf143e771ed365d38153f135419460f430eed5c8febf6857a0c777d853`。同目录的 `_internal` 是运行输入。EXE 收到 `{}` 返回 `{"error":"protocol","category":"ValueError"}`，退出码 1。PYZ 有 3,167 项，含独立查询、审查修复的 `_ddi_query` 及全部 11 个包。冻结目录有 89 份发行包元数据，其中 10 个目标包能查到锁定版本。另有 254 个 `pymobiledevice3/**/*.py` 和 4 个 `developer_disk_image/**/*.py`。独立复核从 EXE 和 PYZ 分别取出的 `device` 与 `usb_services` 代码对象，均与本提交源码编译结果相同。此次从分发中移除 **0/11**。

在仓库根目录的 PowerShell 复验。选用 Python 3.13，并准备项目开发依赖。桌面测试使用 Git for Windows 的 `patch.exe`。本地的 `baseline-tests.log`、`candidate-tests.log`、`desktop-tests.log`、`freeze.log`、`freeze-audit.txt` 均在 `build/ios-provisioning/`。

```powershell
$cache = 'build/ios-provisioning'
$py = "$cache/venv/Scripts/python.exe"
if (!(Test-Path $py)) { uv venv --cache-dir "$cache/uv-cache" --python 3.13 "$cache/venv" }
uv pip install --cache-dir "$cache/uv-cache" --python $py -r native/ios-device/requirements.lock
$env:TEMP = (New-Item -Force -ItemType Directory "$cache/tmp").FullName
$env:TMP = $env:TEMP
$env:Path = 'C:\Program Files\Git\usr\bin;' + $env:Path
git archive -o "$cache/baseline.zip" 87e36e54 native/ios-device
& $py -m zipfile -e "$cache/baseline.zip" "$cache/baseline"
& $py -m unittest discover -s "$cache/baseline/native/ios-device"
& $py -m unittest discover -s native/ios-device
node --test test/ios-helper-protocol.test.cjs test/ios-provisioning.test.cjs test/ios-helper-recovery.test.cjs test/ios-wda-setup.test.cjs

$env:PYINSTALLER_CONFIG_DIR = Join-Path (Resolve-Path $cache) 'pyinstaller-cache'
& $py -m PyInstaller --noconfirm --clean --onedir --name ios-device --distpath "$cache/frozen" --workpath "$cache/pyinstaller" --specpath $cache --collect-all pymobiledevice3 --collect-all developer_disk_image --collect-all certifi --recursive-copy-metadata pymobiledevice3 native/ios-device/device.py
Get-FileHash "$cache/frozen/ios-device/ios-device.exe" -Algorithm SHA256
'{}' | & "$cache/frozen/ios-device/ios-device.exe"
```

用同一虚拟环境读取内嵌 PYZ 和相邻目录的元数据，各行依次为模块名、PYZ 命中、冻结目录的发行版本和随包源码数。

```powershell
@'
from importlib.metadata import distributions
from pathlib import Path
from packaging.utils import canonicalize_name
from PyInstaller.archive.readers import CArchiveReader

root = Path("build/ios-provisioning/frozen/ios-device")
internal = root / "_internal"
pyz = CArchiveReader(str(root / "ios-device.exe")).open_embedded_archive("PYZ.pyz")
meta = {canonicalize_name(d.metadata["Name"]): d.version for d in distributions(path=[str(internal)])}
names = pyz.extract("usb_services").co_names
print(len(pyz.toc), len(meta), "has_mounted_personalized_image" in names, "_ddi_query" in names)
for name in ("pymobiledevice3", "developer_disk_image", "pmd_net_addr", "pmd_pytcp", "pmd_net_proto",
             "opack2", "ioregistry", "ipsw_parser", "pycrashreport", "pygnuutils", "pyiosbackup"):
    print(name, name in pyz.toc, meta.get(canonicalize_name(name)), len(list((internal / name).rglob("*.py"))))
'@ | & $py -
```

## macOS arm64 配对 USB 实测（2026-12-02）

基线 `0a0c8667`，macOS 27.2.1 arm64，唯一接入的 USB iPhone 为 iOS 27.2.1。**iOS 17–26 的已挂载快速路径仍待真机正向验收。** 这台设备可验证版本分流。CoreDevice 的 DDI 服务可用性与助手要求的 lockdown 签名是两个独立的观测值。

| 检查 | 本批结果 |
| --- | --- |
| 当前源码的已配对查询 | 按 USB 枚举选择唯一序列号，在同一设备上新建两次配对会话，限时 5 秒的 `has_mounted_personalized_image` 均返回 `False`。iOS 27 在读取 `ProductVersion` 后即返回。另行只读发送 `LookupImage(ImageType=Personalized)` 得到 `Status=Complete` 和空的 `ImageSignature` 列表。按同一序列号匹配的 `devicectl list devices` 报告 `ddiServicesAvailable=true`。 |
| 已安装的 macOS 助手 | `/Applications/Scrcpy Plus.app` 中设备助手的可执行文件 SHA-256 为 `c51dcc5145c2acd9617e6fafb74e1f5f7cd71914eb0772cdc9f0f966e02b3d01`。其入口和 PYZ 中的 `usb_services` 都缺少新查询符号。`inspect` 可读取该机绑定的 Runner。 |
| 当前源码的 macOS 冻结助手 | 用现有 CPython 3.13.9、PyInstaller 6.22.3 和生产 macOS 收集参数在专用工作树生成 onedir。可执行文件 SHA-256 为 `1fcce5ffc653b3ee82a1c8591fdb069eeb68e2fd1d401a0f74fa0608ac62b792`，运行时使用同目录的 `_internal`。从入口和 PYZ 提取的 `device`、`usb_services` 代码对象经递归统一文件名后与基线源码编译结果相等。源码助手套件 65/65 通过，其中含模拟已挂载命中并跳过旧后端的回归。 |
| 真机 Runner、首帧和重连 | 以桌面保存的该机 bundle 运行源码与两个冻结助手的 `inspect`，均读到已安装、描述文件尚未过期、开发者模式开启。首次检查的 8100 状态为 `ready=false, availability=unknown, unresponsive=true`。已安装桌面的 CLI 会话进入 `starting`，首次等待 20 秒超时，已释放租约。复跑下方探针时，新冻结助手读到与绑定匹配的 Runner 已就绪（`ready=true, availability=available`）。随后桌面会话到达 `running` 并导出 1170 × 2532 PNG。释放至 `stopped` 后重新申请会话，再次到达 `running` 并导出同尺寸 PNG。两次释放后本批 client 各剩 0 个租约。 |

本地首帧证据位于专用工作树的 `build/ios-provisioning/ddi-macos/`。`first.png` 的 SHA-256 为 `8e9bc691f6bed6c0b8ba9a202ff82813a95e25b78ebb1fc9e30e34538f7ca73b`，重建会话后的 `reacquired.png` 为 `47f999362a5e22735bdcb3e5306c3cc205ca750af966dfa4cb911b8c396775ca`。两帧均由已安装的桌面采集。

复验时在仓库根目录执行，`P` 指向具备锁定依赖的 Python 3.13 环境，用新的构建目录保存输出。

```sh
D=build/ios-provisioning/ddi-macos
mkdir -p "$D"
"$P" -m unittest discover -s native/ios-device
PYINSTALLER_CONFIG_DIR="$PWD/$D/cache" "$P" -m PyInstaller --noconfirm --clean --onedir \
  --name ios-device --distpath "$D/frozen" --workpath "$D/work" --specpath "$D" \
  --collect-all pymobiledevice3 --collect-all developer_disk_image --collect-all certifi \
  --recursive-copy-metadata pymobiledevice3 native/ios-device/device.py
export IOS_HELPER="$PWD/$D/frozen/ios-device/ios-device"
shasum -a 256 "$IOS_HELPER"
```

只读复验以下列探针选机。要求恰有一台 USB 设备，且默认桌面配置已有其 Runner 绑定。输出仅含版本、查询结果和 Runner 状态。

```sh
PYTHONPATH=native/ios-device "$P" - <<'PYTHON'
import asyncio, json, os, subprocess
from pathlib import Path
from usb_services import has_mounted_personalized_image, mux_exchange, mux_socket, paired_device

async def check():
    async with mux_socket() as stream:
        entries = (await mux_exchange(stream, {'MessageType': 'ListDevices'}))['DeviceList']
    udid, = [p['SerialNumber'] for entry in entries
             if (p := entry['Properties']).get('ConnectionType') == 'USB']
    async with paired_device(udid) as device:
        version = await device.lockdown.request({'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'})
        print('ProductVersion', version['Value'])
        async with device.service('com.apple.mobile.mobile_image_mounter') as service:
            reply = await service.request({'Command': 'LookupImage', 'ImageType': 'Personalized'})
            signatures = reply.get('ImageSignature')
            print('LookupImage', reply.get('Status'), type(signatures).__name__, len(signatures or []))
    for _ in range(2):
        print('mounted', await asyncio.wait_for(has_mounted_personalized_image(udid), 5))
    config = Path.home() / 'Library/Application Support/Scrcpy Plus/ios-provisioning.json'
    bundle = json.loads(config.read_text())['devices'][udid]['bundleId']
    request = {'op': 'inspect', 'udid': udid, 'bundleId': bundle}
    proc = subprocess.run([os.environ['IOS_HELPER']], input=json.dumps(request),
                          text=True, capture_output=True, timeout=45)
    response = json.loads(proc.stdout)
    if 'result' in response:
        print({k: response['result'].get(k) for k in
               ('installed', 'developerMode', 'ready', 'availability', 'unresponsive')})
    else:
        print('inspect', proc.returncode, response.get('error'))

asyncio.run(check())
PYTHON
```

桌面首帧复验用同一 profile 和专用 client 执行 `sessions start --device "$key"`、`sessions wait --session "$sid" --state running --timeout-ms 20000`。进入 running 后用 `screen capture` 留存首帧；用 `sessions release --lease "$lease"` 释放本次租约，再以 `sessions leases` 核对。实物重连需先观察所选设备从 USB 枚举消失、再以同一序列号重新出现，随后复读 DDI、Runner 状态和首帧。

### 实物 USB 拔插后原会话恢复（iOS 27.2.1）

保持原投屏租约，先从 running 会话导出 PNG，再每 250 毫秒通过 usbmux 的 `ListDevices` 检查所选 USB 序列号。拔线后于 15:49:42.996 观察到目标消失，插回后于 15:49:51.051 观察到同一目标重新枚举，两次观测相隔 8.055 秒（北京时间）。

重连后主干 DDI 查询返回 `False`，符合 iOS 27 的版本分流。新冻结助手的 `inspect` 退出码为 0，确认开发者模式开启、绑定的 Runner 已安装、可达且就绪。使用拔线前的 sessionId 执行 `sessions wait` 得到 `running`，随后在 15:49:55.184 成功执行 `screen capture`。从重新枚举到这次导出约 4.13 秒，包含主动等待和助手检查。随后释放原租约，会话进入 `stopped`，该 client 剩余 0 个租约。

两帧均为 1170 × 2532 PNG。本地证据和脱敏的 `events.log` 位于专用工作树的 `build/ios-provisioning/ddi-macos/physical-p4wy4jgh/`。

| 采集点 | 文件 | SHA-256 |
| --- | --- | --- |
| 拔线前 | `before.png` | `123f6458061a7dedfa3dac4bc13c6407cbcc7a13335acfd285ce31eac26894de` |
| 插回后原会话首次导出 | `after.png` | `ca59aa7edb02cda96a92dc4e451596b4bf1b27b47a69f5c88b6747a933272062` |

## 工作区实时日志的配对 USB 传输

基线 `3580fe5a`。桌面与自动化沿用 `ios-device --workspace --cancel-on-eof`。助手按所选 USB 设备打开已验证证书的配对服务，发送原有 StartActivity 参数，收到成功应答后才发送可选的 ready 事件。记录长度按小端 32 位读取，按仓内服务帧上限 16 MiB 校验后才读取内容。时间、级别与消息继续由锁定的 `parse_syslog_entry` 解码；该批次的进程枚举降级路径仍调用旧 `OsTraceService.get_pid_list`。本批调整日志传输，冻结包依赖数尚未减少。

在 macOS arm64 / iOS 27.2.1 上，以唯一已配对 USB iPhone 验证旧冻结助手、候选源码和按上述参数重建的候选助手。每次设置 `SCRCPY_PLUS_IOS_LOG_READY=1`，发送一行含 `op=logs` 与所选 udid 的 JSON，保留 stdin。三次均先收到 ready，再读取 10 行，同时核对 timestamp、pid、level、process、message 五个字段。关闭 stdin 后三个助手均在 5 秒内以取消退出码 1 结束。采集只保留计数。候选可执行文件 SHA-256 为 `e3bee8e6a0b0d80af964db62d48e84187a39ce22405aeefbe18c1f94df2d5090`。

`python -m unittest discover -s native/ios-device` 通过 66 项，覆盖无日志时的握手与取消、拒绝订阅、分帧、EOF 和异常记录长度。`node --test test/ios-device-logs.test.cjs test/ios-workspace-ipc.test.cjs` 通过 6 项。回退本批并重建助手即可恢复旧日志服务。Windows 已配对真机、日志记录解码器与 PidList 后端替换仍待验收。

## 冻结包裁剪备份后端

日志传输合入 `8e62487c` 后，对照锁定的 wheel，`pyiosbackup==0.2.4` 由 `pymobiledevice3.services.mobilebackup2` 导入。该服务的调用入口是上游 CLI 的 `backup` 命令。产品助手仅接受自己声明的 stdio 操作。两平台共用的[冻结配置](../../native/ios-device/ios-device.spec)排除这条调用链的模块、两份上游备份源码和 pyiosbackup 自身的发行元数据。配置在生成 onedir 后核查可执行文件的 PYZ 和散装文件。构建 venv 仍按原锁文件安装，随包的 pymobiledevice3 元数据保留原始 Requires-Dist。`notices.py` 跳过已排除的备份包，安装器的许可检查仍拦截该包路径。

| macOS arm64 冻结输入 | 裁剪前 | 裁剪后 |
| --- | ---: | ---: |
| PYZ 模块数 | 3147 | 3121 |
| 其中 pyiosbackup 模块数 | 11 | 0 |
| pymobiledevice3 散装 Python 源码数 | 254 | 252 |
| 其中备份服务、CLI 备份源码数 | 2 | 0 |
| 发行元数据目录数 | 90 | 89 |

候选可执行文件 SHA-256 为 `161126bfdf5ae80e601715b0729f312c7f9342ee65933a71c89ee8d0c4d5249e`，候选 Python notices 中无 pyiosbackup 独立条目。PYZ 另减少两个上游备份模块及它们带入的 construct 子树和两个 cryptography 子模块。11 个目标发行包中，本次确认 macOS 设备助手退出 1 个。此前 Windows 11 个目标的统计对应旧版制品。

在同一台 iOS 27.2.1 USB iPhone 上，基线与候选冻结助手分别返回 261 个应用、14 个媒体根目录项、500 个进程和 0 个可检查页面；日志均确认订阅并产生记录。候选另验 10 行日志的字段和 stdin 关闭取消。Python 助手测试 66 项、构建缓存及资源校验 6 项通过。探针仅记录计数和状态。复验时使用锁定的 Python 3.13 环境，从仓库根目录运行：

```sh
D=build/ios-provisioning/backup-exit
mkdir -p "$D"
"$P" -m PyInstaller --clean --noconfirm --distpath "$D/frozen" --workpath "$D/work" native/ios-device/ios-device.spec
"$P" native/ios-device/notices.py "$D/python-notices.txt"
```

回退本批变更并重建设备助手即可恢复旧收集范围。[#238](https://github.com/MonsterXia/scrcpy-plus/pull/238) 已合入 `79219adf`。最终 head `0603c5b2` 的[双平台打包及升级 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46851651351) 通过，Windows x64 和 macOS arm64 两个作业均在生成 onedir 后输出备份模块、散装源码和元数据排除确认。Windows 配对真机、其他 10 个目标包及两个许可冲突包仍待对应验收。

## 开发者服务不可用时的进程列表

`--workspace processes` 保留原开发者服务探测和 DVT 优先顺序。触发既有降级条件时，`usb_services.pid_list` 按请求中的 USB 序列号连接已配对的 `com.apple.os_trace_relay`，发送 PidList，读取一个前缀字节与长度受限的 plist。传输复用仓内 `paired_service`；请求及应答约定与锁定后端的 `get_pid_list` 相同。助手只向桌面返回 PID 和名称，保留 4096 项上限。应用分类、终止前复核和原有开发者隧道仍由各自调用方承担。

macOS arm64 在 `python -m unittest discover -s native/ios-device` 通过 67 项。环回 USB 夹具同时提供相同序列号的 USB 和网络条目，核对设备选择、已配对 TLS 服务、请求、正常返回与异常 Payload。工作区测试覆盖 iOS 17.0–17.3 及 DVT 不可用时的降级，按设备传递序列号且不产生可终止的 bundle 身份。现场 USB 枚举为零，本批尚待配对真机的 PidList 读回，之前的真机进程总数没有区分 DVT 与降级。回退本批并重建助手可恢复旧 PidList 调用。冻结包仍含 os_trace 日志解码器。

## 工作区与 Runner 进程命令

2026-12-12，基线 `56eb1481`。按该版本的调用契约和模拟 DTX 通道观测结果独立实现 [instruments.py](../../native/ios-device/instruments.py)，采用[仓内 MIT 文本](../../LICENSES/MIT.txt)。工作区经原 USB lockdown 会话打开安装代理，由仓内 `PlistService` 和 `InstallationProxy` 查询应用。进程列表只给已确认的用户应用标注可操作的 bundle，开发者服务不可用时的 PidList 仍只读。终止前再次查用户属性，在同一通道核对当前 PID，拒绝非整数、越界、已更换的目标。

普通应用启动不替换已有进程。Runner 复用同一命令，保留后台选项、环境变量、恢复条件和发出启动前的身份复核。iOS 26 仍走 CoreDevice。用锁定版 11.57.1 的公共接口与新实现分别驱动模拟通道，核对两次开通道、列进程、普通启动、后台恢复、查 PID 和发信号共 7 次调用，参数与应答要求一致。实机只做读取及启动，没有终止进程。该历史批次使用旧 DTX 连接。后续[独立 DTX 实现](ios-dtx.md)接管会话及编解码。

构建脚本现把进程和日志模块纳入缓存摘要，随包 MIT 文本列出四个 USB 服务模块。回退进程、日志或网页入口须同步恢复相应冻结收集规则、测试、摘要和 notices，不能只回退调用方。详见[日志](ios-trace-record.md)、[网页](ios-wir.md)和[集成复验](ios-frozen-audit.md#集成候选)。

## 待验条件与交接

1. Windows 测试机的 Apple USB 服务端口 `127.0.0.1:27015` 拒绝连接。下一步用已配对、已解锁且已部署专用 Runner 的 iOS 17–26 设备，在 Windows x64 和 macOS arm64 各用冻结助手验证已挂载 DDI：记录查询是否命中、启动后同一 Runner 的状态、首帧、拔插后重连。冷设备再走一次未挂载路径，并用 iOS 27 复验同隧道 RSD 挂载。记录系统版本、助手 SHA、结果和清理情况。首次信任、冷安装、到期续签与整包联验仍各需实测。
2. 继续替换镜像下载与个性化、RSD、RemoteXPC 和旧 lockdown 入口。macOS 新候选已排除远端 IPSW 读取、旧隧道、opack2 和 pytun-pmd3，仍需替换用户态 TCP 栈。在 Windows 和最终安装包中复查 PYZ、随包源码、dist-info、DLL 与 notices；旧后端退出前保留构建锁。
3. Rust 签名器继续交付账号、签名、安装和续签；签名器负责人的验收需用真实签名 IPA 与以上启动路径衔接。Windows PyAV 负责人另核 `remote.core_device.hevc_av`、`av.libs` 与实际 USB 视频路径。已配对读写沿用 #148。集成方仍需取得同源 WDA IPA，组装带签名器的资源，验收两平台安装包与 CLI tgz。

真机可先单独运行只读探针，`$udid` 为所选测试机的 USB 序列号。输出 `True` 表示可复用已挂载 DDI，`False` 表示应交给完整后端判定。随后在桌面执行启动验收，以区分签名查询、实际启动与投屏三项结果。

```powershell
& $py -c "import asyncio,sys; sys.path.insert(0,'native/ios-device'); from usb_services import has_mounted_personalized_image; print(asyncio.run(asyncio.wait_for(has_mounted_personalized_image(sys.argv[1]),5)))" $udid
```
