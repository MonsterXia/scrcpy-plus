# 无线 Android 投屏

可以使用本机 ADB [已有的无线连接](https://github.com/MonsterXia/scrcpy-plus/issues/426)，也可以[连接已配对的手机](https://github.com/MonsterXia/scrcpy-plus/issues/633)。应用不扫描局域网，不解析服务名，不发起配对或断开，也不启动、停止或重启 ADB 服务。

## 使用

1. 打开「多端投屏」。同一手机可同时有 USB 行和无线行。同型号设备按来源、端点和端口区分，不能凭名称判断身份。
2. 如果还没有无线行，点「无线连接 Android」。在已与本机配对的手机上打开「无线调试」，分别输入页面上的 IP 地址和连接端口。配对弹窗中的端口只用于配对。核对预览和手机上的地址及端口后，点「确认并连接」。等待期间关闭弹窗不会撤销已发给 ADB 的请求。
3. 连接成功后，应用会定位到对应的无线行或正在投屏的会话。核对无线行上的端点和就绪状态。只有唯一且已授权的连接可以「开始投屏」。离线、未授权或冲突时，请先在原有 ADB 环境中确认连接，再刷新。
4. 从这一行打开独立窗口，使用画面触控、滚动、按键和文本输入。发送文本可能更改手机剪贴板。关闭窗口或在对应会话点「停止」只结束本次投屏，保留用户已有的 ADB 连接。
5. 连接中断后，旧会话停止接收输入。若仍显示旧窗口，先关闭它。刷新并确认新的无线行后再启动。即使 USB 仍在线，也不会自动切换到 USB。

无线设备不参与多选启动、设备档案、布局合并、对比、实验室、自动化或设备工具。窗口不支持 APK 拖放、录屏、声音转发、问题报告或画质切换。

## 连接失败时

- 地址格式错误时，请分开填写 IPv4 或 IPv6 地址与 1 至 65535 之间的端口。使用手机当前显示的连接端口，不能填网址或主机名。
- 授权失败时，先检查这台电脑与手机的配对状态。本机服务不可用时，请确认 ADB 已在本机 5037 端口运行。
- 未就绪、出现多个匹配项或连接发生变化时，请刷新并核对清单。若 ADB 只列出服务名，应用无法自动定位到输入的 IP 地址，请手动核对。重试连接不会自动启动投屏。

## 如何绑定连接

- [本机 ADB 客户端](../../src/main/lib/devices/androidServer.ts) 向 `127.0.0.1:5037` 上已有服务请求 `host:devices-l`。识别带端口的 IPv4、方括号 IPv6 和 `adb-…._adb-tls-connect._tcp` 连接实例。它们只作为服务返回的标识，不作为本应用的网络目的地址。无线行排除回环、[模拟器](android-emulator.md)、配对实例、带 USB 标记的网络行和无有效传输 ID 的行。重复端点或传输 ID 会阻止选择，包括被过滤的行与可见行发生的冲突。无线发现不发起品牌查询。
- [无线连接请求](../../src/main/lib/devices/androidWireless.ts) 只接受活动主文档的 `connectWirelessAndroid(address, port)`。主进程重新[校验并规范化地址和端口](../../src/common/androidEndpoint.ts)，通过本机服务发送一次 `host:connect`，10 秒超时只关闭该请求。已连接也须重新读取清单，逐一核对端点、状态和传输代次。弹窗从刷新后的列表定位唯一行，不按型号推测设备。
- [Android 连接](../../src/main/lib/devices/android.ts) 将无线端点与 USB 序列号分开。首次就绪后分配临时代次，主窗口仅接收端点和不透明代次。启动时只读复查本机 ADB 清单，按唯一的 transport ID 建立投屏，复查授权状态和已有的型号、产品及设备描述。失去连续性就撤销旧租约，正在排队的输入也要在写入前再次检查。临时 JAR 清理不能转向替代连接。
- [设备入口](../../src/main/lib/devices/index.ts) 只把 `temporaryAndroid` 作为主窗口清单的独立字段返回。普通选择和自动化发现继续使用 `targets`。仅活动主文档可调用 `openTemporaryAndroidMirror(key, attachment)`。[原生窗口](../../src/main/window/nativeMirror.ts) 用相同代次定位窗口，按会话 ID 单独停止。关闭自有流和套接字不发送 ADB 断开设备指令。
- 端点无法证明硬件身份。如果在两次观测间端点、传输 ID 和全部描述符都被复用，且 ADB 没有报告中断，清单无法区分两者。因此无线目标不持久化为可信设备。

## 离线验证

Windows，Node 22.22.2，Electron 45。验证期间未接入真实 ADB、手机或局域网。

| 层次 | 输入与观察结果 |
| --- | --- |
| [连接](../../test/android-wireless-connect.test.cjs) | 随机回环端口模拟 ADB 的连接应答，核对唯一端点、授权、服务不可用、重试、传输变化和请求取消。 |
| [协议](../../test/android-local-server.test.cjs) | 仓库随机回环夹具返回合成的 ADB 清单，验证端点格式、隐藏冲突、授权变化、按传输 ID 建连以及只关闭自有连接。 |
| [传输](../../test/plus-devices.test.cjs) | 内存模拟同型号 USB 与两个无线端口并存、身份变化、断开、重选和单独停止。控制通道仍在线时单独结束视频流或注入视频错误，排队的文本、按键和触摸抬起均被拒绝。其余连接继续可用。 |
| [主进程](../../test/android-wireless-mirror.test.cjs) | 模拟清单和原生窗口，验证旧代次、重复启动、文档失效和异常枚举，检查禁止工具、自动化与跨会话重连。 |
| [多端投屏页](../../test/wireless-android-workspace.test.cjs)与[原生控件](../../test/plus-native-renderer.test.cjs) | 模拟端点状态和用户操作，核对双语文案、单独启停、手动按键、禁用过期行、文件拖放和工具范围。 |
| 隔离 Electron | 临时配置与仓库空回环夹具，模拟清单和会话 IPC。960 × 640 下检查英文浅色和中文深色，覆盖同名多端点、点击时连接变化、按代次聚焦、停止指定端口、断线及重选。概览、实验室和自动化候选仅包含 USB。另运行 `npm run verify:desktop -- mirrors` 复查常规投屏。 |

定向复查可在完成仓库本地依赖构建后运行以下命令。

```sh
node --test --test-concurrency=1 test/android-local-server.test.cjs test/android-wireless-connect.test.cjs test/plus-devices.test.cjs test/android-wireless-mirror.test.cjs test/wireless-android-workspace.test.cjs test/plus-native-renderer.test.cjs
```

## Android 16 模拟器补充验证

通过私有回环服务和测试清单标签，在中英文独立窗口验证了真实模拟器画面、触控、断开后拒绝旧代次、重选与单独停止。连接边界、首帧观察值和 Android 控件回读见[模拟器验收记录](android-avd-checks.md)。

针对 #633，Windows 上以 960 × 640 的英文浅色和中文深色窗口操作。回环夹具提供连接应答、同名 USB 和两个无线端点标签。分别验证端口拒绝、未配对、服务不可用和手动重试。成功后焦点只移到新端点，正在投屏数仍为零。手动启动后，通过隔离的 Tango 服务转发到 Android 16 模拟器，观察到 720 × 1280 的实际画面。停止投屏并退出后，两台模拟器的传输均保持不变。此项未验证手机、无线网络或官方 ADB 服务的连接行为。

## 待授权无线真机验证

[工单 #426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 的真机项保持开放。后续须在获授权且已连接的无线手机上分别记录桌面系统、Android 版本、连接方式、首帧、触控和按键结果。再核验同机 USB 并存时断开无线不会向 USB 派发输入，重新选择后恢复投屏，单独停止后原有 ADB 连接和其他会话保留。证据中遮盖实际设备标识、地址和屏幕隐私信息。
