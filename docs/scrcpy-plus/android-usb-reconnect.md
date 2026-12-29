# Android USB 拔插后恢复投屏

[工单 #492](https://github.com/MonsterXia/scrcpy-plus/issues/492) 的恢复范围是用户已经看到画面的 Android USB 投屏。应用只保留独立窗口或合并视图中的原分栏。其他设备可继续使用。

## 使用

1. 拔线后，应用确认原 USB 连接失效时显示「等待 USB 重连」。在 60 秒内接回原手机并确认 USB 调试授权。请留出时间让应用连续两次核对设备清单。超时后可回到「多端投屏」手动启动。
2. 在投屏窗口或「多端投屏」中点击「取消等待」可提前结束。关闭原窗口或移除该分栏也会取消等待。取消后再接回设备不会自动重开。
3. 新画面绘制前无法输入。画面恢复后如需开启声音、录制、安装或自动化，请重新操作。已经发出的安装请求在断连时可能没有返回结果，请先核实手机上的安装状态。

## 身份和会话边界

- [设备清单](../../src/main/lib/devices/index.ts) 先标记身份冲突，再逐个核对原投屏。单次枚举失败无法证明手机离线，也不计入连续的就绪记录。只有 [稳定且唯一的标识](../../src/common/deviceIdentity.ts) 能参与恢复。同型号的其他序列号不会接管原窗口。冲突、临时标识、来源或描述变化后，请重新选择。
- [Android 连接](../../src/main/lib/devices/android.ts) 区分直接 USB 和已有本机 ADB 提供的 USB 传输。按序列号、连接来源、设备名称、型号、品牌和可用描述符核对身份。只要同时可见原生 USB 信息，即使投屏使用 ADB，也要核对厂商及产品 ID。[本机 ADB 客户端](../../src/main/lib/devices/androidServer.ts) 验证型号、产品、设备描述和本次所选传输 ID。新的连接代次必须与旧代次不同且连续两次一致。不会切换到[无线 Android](android-wireless-mirroring.md)。
- [原生窗口](../../src/main/window/nativeMirror.ts) 清空旧帧和安装批次，停止声音及录制，撤销原自动化会话与租约。等待期间录制收尾的结果会送到主窗口。仅由自动化持有的窗口不参与恢复。旧后端清理完成后，应用在原视图重载[投屏页](../../src/renderer/native-mirror/App.tsx)，重新创建解码器、控制通道和帧确认。延迟的旧手势、画面和回执无权操作新连接。
- 若按住屏幕时断线，[旧控制器](../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/control/Controller.java)在接收线程退出时尝试取消本次已接受但尚未结束的[单指触摸](../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/control/FingerTouch.java)。取消作用于原显示屏，不会补发可能触发点击的抬起，也不会交给新连接重试。若设备强行终止进程或拒绝注入，取消可能无法送达。
- 设备清单不能鉴别两个刻意复用全部标识和描述的硬件。若手机使用不可靠的序列号，请取消等待并手动确认。断连后无法确认旧传输时，应用不会在替代设备执行临时文件清理。

## 离线验证

Windows，Node 22.22.2。在工作树内运行以下定向回归。测试使用合成清单、内存传输和仓库的随机回环服务夹具。

```sh
node --test --test-concurrency=1 test/android-local-server.test.cjs test/plus-devices.test.cjs test/android-wireless-mirror.test.cjs test/wireless-android-workspace.test.cjs test/desktop-lifecycle.test.cjs test/plus-native-renderer.test.cjs test/main-window.test.cjs test/shared-preload.test.cjs test/target-refresh.test.cjs test/target-refresh-order.test.cjs test/targets.test.cjs test/plus-native-window.test.cjs test/plus-merged-mirrors.test.cjs test/android-usb-reconnect.test.cjs
```

- [窗口回归](../../test/android-usb-reconnect.test.cjs) 覆盖原窗口复用、自动化租约失效、旧批次和音视频中止、录制异步完成通知、取消与清理竞态、60 秒超时、手动重开及另一设备继续输入。[合并回归](../../test/plus-merged-mirrors.test.cjs) 用窗口夹具运行合并宿主逻辑，检查同一视图对象、分栏位置和相邻设备。
- [传输回归](../../test/plus-devices.test.cjs) 和 [ADB 协议夹具](../../test/android-local-server.test.cjs) 覆盖同型号替换、重复标识、ADB 与直连同时可见时 USB 描述变化、掉线后重用传输 ID、授权变化、单侧枚举失败和上传中换机。旧连接的操作及清理不可改投新设备。
- 隔离 Electron 45 使用临时空配置和空 HDC 夹具，阻止外部网络和实际设备操作。英文浅色及中文深色各运行一次。实际主窗口和原生投屏页使用模拟的设备、会话和布局 IPC，向画布发送合成 PNG。检查等待、取消、另一会话、回连、绘制前无输入、绘制后可用和模拟超时重选。另运行桌面验证的 `mirrors` 场景。合并宿主、60 秒计时和传输逻辑由上面的自动化用例单独验证。

首次验证定向回归 412 项通过，无跳过。主进程、预加载、渲染器构建及两套 TypeScript 配置检查通过，`npm run lint` 含双语词条检查通过。英文与中文各核对 19 组截图和无障碍快照，常规投屏场景另核对 31 组。三次 Doctor、正常退出、临时目录清理均通过，空 HDC 夹具未收到意外命令。

### USB 等待期间打开无线投屏

打开[已连接的无线设备](android-wireless-mirroring.md)时，应用会复查本机 ADB 清单。若清单显示原 USB 传输已经消失、被占用或身份冲突，立即阻止该传输上的排队输入，并丢弃该代次的恢复记录。即使下一次完整清单又显示相同的 USB 序列号和传输 ID，也须重新连续确认两次。无线复查不枚举直连 USB，读取失败也不会直接判定 USB 断开。

短暂出现的重复 USB 序列号也会进入设备身份冲突记录。即使后续只剩一台同型号手机，也需要手动重新选择。若无线复查发现传输失效，仍在读取中的旧清单不能为该设备提供恢复依据，其他设备仍可使用。

[组合回归](../../test/plus-devices.test.cjs)使用内存传输、合成视频包和窗口夹具，串联设备发现、原生窗口与自动化控制器。Windows、Node 22.22.2 下以下七项通过，未接入外部 ADB 或真机。

- 旧触摸释放、按键和自动化文字均被拒绝。USB 恢复后旧租约和旧画面失效，无线窗口在 USB 等待、恢复和关闭后仍可操作。
- 无线复查发现重复序列号或被筛掉的冲突行时，覆盖已有恢复候选和仍无候选两种情况。两者都要求重新选择。
- 读取失败或较早发出的查询不会误停其他连接。分别延迟 ADB 读取和其他平台的清单合并，确认旧结果不能提前恢复 USB，也不能关闭仍在等待的窗口。

```sh
node --test --test-name-pattern "a wireless selection observing|USB wait keeps|wireless recheck" test/plus-devices.test.cjs
```

### Android 16 模拟器

[隔离模拟器记录](android-avd-checks.md)补充了独立窗口重连、按住断开、首帧前阻止输入、取消等待和无线复查期间出现重复序列号的结果。有 JDK 时，运行 `node --test test/android-finger-touch.test.cjs` 可在 JVM 上复核注入拒绝、正常松手、不同控制器隔离和取消异常。

## 待授权真机复核

尚未验证真实 USB、手机编码到桌面 H.264 解码的完整链路、原生合并窗口中的实际视频及手机输入。保留 #492，待有已授权 Android 手机时分别验证直连与现有本机 ADB 的 USB 来源。

1. 在独立窗口和合并分栏中分别拔插，记录掉线、重新授权、恢复首帧和首次成功输入。确认等待期间不能输入，另一台设备仍能操作。
2. 检查同型号替代设备、来源切换和身份冲突均需重新选择。分别测试主动取消、关闭和等待超时，再手动启动。
3. 拔线前分别测试手势、安装、声音、录制与自动化。确认回连后没有重放或恢复，旧租约无法使用，录制文件和已发出的安装结果须单独复核。证据中隐藏序列号和屏幕隐私信息。
