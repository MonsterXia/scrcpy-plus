# Licia 独立替换 · 平台判断与对象标签

2026-12-01，基线 `87e36e54`，Licia 兼容版本 1.49.0。首批覆盖 456 个深路径中的 6 个，以及它们的 JS、声明生成和测试表执行。剩余 450 个模块仍以导入的 JS 为构建输入。整库重写和发行许可切换仍在进行。

## 本批替换

| 旧输入 `vendor/packages/licia/src/<名称>.js` | 新输入 | 保留的调用契约 |
| --- | --- | --- |
| `detectOs` | [detectOs.ts](../../vendor/packages/licia/src/detectOs.ts) | 可选 UA，返回字符串。显式 UA 优先，在同时提供 DOM 与 Node 的环境中优先读浏览器 UA，空 UA 可回到 Node 平台。Windows Phone、Windows、Android、iOS、macOS、Linux 的重叠标记保持原有优先级。Node 的 `OSTYPE=msys/cygwin` 产生 `windows`。 |
| `isMac`、`isWindows` | 同名 TS | 导入时求值的布尔值。Node/Electron 使用无扩展名深路径，ESM 打包和资源脚本使用带 `.js` 的默认导入。 |
| `isBrowser`、`isNode` | 同名 TS | 分别检查 DOM 文档节点与 Node process 对象标签，两者在 Electron 可以同时为真。单独的 navigator 或普通 process shim 不足以判定宿主。 |
| `objToStr` | [objToStr.ts](../../vendor/packages/licia/src/objToStr.ts) | 返回标准对象标签，支持 null、undefined、跨上下文对象及自定义标签。保留导入时获取的内建方法。 |

六个模块只相互引用。新 [TypeScript 编译入口](../../script/lib/licia-typescript.mjs)从普通 TS 直接生成 ES5 CommonJS 和 `export =` 声明，并在输出替换前检查类型。现有 `npm ci`、`build:vendor`、开发监听、测试和 Vite 继续使用包根生成文件。两种测试模式都编译这六个 TS，fallback 另外打开旧模块的兼容分支。旧 JS 模块仍经 [Licia 生成器](../../script/lib/licia-build.mjs) 提取依赖、声明、选择 Babel 转换；共享的环境索引与发布输出逻辑尚待独立替换。

## 调用清单

运行 `npm run build:vendor` 后执行 `node script/audit-licia-inputs.mjs`。JSON 按调用方列出直接深路径、生成 JS 的相对依赖闭包和声明依赖闭包，同时列出两个完整环境索引。TS 中被转译擦除的导入只参与声明盘点。统计包括各锁版 Luna 自带的共享源码和可选包装，因此是源码可达范围；实际桌面产物还需按打包入口核对。

| 调用方 | 直接运行时模块 | 包内运行时闭包 |
| --- | ---: | ---: |
| 应用 `src/`（含共享代码） | 58 | 149 |
| 工具脚本与 Vite 配置 | 3 | 7 |
| hdckit 0.12.1 | 18 | 62 |
| luna-command-palette 0.3.1 | 25 | 99 |
| luna-data-grid 2.1.1 | 42 | 114 |
| luna-dom-viewer 1.8.4 | 32 | 106 |
| luna-drag-selector 0.1.0 | 20 | 91 |
| luna-icon-list 0.2.12 | 28 | 102 |
| luna-image-viewer 1.1.0 | 23 | 97 |
| luna-logcat 0.6.3 | 28 | 103 |
| luna-menu 0.2.0 | 19 | 91 |
| luna-modal 1.3.3 | 23 | 99 |
| luna-notification 0.3.3 | 22 | 95 |
| luna-performance-monitor 1.2.2 | 29 | 111 |
| luna-setting 2.0.2 | 31 | 96 |
| luna-split-pane 0.4.1 | 36 | 107 |
| luna-tab 0.4.3 | 20 | 92 |
| luna-toolbar 0.9.2 | 24 | 94 |
| luna-virtual-list 0.1.1 | 23 | 94 |

- 去重后共 114 个直接运行时模块，200 个运行时可达模块。另有 `types` 只在调用方声明闭包中出现。其余 255 个深路径仍是兼容包的一部分，逐个名称在报告的 `outsideCallerClosures`。Node 索引导出 390 项，browser 索引导出 432 项，两者经 `index.d.ts` 提供类型入口。
- `script/pack.mjs` 使用 `licia/isMac.js` 选择发布渠道，`script/resources.mjs` 使用 `isWindows.js` 和 `normalizePath.js` 选择并准备平台资源。诊断脚本 `script/check-capture-electron.cjs` 另有按前缀转发的 require，报告中的字面量统计不含动态转发。桌面菜单、更新器、共享偏好与每个 Luna 的平台适配仍走原深路径。
- hdckit 直接调用的 18 项为 `Emitter cmpVersion contain each filter fs getPort idxOf isNaN isStrBlank map singleton sleep startWith toNum toStr trim waitUntil`。只在进入 Licia 的依赖链后才到达本批对象和宿主判断。各 Luna 的同名共享源码按自身锁版计数。

## 来源和剩余工作

