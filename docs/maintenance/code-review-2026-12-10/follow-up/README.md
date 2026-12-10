# Scrcpy Plus 第二轮全仓审查 Runbook（2026-12-10）

本轮对第一轮 31 项修复后的工作区继续审查。Git 基线为 `428f31e91159144f94e463c72177209fc6a88adf`，包含未提交的第一轮实现。启动盘点纳入 3,721 个跟踪或未忽略文件。应用、原生、第三方源代码、验证脚本和文档的覆盖深度见下表。

**第二轮最初登记的 41 项均已有本地修复。** 分级为 P1 2 项、P2 28 项、P3 11 项。登记时的证据为 34 项本机或合成复现、7 项静态调用链。追加发现与现场验收统一见[全量审查总表](../full/README.md)。

## 问题清单

| Runbook | 原登记数 | 审查入口 |
| --- | ---: | --- |
| [设备平台、传输与原生助手](devices.md) | 15 | Android 多用户和应用操作、USB 枚举、原生 iOS、WDA/ReplayKit、HarmonyOS 原生转发、桌面 WebView、手势与退出 |
| [Electron 桌面、工作区与控件](desktop.md) | 10 | 设备选择后的桌面工具、PID 与应用归属、窗口与布局、共享交互、剪贴板、保存和键盘访问 |
| [自动化服务、CLI 与 MCP](automation.md) | 4 | 本地协议、截止与结果、会话到文档的帧归属、CLI 参数、命名身份 |
| [Android 与 HarmonyOS 文件工作区](files.md) | 3 | 列表和操作入口、文件选取、两端回执与无覆盖发布、关闭时的恢复归属 |
| [构建、更新验收与本地协议依赖](delivery.md) | 9 | 安装版更新、制品完整性和缓存、独立 CLI 包、生成的 Android Tango 协议链 |

两项 P1 都在应用操作的实际归属。Android 的原确认可能清除当前的另一用户，HarmonyOS 的原确认可能作用到同键的新连接。现有回归覆盖切用户和同键换机后旧请求被拒绝，真实设备操作仍待现场验收。[Android 用户变更](devices.md#dev2-01-android-用户切换后旧确认可能清除另一用户的应用数据)、[HarmonyOS 同键换机](devices.md#dev2-02-harmonyos-应用操作仍有同键换机归属缺口)

## 首次登记时的覆盖和验证深度

下表保留登记当时的范围。后续 Android Java 源、Licia 全部模块、Tango 各版本以及归档成员已另行复核。[最终覆盖表](../full/README.md)

| 范围 | 本轮做了什么 | 仍需证据 |
| --- | --- | --- |
| 桌面应用源 | 映射 `src/main`、`src/preload`、`src/renderer`、`src/share` 及 `src/common` 的主要入口。跟读工作区选择、应用、进程、Shell、日志、布局、文件、网页、截图、设置、窗口切换与退出。对第一轮变更重点追踪发起方、目标及完成状态。 | 真机切换、原生菜单时序、高分屏和多显示器、跨平台安装版。 |
| 设备与原生助手 | 核对 Android USB/ADB、HarmonyOS HDC/hdckit、USB iOS、Python/Rust 助手及 Java 工作区的生产调用边界。对发现、连接复用、写入、帧、回执和清理追到测试或传输。 | 冻结助手在 Windows 和 macOS 安装版的行为、完整 Android Java 上游实现逐行复核、设备系统矩阵。 |
| 自动化和文件 | 跟读 `src/cli`、`src/mcp`、`src/main/automation` 与 `src/common/automation`。沿命令参数、客户端身份、HTTP、会话、能力适配器到平台入口检查。对桌面文件从 native picker、IPC、源身份、暂存到完成回执逐段检查。 | 实际 USB/HDC 大文件、丢回执与写盘异常、非本机文件系统、不同 MCP 宿主的长时间取消。 |
| 本地依赖 | 枚举 18 个 `vendor/packages` 包和 9 个 Tango 包。Luna 追踪活跃 UI 消费者和共享交互，其余入口核对契约。Licia 盘点 456 个 TS 输入，深入核对应用实际使用的 DOM、剪贴板、事件、编码和存储等路径。Tango 深查 Android 直连 USB、ADB Shell/SYNC 与当前 scrcpy 协议。 | Licia 未消费深路径、Tango 旧协议版本、跨系统分支仍以代码抽查和既有测试为主。 |
| 构建和交付 | 盘点 `script/`、`.github/workflows`、发行依赖树、后端资源、NSIS、WDA 与冻结制品。用临时目录和真实校验器验证缓存及打包输入，用 Electron 复测菜单。 | 实际 NSIS/DMG 安装及升级、签名与公证、公开发行源和远端 CI。预编译库仅核对调用、制品来源和校验路径。 |

仓库盘点包含资料、图片、归档及预编译制品。项数来自本轮能确认的问题，不能推断尚未逐行审阅的第三方、归档和二进制内容已排除缺陷。

本机现有定向测试分别完成自动化与文件 69 项、桌面相关 91 项、设备相关 110 项和 Python 助手 68 项，均通过。Lint 与应用 TypeScript 检查也通过。新发现使用各条目的独立探针或静态证据确认。原始测试通过不代表已经包含本轮新增失败场景。

[主 Runbook](../../../../RUNBOOK.md) · [第一轮审查与修复](../README.md) · [维护来源](../../SOURCES.md)
