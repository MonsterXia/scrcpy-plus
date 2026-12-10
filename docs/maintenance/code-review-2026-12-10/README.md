# Scrcpy Plus 全仓代码审查 Runbook（2026-12-10）

审查基线为本地 `master` 的 `428f31e91159144f94e463c72177209fc6a88adf`。覆盖桌面、设备、自动化、文件与发布链路。登记 **31 项**，其中 **P1 3 项、P2 22 项、P3 6 项**。31 项在本地工作区均有修复实现和验证证据。各专题的修复交接表记录仍需真机、安装版或远端 CI 验收的项目。原卡帧调查继续独立跟踪。

第二轮登记的 41 项已修复。后续逐文件复核的新增修复、全仓验证结果与平台验收缺口统一见[全量审查总表](full/README.md)。原 41 项见[第二轮专题](follow-up/README.md)。

## 专项 Runbook

| 专题 | 已实现 | 审查范围 |
| --- | ---: | --- |
| [设备连接、投屏与工具](devices.md) | 15 | 共用设备发现，HarmonyOS HDC/hdckit 与投屏，Android 直连 USB/ADB 和投屏，USB iOS/ReplayKit/WDA 与原生助手，设备工具及退出 |
| [Electron 桌面、窗口与更新](desktop.md) | 8 | 启动与窗口生命周期，IPC 和 preload、共享日志、状态存储、更新源与设置、双语及主要界面和活跃 Luna/Licia 组件 |
| [自动化服务、CLI 与 MCP](automation.md) | 3 | loopback 服务、发现与锁、会话租约、输入帧屏障、读写适配器、CLI/MCP 协议和文件输出 |
| [Android 与 HarmonyOS 文件工作区](files.md) | 1 | UI、主进程连接绑定、原生对话框、设备路径、同步和文件发布 |
| [构建、发行与依赖](build-dependencies.md) | 4 | Vite、CLI/MCP 和本地依赖生成、GitHub Actions、资源及发行打包、NSIS/Electron、iOS 签名器与活动 Tango 路径 |

## 后续验收

1. 优先验收三个 P1 的实机边界。[DEV-01 同键换机](devices.md#dev-01-同一-harmonyos-连接键重用后沿用旧设备弹窗和上下文)、[DEV-02 HiLog 清除](devices.md#dev-02-打开-harmonyos-hilog-会清空设备日志)、[DEV-11 iOS 安装恢复](devices.md#dev-11-ios-安装确认丢失时仍删除暂存-ipa-与恢复记录)
2. 同一候选提交上运行 Windows x64 和 macOS arm64 安装与更新验收，补 Windows USB 拔插及外置卷。
3. 将修复提交、对应 CI 和实机验收写回专题。满足原验收条件后关闭对应记录。

## 修复后的本机验证

macOS arm64，Node `v22.22.3`。应用全量测试以 `node --test --test-concurrency=4 test/*.test.cjs` 运行，**2,585 通过、6 跳过、0 失败**。默认测试并发曾使一个 100 毫秒回环环境参数用例超时。降低并发后均通过，生产超时设置保持原值。Licia 两种模式各 606 项通过、4 项待定。Lint、i18n 和完整应用 TypeScript 检查通过。iOS Python 助手 **68 项**、Rust 签名器 **9 项**均通过。

通过完整 `npm run build`，含 WDA、签名器与冻结 iOS 助手、设备后端、桌面三个入口、CLI/MCP 和发行目录的锁定生产依赖安装。独立自动化包从临时安装目录通过 CLI 与 MCP 检查，枚举了 **44 个工具**。

隔离 Electron 验证通过主窗口恢复且保留投屏窗、四份导出文件的字节和 URL 释放，以及中文与英文的明暗主题预览。本次未运行远端 CI、跨平台安装验收或真实设备写入。各 Runbook 的交接表列出现场测试条件。

## 审查基线验证

环境为 macOS arm64、Node `v22.22.3`。测试和构建均针对本次审查基线。全量测试用于核对现有覆盖，分项中标出的合成探针用于核对未被现有回归捕获的行为。

| 验证 | 本次结果 |
| --- | --- |
| `npm test` | 应用 2,547 通过、6 跳过、0 失败；Licia 两种模式各 606 通过、4 待定 |
| `npm run lint` | 通过，包含 i18n 检查 |
| Vite 主进程、preload 和 renderer 生产构建，`npm run build:cli` | 四项均通过 |
| `npx --no-install tsc --noEmit --ignoreDeprecations 6.0` | 退出 2，11 条诊断。[类型检查专项](build-dependencies.md#build-04-应用-typescript-检查在审查基线失败) |
| iOS Python 助手 `unittest discover`，使用仓库构建虚拟环境 | 67 通过 |
| `cargo test --manifest-path native/ios-sign/Cargo.toml --locked --offline` | 8 项单测、1 项 stdio 集成通过 |

## 覆盖边界

跨模块审查从生产入口跟踪到共享实现、相关 vendored 源码和测试。Licia 深路径、Tango 各协议版本、Android 服务端的上游实现及已退役 AirPlay 路径以调用点或代表性模块核对。本轮未逐行审计全部引入代码、归档和生成产物，也未逆向检查预编译库。未连接真机、安装发布包、运行远端 CI 或验证签名、公证及跨平台安装。Windows HDC 包装器的 4 个平台测试和 2 个依赖浏览器环境的测试在本机跳过。相关现场验证按各专题继续。

[主 Runbook](../../../RUNBOOK.md) · [维护来源](../SOURCES.md)
