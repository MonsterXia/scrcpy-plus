# USB iPhone 已配对读取验收

本批从主干 `11c9e42` 单独择取 `c4ed44e` 中已配对设备的读取功能。桌面准备流程通过设备助手的 `inspect` 获取指定 Runner 的安装、到期、开发者模式及 WDA 状态。工作区与自动化的 `apps`、`files` 继续使用 `--workspace` 的逐行 JSON 契约。配对记录由系统 USB 服务提供。每次新会话按 USB 序列号重新定位设备，使用已有主机身份建立 TLS，并逐字节核对配对时保存的设备证书。

## 来源和回退

`native/ios-device/usb_services.py` 是 Scrcpy Plus 的 MIT 实现，规格见主干的 [USB 传输调用方](../../src/main/lib/devices/ios-usbmux.ts)、[设备准备协议](../../src/main/lib/ios-provisioning/protocol.ts)、[工作区接口说明](../scrcpy-plus/automation/capabilities.md)及本批协议测试。安装代理只做 Lookup，House Arrest 只请求 VendDocuments，并通过 AFC 读取目录项和属性。配对、安装、卸载和暂存恢复的既有数据格式均未迁移。

描述文件的 CMS 封装由 asn1crypto 1.5.1 解析，使用设备返回的数据提取到期时间。该包自带的 MIT 文本随 Python notices 收集；构建还将自有 USB 模块的 MIT 文本写入助手 notices。当前助手的其他功能继续携带原依赖及其声明。见 [Apple TN3125](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles) 及[自有模块许可文本](../../LICENSES/MIT.txt)。

回退整个组件提交并重建助手即可恢复原读取路径。构建戳包括新模块、锁文件和 MIT 文本。macOS 上在运行候选后，使用同一台 iPhone 再次运行从基线导出的助手源码，应用、媒体、文稿、Runner 身份及到期状态均可继续读取。

## 验收记录

| 场景 | 实测结果 |
| --- | --- |
| macOS 27.2.1 arm64，已信任的 USB iPhone | 源码和按项目 PyInstaller 参数冻结的助手均读到 261 个应用、14 个媒体根条目，获准的共享文稿目录成功返回 0 项。精确匹配的已安装 Runner 可达，开发者模式已开，到期字段存在，保留已有活动会话。 |
| 本机模拟 | Python 助手 54 项、Node 定向 16 项通过。临时证书和环回服务覆盖 TLS 双向认证、拒绝错误证书、无配对记录、拒绝明文会话、重连变更 USB 地址、共享文稿切换到 AFC 及目录项在读取中消失。 |
| macOS USB 拔插与重连 | 观察器先记录目标设备离线，再确认同一设备回到 USB 列表。重连后冻结助手再次读到 261 个应用、14 个媒体根条目和空的共享文稿目录，指定 Runner 可达、已有活动会话，到期字段存在。 |
| 后续平台验收 | Windows x64 USB 真机未验，合入后由独立验收 PR 记录。 |

2026-12-01 同步主干 `d3c7be6` 后复验。本批的 iOS 助手生产源码和锁文件与上次真机验收相同。macOS 冻结助手再次读取 261 个应用、14 个媒体根条目和一个空的共享文稿目录，已安装 Runner 可达且有活动会话。Python 54 项和 Node 16 项定向测试通过。

使用项目锁定的 Python 3.13 环境和已构建的本平台助手，从仓库根目录复验。真机脚本只在恰有一台 USB iPhone 时运行，需要一个允许文件共享的应用及已经运行的本项目 Runner。输出为计数、状态和人工拔插提示。

```sh
python -m unittest discover -s native/ios-device
node --test test/ios-build-cache.test.cjs test/ios-helper-protocol.test.cjs test/ios-helper-recovery.test.cjs test/ios-workspace-ipc.test.cjs test/plus-ios-usb.test.cjs
python native/ios-device/check_paired_reads.py resources/ios-provisioning/device/ios-device --replug
```

Windows x64 后续验收使用运行 Apple Mobile Device Service 的宿主，接入一台已信任的 USB iPhone。运行下列命令，按提示拔插同一台设备，在独立验收 PR 中记录主干与助手版本、Windows 架构、拔插前后的读取计数、Runner 状态及清理结果。Windows x64 冻结助手已通过已配对读取、物理拔插和同机复读，见 [#148 的验收记录](ios-usb-windows-acceptance.md#已配对读取与重连)。

```powershell
py -3.13 native/ios-device/check_paired_reads.py resources/ios-provisioning/device/ios-device.exe --replug
```

首次信任、写入、DDI、WDA 启动、签名与续签分别在各自组件验收。
