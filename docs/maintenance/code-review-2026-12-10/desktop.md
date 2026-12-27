# Electron 桌面窗口、状态与更新审查 Runbook

基线 `428f31e9`。审查发现和原验收条件保留在各编号下。设备可见状态与连接归属另见[设备专题](devices.md)，发行更新验收另见[构建专题](build-dependencies.md)。

## UI-01 投屏期间关闭主窗口后无法按需恢复

- **P2 · 模拟 Electron 事件复现。** 有投屏会话时，关闭主窗口会隐藏它。应用启动只调用一次 `showWin`，单实例重启和 Dock 激活没有恢复入口。即便直接再次调用 `showWin`，已存在的窗口也只收到 `focus()`。模拟关闭、激活、再次启动和直接调用后，主窗口仍隐藏。关闭某些 GUI 投屏会话可以间接显示主窗，投屏期间无法依靠这些方式恢复。[隐藏分支与显示入口](../../../src/main/window/main.ts#L72-L91)、[启动调用](../../../src/main/index.ts#L27-L47)、[单实例锁](../../../src/share/main/index.ts#L8-L15)
- **处理与验收。** 由应用激活和第二实例路由到可显示并恢复最小化状态的现有主窗。用模拟事件和实际 macOS Dock、Windows 二次启动测试。检查镜像持续运行、主动退出和关闭最后一个镜像的既有行为。

## UI-02 紧接退出会丢失工作区设置或最后窗口位置

- **P2 · 隔离子进程复现设置丢失。** 主窗口和投屏工作区的 `FileStore` 先更新内存，再延迟 300 毫秒异步写盘，写入和删除回调忽略错误。移动窗口另外经历一秒延迟，窗口关闭时直接取消计时器。隔离子进程将面板从 `overview` 改到 `files`，读取内存确认后立即退出，磁盘仍为 `overview`。窗口时间差与写入异常为静态证据，正常 Electron 退出流程仍待验收。[工作区存储](../../../src/main/lib/store.ts#L17-L28)、[写入实现](../../../vendor/packages/utilities/src/FileStore.ts#L31-L53)、[窗口位置保存](../../../src/share/main/lib/window.ts#L212-L241)
- **处理与验收。** 关闭窗口时在仍可读边界的阶段保存最终状态，正常退出等待提交存储。串行并原子发布配置文件，让失败可诊断。验证修改后立即退出、连续写入、不可写目录与中途退出。使用隔离配置核对重启后的数据和较早的有效配置。

## UI-03 更新通道保存失败后菜单显示错误的勾选状态

- **P3 · 模拟 Electron 菜单与磁盘错误复现。** Electron 点击时先切换复选框。菜单回调直接调用设置存储，写盘抛出 `EACCES` 后，选项仍勾选，标签和实际设置均保持关闭，更新器也继续使用稳定通道。用设置写入失败的现有测试夹具验证了这些状态。[菜单回调](../../../src/main/lib/menu.ts#L57-L63)、[设置持久化](https://github.com/MonsterXia/scrcpy-plus/blob/428f31e91159144f94e463c72177209fc6a88adf/src/main/lib/SettingsStore.ts#L12-L41)、[更新通道读取](../../../src/main/lib/updater.ts#L12-L16)
- **处理与验收。** 保存失败时将原生菜单和标题栏恢复到实际值，并提示失败。覆盖权限错误后重新选择、重启后的通道，以及检查正在进行时切换设置。

## UI-04 设置与菜单仍显示过时的更新说明和产品名

- **P3 · 静态调用链确认。** 设置页始终显示未配置更新源且更新检查已禁用，菜单实际上可以用 Scrcpy Plus 的发布源检查更新。中英文的隐藏、退出、关于及重启四个词条仍叫 Scrcpy Harmony。[设置更新段落](../../../src/renderer/main/components/settings/SettingsContent.tsx#L192-L206)、[更新源](../../../src/main/lib/updater.ts#L7-L22)、[中文词条](../../../src/common/langs/zh-CN.json#L78-L82)、[英文词条](../../../src/common/langs/en-US.json#L78-L82)
- **处理与验收。** 改用当前产品名，并根据实际菜单能力更新说明。运行 i18n 检查后，在两种语言核对菜单、标题栏与设置，并验证仍可手动检查更新。

## UI-05 导出日志、截图和布局后未释放 Blob URL

- **P2 · 合成 DOM 与本机 URL 接口复现。** 下载工具创建 Blob URL，点击和移除临时链接后没有释放。主窗口常驻，重复下载时 URL 及其数据可持续留在内存。本机合成调用十次，100 毫秒后十个 URL 仍可读取。活跃入口包括 HiLog、截图、布局和投屏工具栏。[下载实现](../../../vendor/packages/utilities/src/download.ts#L7-L14)、[URL 创建](../../../vendor/packages/utilities/src/createUrl.ts#L11-L15)、[截图入口](../../../src/renderer/main/components/screenshot/Screenshot.tsx#L130-L137)
- **处理与验收。** 让下载派发结束后释放本次创建的 URL。测试多次导出的创建与释放数量，实际 Electron 中保存 PNG、布局和多份日志后核对字节及内存。

## UI-06 复制的布局 XPath 无法处理引号和重复 ID

- **P3 · 合成 XML 与仓内 Licia 复现。** XPath 快捷路径将设备 ID 直接放进双引号，并假定 ID 唯一。用生成的依赖和 JSDOM 验证，双引号 ID 产生 XPath 异常，两个重复 ID 产生相同路径并匹配两个节点。布局树复制所用的正是该优化路径。[XPath 生成](../../../vendor/packages/utilities/src/xpath.ts#L47-L54)、[设备 XML 属性](../../../src/main/lib/hdc/layoutXml.ts#L11-L15)、[复制入口](../../../src/renderer/main/components/layout/Tree.tsx#L90-L92)
- **处理与验收。** 只在可正确编码且唯一时使用 ID 路径，其余回退到结构路径。在应用导出的原始层级中验证每个复制的路径恰好选中原节点，保留 `/Layout` 前缀约定。

## UI-07 应用列表慢双击会先打开详情并干扰启动

- **P3 · 合成事件复现双重派发，实际点击命中待验。** 数据表格和图标列表把单击延迟固定为 200 毫秒。两次点击相隔 250 毫秒并收到双击事件时，两个组件均已先派发单击。产品把单击绑定到详情，把双击绑定到启动。详情遮罩可截住真实的第二次点击，令启动动作丢失。[数据表格](../../../vendor/packages/ui-data-grid/src/data-grid/index.ts#L238-L264)、[图标列表](../../../vendor/packages/ui-icon-list/src/icon-list/index.ts#L254-L287)、[应用列表绑定](../../../src/renderer/main/components/application/ApplicationCollection.tsx#L127-L141)
- **处理与验收。** 调整详情与启动手势，使其在系统双击速度下相容。验证两种列表布局、不同双击速度和键盘操作，双击只触发一次启动。

## UI-08 开发版把 HarmonyOS Shell 的输入写进应用日志

- **P2 · 合成 IPC 与日志复现。** 共享 IPC 包装会按 DEBUG 输出全部参数，开发版包含该级别。HarmonyOS Shell 的原始输入会在派发前被记录，设备关闭回显也无法避免。用生产 IPC 包装和 Shell 初始化接上合成传输后，测试标记同时出现在设备通道和日志。应用日志可在终端展示和导出。[IPC 参数日志](../../../src/share/main/lib/util.ts#L43-L49)、[开发版日志级别](../../../src/share/common/log.ts#L6-L7)、[Shell 注册](../../../src/main/lib/hdc/shell.ts#L117-L140)、[日志记录和保存](../../../src/share/main/window/terminal.ts#L72-L100)
- **处理与验收。** 对此通道以及传入文本的共享 IPC 只记录允许公开的结构信息。用合成标记验证原始输入仍送达 Shell，并从控制台、日志快照和导出内容中消失。

## 验证缺口

共享 IPC 包装未统一检查发起文档。Privileged 窗口默认关闭 Web 安全检查，主窗口注册的会话钩子对所有明文 WebSocket 请求移除 Origin。沿权限较高的入口补查当前主文档和页面来源限制、导航限制及设备回环 WebSocket 的适用范围。此次只核对配置和入口，尚未验证外部页面能够进入这些文档。[窗口设置](../../../src/share/main/lib/window.ts#L166-L172)、[通用 IPC](../../../src/share/main/lib/util.ts#L43-L49)、[会话钩子](../../../src/main/window/main.ts#L63-L67)

## 专项验收

运行窗口、工作区和更新菜单定向测试。安装版复核主窗激活、标题栏同步、窗口位置保存与双语错误提示。使用单独的用户数据目录。

## 2026-12-10 修复交接

| 问题 | 实现 | 证据与待验收 |
| --- | --- | --- |
| UI-01 | 应用激活及第二实例恢复当前主窗口，保留镜像。 | 模拟事件和隔离 Electron 窗口验证通过。实际 Dock 与 Windows 二次启动待验。 |
| UI-02 | 工作区状态采用原子写入，窗口关闭时保存最终几何。 | 隔离配置覆盖立即退出、关闭位置和磁盘错误。 |
| UI-03 | 更新通道保存失败后恢复复选框和同步标题栏，并给出提示。 | 模拟写入失败和菜单状态回归通过。 |
| UI-04 | 更新说明和中英文菜单采用当前更新能力及 Scrcpy Plus 产品名。 | i18n 与 Electron 双语、双主题预览通过。 |
| UI-05 | 下载派发后释放本次创建的 Blob URL。 | Electron 实际导出四份文件，字节一致，4 个 URL 均释放。 |
| UI-06 | 复制 XPath 时复核 ID 唯一性、编码引号，必要时使用结构路径。 | 带引号、重复 ID 和层级路径的回归通过。 |
| UI-07 | 单击选择，双击启动。应用信息由工具栏、键盘或右键进入。 | 两种列表、慢双击、键盘与确认弹窗回归通过。实际系统输入速度矩阵待验。 |
| UI-08 | 通用 IPC 记录通道而非原始参数。HarmonyOS Shell 使用文档专用处理器。 | 合成参数派发及敏感参数未进入日志的回归通过。 |
