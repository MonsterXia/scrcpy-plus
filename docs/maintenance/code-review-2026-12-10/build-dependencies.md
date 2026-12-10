# 构建、发行与依赖审查 Runbook

基线 `428f31e9`。审查发现和原验收条件保留在各编号下。活动依赖的产品行为分别登记在[桌面专题](desktop.md)与[设备专题](devices.md)。

## BUILD-01 发行目录的生产依赖安装没有绑定仓库锁文件

- **P2 · 静态可复现性缺口。** CI 用根锁文件安装工具链。构建之后生成精简的发行 `package.json`，在 `dist` 单独执行 `npm install --omit=dev`，没有写入或强制使用匹配的受审锁文件。USB 包的间接依赖有版本范围，空发行目录和已留有本地锁的目录可能解析到不同树。本机既有 `dist/package-lock.json` 的四个相关包与根锁一致，未观察到已发布制品不一致。[打包依赖输入](../../../script/lib/desktop-distribution.mjs#L22-L29)、[二次安装](../../../script/build.mjs#L62-L66)、[CI 根安装](../../../.github/actions/release-node/action.yml#L17-L19)
- **处理与验收。** 发行输入包含匹配精简清单的受审锁文件，使用基于锁文件的安装。比较清洁与保留构建目录的依赖树、USB 原生绑定加载和许可证生成结果，在 macOS arm64 和 Windows x64 验证。

## BUILD-02 安装版更新验收仍固定旧版 Harmony 安装器

- **P2 · 已知验收缺口，复核仍存在。** 现有工作流与验收脚本仍固定 1.0.1、1.0.2，还要求 1.0.2 对实际发行源返回没有更新。正常发布新版本后，这个条件不能验证当前 Scrcpy Plus 的更新链。此前维护已记录旧基线无法覆盖当前制品，本轮核对后保留为待补验收。[手动工作流](../../../.github/workflows/update-acceptance.yml#L17-L81)、[旧安装检查](../../../script/check-packaged-update.mjs#L63-L100)、[历史记录](../v1.0.5-ui-completion.md#L71)
- **处理与验收。** 安装器、通道及期望版本由同次发行输入指定，从 Windows x64 与 macOS arm64 安装版验证升级、Beta、拒绝降级、离线和取消。保留历史脚本输出作为历史证据。

## BUILD-03 Tango 增量重构建保留已删除源码的 JavaScript

- **P3 · 隔离构建样本复现。** 构建脚本覆盖生成的 JS，没有根据当前源文件清除过期输出。在隔离目录用实际构建脚本编译一个模块，移除源码再构建，返回成功且上次的 JS 仍可解析。开发或缓存构建因而可能通过旧导入，干净构建则失败。[Tango 输出循环](../../../script/build-tango.mjs#L14-L22)
- **处理与验收。** 记录并删除失去源码映射的生成 JS，保留跟踪的声明文件。测试删除、重命名、冷启动和已有产物目录的依赖解析一致。

## BUILD-04 应用 TypeScript 检查在审查基线失败

- **P2 · 本机命令确认。** `npx --no-install tsc --noEmit --ignoreDeprecations 6.0` 退出 2，共 11 条诊断。桌面三入口可正常转译构建，当前检查结果仍不能作为应用类型契约通过的证据。Vite 配置的单独 CI 检查针对 `tsconfig.node.json`。[应用类型配置](../../../tsconfig.json)、[Vite CI 检查](../../../.github/workflows/vite-contracts.yml#L29-L35)

  | 诊断 | 位置 | 数量 |
  | --- | --- | --- |
  | TS2554，事件监听器调用的参数个数不匹配 | [Android ADB 连接器](../../../src/main/lib/devices/androidServer.ts#L21) | 1 |
  | TS2322，重试状态的布尔类型收窄错误 | [HarmonyOS 捕获驱动](../../../src/main/lib/hdc/captureDriver.ts#L171) | 1 |
  | TS2339、TS2345，原生资源列表和条目类型推断为 `never` | [原生视频](../../../src/main/lib/hdc/nativeVideo.ts#L369)、[资源枚举](../../../src/main/lib/hdc/nativeVideoResources.ts#L40) | 8 |
  | TS2345，进程行无法加入推断为 `never[]` 的集合 | [HarmonyOS 进程列表](../../../src/main/lib/hdc/processList.ts#L17) | 1 |

- **处理与验收。** 校正 API 类型和集合声明，保持已有行为。完整应用检查归零后接入 CI。另外为缺失类字段等 Tango 错误补受支持源码的检查或定向回归。重跑三入口和 CLI/MCP 构建，避免仅通过收窄检查范围消除诊断。

## 2026-12-10 修复交接

| 问题 | 实现 | 证据与待验收 |
| --- | --- | --- |
| BUILD-01 | 发行目录使用从仓库锁文件生成的生产依赖安装输入和 npm ci。 | macOS 完整构建和清洁目录离线安装通过，发行目录核对四个锁定的 USB 相关包。Windows 成品复验待执行。 |
| BUILD-02 | 新增 Scrcpy Plus 安装版更新验收工作流，按两次发行构建和稳定/Beta 期望参数检查。 | 工作流、附件完整性和模拟安装版控制通过本地检查。首次远端运行待验收。 |
| BUILD-03 | Tango 构建清理已删除源文件的生成 JS，保留跟踪的类型声明。 | 定向验证删除、重命名和冷暖构建一致。 |
| BUILD-04 | 修复基线 11 条应用类型诊断，新增 check:types 并接入 CI。 | 本机 npm run check:types 通过，远端 CI 待跑。 |
