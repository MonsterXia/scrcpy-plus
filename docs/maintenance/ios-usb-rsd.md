# 配对 USB 的 CoreDeviceProxy 与 RSD

> 后续的[原生流库集成](ios-usb-stream.md#构建与实物)已替换 pmd 网络栈。下文保留 #335 的实现和实物记录。

2026-12-12，基线 [#334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 的 `e0779695`。本批只替换配对 USB 的隧道建立和生命周期，不发布版本。桌面与自动化沿用原助手协议。

## 契约与来源

- [工作区](../../native/ios-device/workspace.py)的进程查询及控制复用指定 USB lockdown。iOS 16 及以前仍直连，17.0–17.3 仍报告 USB 版本限制，读操作可降级至无绑定 PID 列表。17.4 及以后走 [usb_rsd.py](../../native/ios-device/usb_rsd.py)。[Runner](../../native/ios-device/device.py) 显式传所选序列号、USB 和 `autopair=False`。iOS 16 及以前的 Runner 使用选定的 lockdown 直连。需要 RSD 的挂载与随后的启动复用同一会话，启动前继续检查 Runner 归属。
- 新模块和[测试](../../native/ios-device/test_usb_rsd.py)按[仓内 MIT 声明](../../LICENSES/MIT.txt)编写。接口依据仓内调用、锁定版本的公开 API、模拟服务观察到的握手请求和已配对真机返回的字段。通过 `com.apple.internal.devicecompute.CoreDeviceProxy` 请求 `CDTunnel`，限制应答大小、两个 IPv6 地址、网段、端口和 MTU。只向本次握手的对端拨号，RSD 返回的 UDID 须与所选连接一致。未移植远程配对、系统虚拟网卡或通用网络代理。
- 用户态 TCP 仍使用 [requirements.lock](../../native/ios-device/requirements.lock) 中的 pmd 栈。一个助手进程处理一个请求，独占该栈。帧保留 IPv6 首部和载荷长度，向栈提供独立的二层数据报。macOS 使用 Unix 数据报对，Windows 使用相互连接的本机回环 UDP 套接字，业务流使用进程内 socketpair。单侧写入结束后仍可在另一方向接收数据。传输失败会为等待中的连接保留异常原因。退出时取消中继、关闭连接并停止栈。未改系统网络配置。
- [冻结规则](../../native/ios-device/ios-device.spec)排除旧的 userspace、native、remote tunnel 入口及其专用依赖。[声明生成](../../native/ios-device/notices.py)只在产物确实不含对应模块和散装材料时去掉相关段落。原始 Requires-Dist、构建锁文件和安装包预检保持原样。回退应同时恢复设备、工作区、spec、声明和构建摘要再重建。

## 大包传输

[独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/335#issuecomment-7648869524)复现了握手 MTU 大于实际可用上行包长的情况。使用真实 pmd 栈和本地模拟对端，协商 16,000 字节 MTU 后丢弃大于 8,192 字节的包。首次候选发送 16,393 字节时超时。启用该栈的路径 MTU 探测，从 1,400 字节 MSS 开始后按序收到完整载荷，逐字节比对通过。保留校验和检查。此用例未向真机上传镜像。

## 实测与复验

macOS 27.2.1 arm64，Python 3.13.9，PyInstaller 6.22.3。按[冻结审计流程](ios-frozen-audit.md#集成候选)在独立空目录运行生产 spec，检查 PYZ、base_library.zip、散装目录、元数据和 notices。首次联调发现 macOS Unix 数据报默认缓冲区不足，调整后通过 16,000 字节整帧测试。

| 核对项 | 结果 |
| --- | --- |
| 助手 SHA-256 | `58c30c43e84bd4ff0315fb455a2c0e505e085e1090a99ff5a040f2f091977457` |
| PYZ SHA-256 | `6aef3ab936201bb76077077157019ee8d2be0bb403d8b3e98da236cf7ac6a60e` |
| Python notices SHA-256 | `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6` |
| PYZ 模块、pymobiledevice3 散装源码、元数据 | 2,785、159、83 |
| 本次退出 | `opack2`、`pytun_pmd3`。此前移除的五项未回流 |
| 剩余受限导入根 | `pymobiledevice3`、`developer_disk_image`、`ioregistry`、`pmd_net_addr`、`pmd_net_proto`、`pmd_pytcp` |

- 在 `native/ios-device` 运行 `../../build/ios-provisioning/venv/bin/python -m unittest discover`，123 项通过。握手异常、设备不符、半包、短写、传输中断、关闭和取消均用本地输入。运行 `node --test test/ios-*.test.cjs test/automation-ios-tools.test.cjs test/release-pack.test.cjs test/release-workflows.test.cjs`，128 项通过。
- 已配对 USB iPhone，iOS 27.2.1。用新入口连接后核对设备一致，DVT 读取 531 行。重建助手后连续两次通过 `--workspace` 的 `processes` 请求，均有正常结束事件、534 行及 3 个用户应用绑定。端到端耗时约 13 秒和 2 秒，包含进程启动。没有保存设备标识或进程正文。
- 尚未实测 Windows、安装版、其他 iOS 版本、真实拔插、冷挂载及重启。后续仍需替换用户态 TCP 栈和旧 lockdown、RSD、DDI、DTX 及 CoreDevice 依赖。
