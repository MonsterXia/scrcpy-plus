# 配对 USB Web Inspector

2026-12-12，基线 `56eb1481`。本批在共享工作区替换 [web_inspection.py](../../native/ios-device/web_inspection.py) 和[对应单测](../../native/ios-device/test_web_inspection.py)。两文件以 MIT 标识，未改根许可。网页路径已移除对 `pymobiledevice3` 的运行时导入。其他设备功能、冻结包的模块和声明仍需按 [MIT 迁移记录](mit-runbook.md) 单独核对。

## 契约与来源

- 桌面与自动化沿用 `webPages` 和 `webDom`。工作区校验请求后，在开发者服务导入前调用 `await inspect_web(request['udid'], request, emit_row)`，沿用原有的行格式和错误码。USB 枚举、既有配对记录及 TLS 校验交给 [usb_services.paired_service](../../native/ios-device/usb_services.py)，不触发配对、启动应用或修改设备设置。
- 依据基线工作区接口、6 项原测试和合成服务下的握手行为确定兼容边界。独立实现使用 Python 标准库和仓内 USB 服务。字段与禁用通知参照 WebKit 的 [RemoteInspectorConstants.h](https://github.com/WebKit/WebKit/blob/main/Source/JavaScriptCore/inspector/remote/RemoteInspectorConstants.h)，消息方向与标识对应关系参考[公开的 Appium 收发记录](https://gist.github.com/LoveleenSaini/dddd6db7d294d2dd5215fe502e8e28e7)。页面选择与命令应答依据 WebKit 的 [Target](https://github.com/WebKit/WebKit/blob/main/Source/JavaScriptCore/inspector/protocol/Target.json) 和 [DOM](https://github.com/WebKit/WebKit/blob/main/Source/JavaScriptCore/inspector/protocol/DOM.json) 协议。测试使用自行构造的长度头、plist 与 JSON，不包含用户页面或设备抓包。
- 启动时用 `com.apple.mobile.notification_proxy` 观察 `com.apple.webinspectord.disabled`，同时向同一 UDID 的 `com.apple.webinspector` 报告本次连接标识。禁用通知返回 `web-unavailable`。仅在首帧头尚未收到任何字节时遇到 EOF 才每秒重开服务，持续约 20 秒遭拒也返回 `web-unavailable`。远程自动化开关不决定列页权限。锁屏、未信任和 USB 设备缺席保留配对层错误。
- 握手后收集 1 秒的应用及页面快照，按应用更新或移除。只枚举 Web、WebPage 和 Page，最多 128 行。名称、标题、URL 分别限 240、240、1600 字符。列页不附着。读取 DOM 时重新枚举并精确匹配 `<应用标识>:<页号>`，如 `PID:42:17`。已有外部连接或本地调试器返回 `web-busy`。页面消失、目标切换或文档失效返回 `web-stale`，不会改选其他页面。
- 仅对所选页建立一次不自动暂停、请求不分块的连接。按应用、接收方、WebKit 页面目标及内层命令 ID 匹配回包。只发送 `DOM.getDocument` 与 `DOM.getOuterHTML`，无执行脚本的入口。最多输出 32,768 字符，每行 1,024 字符并附 `truncated`，空文档输出一行空串。
- 先检查 4 字节大端长度再读取负载。单帧负载限 4 MiB，整个请求按帧头与负载累计限 16 MiB，超限返回 `result-limit`。请求总计 32 秒，超时返回 `web-timeout`。握手后的 EOF 或连接错误由工作区映射为 `disconnected`。取消传播给调用者，结束握手任务并退出服务上下文，关闭 USB 连接释放附着。

## 无真机验证

macOS arm64，Python 3.13.9、Node 22.22.3。在仓库根目录执行以下检查。

```sh
python3 -B -S -W error -m unittest discover -s native/ios-device -p 'test_web_inspection.py'
node --test test/ios-web-tools.test.cjs test/ios-workspace-ipc.test.cjs test/automation-ios-tools.test.cjs
(cd native/ios-device && ../../build/ios-provisioning/venv/bin/python -B -m unittest test_workspace.DeviceWorkspaceTests.test_web_reads_use_selected_usb_without_developer_connection)
```

- Python 合成帧 23/23。禁用 site-packages 后验证收发、同页号跨应用隔离、更新与占用、乱序响应、禁用通知、握手重试、超限、超时、断线及取消清理。只列页时，帧头或正文停滞均在列页截止时返回已完成快照。读取 DOM 仍须读完已取得长度的帧，保证后续消息对齐，受请求总时限约束。
- Node 16/16，涵盖网页面板、工作区 IPC 和 iOS 自动化适配。共享工作区入口测试 1/1。另以 `python3 -B -S` 调用 `workspace.operate` 先列页再读取合成的 `PID:42:17`，确认返回预期 HTML、两次请求均释放服务且未加载旧库。

## 待验与回退

macOS 上连接 iOS 27.2.1 真机。列页后立即再次打开服务曾在 TLS 升级阶段抛出 `ConnectionAbortedError`。初次握手遇到此类中止或连接重置时允许按同一 UDID 重新建连一次，不重试证书或配对错误，不重放已发送的 DOM 命令。源码连续两轮列页及公开测试页 DOM 均成功；[冻结助手](ios-frozen-audit.md#集成候选)也通过。连续请求实测仍可能耗时约 10 秒。

Windows x64、允许检查的 WKWebView、不同系统的禁用通知、应用代理与页面归属、并发占用、目标变化、超长页面、取消后重新附着和拔插重连待验。实际设备若未按请求返回完整的单条 WebKit 消息，分块中继兼容性仍需专门核查。

回退时一并恢复基线网页模块、对应测试及工作区两个网页操作的旧入口和错误映射，并按基线冻结配置重建助手。此路径没有新增持久化数据。
