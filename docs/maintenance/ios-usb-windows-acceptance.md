# Windows x64 USB iPhone 真机验收

状态为待实测。已配对读取由 [#123](https://github.com/MonsterXia/scrcpy-plus/pull/123) 合入 `55343a9`，应用写入与暂存恢复由 [#125](https://github.com/MonsterXia/scrcpy-plus/pull/125) 合入 `7ab82b2`。使用与待测提交对应的 Windows x64 自包含助手。复验使用项目锁文件对应的 Python 3.13 测试环境，桌面用户继续通过随包助手连接设备。

## 已配对读取

在 Windows x64 宿主上启动 Apple Mobile Device Service，直连一台已信任且已解锁的 iPhone。准备一个开放文件共享的应用及正在运行的 Scrcpy Plus Runner。在仓库根目录打开 PowerShell，将助手路径指向待测安装或解包目录。下例使用仓库的打包资源目录和构建时生成的 venv。单独的验收宿主可用 `py -3.13 -m venv .\build\ios-provisioning\venv` 建立隔离环境，再用其中的 `Scripts\python.exe -m pip install -r native/ios-device/requirements.lock` 安装锁定依赖。

```powershell
$python = (Resolve-Path .\build\ios-provisioning\venv\Scripts\python.exe).Path
$helper = (Resolve-Path .\resources\ios-provisioning\device\ios-device.exe).Path
Get-FileHash -Algorithm SHA256 $helper | Select-Object -ExpandProperty Hash
& $python native/ios-device/check_paired_reads.py $helper --replug
```

脚本输出首次读取计数并提示拔线。在断开提示出现后，将同一台 iPhone 接回同一 Windows 宿主并解锁。记录两轮的应用、媒体与共享文稿计数，以及 Runner 状态和到期字段是否可读。

## 应用写入与清理

使用专门签名的最小测试 IPA。其 bundle ID 为 `io.scrcpyplus.migration.usbtest.` 加 32 位小写十六进制随机值；它嵌入的描述文件须已安装在该设备。驱动先检查这些条件，随后通过冻结助手安装、查询和卸载这个测试应用，提交一个损坏的测试 IPA，最后比对原有应用清单、已安装描述文件摘要和设备暂存条目。测试期间独占该 USB 设备的应用写入。

```powershell
$ipa = Read-Host 'Dedicated signed fixture IPA path'
$journal = Join-Path $env:LOCALAPPDATA ("ScrcpyPlusUsbAcceptance\" + [guid]::NewGuid())
& $python native/ios-device/check_fixture_writes.py $helper $ipa $journal
```

异常退出时保留同一 journal，在同一设备上核对专用 bundle 的安装状态及该目录的暂存标记，再决定卸载或运行 `cleanupStaging`。仅操作本轮专用应用及对应标记。该命令覆盖正常安装、拒绝及清理。中断恢复另行实测，见[写入组件复验步骤](ios-usb-app-writes.md)：确认首块真实 AFC 写入后取消上传，随后分别用基线和候选助手恢复另一版留下的标记。基线可使用 #123 合入提交 `55343a9` 构建的 Windows 助手。每个方向都要检查设备原有暂存项保留、本轮标记消失。

## 结果记录

| 项目 | Windows x64 结果 |
| --- | --- |
| 日期、Windows 版本、架构、Apple Mobile Device Service 状态、iOS 版本 | 待实测 |
| 主干及候选提交、两个冻结助手的 SHA-256 | 待实测 |
| USB 读取、离线、同机重连及复读 | 待实测 |
| 专用应用安装、查询、卸载、坏包拒绝 | 待实测 |
| 首块 AFC 应答后取消、重连清理 | 待实测 |
| 候选写入后基线清理、基线写入后候选清理 | 待实测 |
| 原有应用、描述文件及设备暂存的前后比对 | 待实测 |

公开记录使用计数和状态。设备标识、账号、主机路径、应用清单、原始日志、IPA 和配对材料保留在验收现场。
