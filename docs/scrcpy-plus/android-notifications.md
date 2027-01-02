# Android 通知共享

在 **设置 → Android 通知** 查看一台 USB Android 手机发来的新通知。界面默认停用、隐藏正文且静音。列表仅在当前设置页显示，电脑系统通知中心、操作历史和自动化接口都不接收通知。

## 连接并授权

1. 准备 Android 9 及以上、当前用户拥有的可信测试手机和可信电脑。连接 USB 并允许调试。手机端需要另行提供的 **Scrcpy Plus 通知** 伴侣应用（`io.scrcpyplus.notifications`）。桌面安装包不附带、不安装伴侣应用。
2. 在手机上打开伴侣，打开系统通知使用权设置，了解系统授权范围后手动授权。**系统授予监听服务的访问范围可能包括所有应用。** 伴侣只转发本次确认范围内的事件。请仅在授权测试环境使用。
3. 返回伴侣并保持它在前台。在电脑选择手机，输入允许的完整包名（例如 `org.example.notes, org.example.clock`，最多 8 个，不支持通配符），输入手机当前显示的 8 位连接码。按需勾选本次显示正文。
4. 在电脑检查设备键、包名和正文范围，再发送申请。60 秒内在手机上核对两端的**配对码**，检查完整包名列表和正文范围。需要正文时另勾选同意。只有手机端点按允许后，电脑才显示共享中。
5. 当前用户的白名单应用发出新通知时，列表显示包名和正文状态，最多保留最近 50 条。同一通知更新时替换原项，移除时从电脑消失。默认不读正文。手动开启后只处理系统提供的短正文，最多 256 个 UTF-16 代码单元，无标题、操作或跳转。系统未提供正文时显示无可用正文。
6. 可取消静音启用应用内短提示音。暂停或隐藏正文会断开、清空列表、恢复默认静音与隐藏，保留本页输入的包名。撤销本次授权还会清空应用名单。再次申请需使用新连接码并重新确认。

## 停用与异常

- 切换设备、离开设置、最小化、手机伴侣失去前台焦点或在手机上停止都会结束共享。USB 断线、身份歧义、连接代次变化、监听断开、权限撤回、超时或者范围异常同样停止。不会自动续接或补读通知历史。
- **完全撤销系统权限**时，在手机系统设置中关闭伴侣的通知使用权。桌面端只能撤销会话。
- 手机未列出时请检查 USB 调试授权和设备身份，当前不支持网络设备、模拟器、iOS 或鸿蒙。无法连接时检查伴侣是否已打开、连接码是否已轮换、系统是否允许本地通信。若手机禁止此类授权或系统不提供通知，请保持停用。
- 内容按普通文本显示。共享期间屏幕截取、旁观者和有权读取当前屏幕内容的程序可能看到正文，请勿在公开环境显示正文。

## 实现与离线验证

手机使用 Android 正式的 [NotificationListenerService](https://developer.android.com/reference/android/service/notification/NotificationListenerService) 和 [isNotificationListenerAccessGranted](https://developer.android.com/reference/android/app/NotificationManager#isNotificationListenerAccessGranted(android.content.ComponentName)) 核实监听连接和系统授权。每次前台监听随机生成连接码，为 [LocalServerSocket](https://developer.android.com/reference/android/net/LocalServerSocket) 生成一次性地址。只接受 Android 调试守护进程使用的 shell 或 root 身份。连接码用于定位本次监听，不能替代 USB 信任、系统授权和双方核对。无网络端口、系统权限写入或任意命令。

使用 JDK 21、Android SDK Platform 36、Build Tools 36.x、Sources for Android 36 和 Python 3，指定尚不存在的输出文件。脚本运行合成请求和事件测试，检查 APK 清单并生成未签名产物。省略 `--check` 仅构建，无需 SDK 源码。未签名 APK 不能直接安装。

```sh
python native/android-notifications/build.py --check .device-regression/notifications-unsigned.apk
node --test test/phone-notifications.test.cjs test/android-notification-socket.test.cjs
npm run verify:desktop -- notifications
```

桌面场景需先按[验证指南](../../.agents/skills/verify-scrcpy-plus/SKILL.md)构建。使用模拟设备和通知流，替换本次窗口的提示音输出。两台获授权测试手机上的系统授权与拒绝、收取、更新、移除、断开、撤权和隔离仍需在 [#646](https://github.com/MonsterXia/scrcpy-plus/issues/646) 验收。

### Android 16 虚拟设备验证

2027-01-02 在 Windows x64 上使用两台空白 AVD、实际伴侣程序、合成通知源和独立回环服务。测试替换 USB 目标标识和租约，保留 Android 系统通知、应用授权界面、通知监听服务、套接字和桌面收件箱。产品仍拒绝直接启用模拟器通知。

- 在系统中拒绝通知使用权，或在伴侣中拒绝本次请求，都没有收到通知。允许后，两台以相同的包名和通知编号交错发送。默认消息没有标题或正文。未选来源的发布、更新和移除均未转发。
- 已选来源更新两次仍只保留一条，移除后清空，再次发布获得新标识。断开其中一台的底层连接后，该收件箱清空，另一台还能更新。重新认证后需重新确认共享。
- 另在一台空白 AVD 中保持伴侣在前台，通过来宾系统撤销刚授予的通知使用权。原版伴侣两次均报告权限失效并清空收件箱。临时诊断副本在一条更新已取出、另一条仍在队列时暂停发送。撤权后队列清空，两条更新均未送达，随后新请求被拒绝。

测试结束后关闭专用服务和虚拟设备，移除临时凭据、虚拟磁盘及测试包。以上使用模拟来源和虚拟设备，未读取个人通知。
