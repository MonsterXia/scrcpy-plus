---
name: scrcpy-plus-project
description: Use when analyzing, developing, debugging, reviewing, or building the Scrcpy Plus multi-platform Electron desktop app, or managing its pull requests from submission through review, CI, merge, and cleanup. Covers shared UI styles and dialogs, device mirroring, HarmonyOS HDC, IPC, and packaging.
---

# Scrcpy Plus 项目基础

用于本仓库的持久项目上下文。代码路径均相对仓库根目录，参考文档链接相对本 skill。跨平台后端与设备支持范围见[集成说明](../../../docs/scrcpy-plus/integration.md)。

## 快速定位

这是单包 Electron 应用，不是原生 scrcpy C/Java 服务端，也不是独立 Web 服务。核心依赖是 React、MobX，以及 `vendor/packages/` 中本地维护的 `@scrcpy-plus/ui-*`、`@scrcpy-plus/utilities` 和 `@scrcpy-plus/hdc-client`，详见 `vendor/README.md`。

| 要处理的内容 | 优先入口 |
| --- | --- |
| 启动、窗口与生命周期 | `src/main/index.ts`、`src/main/window/` |
| 多设备自动化、录制与回放 | [工作流说明](../../../docs/scrcpy-plus/automation/workflows.md)、`src/common/automation/workflow.ts`、`src/automation/workflowRunner.ts`、`src/main/automation/{desktopWorkflow,mirrorRecording}.ts`、`src/renderer/main/components/devices/AutomationPanel.tsx` |
| AI 与自动化、MCP、编号截图 | [自动化架构](references/architecture.md#agent-自动化服务与-cli)、`src/automation/`、`src/mcp/`、`src/main/automation/`、`src/renderer/main/components/settings/McpSettings.tsx` |
| IPC 参数和桥接 API | `src/common/types.ts`、`src/preload/main.ts` |
| 跨平台设备发现、Android 与 iOS 投屏 | `src/main/lib/devices/`、`src/main/window/nativeMirror.ts`、`src/renderer/native-mirror/` |
| HarmonyOS 设备连接、HDC 能力 | `src/main/lib/hdc.ts`、`src/main/lib/hdc/` |
| 主窗口功能与状态 | `src/renderer/main/App.tsx`、`src/renderer/main/components/`、`src/renderer/main/store/` |
| HarmonyOS 投屏、触摸坐标 | `src/renderer/screencast/lib/ScreencastClient.ts`、`src/main/lib/hdc/uitest.ts` |
| 构建、资源、打包 | `package.json`、`vite*.ts`、`script/` |
| 本地依赖二次适配 | `vendor/README.md`、`vendor/packages/*/src/`、`script/lib/` |
| 新增、修改或审查弹窗、确认框、抽屉、弹窗按钮 | 先读[通用 UI 样式规范](references/ui-style.md)，复用 `share/renderer/dialog` 下的组件 |
| 国际化、界面文案与语言切换 | [国际化开发流程](references/internationalization.md)、`src/common/langs/`、`src/share/common/langs/` |

## 按需读取

- 修改功能、追踪 IPC、理解状态或投屏：读 [架构与代码导航](references/architecture.md) 的相关章节。
- 配置环境、运行验证、启动或打包：读 [开发与验证](references/development.md)。
- 提起、审查或合入 PR 时，遵循下方的 [PR 流程](#pr-流程)。
- 发布开发预发布：按[预发布流程](references/development.md#预发布流程)验证和公开候选版本，版本说明统一追加到[预发布记录](../../../docs/releases/prereleases.md)。
- 新增或修改用户可见文案、菜单、弹窗、语言设置或 UI 组件时，读 [国际化开发流程](references/internationalization.md)，同步简体中文和英文并执行词条检查。
- 查看迁移后目录与源码/产物对应关系：读 [仓库结构指南](../../../docs/repository-guide.md)。
- 分阶段修复与交接：读仓库根目录 [RUNBOOK](../../../RUNBOOK.md)；上游报告与 PR 的历史状态见 [来源记录](../../../docs/maintenance/SOURCES.md)。
- 普通小改只读对应入口及其直接依赖；以上导航不足时再扩大搜索。

## PR 流程

1. 从 `master` 创建任务分支，按[贡献指南](../../../CONTRIBUTING.md)完成验证。使用 [PR 模板](../../../.github/pull_request_template.md)向 `master` 提起 PR，写明验证结果和未验证范围。
2. **PR 进入 Ready for review 后必须独立审查。** 直接以就绪状态创建的 PR 也须在创建后审查。由未参与实现的审查者核对差异和验证证据，在 PR 中记录审查者、提交 SHA、审查结论和链接。草稿预审、作者自查或仅发出审查请求均不算通过。
3. **独立审查和 CI 均通过后才允许合入。** 合入前确认 PR 仍处于就绪状态，最新提交 SHA 与审查通过的版本一致，阻塞意见全部解决，且该提交适用的 [CI 检查](../../../.github/workflows/ci.yml)全部通过。检查缺失、运行中、失败或取消时不得合入。追加提交后须针对新 SHA 复审并重新核对 CI。
4. **确认 PR 已合入（`MERGED`）后，必须清理该 PR 的工作树和分支。** 保留主工作树，必要时先切回 `master`。移除该 PR 的临时工作树，再删除本地和远端源分支，最后核对工作树和分支列表。若发现未提交改动、未合入的提交或其他任务仍在使用，保留受影响的项并说明原因，不得强制删除。

## 关键约束

- HarmonyOS 的 HDC 调用链为 renderer 的全局 `main` → preload `invoke` → 主进程 `handleEvent` → `@scrcpy-plus/hdc-client`。新增接口时一并检查类型、桥接和处理器；事件名称需两端一致。
- `share/*` 来自本仓库跟踪的 `src/share`；图标源 `src/renderer/icon` 也为普通目录。v1.0.3 及更早 tag 才需要初始化子模块。`common/*` 对应 `src/common`，两者都是 Vite 别名。
- HarmonyOS 投屏 JPEG 帧尺寸、CSS 显示尺寸和设备触摸尺寸是三个坐标空间。触摸使用 `getDisplaySize()` 的结果，不用请求的 `scale` 反推。
- 主窗口切换标签后，已访问面板仍挂载；异步任务和监听的清理不能只依赖标签切换。设备切换另有按 target key 重建机制。
- UI 延续 MobX + `observer`、`@scrcpy-plus/ui-*` 组件、SCSS Modules；业务文案通过 `common/util.ts` 的 `t()`，同步维护 `src/common/langs/{en-US,zh-CN}.json`。共享文案在 `src/share/common/langs/`；不得把英文映射到中文字典或依靠 fallback 代替翻译。提交前运行 `npm run check:i18n`；修改布局或语言流程时补双语 UI 验证。
- 验证报告区分静态检查、无真机单测、Electron 运行与设备验证，不把其中一种当作其余几种已通过。

## 使用与维护

先确认当前工作目录和 `git status --short`，按表定位源码。需要构建时再检查本地依赖编译产物、共享源码和资源。新增知识只记录稳定的职责、链路及真实限制；不把本次任务日志、临时环境缺失或未经验证的推测写成永久规则。
