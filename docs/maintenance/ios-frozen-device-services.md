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
| 上述三个命令的 WDA 启动与实际投屏 | 8100 探测与身份检查独立。桌面的 WDA HTTP、PNG、ReplayKit H.264 接收分别在 `ios-wda.ts`、`ios.ts`、`ios-video.ts`。 | 启动仍建 `UserspaceRsdTunnel`。iOS 26 用 CoreDevice `AppServiceService`，其他版本走 DVT `ProcessControl`。确认 DDI 后仍需要这个隧道，WDA/ReplayKit 扩展仍随 IPA 提供。 |
| `--workspace apps / files / install / uninstall / cleanupStaging` | 桌面和自动化经 `ios-workspace-operations.ts` 共用助手。#123 的 Installation Proxy、AFC、House Arrest 负责已配对读取。#125 的 AFC 上传、安装/卸载和原格式恢复记录负责工作区写入与清理。 | 这些操作直接使用 `usb_services.py`。源码仍用 `cryptography` 加载配对身份，用 `asn1crypto` 解析已安装的 CMS 描述文件。Windows 已配对读写的实机验收继续在 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 跟踪。 |
| `--workspace processes / launch / terminate` | 保留用户 App 分类以及按 bundle 与 PID 复核终止目标。 | `workspace.py` 使用旧 lockdown、Installation Proxy、DVT DeviceInfo/ProcessControl 或 CoreDevice。进程枚举失败可转 `OsTraceService.get_pid_list`。开发者服务依版本直连或建 USB 用户态隧道，17.0–17.3 的 USB 开发者服务仍受原限制。 |
| `--workspace logs / webPages / webDom` | 保留日志订阅成功应答、流取消、可检查页面和有界 DOM 读取。 | 日志走旧 `OsTraceService` 的 StartActivity 和解码器，Web 入口走 `web_inspection.py` 的 `WebinspectorService` 和 plist 解码。 |

调用入口见[桌面准备管理器](../../src/main/lib/ios-provisioning/manager.ts)、[助手选择与资源校验](../../src/main/lib/ios-provisioning/helper.ts)、[工作区分派](../../native/ios-device/workspace.py)和[签名器](../../native/ios-sign/src/main.rs)。

## 11 个包如何进入 Windows 助手

构建安装整份锁文件，以 `device.py` 为 PyInstaller 入口，对 `pymobiledevice3`、`developer_disk_image`、`certifi` 使用 `--collect-all`，并对 `pymobiledevice3` 使用 `--recursive-copy-metadata`。下表按固定版本 wheel 中的导入点及本次 Windows PYZ 核对。整包收集也会收录产品未调用的服务。[锁文件](../../native/ios-device/requirements.lock) · [冻结参数、notices 与构建戳](../../script/build-ios-provisioning.mjs) · [dev.5 双平台许可和成品证据](mit-migration.md#python-和原生库的逐项结果)

| 锁定发行包 | 在冻结输入中的位置 |
| --- | --- |
| `pymobiledevice3==11.57.1` | 仍供自动挂载、RSD、CoreDevice/DVT、工作区进程、日志、Web Inspector 使用。PYZ 和随包 Python 源码均存在。 |
| `developer_disk_image==0.3.0` | 旧 `services.mobile_image_mounter` 和 `services.cryptexd` 导入镜像仓库。独立命中时省去旧挂载流程对它的调用，冷挂载仍需它。该包也有单独的全量收集规则。 |
| `pmd-net-addr==0.0.3`、`pmd-pytcp==0.3.9`、`pmd-net-proto==0.0.3` | `remote.userspace_tunnel` 导入地址类型和用户态 TCP 栈，`pmd_pytcp` 再导入 `pmd_net_proto` 的报文与类型。Runner 启动和新版工作区开发者服务仍使用这条路径。 |
| `opack2==0.2.0` | 旧 `remote.tunnel_service` 导入。工作区用该模块的 `CoreDeviceTunnelProxy`，序列化库随隧道后端进入冻结输入。 |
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

## 待验条件与交接

1. 本机 Apple USB 服务端口 `127.0.0.1:27015` 拒绝连接。下一步用已配对、已解锁且已部署专用 Runner 的 iOS 17–26 设备，在 Windows x64 和 macOS arm64 各用冻结助手验证已挂载 DDI：记录查询是否命中、启动后同一 Runner 的状态、首帧、拔插后重连。冷设备再走一次未挂载路径，并用 iOS 27 复验同隧道 RSD 挂载。记录系统版本、助手 SHA、结果和清理情况。首次信任、冷安装、到期续签与整包联验仍各需实测。
2. 待镜像下载/个性化、RSD/CoreDevice/DVT、os_trace 和 Web Inspector 的调用方分别退出旧库后，再缩小冻结规则和锁文件，重查 PYZ、随包源码、dist-info 与 notices。两个冲突包由各自负责人判断。相关输入为 `ipsw_parser.ipsw → remotezip2` 与 `remote.tunnel_service → pytun_pmd3`，本批未移除它们。
3. Rust 签名器继续交付账号、签名、安装和续签；签名器负责人的验收需用真实签名 IPA 与以上启动路径衔接。Windows PyAV 负责人另核 `remote.core_device.hevc_av`、`av.libs` 与实际 USB 视频路径。已配对读写沿用 #148。集成方仍需取得同源 WDA IPA，组装带签名器的资源，验收两平台安装包与 CLI tgz。

真机可先单独运行只读探针，`$udid` 为所选测试机的 USB 序列号。输出 `True` 表示可复用已挂载 DDI，`False` 表示应交给完整后端判定。随后在桌面执行启动验收，以区分签名查询、实际启动与投屏三项结果。

```powershell
& $py -c "import asyncio,sys; sys.path.insert(0,'native/ios-device'); from usb_services import has_mounted_personalized_image; print(asyncio.run(asyncio.wait_for(has_mounted_personalized_image(sys.argv[1]),5)))" $udid
```
