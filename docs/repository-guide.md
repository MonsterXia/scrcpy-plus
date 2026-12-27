# 仓库结构与源码维护

[中文 README](../README_ZH.md) · [English README](../README.md) · [构建指南](build-guide.md) · [本地依赖维护](../vendor/README.md)

本指南对应当前主干。1.0.4 的依赖迁移见[发行记录](releases/1.0.4.md)。使用迁移前的 v1.0.3 时，请按该版本的文档初始化子模块。运行功能与 IPC 的详细导航见[架构参考](../.agents/skills/scrcpy-plus-project/references/architecture.md)。

## 目录职责

```text
scrcpy-plus/
├─ src/
│  ├─ main/                 Electron 主进程、窗口、HDC 与持久化
│  ├─ automation/           桌面、CLI、MCP 共用的本地连接、手机控制与脚本执行
│  ├─ cli/                  命令行参数、文件输入输出和 JUnit 报告
│  ├─ mcp/                  MCP stdio、工具权限、交互与录制
│  ├─ preload/              renderer 到主进程的 IPC 桥接
│  ├─ renderer/
│  │  ├─ main/              主窗口与设备管理面板
│  │  ├─ screencast/        投屏窗口与输入控制
│  │  └─ icon/              内置 SVG 图标源，普通跟踪目录
│  ├─ common/               类型、国际化、主题与应用公共逻辑
│  └─ share/                内置 Electron 共享源码，普通跟踪目录
├─ vendor/
│  ├─ manifest.json         固定版本、上游提交与导入哈希
│  ├─ tango/                ADB 协议模块及其生成的 ESM
│  ├─ ui-controls/          Tab、Setting 和 Command Palette 共用的控件
│  └─ packages/
│     ├─ hdc-client/src/    HDC 客户端 TypeScript
│     ├─ utilities/         456 个 TS 工具模块、测试与上游规则参考
│     └─ ui-*/src/          16 个 UI 包的 TS/TSX、SCSS 与共享源
├─ script/                  资源准备、本地编译、打包与验收脚本
├─ test/                    应用及构建流程的 Node 回归测试
├─ build/                   已跟踪的应用图标资源
├─ docs/                    使用、构建、发行与维护记录
├─ .github/workflows/       测试、平台打包及手动产物构建
└─ .agents/skills/          项目代码导航与维护者参考
```

`package.json` 管理应用元数据、命令和依赖入口，`package-lock.json` 锁定 npm 依赖。`vite.config.ts`、`vite.main.ts`、`vite.preload.ts` 分别配置 renderer、main、preload 构建。`build/` 是源码资源目录，不能当作生成目录清理。

## 修改哪里、生成什么

| 修改入口 | 生成结果 |
| --- | --- |
| `src/main/` | `dist/main/index.js` |
| `src/automation/`、`src/cli/`、`src/mcp/` | `npm run build:cli` 生成 `dist/cli/{index,mcp}.cjs`，桌面主进程也编译所用的 `src/automation/` 模块 |
| `src/preload/` | `dist/preload/index.js` |
| `src/renderer/`、`src/common/`、`src/share/` | 对应 main/preload/renderer 产物；共享源码保留原路径别名 |
| `vendor/packages/hdc-client/src/` | 该包的 `dist/`，应用从包入口导入客户端和端口响应解析器 |
| `vendor/packages/utilities/src/*.ts` | 包根目录 CommonJS、声明与 Node/browser 索引。从 TS 生成类型。测试在包内 `test/`。 |
| `vendor/packages/ui-*/src/` | 对应包的 `cjs/`、`esm/`、声明及 `ui-*.css`；各版本共享源码分别保留 |
| `LICENSES/MIT.txt`、Echo 的 `LICENSES/AGPL-3.0.txt`、三路生产图、发行依赖、各包原文及 `vendor/desktop-notices/` | `dist/LICENSE`、`dist/THIRD_PARTY_NOTICES.txt` 随包分发。[复核清单](maintenance/desktop-notices.md)在 `dist/desktop-audit/`，不进入 ASAR。 |

依赖生成文件、`node_modules/`、`dist/`、`release/`、下载的 `resources/` 均不提交。修改原始文件和对应测试，再执行生成流程。`vendor/.build-stamp` 是开发服务器识别编译完成的内部标记，也不提交。

应用 SVG 源位于 `src/renderer/icon/`，主题源为 `src/common/theme.json`；它们与已跟踪的 `src/renderer/icon.css`、`theme.scss` 等文件属于原有资产工作流。`gen:icon` 用本仓 Node 脚本从 SVG 文件名生成 CSS，`npm run gen:theme` 运行 `script/generate-theme.mjs`，从 `theme.json` 的双主题色值、日志色阶和排版尺寸生成 `src/common/theme.ts` 和 `src/renderer/theme.scss`。正常 build 使用已提交的生成文件。修改前先确认生成工具，不要将其与自动构建的 UI 图标 CSS 混淆。

## 构建与测试流程

