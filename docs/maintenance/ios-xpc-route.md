# USB 开发者会话的 RemoteXPC 接入

2026-12-12，基线 `89d8f004`。在 `codex/mit-xpc-route` 挑入 [XPC 值和帧](ios-xpc-values.md)（`4a8eb87f`）及 [RemoteXPC 字典传输](ios-xpc-transport.md)（`752e2ff7`）。协议依据、限额及独立实现的对照证据见两份专文。本批仅接入业务调用、测试和构建检查。

## 路由和兼容性

- [普通 USB 发现](../../native/ios-device/rsd_session.py)在所选隧道上用 `xpc_transport.RemoteXPCConnection` 发送一次设备握手并读取目录。[隧道入口](../../native/ios-device/usb_rsd.py)继续核对 UDID。进程查询与 DTX 启动仅使用发现结果，后续通过[仓内原始服务流](ios-rsd-stream.md)交换 DTX 数据。
- [iOS 26 启动](../../native/ios-device/core_launch.py)使用独立应用连接，不发设备握手。请求的协议版本和组件数量用 `xpc_values.XpcInt64Type`，两个版本分量用 `XpcUInt64Type`。先校验能力，再由调用方复核重启条件。写入后丢失回复不重试。HTTP/2 帧截断、XPC 消息未完整到达就断开均抛出 `ConnectionError`。取消保留原异常。
- `mount_over_rsd=True` 仍由旧 RSD 在同一隧道内处理挂载和后续启动。DDI 与 Cryptex 的旧连接、文件流及编码器保持原状。iOS 14 前的 TLS 分支不变。旧依赖、元数据和声明仍需保留。
- [构建指纹及声明](../../script/build-ios-provisioning.mjs)已纳入 `xpc_values.py`、`xpc_transport.py`。[冻结审计](../../native/ios-device/ios-device.spec)要求 PYZ 含两个新模块、`core_launch` 和已接入的 USB 会话模块，同时保留 `pymobiledevice3.lockdown`、`pymobiledevice3.remote.remote_service_discovery`、`pymobiledevice3.remote.remotexpc` 和 `pymobiledevice3.remote.xpc_message`。回退时一并恢复 RSD 传输、启动整数导入、构建指纹及冻结检查，再重建助手。

## 离线复验

macOS arm64，Python 3.13.9，已有助手依赖。工作树根目录执行下列定向验证。Python 135 项通过，Node 22 项通过。冻结测试使用模拟归档和子进程导入，缓存测试逐个修改模块并核对重建与声明。

```sh
(
  cd native/ios-device
  python -B -m unittest -q test_xpc_values test_xpc_transport test_rsd_session test_core_launch \
    test_device test_workspace test_frozen_payload test_developer_lockdown.DeveloperLockdownTests test_usb_rsd
)
node --test test/ios-build-cache.test.cjs test/ios-helper-protocol.test.cjs \
  test/ios-helper-recovery.test.cjs test/ios-helper-resources.test.cjs test/ios-workspace-ipc.test.cjs
```

- 前四个测试模块单独加 `-X dev -W error` 通过 53 项。在新进程中屏蔽上述四个旧模块和 `pymobiledevice3.remote.core_device`，同样通过 53 项。[套接字回归](../../native/ios-device/test_rsd_session.py)覆盖实际发现、应用启动、DTX 原始流、两层截断及取消。[启动回归](../../native/ios-device/test_core_launch.py)拆分 XPC 头，验证功能不支持时零次写入，拒绝与截断时各写一次，发现与应用连接各关闭一次。
- 一次性离线对照用锁定版 11.57.1 的公开接口交叉解码、重编码实际构造的普通启动、Runner 首启及恢复请求。消息号取 1，三组帧分别为 1,132、1,188、1,188 字节，逐字节一致，整数符号一致。
- 同样屏蔽旧模块，用合成 USB 代理、内存 HTTP/2 分片和本机成对套接字运行工作区与 Runner。iOS 27.2.1 目录依次拨号 2222、50011，DTX 进程夹具返回 PID 42 并关联 `com.example.calendar`。iOS 26.4 目录依次拨号 2222、50010，普通启动环境为空，Runner 保留 `USE_IP=127.0.0.1` 和 `USE_PORT=8100`，只有恢复请求替换原进程。嵌套 Security 拒绝映射为 `developer-trust`。每组均仅发一次启动写入。

以上是独立接线阶段的合成输入。设备验证见下文。

## 组合与实物

基于 [#343](https://github.com/MonsterXia/scrcpy-plus/pull/343) 的 `d6d05f34` 集成 `353dd08c` 的普通连接、`54c37a3b` 的文件流、`c6a6acc4` 的原始服务流和[五项冻结裁剪](ios-frozen-pruning.md)。普通服务不再通过旧 RemoteXPC 和 ServiceConnection 收发。新上传接口仅用合成流验证，产品冷挂载仍使用原后端。

- macOS arm64、Python 3.13.9。助手目录执行 `python -m unittest discover` 通过 258 项。项目根目录执行 `node --test test/ios-*.test.cjs test/automation-ios-tools.test.cjs test/release-pack.test.cjs test/release-workflows.test.cjs` 通过 137 项。包含已配对工作区模拟，屏蔽旧连接导入后直接从所选拨号器进入发现与 DTX。另复验回复关联、读写隔离、取消和迟到连接回收。
- 按生产 spec 重新冻结并按[清点命令](ios-frozen-inventory.md#复验)执行 onedir 核验。助手 SHA-256 为 `766d122749f7a1d26b938c67a8de58afb8beb323e6b9521d0fafa41fb56fd82d`，PYZ 为 `0c63fcff57c4cda150566399f50011010677395e1152eb6274bfcd49a45719fd`，Python notices 为 `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6`。PYZ 从 2,724 减至 2,387，包括裁去的 339 项和新增的两个运行模块。基础库 154 个、散装源码 104 份、元数据 83 份。仍有六个受限根，未发现声明漂移。
- 同一台已配对 iOS 27.2.1 USB 真机。最终冻结助手连续三次进程查询，分别 10.45、1.46 和 1.47 秒，各 535 行与 3 个用户应用绑定。普通启动 Safari 成功。未保存进程正文、设备标识或页面内容。
- 尚未实测 iOS 26 的普通应用与 Runner、真实镜像上传与冷挂载、早期系统 TLS、Windows、安装包及断线恢复。回退需同步恢复连接及整数类型、构建缓存和冻结收集规则，再重建助手。
