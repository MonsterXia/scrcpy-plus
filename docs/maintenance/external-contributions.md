# 两批历史贡献的 MIT 授权边界

**2026-12-12，维护方确认已取得 [#87](https://github.com/MonsterXia/scrcpy-plus/pull/87) 和 [#109](https://github.com/MonsterXia/scrcpy-plus/pull/109) 两批原创贡献的 MIT 改授授权。** [根目录声明](../../NOTICE.md)及[随包声明](../../script/lib/vendor-notices.mjs)将这些原创贡献列入 [MIT](../../LICENSE) 范围，保留 `Zzzzzzzjk` 署名。这两批贡献无需再为改授而重写。

授权依据为维护方在本次迁移中的确认。仓内未附授权原件，也未独立核验原件。授权范围限于两批贡献中的原创部分，不扩展到混合文件中的其他来源、导入的依赖、截图中的第三方素材或 Echo 上游。既有版本按其随附条款处理。

## 提交对应关系

在 `94cc7ae0` 复核。GitHub 所列两个 PR 的合并提交与当前主干历史中的提交号不同。按各自分支顺序逐一比对，两组共七对提交的 Git 树对象逐对相同，两对合并提交的树对象也相同。该核对用于定位授权涉及的内容。

| PR | GitHub 合并提交 → 主干合并提交 | GitHub 原始提交 → 主干历史中的对应提交 |
| --- | --- | --- |
| #87 | `fb476c60` → `c1d1b189` | `eb1c5bcf` → `5dc17797`、`63d0fa45` → `d57b6b39`、`ebd6c6b3` → `91184973`、`d50c62fa` → `5a5852d3`、`0afafb56` → `bcadc50f` |
| #109 | `e9bb9429` → `382b3e3e` | `9bc6ee86` → `fc00e0c8`、`961921e4` → `5fa5a0f8` |

以下保留 `c1078a43` 的来源基线。七次提交均早于 `bd2aa676`，当时的根 `LICENSE` 均为 AGPL v3（blob `29ebfa54`），[首次集成说明](https://github.com/MonsterXia/scrcpy-plus/blob/5dc17797b1188d1dd6ed8d32219fe31023d2b8da/docs/scrcpy-plus/integration.md)也记录保留上游许可。

| 来源 | 在核查版本中可复验的留存 |
| --- | --- |
| [#87](https://github.com/MonsterXia/scrcpy-plus/pull/87) · `5dc17797` | 跨平台设备、窗口、界面、构建及测试，详见下表。手绘三屏图标 `MultiMirrorIcon.tsx` 的 blob 仍为 `f1e67276`，`Workspace.tsx` 仍引用它。`test/plus-arrange.test.cjs` 与 `.npmrc` 也保持原样。 |
| #87 · `d57b6b39`、`91184973`、`5a5852d3`、`bcadc50f` | `script/smoke-app.mjs` 仍有第一项的安装入口及清单检查、第四项的 Windows 环境处理。中间两项可见于[验证记录](../scrcpy-plus/evidence/upstream-sync-2026-11-05/verification.json)。旧 AirPlay 原生目录已移除。 |
| [#109](https://github.com/MonsterXia/scrcpy-plus/pull/109) · `fc00e0c8`、`5fa5a0f8` | 本机 ADB 发现、设备合并、活跃连接与自动化状态检查。`androidServer.ts` 第 49–58 行和 `automation/controller.ts` 第 105–106 行分别来自这两次提交。`test/android-local-server.test.cjs` 与第二次提交同版，其中两次共命中 42 行。 |

## 按路径复核

七次提交涉及 1,251 个不同路径。先单列下文的 1,037 个依赖路径和 118 个历史证据路径。余下 96 个路径中，84 个同名存在，71 个由 `git blame` 追到至少一行。下表按目录合并列出，花括号表示并列文件名。计数含空行，不能据此推定整份文件的权属。

| 范围 | 历史贡献留存的主要位置 |
| --- | --- |
| 设备与输入 | `src/main/lib/devices/{android,androidServer,index,ios-usbmux,media}.ts`。其中 `android.ts` 命中 246 行，含 USB 读写和发现逻辑。`ios-usbmux.ts` 命中 78 行，`media.ts` 命中 54 行，涉及 USB 查询、H.264 分帧及流量控制。另查 `src/main/automation/controller.ts`、`src/main/lib/{hdc/captureSessions,screencastPreparation}.ts`。 |
| 窗口和界面 | `src/main/window/{arrangeMirrors,mirrorLayout,nativeMirror}.ts`、`src/renderer/native-mirror/App.{tsx,module.scss}`、`src/renderer/main/components/devices/Devices.tsx`、同级 `workspace/{MultiMirrorIcon.tsx,Workspace.tsx,Workspace.module.scss}`。窗口与渲染端的 `nativeMirror.ts`、`App.tsx` 分别命中 122、100 行。另查 `src/common/types.ts` 和 `src/common/langs/{en-US,zh-CN}.json`（各 49 行）。 |
| 构建与检查 | `.github/actions/platform-toolchain/action.yml`、`.github/workflows/ci.yml`、`script/{build-tango,check-plus-ui,lib/android-server-build,lib/vendor-notices,smoke-app}.mjs`、`script/ui-preview/preload.cjs`。 |
| 测试 | `test/{android-local-server,android-server-build,automation-controller,build,plus-arrange,plus-devices,plus-mirror-modes,plus-native-renderer,plus-native-window,plus-usbmux,screencast-window-lifecycle,settings-page,target-refresh-order,target-refresh,workspace-navigation}.test.cjs`。其中 `plus-devices` 命中 374 行。 |
| 说明和记录 | `RUNBOOK.md`、`docs/{repository-guide,scrcpy-plus/integration}.md`、`.agents/skills/scrcpy-plus-project/references/architecture.md`。历史记录保留出处，改写现行说明时分开核对。 |

其余命中以接口、导入、配置、夹具或排版为主，逐段复核，避免按文件名整批归属。

- `src/main/window/{main,mergedMirrors,screencast}.ts`、`src/renderer/{main/App.tsx,main/store/index.ts,screencast/store.ts}`。
- `script/{build-platform-backends,build,platform-backend-resources}.mjs`、`.gitignore`、`.npmrc`、`package{,-lock}.json`、`README{,_ZH}.md`、`docs/build-guide.md`。
- `test/helpers/screencast-main.cjs`、`test/{network-targets,plus-merged-mirrors,plus-merged-renderer,screencast-layout,screencast-quality,settings-sync,target-parameters}.test.cjs`。两个 `plus-merged-*` 测试仅命中标点或空行。

## 分开处理的来源

用 `git ls-tree -r <提交> -- <目录>` 读取导入提交、旧基线及本轮主干，按导入时的相同路径比较 blob ID。表内只统计导入时已有的路径，后续新增文件另计。

| 来源与导入提交 | 原路径数 | `c1078a43` 原样 | `5756b8b7` 原样 |
| --- | ---: | ---: | ---: |
| [Tango](../../vendor/tango/SOURCE.json) · `5dc17797` | 794 | 752 | 751 |
| [scrcpy-server](android-delivery-audit.md) · `5dc17797` | 102 | 96 | 95 |
| `vendor/airplay` · `5dc17797` | 141 | 0 | 0 |
| `docs/scrcpy-plus/evidence/` · `bcadc50f` | 118 | 118 | 116 |

- Tango 和 scrcpy-server 的原路径仍在。分别保留各包 MIT 和服务端 Apache-2.0 材料，另核本仓改动和导入版本。`vendor/airplay` 的原路径均已移除。历史发行物按原版记录处理。
- 在 `5756b8b7`，与导入时一致的 116 个文件包括 82 张 PNG 和 34 份 JSON。[#364](https://github.com/MonsterXia/scrcpy-plus/pull/364) 更新了 `dev1/build.log` 和 `mac-local/build.log`。

### 旧版界面截图

2026-12-13，以 `f872aef9` 为基线，从 [证据目录](../scrcpy-plus/evidence/)移除 `bcadc50f` 导入的 82 张旧版界面截图。用 `git ls-tree -r` 比对两个提交的路径和 blob，删除前再用 `git hash-object` 核对工作区内容。82 个路径对应 68 个不同的 blob，仓内其他路径未发现相同副本。

首批清理时用 `git diff --name-status HEAD -- docs/scrcpy-plus/evidence` 核对删除清单，并逐文件核对保留内容与基线一致。79 份 JSON 均能解析，含导入时的 34 份。19 份日志、1 份 Markdown 和后续新增的 79 张 PNG 当时均保留。后续按[图像逐项复查结果](image-provenance.md)另移除其中 70 张工作台截图，保留 9 张模拟和状态设计图。

[鸿蒙工具提示](../scrcpy-plus/evidence/harmony-tool-hint-2026-11-05/verification.json)和[多端投屏导航](../scrcpy-plus/evidence/multi-mirror-navigation-2026-11-05/verification.json)的 `visualReview` 字段保留当时查阅的 5 个文件名。原图可在 [`bcadc50f` 的证据目录](https://github.com/MonsterXia/scrcpy-plus/tree/bcadc50ff79a41721f9bde7e54325f356e81c5aa/docs/scrcpy-plus/evidence)中按对应 JSON 所在目录查阅。

## 复验和处置

在仓库根目录用完整历史复核。对第一条命令列出的路径去重，排除上述依赖和证据目录，在 `c1078a43` 同名文件上执行第二条命令，按七个提交 ID 筛选。第三条命令可比对任一文件的历史 blob。

```sh
git log --no-merges --no-renames --format=%h --name-only --author=Zzzzzzzjk 2b1439ff..c1078a43
git blame --no-follow 10e6f7b9..c1078a43 -- src/main/lib/devices/android.ts
git rev-parse 5dc17797:src/renderer/main/components/workspace/MultiMirrorIcon.tsx c1078a43:src/renderer/main/components/workspace/MultiMirrorIcon.tsx
git rev-parse 'eb1c5bcf^{tree}' '5dc17797^{tree}'
```

第四条命令示范比对一对提交的树对象，需本地同时有两段历史。同名路径复核不能排除复制、拆分和改写。发行时仍要复核跨文件复用、构建输入和安装版中的第三方声明。其他上游来源见 [MIT 迁移记录](mit-migration.md)。
