# Echo 共享入口、工具及窗口样式重写

2026-12-12，在 Windows x64 上以 `bd2aa676` 为基线。[#358](https://github.com/MonsterXia/scrcpy-plus/pull/358) 已在 `c1078a43` 合入[来源核查](echo-asset-provenance.md#改动过的共享文件)列出的 7 个生产输入的独立实现及非运行时清理。基线中的两个原样入口已退出生产构建。该次合入保留原许可和历史署名。

随后核对另两处共享实现。更新器由 `30857ba2`、`3ba07002`、`7fe0e246` 等提交实现本项目的检查、取消、下载和安装逻辑。窗口尺寸监听在 `346f1781` 改为在提交后更新回调引用并在卸载时移除监听。对照导入源及[映射交集](echo-asset-provenance.md#改动过的共享文件)，仅保留通用接口和语法。依本轮自有实现授权补上 MIT 标识和随包路径，未改运行行为。上游来源仍在声明内，授权不延伸至历史快照。

## 实现依据

核查阶段读取旧文件和 Git 沿革，整理调用方所需的接口、初始化顺序和界面行为。主进程、渲染逻辑和样式由三个独立会话分别实现。各实现会话只收到行为要求，可查调用方、现有测试、主题数据和组件接口，未读取各自目标的旧实现或历史。集成时再与基线比对。下表列的是候选文件的 Git blob 短标识，可用 `git hash-object -- <文件>` 复核。

| 相对 `src/share/` 的文件 | 候选 blob | 保留的行为与边界 |
| --- | --- | --- |
| [main/index.ts](../../src/share/main/index.ts) | `87e60834` | 单实例锁、产品名及平台设置。在桌面打开窗口前依次初始化标题栏、语言、主题、IPC 和更新器。 |
| [main/lib/util.ts](../../src/share/main/lib/util.ts) | `e73800bf` | 开发与打包目录、资源和用户数据路径、系统主题、IPC 参数与文件选择。仅在应用根为 `app.asar` 时选择解包目录。 |
| [renderer/main.ts](../../src/share/renderer/main.ts) | `64ef95d2` | 设置平台类，开发模式才注册 F5 和 F12。 |
| [renderer/lib/util.ts](../../src/share/renderer/lib/util.ts) | `816bcbb4` | 通知跟随全屏容器，状态跨进程写入、文件拖入及剪贴板调用沿用现有接口。只复制视图所指字节。标题栏查询可重试，每次重新测量高度。 |
| [renderer/store/BaseStore.ts](../../src/share/renderer/store/BaseStore.ts) | `576cffe1` | 先订阅再读取偏好。主题和语言分别跟踪请求顺序，忽略迟到回复，保留 MobX 子类接口。 |
| [renderer/main.scss](../../src/share/renderer/main.scss) | `808fda17` | 从既有主题变量生成双份 CSS 属性，覆盖明暗主题、字体、窗口、滚动条、按钮、工具栏及菜单。 |
| [renderer/luna.scss](../../src/share/renderer/luna.scss) | `9cb19754` | 标题栏下方的覆盖层、通知换行、性能监视器和两套日志色阶。 |

七份文件各自标注 MIT。[桌面声明生成器](../../script/lib/vendor-notices.mjs)列明七条路径。实际生成文本中每条路径出现一次，保留 MIT 文本、Echo / surunzi 的 AGPL 记录和 electron-share 来源。该声明不扩大到整个 `src/share` 或其他材料。

## 复验

下文两轮全仓结果均来自拆分 PR 前的联合工作区，含独立提交的 [Windows 上的 Android 补丁复验修复](https://github.com/MonsterXia/scrcpy-plus/commit/451a983a2ad8e58b3c4187c03023fc4c9325ba6d)。该修复不属于 Echo 分支。分支单独运行的结果另记在 PR 验证栏。

使用 Node 24.24.0、锁定的 Vite 6.4.6 和 Electron 45。在隔离的基线导出中按锁文件安装依赖，构建本地 vendor 和 Tango，再覆盖候选输入。用独立临时索引读取基线，未暂存工作区。常规检出可直接执行下列检查。

```sh
node --test test/shared*.test.cjs test/desktop-lifecycle.test.cjs test/hap-drop.test.cjs test/screenshot-clipboard.test.cjs test/i18n*.test.cjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/eslint/bin/eslint.js "src/**/*.{ts,tsx}" script/audit-echo-assets.mjs script/lib/vendor-notices.mjs
node script/check-i18n.mjs
node script/check-luna-styles.mjs echo-rewrite
node script/audit-echo-assets.mjs --worktree
```

- 定向 152 项通过。新增 21 项分别覆盖[启动和路径](../../test/shared-main-bootstrap.test.cjs)、[渲染工具和竞态](../../test/shared-renderer-runtime.test.cjs)、[编译后的主题和控件](../../test/shared-window-styles.test.cjs)。类型、ESLint、国际化检查通过。当前检出刷新 18 个本地包的生成文件后，类型检查和 21 项新增测试也通过。
- 全仓 `node --test --test-concurrency=6 --test-timeout=75000 "test/*.test.cjs"` 共 2,922 项，2,897 项通过，25 项跳过，0 失败。首轮沙箱限制本机通信和文件链接。正常 Windows 权限下两项 WDA 测试还缺 `patch.exe`，将 Git 的 `usr/bin` 临时追加到测试进程的 PATH 后全量重跑通过。`node script/test-licia.mjs` 和 `node script/test-licia.mjs --fallback` 各通过 606 项，各 4 项待测。
- 界面对照使用同一版 Sass 编译基线与候选，按选择器展开后分别为 34 和 144 组。滚动条边框显式写出默认宽度 `medium`，其余最终声明值一致。Windows 隐藏窗口固定为 330 × 490，装入 Luna 通知样式与这两份样式，依次替换基线和候选。中文、英文 × 浅色、深色 × Windows、macOS 平台类共 8 组，每组 20 个元素的计算样式和位置尺寸相同。标题居中，长字符串通知未超宽。Luna 控件另跑双语和双主题 4 组均通过。macOS 平台类只验证 CSS，未运行原生 macOS。
- 三路 Vite 生产构建中，主进程、预加载、渲染分别有 17、4、30 个快照同路径模块贡献 JS。没有原样快照文件贡献 JS。45 个图标掩模、12 个品牌路径和默认图通过断言。工作区复核模式只对构建输入的变更重新计算 blob，提交后可移除 `--worktree` 在干净检出复验。

## 四份非运行时文件清理

2026-12-12，上一批重写后，工作区与两个上游快照的整文件匹配数从 6 减至 4。本批清理后为 **0**。下列旧路径相对 `src/share/`。

| 清理项 | 保留的能力和去向 |
| --- | --- |
| `README.md` | 移除旧子模块的占位说明。来源仍由 [vendor 清单](../../vendor/manifest.json) 和历史记录提供。[无子模块检出测试](../../test/vendor.test.cjs)直接核对主进程、渲染入口和 SVG。 |
| `renderer/types/vite-env.d.ts` | [应用 tsconfig](../../tsconfig.json)直接加载 `vite/client`。[渲染构建类型](../../src/renderer/build.d.ts)按 [Vite 注入值](../../vite.config.ts)从包元数据取产品名和版本的类型。 |
| `renderer/components/setting.module.scss` | 一并移除唯一导入方 `setting.tsx`。应用、脚本及测试均未导入该表单。 |
| `renderer/components/SettingPath.module.scss` | 一并移除唯一导入方 `SettingPath.tsx`。目录选择只由 Luna 验收调用，已在[测试夹具](../../test/fixtures/luna-styles/setting-path.tsx)按公开接口独立实现，使用[局部样式](../../test/fixtures/luna-styles/setting-path.css)。未修改桌面设置页的文件选择流程。 |

### 清理复验

- 在同一份 Windows x64 隔离导出中，以七份重写已应用、四份旧文件尚未清理的状态为对照。Node 24.24.0 和锁定的 Vite 6.4.6 先后执行三路 `build({ write: false })`。主进程 1、预加载 1、渲染 39 项输出的文件名和 SHA-256 全部相同。将每项写为 `<SHA-256>  <目标>/<文件名>`，目标为 `main`、`preload`、`renderer`，逐行排序并以 LF 结尾，两次清单 SHA-256 均为 `a3682b167d84a1d252265b22bc93b8727b0eb9d4d397d1f4280d6475f17c84b3`。
- `node script/audit-echo-assets.mjs --worktree` 核对 electron-share 62 个和 icon-share 137 个文件，未检出相同 Git blob。脚本现在会在发现原样快照时失败。`node script/check-luna-style-inputs.mjs` 同时检查 Rollup 模块与 Vite 跟踪的 CSS 导入，确认三个 Luna 包的样式仍在，目录选择夹具未进入生产构建。
- `node script/check-luna-styles.mjs cleanup` 在 Windows Electron 45 的中英文、浅深主题四组组合通过。模拟选择目录、取消及保留已选值，未复测 macOS 原生选择器。类型、ESLint、国际化及 127 项定向测试通过。
- 首次全仓检查发现一条测试用子目录 README 判断共享源码是否齐全。保留无子模块检查，改验两个入口和一个 SVG 后，按上节命令复跑全部 2,922 项，2,897 项通过，25 项跳过，0 失败。

## 后续与回退

整文件匹配为零不排除改写文件中存在历史片段。扫描还列出 `main/lib/updater.ts`、`renderer/lib/hooks.ts`，其已有改写及残留行见[基线追踪](echo-asset-provenance.md#改动过的共享文件)。标记和哈希都无法单独证明授权。

正式候选仍需核对品牌图案、原生交付物及同一发行提交的两平台安装包和声明。本轮没有执行安装包、升级或真机验收。单独回退清理时，同步恢复四份文件、两个组件、原类型入口、夹具和对应断言。若回退七份重写，也要恢复相应声明条目。没有新增数据格式或用户设置迁移。