原始来源为 liriliri/licia `727cd1e5f92af3da75dc6c0767fd647d21aa5ec0`。归档 SHA-256 为 `38a03403636c785fbde86eac20cc5c9f3a908a61aba075d5199dceead6fa6170`。导入文件哈希与原 npm 发布文件哈希分别保留在 [manifest](../../vendor/manifest.json) 的 `importedFiles` 和 `publishedFiles`。六个旧 JS 输入可在基线提交恢复。从源码导入提交 `8a41b3c` 到本批基线，Licia 源模块、规则参考、生成器和 Node 测试驱动没有后续差异。

- **历史资料**包括 `upstream/build.js`、`util.js`、`index.json`、`source-package.json`、`test.helper.tpl` 及 `upstream-package.json`。本批将测试模板的最后一个执行入口换为[本地测试表帮助器](../../script/lib/licia-test-cases.cjs)，不再将模板插入临时测试文件。
- **仍在使用的上游材料**包括 450 个 JS 源模块及其类型片段、生成器中的适配规则和导入的原始测试。原包 LICENSE、作者、gitHead 与发行 notices 保留。本批独立源码按 [Scrcpy Plus MIT 文本](../../LICENSES/MIT.txt) 标注，桌面与 CLI 的现行声明仍适用。
- **下一批**可从工具脚本的 `normalizePath`、hdckit 的 `startWith`、`isStrBlank`、`trim` 及共享桌面的 `endWith` 开始，按报告复核依赖、可选参数和 fallback。其后按实际调用拆分事件、集合、存储与 DOM 工具。退出旧规则前还须覆盖仅由环境索引暴露的模块，复查生成 JS、全部声明及测试选择；目标 Windows/macOS 干净安装包和 CLI 输入图在发行收口时验证。

## 验证与回退

Windows x64，Node 22.21.1，npm 10.9.4。在独立检出使用 `npm ci --offline --ignore-scripts --no-audit --no-fund` 按锁文件安装，再运行以下检查。

| 检查 | 结果 |
| --- | --- |
| `npm run build:vendor` | 18 个本地包与 Tango 均从源码生成。与基线逐文件核对 458 个 JS、459 个声明。905 个产物字节一致，包括两个 JS 索引及三个声明索引；六个替换模块的 JS 和声明发生变化。六份声明除空白外与基线一致。 |
| 类型消费 | 严格 TS 消费示例同时解析六个深路径（含带扩展名的打包导入）、Node、browser 和根入口，验证布尔值、可选 UA 和字符串返回值。未对遗留依赖声明做全库语义检查。 |
| `node script/test-licia.mjs isBrowser isNode detectOs isMac isWindows objToStr`，再追加 `--fallback` | 生产和隔离兼容模式各 9/9。独立审查另在两版运行 43,264 组 UA、DOM、Node 和 shell 组合，结果一致。 |
| `node --test test/licia-platform.test.cjs test/vendor.test.cjs test/data-grid-height.test.cjs test/uitest-stream.test.cjs test/update-menu.test.cjs test/release-pack.test.cjs test/shared-preferences.test.cjs` | 42/42。覆盖 ESM 打包导入、共享平台名称、Luna、HDC、类型错误保留上次有效产物、混合源码及重复名称。审查发现的对象标签回归先复现，再验证导入后修改原型不会影响分类。 |
| Vite 生产构建，三个仓库配置 | 在 `generateBundle` 遍历 `chunk.modules`，按 `renderedLength > 0` 对包根 JS 去重。main 86 项，含全部六项；preload 0 项；renderer 182 项，含 `detectOs isBrowser isNode objToStr`。仅此类已渲染模块参与计数。 |
| `npm run lint`；`vendorNotices(process.cwd())` | ESLint、i18n 通过；生成 notices 同时含项目 MIT、liriliri 的 MIT 及 Licia 的上游提交。 |
| 本地 `npm test` 与两模式复跑 | 沙箱首次禁止本机回环；允许回环后应用回归 1,512 通过、5 跳过（对象标签新增用例另在上述 42 项中复验）。Licia 全套早期出现 `Semaphore/raf/throttle/waitUntil` 时序失败。最终在 Windows 提交 `75caa887` 上依次运行 `node script/test-licia.mjs` 与 `node script/test-licia.mjs --fallback`，各 606 通过、4 个外部夹具 pending。 |
| [PR #164](https://github.com/MonsterXia/scrcpy-plus/pull/164) 主干同步、独立复审及 CI | 实现提交 `49f0fc8b` 同步主干 `34bd4eb9` 后得到 `75caa887`，19 组调用清单相同。Windows 构建、HiLog 与平台交叉回归 26/26。[独立复审](https://github.com/MonsterXia/scrcpy-plus/pull/164#issuecomment-7316291561)确认两边维护记录和署名均保留。[Ubuntu CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46681273910/job/142762989490) 应用 1,520/1,520、Licia 两种模式各 606 通过、4 pending。 |

回退本批提交后运行 `npm run build:vendor` 即恢复原六个输入、测试帮助器与全部生成路径。此批只改变工具实现和构建输入，无持久化数据迁移。Windows 安装包、macOS 安装包及真机交互仍留待相应发行批次验收。
