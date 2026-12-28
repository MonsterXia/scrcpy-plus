# 安装版与自动化工具验收

[#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) 需要同一个新版候选在 Windows x64 和 macOS arm64 上分别验收。1.0.5 是升级起点。预检包即使使用相同的版本号，也不能代替更新候选。

## 非发布预检与全新安装

同仓库 `codex/release-*` 准备分支的 [CI](../../.github/workflows/ci.yml) 先构建未签名 WDA，再分别运行 Windows 和 macOS 的非发布封装与安装。只在一次性托管 runner 上安装，Windows 使用临时目录，macOS 从 DMG 复制应用。PR 预检不发布安装包。正式候选还需对应的 Release Build 安装记录。

[安装版启动检查](../../script/smoke-app.mjs) 核对可执行文件、ASAR、版本和空白配置路径。托管检查还按[自动化步骤](../../script/lib/installed-automation.mjs)执行下列操作。

1. 在多端投屏页打开自动化，载入只读文字断言示例，从 JSON 编辑器读取脚本。没有选中设备或运行脚本。
2. 用已安装的 Electron 执行 ASAR 里的 `cli/index.cjs workflow validate`，经标准输入传入脚本。Windows 保留已过滤 Node 和 MinGW 的环境。
3. 在设置中测试内置 MCP，确认连接当前桌面并通过默认工具检查。再使用运行器的 Node 和 npm 将本次构建的独立包离线安装到另一临时目录。要求 CLI 和 stdio MCP 返回相同实例、已启动桌面的 PID 和版本，独立包版本也须匹配。macOS 同时对照已保留 tgz 的 SHA-256。
4. 检查应用正常退出和临时配置清理。Windows 复验覆盖安装、用户和全局卸载。macOS 在 HDC 成功退出后移除临时应用副本。日志记录源提交、安装器与独立客户端 SHA-256、签名检查和清理结果。

## 真实候选的原位升级

使用[安装版更新验收](../../.github/workflows/plus-update-acceptance.yml)选择两次受保护 master 上手动完成的 Release Build。基线取 [1.0.5](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193)，候选版本须更高。两个平台使用同一组运行编号，填写实际公开稳定和 Beta 版本。新版验收保持 `candidate_check_only` 关闭。缺失或过期的制品不能用另一次构建的文件顶替。

[验收脚本](../../script/check-plus-packaged-update.mjs) 对照安装器、提交、SHA-256 和启动回执，摘录原发行作业的签名状态。检查同一临时配置在旧版退出、原位升级、新版启动及重启后的语言、主题、Beta 更新偏好、投屏缩放和置顶。1.0.5 的投屏设置按磁盘内容复核，另外加入一条合成设备别名与收藏记录，检查新版格式的保存和读取。不会由此推断真实手机的投屏、输入或重连结果。

保留稳定版、Beta、离线、取消和恢复检查。新版还检查安装位置的自动化示例、CLI 和 MCP，以及本地下载夹具中的失败、重试和发布页交接。候选重启后，Windows 调用对应的 NSIS 当前用户卸载器，macOS 移除复制的应用。确认退出、卸载和临时目录清理后才允许 `report.json` 写入 `passed: true`。

## 无设备验证记录

2026-12-27 基于 `ea87d43c` 的 Windows x64 工作树，Node 22.22.2 的安装自动化、更新、CLI 包、配置隔离、USB 助手安装和发行工作流六个定向测试文件共 38 项通过。切换基线后本地组件的旧声明缺少日志查看器新接口，运行 `npm run build:vendor` 后类型、lint、词条、主进程、预加载和渲染构建均通过。

Electron 45 的独立 Doctor 和两次模拟空设备启动均正常退出，临时配置已移除。使用桌面验证技能的临时包和回环 HDC 边界，英文浅色、中文深色分别载入只读示例，用本地 Electron 和 `dist/cli/index.cjs` 校验，再点击 MCP 测试连接，均显示 9 个工具。独立临时 npm 包中 CLI 与 MCP 返回的实例一致，版本与 PID 均匹配本次桌面。两轮 tgz 的 SHA-256 均为 `305577e32836f0704a23a4b63a3b4e9742fe9173a472113199cf49eb4239df4f`。

以上是本地运行与模拟边界的结果。尚未由此验证安装版 ASAR、真实签名、从 1.0.5 到更高版本的两平台升级或真机投屏。

## 复验范围

归档两个平台的源提交、运行链接、安装器和客户端摘要、签名状态、启动及清理记录和 `plus-update-*` 报告。重新构建、重新签名或替换附件后，按新制品重跑全新安装、内置与独立客户端验证、升级、重启、更新取消和重试、卸载与清理。旧报告仅适用于原摘要。
