# 在测试应用内限时探索

使用「设置 → AI 与自动化 → 多设备自动化」，开启输入权限。选择「让 AI 限时探索测试应用」。不需要启动应用、安装、管理或 Shell 工具权限。选择「示例商店 · 模拟设备 1（离线）」可以完全离线练习。

## 由桌面用户决定访问范围

1. 用信任的 MCP 客户端新建独立连接。第一次工具调用须为 `phone_explore({"command":"pair"})`。此后这条连接只能使用该工具。客户端展示 12 位配对码，10 分钟后失效。该码仅供用户在桌面选择本次连接。
2. 在桌面选择示例或 USB Android。使用 Android 时，桌面与客户端均须包含 Android，选择已就绪的 USB 设备并填写完整测试包名。只允许自己信任且接入下述协议的非系统调试应用。**确认前先在设备上允许本次导航**，停留在测试首页。普通应用、其他平台和无线连接均不支持。
3. 输入配对码、勾选允许的目的地。首页只能进入目录。目录可进详情或首页，详情可回目录或首页。最多 1 至 20 步、10 至 300 秒，受剩余配对时长限制。核对设备、应用、连接码、范围和预算再授权。
4. 客户端调用 `{"command":"status"}`。等待核对完成，使用本次返回的 `ticket` 和 `choices` 中的一个目标，例如 `{"command":"step","ticket":"…","action":"catalog"}`。出现 `pending` 只表示有人提议访问。用户检查出发页与目的地，选择「允许这一步」，再次确认才派发。取消确认会保留待批提议，可直接「停止并接管」。
5. 再用 `status` 核对 `path`。只有目标回执和后续页面检查一致才增加一步。仅展示页面代号和已确认路径，不向客户端交付 USB 标识、包名、页面文字或截图。桌面保留最近一次路径和停止原因至下一次授权或退出，未写入脚本或运行历史。

客户端可随时用 `{"command":"stop"}` 结束。收起面板、离开设置、最小化、修改 MCP 设置、到达任一上限、请求越界、前台检查失败或回执不确定时停止，释放本次租约。关闭客户端会尝试发送停止，进程异常消失时仍有桌面截止时间。停下后须重新配对授权。若派发后未收到可验证的回执，实际页面可能已经切换，不能重发。只有当前连接受到此工具限制，请勿同时向同一助手提供可操作手机的其他连接。

## Android 调试应用接入

[SP Check 示例](../../../test/device-apps/android/MainActivity.java)中长按「SPProof Android」，点「Allow sample navigation」。填写 `io.scrcpyplus.verify.android`。该页面只切换内存内容，失焦、离开、手动撤销或五分钟后注销接收器。如需接入自有调试应用，请保持以下限制。

- 只在用户明确授权的前台 Activity 内动态注册 `io.scrcpyplus.EXPLORE_V1`，要求发送者具备 `android.permission.DUMP`。示例应用无需申请此权限。桌面只向选定包和当前用户发送[仅限已注册接收器的广播](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/content/Intent.java#8952)。设备上的其他获准调试客户端也可能具备发送能力，测试期间请保持调试环境独占。
- 有序广播仅带字符串 `request`（每次新 UUID）、`target`（`read`、`home`、`catalog`、`detail`）、`expected`（只读用 `none`，导航传页面修订 UUID）。只把三个目的地映射到无副作用的内部页面。禁止支付、发送、删除、权限变更、任意输入和外部跳转。应用须在主线程核对当前许可、窗口焦点、来源页、修订与允许的链接，再原子更新页面和修订。
- 成功时按[有序广播结果](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/am/ActivityManagerShellCommand.java#1041)返回 `RESULT_OK` 和 `sp1:<request>:<page>:<revision>`，每次导航产生新的 v4 UUID 修订。桌面在派发前核对 USB 连接、当前用户、调试标志、包、Activity 和修订，派发后复查前台和目标修订。无法确定时停止。对未接入的应用没有通用点击或文字匹配回退。

## 无手机复核

运行 `node --test test/automation-exploration.test.cjs test/automation-android-exploration.test.cjs test/automation-phone.test.cjs test/automation-mcp.test.cjs`，核对权限、客户端隔离、预算、目标和回执。按[桌面验证](../../../.agents/skills/verify-scrcpy-plus/features/mcp.md)运行 `npm run verify:desktop -- mcp`，核对中英文离线示例。模拟 ADB、编译 Android 样例和离线 Electron 验证均不能证明实际系统的前台、OEM 广播交付或 USB 行为。
