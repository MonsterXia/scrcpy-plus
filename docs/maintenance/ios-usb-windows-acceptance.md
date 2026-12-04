# Windows x64 USB iPhone 真机验收

[PR #148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 分阶段交付验收记录。Windows x64 配对读取、物理拔插复读、坏包拒绝和暂存恢复已通过。有效签名 IPA 当时暂缓，已于 2026-12-04 单独补验，通过安装、精确查询、卸载及清单比对。

已配对读取由 [#123](https://github.com/MonsterXia/scrcpy-plus/pull/123) 合入 `55343a9`，应用写入与暂存恢复由 [#125](https://github.com/MonsterXia/scrcpy-plus/pull/125) 合入 `7ab82b2`。本次以与待测源码相符的 Windows x64 自包含助手验证读取、坏包拒绝和清理；跨版本清理的基线采用 `55343a9`。中断用例的写入端使用对应版本的源码和测试屏障，清理端使用未修改的冻结助手。

## 已配对读取与重连

在 Windows x64 宿主上启动 Apple USB 服务，直连一台已信任且已解锁的 iPhone。准备一个开放文件共享的应用及已运行的 Scrcpy Plus Runner。在仓库根目录打开 PowerShell，将助手路径指向待测安装或解包目录。下例使用仓库的打包资源目录和构建时生成的 venv。单独的验收宿主可用 `py -3.13 -m venv .\build\ios-provisioning\venv` 建立隔离环境，再用其中的 `Scripts\python.exe -m pip install -r native/ios-device/requirements.lock` 安装锁定依赖。

```powershell
$python = (Resolve-Path .\build\ios-provisioning\venv\Scripts\python.exe).Path
$helper = (Resolve-Path .\resources\ios-provisioning\device\ios-device.exe).Path
Get-FileHash -Algorithm SHA256 $helper | Select-Object -ExpandProperty Hash
& $python native/ios-device/check_paired_reads.py $helper --replug
```

脚本输出首次读取结果并提示拔线。等同一设备从 USB 枚举消失后，将它接回并解锁。两轮均成功读取应用、媒体根目录和共享文稿目录；共享文稿目录为空不等于读取失败。原样候选也读到了既有 Runner 的就绪状态和到期字段。本次不验证原样助手从冷态启动 Runner，也不验证 DDI 挂载、首次信任或续签。

## 坏包拒绝与暂存恢复

每轮使用独立的 `SCRCPY_PLUS_IOS_STAGING_ROOT`，写入前后比较应用清单、描述文件摘要和设备暂存条目。独占目标设备的应用写入，仅操作本轮新增文件。遇到不确定结果时保留 journal，先对照设备状态，再决定是否清理。

| 实测项目 | 步骤和结果 |
| --- | --- |
| 坏包拒绝 | 通过原样候选发送确定不可安装的坏包。助手返回 `install-failed`；调用 `cleanupStaging` 后，本地无残留 IPA 标记，设备三项清单不变。 |
| 连接中取消 | 用测试屏障在首个真实 AFC 写入应答后暂停上传，同时阻止向安装代理发送安装命令。用另一会话核对新增暂存文件的精确路径与大小后，关闭父管道触发取消。本轮文件和标记均消失，原有项保留。 |
| 上传中拔线 | 同样在首个真实写入应答后暂停。物理拔线，确认 USB 枚举消失后关闭父管道，离线保留标记。接回同一台设备后核对相同的暂存路径与大小，用原样候选清理。本轮文件与标记消失，设备三项清单不变。 |
| 两方向跨版本恢复 | 分别让候选和基线写入端在应答后暂停并强制结束，核对本轮文件及标记仍存在。用另一版本的未修改冻结助手执行清理；两方向都仅删除本轮条目，应用、描述文件与既有暂存均保持不变。 |

中断测试使用不可安装的合成数据，验证真实 AFC 写入应答、取消与恢复，不等同于成功安装应用。详细复验和回退原则见[应用写入组件记录](ios-usb-app-writes.md#复验与回退)。无设备 Python 回归与 PR CI 单列，不替代真机结果。

## 有效签名 IPA（2026-12-04）

使用从主干提交 `057121ad` 按项目 PyInstaller 规格构建的 Windows x64 原样冻结助手，在一台已配对的 USB iPhone 上完成此前暂缓的验收。使用专用签名测试 IPA、新建隔离 journal；未更改或安装描述文件。冻结前核对锁定依赖，另有 67 项 Python 助手测试通过。这些单测不计入真机结果。

| 步骤 | 真机结果 |
| --- | --- |
| 只读预检 | 确认 USB 枚举仅有一台目标；夹具的专用 Bundle ID 符合 `io.scrcpyplus.migration.usbtest.` 加 32 位小写十六进制字符，应用未安装。设备描述文件查询成功，包内描述文件未过期、覆盖目标设备及应用 ID，且与设备上已有的一份逐字节相同。 |
| 安装与精确查询 | 冻结助手通过 USB 完成 `install`。Installation Proxy 按精确 Bundle ID 查到唯一目标并确认为用户应用；冻结助手的应用清单也只新增本轮测试应用。描述文件与设备暂存清单不变。 |
| 卸载与清理 | 冻结助手对同一 Bundle ID 执行 `uninstall`，精确查询确认目标已不存在。应用清单、描述文件摘要集合及设备暂存条目均与测试前一致；执行 `cleanupStaging` 后没有残留的本地 IPA 标记，也没有影响既有暂存。 |

复验只用同类专用夹具和全新 journal，保持 iPhone 解锁，不与其它应用写入操作并行。给安装操作保留助手规定的完整超时；中断或超时时保留 journal，先查询专用应用及精确暂存项，不盲目重试，不清理无关条目。本轮没有启动测试应用，不覆盖桌面安装程序、首次信任、冷启动 Runner、签名或续签流程。

公开记录只保留步骤和结论。宿主与设备明细、设备标识、账号、路径、构建制品摘要、应用清单、原始日志、IPA 和配对材料保留在验收现场。
