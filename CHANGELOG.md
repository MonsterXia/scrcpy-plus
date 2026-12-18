# 变更记录

开发预发布的变更、构建来源与验证证据集中见[预发布记录](docs/releases/prereleases.md)。

## 1.0.5（正式版）

2026-12-18 发布 [Scrcpy Plus 1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5)，设为最新稳定版。Scrcpy Harmony 和 Plus 1.0.5-dev.6 及更早版本需手动安装，Harmony 配置不会自动迁移。Plus 1.0.5-dev.7 可在应用内升级。

- Scrcpy Harmony 更名为 Scrcpy Plus，增加 Android、鸿蒙和 USB iPhone 多设备投屏，以及独立 CLI/MCP。支持 Windows x64 与 macOS arm64。
- 投屏时可让已接电的 Android 和已亮屏的鸿蒙设备保持亮屏。修复 iPhone 连续转屏时的输入错位与长时间投屏连接泄漏，支持断线自动恢复。
- 鸿蒙 USB 断线后，普通窗口最多等待 60 秒，连接稳定后会尝试自动恢复。自动化客户端需重新申请投屏。改进停止投屏时的状态确认，修复从合并切回并排后误报为独立窗口的问题。
- macOS 应用与 DMG 已通过 Developer ID 签名和公证，Windows 安装器未签名。见[正式包验收记录](docs/maintenance/release-1.0.5.md#主干重新验收)。
- 桌面正式版以 [MIT](LICENSE) 为主许可，限 Scrcpy Plus 自有部分。Echo、其他第三方材料和历史版本保留原条款。见[升级和许可说明](docs/releases/1.0.5.md)与[发行验收清单](docs/maintenance/mit-runbook.md#mit-发行收口)。

## 1.0.4（正式版）

2026-10-31 20:06:57（UTC+8）已公开 [v1.0.4](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.4) 并设为 Latest。三平台安装启动、两条直接升级路径、公开前后实际更新检查及 14 附件重新下载核验通过；完整来源与限制见[发布记录](docs/releases/1.0.4.md)。发布当时保留旧版和预发布。

* H.264 投屏与 JPEG 首图/回退、视频恢复，直接键盘/IME/文本粘贴，原画/流畅画质及全屏工具栏。
* HAP 拖入主窗口或投屏窗口安装，覆盖安装后显示通知并刷新列表；加强异常退出及换电脑后空闲残留的受限恢复。
* 商店查询限制等待、取消连接、合并请求并保留本地信息回退，网络恢复后可重试。
* 中英文选择、可取消的更新窗口、具体版本下载页；Beta Update 明确显示开启/关闭，勾号可见且菜单文字统一对齐。
* 依赖与共享代码纳入本仓维护，打包保留第三方许可证。Windows 未签名，macOS 使用有效 ad-hoc，未取得 Developer ID 或公证。
* 未验证的跨固件、物理跨电脑及持续运行场景继续在 RUNBOOK 跟踪，不宣称所有设备问题已解决。

## v1.0.3（2026年10月23日）：依赖源码迁移前基线

以 master `8087ac8` 为功能基线，仅调整版本与发行文档，保留现有外部依赖及子模块结构。发布进度、验证和恢复方式见 [1.0.3 发布记录](docs/releases/1.0.3.md)。

* 为设备概览各阶段和逐设备参数读取增加有限等待，兼容已观察到的 HDC 服务握手；失败时清理旧详情，避免旧请求覆盖新设备状态。
* 改善投屏重试、窗口销毁、文本输入和捕获会话所有权，隔离旧窗口/旧会话的回调，适配小工作区和窄工具栏。
* 改善 WebView 进程/socket 发现、并发查询和切换后的状态清理；设备元数据按文本渲染。
* 合并应用列表并发刷新，优先读取设备应用名称并保留回退；丢弃暂停或关闭前仍在查询名称的 HiLog 旧记录。
* 同步中英文入口、用户与构建指南；真机兼容性、长期运行、无线调试和离线真实图标等未完成验收项继续保留在 RUNBOOK。

* 修复单个应用的 bm dump 命令或解析失败中断整批列表的问题；保留缺失启动信息的应用，避免失败项造成包名与元数据错位，并补充逐应用诊断。

* 修复设备枚举中单台设备读取异常导致整个列表为空的问题；兼容缺失、纯版本号、无括号及多空白版本字段，并补充设备读取与枚举失败诊断。

## v1.0.2（2026年10月22日）：Scrcpy Harmony 首次独立发行

[1.0.2 已发布](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.2)，接续上游历史版本 1.0.1。包元数据、锁文件与实际 tag 一致，三平台安装与启动验收通过。本版未做发行者签名或 macOS 公证，macOS Gatekeeper 检查未通过；完整证据与剩余限制见 [1.0.2 发布记录](docs/releases/1.0.2.md)。

* 更名为 Scrcpy Harmony，包名改为 scrcpy-harmony，应用 ID 改为 io.github.monsterxia.scrcpyharmony；旧 ECHO 配置不自动迁移。[PR #8](https://github.com/MonsterXia/scrcpy-harmony/pull/8)
* 下载、反馈与更新源切换到本仓库，保留上游署名、许可证和历史。[PR #8](https://github.com/MonsterXia/scrcpy-harmony/pull/8)
* 修复投屏图像尺寸与触控尺寸不同导致的坐标偏移，并明确投屏分辨率比例。[PR #1](https://github.com/MonsterXia/scrcpy-harmony/pull/1)
* 固定 Electron 45，跟踪依赖锁文件；Windows 构建编排不再依赖 Bash。增加测试、lint 及 Windows/macOS 双架构打包安装启动 CI。[PR #3](https://github.com/MonsterXia/scrcpy-harmony/pull/3)、[PR #4](https://github.com/MonsterXia/scrcpy-harmony/pull/4)、[PR #5](https://github.com/MonsterXia/scrcpy-harmony/pull/5)、[PR #6](https://github.com/MonsterXia/scrcpy-harmony/pull/6)、[PR #7](https://github.com/MonsterXia/scrcpy-harmony/pull/7)
* 建立 [分阶段维护 RUNBOOK](RUNBOOK.md) 和 [来源记录](docs/maintenance/SOURCES.md)，同步维护文档。

## 上游 ECHO 历史版本

下列版本记录继承自 liriliri/echo；原日期、问题链接和版本号按历史保留，不表示本仓库已经发布同名发行版。

## v1.0.1 (2025年12月2日)

* 修复：6.x 获取物理分辨率失败

## v1.0.0 (2025年9月25日)

* 修复：投屏触摸移动事件 [#10](https://github.com/liriliri/echo/issues/10)

## v0.8.1 (2025年7月29日)

* 修复：macOS 平台已损坏提示

## v0.8.0 (2025年6月4日)

* 新特性：优化终端面板界面
* 修复：网页面板检测不到调试目标时不刷新

## v0.7.0 (2025年4月24日)

* 新特性：支持 hilog 日志面板

## v0.6.2 (2025年4月18日)

* 修复：windows dll 缺少

## v0.6.1 (2025年4月18日)

* 修复：投屏报错

## v0.6.0 (2025年4月17日)

* 新特性：投屏支持设置缩放比
* 新特性：投屏支持输入文本
* 新特性：支持 macOS x64 平台

## v0.5.0 (2025年4月16日)

* 新特性：支持投屏

## v0.4.0 (2025年4月12日)

* 新特性：支持 webview 调试
* 新特性：支持管理端口映射

## v0.3.0 (2025年4月10日)

* 新特性：主题色调整
* 新特性：自动监听设备连接

## v0.2.0 (2025年4月6日)

* 新特性：退出应用时关闭 HDC
* 新特性：检查更新

## v0.1.0 (2025年4月1日)

初版本发布。
