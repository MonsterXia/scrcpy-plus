# Licia 独立替换 · 平台、字符串与路径工具

窗口与存储使用的函数包装及其后续时序模块见[函数兼容记录](licia-functions.md)。

2026-12-01，基线 `87e36e54`，Licia 兼容版本 1.49.0。首批覆盖 456 个深路径中的 6 个，以及它们的 JS、声明生成和测试表执行。该批结束时，450 个模块仍以导入的 JS 为构建输入。后续五个模块的替换与本地验证见[字符串与路径](#字符串与路径)。整库重写和发行许可切换仍在进行。

## 本批替换

| 旧输入 `vendor/packages/licia/src/<名称>.js` | 新输入 | 保留的调用契约 |
| --- | --- | --- |
| `detectOs` | [detectOs.ts](../../vendor/packages/utilities/src/detectOs.ts) | 可选 UA，返回字符串。显式 UA 优先，在同时提供 DOM 与 Node 的环境中优先读浏览器 UA，空 UA 可回到 Node 平台。Windows Phone、Windows、Android、iOS、macOS、Linux 的重叠标记保持原有优先级。Node 的 `OSTYPE=msys/cygwin` 产生 `windows`。 |
| `isMac`、`isWindows` | 同名 TS | 导入时求值的布尔值。Node/Electron 使用无扩展名深路径，ESM 打包和资源脚本使用带 `.js` 的默认导入。 |
| `isBrowser`、`isNode` | 同名 TS | 分别检查 DOM 文档节点与 Node process 对象标签，两者在 Electron 可以同时为真。单独的 navigator 或普通 process shim 不足以判定宿主。 |
| `objToStr` | [objToStr.ts](../../vendor/packages/utilities/src/objToStr.ts) | 返回标准对象标签，支持 null、undefined、跨上下文对象及自定义标签。保留导入时获取的内建方法。 |

六个模块只相互引用。新 [TypeScript 编译入口](../../script/lib/utilities-typescript.mjs)从普通 TS 直接生成 ES5 CommonJS 和 `export =` 声明，并在输出替换前检查类型。现有 `npm ci`、`build:vendor`、开发监听、测试和 Vite 继续使用包根生成文件。两种测试模式都编译这六个 TS，fallback 另外打开旧模块的兼容分支。旧 JS 模块仍经 [Licia 生成器](../../script/lib/utilities-build.mjs) 提取依赖、声明、选择 Babel 转换；共享的环境索引与发布输出逻辑尚待独立替换。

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

- **历史资料**包括 `upstream/build.js`、`util.js`、`index.json`、`source-package.json`、`test.helper.tpl` 及 `upstream-package.json`。本批将测试模板的最后一个执行入口换为[本地测试表帮助器](../../script/lib/utilities-test-cases.cjs)，不再将模板插入临时测试文件。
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

## 字符串与路径

2026-12-02，从 `0a0c8667` 建立独立组件分支。按桌面、hdckit 和打包脚本的调用参数、已发布声明、上游公开用例以及该提交构建产物的返回值，实现以下五个同名 TS 深路径。五个旧 JS 输入可从基线恢复。来源哈希仍在 manifest，包内上游署名和 MIT 原文保留。这个候选共使用 11 个独立 TS 和 445 个遗留 JS 输入。

| 深路径 | 当前直接调用方 | 保留的行为 |
| --- | --- | --- |
| `normalizePath` | 资源准备脚本的 ESM 默认导入 | 每段混合的斜杠与反斜杠变为一个 `/`，保留首尾分隔符的位置、点段和其他文字。 |
| `startWith`、`endWith` | HDC 包名、进程和状态字段，桌面启动参数与打开文件检查 | 按 UTF-16 码元逐字区分大小写。空前后缀匹配任意字符串，过长的前后缀返回假。 |
| `isStrBlank` | HDC 原生程序路径选择 | 空串、ASCII 空格、U+0009 至 U+000D 可作空白。NBSP 和 BOM 是普通内容。 |
| `trim` | HDC shell 与 UITest 应答、HiLog 面板、renderer 工具 | 现代宿主默认移除两端的 JS 空白。缺少原生 trim 与 trimRight 时，左端仍移除 JS 空白，右端仅移除 ASCII 空白。显式字符串按 UTF-16 码元组成字符集，数组按完整元素匹配一个码元，空字符集保留原文。缺少原生字符串 trim 或数组 indexOf 时仍可运行。 |

### 基线与候选验证

在 macOS 27.2.1 arm64、Node 22.22.3 和 npm 10.9.8 上验证。基线先构建并通过四组边界场景和两种模式的 7 个上游用例。常规及 fallback 基线分别逐一比对 65,536 个 UTF-16 码元的空白判断和默认修剪，再用 14 种含空串、重叠文本、组合字符、分隔符与代理项的片段组成三段字符串，比较前缀、后缀、路径、字符集与数组修剪。每个模式 144,792 个结果与候选相同。

- `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund`，再运行 `npm run build:vendor`。基线的 917 个 JS 和声明输出中，907 个逐字节一致，包括 Node/browser 索引；另五份声明除空白外相同。严格 TypeScript 消费样例解析五个深路径和 `.js` 入口。`node script/audit-licia-inputs.mjs` 核对到应用直接使用其中四个，hdckit 使用 `trim`，工具脚本使用 `normalizePath`。
- `node --test test/licia-string-paths.test.cjs test/licia-platform.test.cjs test/vendor.test.cjs test/bundles.test.cjs test/hap-install.test.cjs` 通过 69/69，含关闭原生方法的浏览器环境回归。`node script/test-licia.mjs normalizePath startWith endWith isStrBlank trim` 及追加 `--fallback` 各通过 7/7。
- `npm test` 应用 1,619/1,619；两种 Licia 模式各 606 通过、4 个外部夹具 pending。`npm run lint`（含 i18n）通过。
- Vite 生产构建使用 `vite.main.ts`、`vite.preload.ts` 和 `vite.config.ts`。检查 `generateBundle` 中实际有渲染代码的模块，主进程包含 `endWith isStrBlank startWith trim`，renderer 包含 `endWith startWith trim`，preload 中五项均未出现。资源路径通过脚本同款 ESM 导入验证。

独立复核在同时禁用原生 trim 和 trimRight 时复现了候选多删右端 NBSP 的问题。补充的浏览器隔离用例已先在初版复现，再用修订版通过。分别开关两个方法，在四种组合中逐一核对全部 65,536 个 UTF-16 码元的左端和右端行为。常规及 fallback 两份基线的结果均与修订版一致。修订后重跑全量应用、两种 Licia 测试及 lint，结果同上。生成的 vendorNotices 在项目 MIT 条款下列出五个替换模块，并保留 Licia 的原始来源。

回退该组件提交并运行 `npm run build:vendor` 可恢复五个旧深路径。下一批按调用清单拆出桌面和 Luna 仍共用的集合工具。两平台安装包与 CLI tgz 的同源核对留在发行验收。

## 类型判断

从 `21dbe0fe` 的桌面 HDC 字符串分支、renderer 缓冲区与可选值处理追到三个直接入口 `isStr`、`isArrBuffer` 和 `isUndef`。本批按已发布声明、公开用例与基线运行结果独立实现同组的 21 个深路径。候选的 456 个输入中有 32 个 TS、424 个旧 JS。旧输入可从该基线恢复，原始哈希仍见 manifest，生成 notices 列入本批模块并保留上游 MIT 和提交号。

| 深路径 | 已核实的契约 |
| --- | --- |
| `isBool isNil isNull isObj isPrimitive isSymbol isUndef` | 原始布尔值和符号与其包装对象分开；null、undefined、bigint、函数及浏览器的 document.all 均按基线分类。 |
| `isArgs isArrBuffer isDate isMap isNum isRegExp isSet isStr isWeakMap isWeakSet` | 对象标签适用于跨 realm 值、包装数字和字符串，以及自定义标签。ArrayBuffer 与 typed array 分开。 |
| `isAsyncFn isFn isGeneratorFn isErr` | 函数标签覆盖普通、生成器及 async 函数；async generator 保留原判断结果。错误接受 Error、DOMException 标签及当前 realm 的 Error 原型链。 |

macOS arm64、Node 22.22.3 下从专用工作树复验：

- `npm run build:vendor` 成功。917 份 JS 和声明中，本批 21 份 JS 和 21 份声明有变化，其余 875 份逐字节一致。21 份声明除空白外与基线相同。严格 TS 消费样例经深路径、有扩展名默认导入、Node、browser 及根类型入口解析。
- 在 Node 加载两种构建的完整 390 项索引，核对本批导出与深路径的引用相同。在独立无头 Chrome 中分别加载基线与候选的完整 browser 索引，常规与 fallback 均有 432 个导出。两个模式分别比对 21 个判断在原始值、包装对象、内建对象、自定义标签及 document.all 上的返回值。
- `node --test test/licia-type-predicates.test.cjs test/licia-platform.test.cjs test/vendor.test.cjs` 通过 13/13。本批 21 个模块的上游 Node 用例在常规和 fallback 各通过 32/32。`npm test` 应用 1,628/1,628，两种 Licia 模式各 606 通过、4 个外部夹具 pending。`npm run lint` 含 i18n 通过。
- 三个 Vite 生产配置均构建成功。按生成 chunk 中的实际渲染代码计数，main 包含 `isArgs isFn isNum isObj isRegExp isStr isUndef`，renderer 包含 `isArgs isArrBuffer isDate isFn isNum isObj isStr isUndef`，preload 无本批模块。

回退本批并重新构建 vendor 即可恢复原有输入。下一批从集合遍历调用的数组识别、类数组长度和索引开始，核对原生方法及 fallback 分支。安装包和 CLI tgz 的同源输入仍在发行验收时复查。

类型判断已由 [#200](https://github.com/MonsterXia/scrcpy-plus/pull/200) 合入 `4ba18626905683bc984c77dc253b88a4783e755c`。非实现者独立重建两份提交，常规和 fallback 每种各对照 861 个结果或异常。最终 head `cfc80af6` 的 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46842315408) 测试通过，lint、WDA 和两项打包按普通 PR 条件跳过，Sourcery 因额度跳过，合入时没有待处理审查线程。

截图字节转换与后续编码深路径的调用、验证及回退见[编解码组件记录](licia-codecs.md)。

## 数组访问与分块

基线 `387701b9`。桌面应用列表直接调用 `chunk`，应用运行时依赖闭包还包含 `idxOf isArrLike last slice`，hdckit 通过内部依赖到达 `idxOf isArrLike slice`。`reverse` 由两个公开索引提供。按这些入口、原声明、公开用例及基线运行结果，独立实现六个深路径。在起始基线上累计 38 个 TS 和 418 个旧 JS。同步主干 `2e741df0` 后，合并候选共 46 个 TS 和 410 个旧 JS，同时包含 DOM 六项及函数包装两项。再同步 `58226997` 后，候选为 56 个 TS、400 个旧 JS，包含已合入的 DOM 入口及截图编码。

| 深路径 | 行为 |
| --- | --- |
| `isArrLike`、`idxOf`、`last` | 有长度的非空值可以包含小数或包装数字长度，函数被排除。索引查找沿用宿主 indexOf 的负起点、稀疏及继承索引语义。空输入的末项为 undefined。 |
| `slice`、`reverse` | 按升序读取源索引，复制为新数组，空槽成为显式 undefined。切片夹取起止位置并保留小数索引查找。 |
| `chunk` | 通过输入的 slice 方法创建分组，保留稀疏性。零宽采用默认值 1，负宽不产生分组，小数宽度原样传给 slice。 |

- macOS arm64、Node 22.22.3。单独从基线和候选重建常规及 fallback，每种均有 917 份输出，905 份逐字节一致。六份声明仅空白不同。严格 TS 消费样例检查深路径、带扩展名以及两种索引和根入口。
- Node 完整索引 390 项，无头 Chrome 的完整 browser 索引 432 项。两种模式分别比较 1,243 个数组与类数组场景结果，覆盖稀疏、边界、负数、小数和继承索引。生成 notices 含六项名称和原版 Licia 来源。
- `node --test test/licia-array-access.test.cjs test/licia-type-predicates.test.cjs test/vendor.test.cjs` 通过 14/14。六个模块的上游测试在两种模式各 9/9。`npm test` 应用 1,635/1,635，两种 Licia 模式各 606 通过、4 个既有外部夹具 pending。lint 与 i18n 通过。
- 生产构建内实际渲染的本批模块分别为 main 的 `idxOf isArrLike slice` 和 renderer 的 `chunk idxOf isArrLike last slice`，preload 无本批模块。

复核补充了 `reverse` 的类数组长度用例。带 valueOf 的长度在初版发生多次转换，可能少复制元素。修订后只转换一次，并保持从低索引到高索引的读取顺序。独立审查进一步复现了 slice 的边界转换顺序、chunk 的 slice getter 读取时机、零或负 BigInt 长度以及 reverse 对继承只读索引的赋值。修订后六项用例通过。reverse 复用主干的 `callMode: legacy` 元数据保留原 CommonJS 赋值语义，setter 抛出的异常仍向上传递。两份 browser 索引使用相同的打包配置比较。中途一次完整测试在 HDC 模拟握手处超时，单组 34/34 和后续完整复跑通过。

回退本批并重新构建 vendor 可恢复六个旧输入。后续按原生方法的可用性分别处理数组识别及其他集合遍历入口。

## 普通对象判断

对象检查分支起于数组批次 [#247](https://github.com/MonsterXia/scrcpy-plus/pull/247) 的合入提交 `50c3f8a7`。收尾时按主干 `23baf8da` 重新盘点，`has isArr keys` 已随 [#268](https://github.com/MonsterXia/scrcpy-plus/pull/268) 合入，`create getProto` 已随 [#269](https://github.com/MonsterXia/scrcpy-plus/pull/269) 合入。本批只替换余下的 `isPlainObj` 并补充它的 notices。该提交在此基础上有 163 个 TS 输入和 293 个旧 JS。

- 两种公开索引及深路径均提供 `isPlainObj(val: any): boolean`，包内 `extendDeep` 用它决定是否递归。构造器原型上的自有 `isPrototypeOf`、跨 realm 普通对象、空原型以及构造器 getter 的异常都沿用基线。常规与 fallback 各自使用当次构建的数组判断，因此自定义 Array 标签在两种模式下的结果不同。
- macOS arm64 从基线和候选分别生成常规与 fallback 包。两种模式各 917 份产物，915 份逐字节相同，仅本模块的 JS 和声明变化，声明只有空白差异。严格 TypeScript 消费样例覆盖深路径、带扩展名入口、Node、browser 和根类型。完整 Node 索引 390 项，独立无头 Chrome 加载 browser 索引 432 项，均与相应基线比对行为。
- `node --test test/licia-plain-object.test.cjs test/licia-type-predicates.test.cjs test/vendor.test.cjs` 通过 11/11；两种模式运行 `script/test-licia.mjs isPlainObj` 各通过 2/2。lint、i18n 和三个 Vite 生产配置通过，三者的最终 chunk 均未渲染本模块。回退本批后重新生成 vendor 即恢复旧 JS 输入。