```text
npm ci → postinstall → build:vendor
  ├─ HDC TypeScript → dist/
  ├─ 工具库 TS → CommonJS + 类型声明 + 环境索引
  ├─ UI 组件 TS/TSX + SCSS/icon CSS → cjs/esm/CSS
  └─ Tango 协议模块 TS → esm/

npm run build
  ├─ build:ios → 校验 iOS 资源 → build:backends
  ├─ build:main → build:preload → build:renderer
  │    └─ 各自 prebuild 先执行 build:vendor，prebuild:main 还会执行 build:cli
  └─ 复制资源、图标和桌面许可 → 安装发行目录依赖 → 生成并复核第三方声明

npm run pack -- --no-publish → 使用 dist/ → release/<version>/安装包
```

`file:vendor/packages/*` 提供 `@scrcpy-plus/hdc-client`、`@scrcpy-plus/utilities/trim`、`@scrcpy-plus/ui-setting` 等导入。`script/lib/vendor-vite.mjs` 处理本地 CommonJS 与开发预打包。原生 HDC 可执行文件仍由 `script/resources.mjs` 准备；内置 HDC 客户端源码并不表示本仓可以编译原生 HDC。

| 命令 | 作用 |
| --- | --- |
| `npm run build:vendor` | 从仓内源码重建清单中的 18 个包，再编译 Tango 协议模块 |
| `npm test` | 重建本地包，再运行应用回归及工具库生产/fallback 两种 Node 测试模式 |
| `npm run test:utilities -- cloneDeep` | 重建本地包，运行单个工具库生产模块测试 |
| `npm run test:utilities -- --fallback cloneDeep` | 在隔离目录生成并检查兼容分支，不改生产产物 |
| `npm run lint` | 检查应用及内置共享 `src` 中的 TS/TSX，不等于所有上游源码 lint |
| `npm run dev` | 先编译本地依赖，再监听依赖及 main/preload，启动 renderer 服务 |
| `npm start` | 等上述构建就绪后启动 Electron，不是独立网页运行方式 |

依赖改动后等待编译和 Vite 重启完成，再手动刷新 renderer；main/preload 及其依赖的变化需要重启 Electron。不要在同一检出同时运行重写生成目录的 build/test/dev。外部工具链和设备资源仍需安装或下载；这些流程不是完全离线构建，也不是完整类型检查。

## 来源、更新与验证记录

HDC、Licia 和 Luna 保留原作者与 MIT 许可证，桌面候选版的自有部分采用 MIT，随包保留 Echo 历史署名与 AGPL-3.0 正文。应用发布 author/Windows CompanyName 为 MonsterXia，不替换第三方作者。共享目录的上游快照没有独立 LICENSE，该事实记录在 manifest 中，没有新增虚构授权。

`manifest.json` 的 `importedFiles` 对应原始快照，本地适配由 Git 提交记录，不把修改后的哈希冒充上游原件。Licia 的 `publishedFiles` 是原 npm 生成产物的历史哈希；源码、测试和规则参考保留在包内。更新规则见 [vendor README](../vendor/README.md)和 [工具库维护说明](../vendor/packages/utilities/MAINTENANCE.md)。

安装启动、来源对照、测试排除和设备验收边界见[迁移验证记录](maintenance/dependency-sources.md)。长期状态见 [RUNBOOK](../RUNBOOK.md)，历史资料见[来源索引](maintenance/SOURCES.md)。历史验证只对应记录的提交，不能替代新修改自己的检查。

## Scrcpy Plus 扩展

跨平台源码库、设备注册、进程内 worker、窗口绑定与新增 IPC 见 [集成说明](scrcpy-plus/integration.md)。原鸿蒙后端保留于 hdc 模块；其他平台不复用鸿蒙 shell/uitest 指令。

多端投屏的独立侧栏入口位于 `src/renderer/main/components/workspace/Workspace.tsx`，专属三屏图标为同目录 `MultiMirrorIcon.tsx`；保留 `devices` 面板标识与原鸿蒙工具面板，详见 [集成说明](scrcpy-plus/integration.md)。

概览页和 Android、鸿蒙文件页共用[设备选择器](../src/renderer/main/components/workspace/DeviceSwitcher.tsx)。USB iPhone 工具中断时也会显示该选择器。[主窗口状态](../src/renderer/main/store/index.ts)中的 `overviewTarget` 记录概览选择，`toolDevice` 供 Android 和鸿蒙的共用工具使用。USB iPhone 工具直接读取概览选择。在概览中选中鸿蒙设备时，`selectOverviewTarget` 还会调用 `selectHarmonyTarget`。后者只更新鸿蒙选择 `harmonyTarget`，偏好文件沿用 `target` 键。

[多端投屏页](../src/renderer/main/components/devices/Devices.tsx)独立维护勾选列表。`mirrorTarget` 保存单个设备的偏好，不能用它推断当前勾选了哪些设备或哪些窗口正在投屏。各项选择的含义见[术语表](../GLOSSARY.md)。
