# Licia 函数包装与时序

## once 和 memoize

基线为 `4a4b2297`。主窗口与鸿蒙投屏窗口用 `once` 注册初始化回调，`Emitter` 也用它包装一次性监听器。共享存储的两个工厂以及自启动设置的 `wasOpenedAtLogin` 使用 `memoize`。本批依据公开声明、上游用例、调用点和基线黑盒结果重写两个深路径。

- `once` 在进入回调前关闭入口。首次执行期间的重入得到 undefined，首次执行抛错后再次调用也得到 undefined。成功结果按引用复用。
- `memoize` 按首参或自定义 hash 的结果转字符串取键。同一个包装器跨接收者共享缓存，每个新包装器有自己的可替换普通对象。命中以自有键判定，允许缓存 undefined。抛错可重试，重入按成功返回的先后写入。hash 或回调替换缓存时，本次写入仍归入口时的对象。
- 两个独立 TS 输入继续生成 CommonJS 和旧结构的回调类型。生成器对显式声明 `callMode: legacy` 的模块保留外层脚本的执行模式，使直接调用、原始值接收者和只读缓存的赋值遵循原来的行为。上游 MIT 文本、来源记录和既有测试保留，生成 notices 单独列出这两个模块。

macOS arm64，Node 22.22.3 的验证记录如下。

| 范围 | 结果 |
| --- | --- |
| 应用与上游回归 | `npm test` 的应用用例 1,647 项通过。Licia 常规与 fallback 各 606 项通过、4 项既有外部夹具 pending。独立生成的 fallback 另运行 `test/licia-call-caches.test.cjs`，7 项通过。 |
| 类型和入口 | 严格 TypeScript 消费样例通过深路径、Node、browser 和根类型入口。Node 深路径引用与索引一致。无头 Chrome 加载常规、fallback 的完整 browser 索引，分别核对引用、一次性调用及缓存结果。 |
| 构建与静态检查 | 三个 Vite 生产配置通过，生成的 main 和 renderer chunk 均含两个模块，preload 未引用。lint 与 i18n 通过。 |

独立审查发现的无效回调首次调用、工厂参数个数和缓存自有键判断均已修正。回退本批并运行 `npm run build:vendor` 可恢复两个旧输入。后续从鸿蒙查询的 `singleton` 开始验证同键请求共享、清理顺序和失败重试，再处理 FileStore 的延迟保存及公开时序接口。发行包的同源检查由发行批次跟进。

## singleton

上一批 [PR #223](https://github.com/MonsterXia/scrcpy-plus/pull/223) 已合入 `3c5fa51b006012af48d0160b71473d19d5cf7de1`。本批基线为 `79682cea`。鸿蒙 PID 名称查询按设备共享请求，WebView 查询自定义设备与 PID 的组合键，UiDriver 实例各自共享尚未结束的连接操作。

`singleton` 默认向 JSON.stringify 传入全部实参，自定义 hash 与业务回调均收到调用方接收者和参数。两个并发调用只在同一包装器、同一缓存、同键下共享返回的 Promise。保留可枚举、可预填和可替换的普通对象 `.cache`。同步抛错可立即重试，异步成功与拒绝均在返回的 Promise 结束前清理所属条目。

基线有两个可复现的例外：同键同步重入时内层操作结束可误删外层请求；自定义 hash 返回 `__proto__` 时重复调用不能共享。新实现只在条目仍属于当前 Promise 时删除，并将该特殊键存为自有属性。专项在旧版分别复现、在新版通过。独立审查还指出初版遗漏了公开缓存，已恢复并覆盖 hash 执行时更换缓存和预填 falsy 值。

macOS arm64 定向运行本模块、WebView、UiDriver 命令及连接用例共 59 项通过。隔离 fallback 运行本模块的 5 项回归通过。严格 TS 消费样例覆盖深路径、Node、browser 和根类型的泛型保留；Node 与无头 Chrome 核对深路径和索引引用，Chrome 同时覆盖常规与 fallback。三个 Vite 生产配置通过，仅 main 的生成 chunk 包含 singleton。lint 与 i18n 通过。本批验证使用模拟操作和连接。回退本批并重建 vendor 可恢复原模块。下一批处理文件存储延迟保存和 throttle 的公开调用行为。

## debounce、throttle、delay 和 sleep

上一批 [PR #239](https://github.com/MonsterXia/scrcpy-plus/pull/239) 已合入 `509a85e421f7af5022bd785d1fdc014c2b386dd4`。当前基线 `34c194dc` 的 FileStore 用 debounce 延迟写盘，生产构建可在 main 中追到该模块。同期主干已将 UiDriver 的 sleep 改为 Node 定时器。按当前调用图，throttle、delay 和 sleep 仍是 Licia 公开深路径，三个 Vite 配置的生成 chunk 均未引用它们。

- debounce 保存最后一次调用的接收者和参数，等待完整静默间隔；throttle 在间隔结束时执行第一组参数。两者都在进入回调前清空当前定时器，因此回调同步重入可安排下一次执行，回调抛错也能再次调度。保留 debounce 旧 JS 的第三个运行时参数及原先只接收两个参数的类型。
- delay 在运行时返回宿主的可取消句柄，回调的显式接收者是 null，旧声明仍为 void。sleep 返回独立 Promise，按定时器到期顺序完成。

macOS arm64 验证涵盖 FileStore 真实临时 profile 写盘、确定性定时器及上游常规与 fallback。5 项专项在隔离 fallback 上也通过。严格 TS 消费样例、Node 深路径与索引引用、无头 Chrome 的两种完整 browser 索引、lint/i18n、三个 Vite 生产构建通过。独立核对了数值及对象句柄、第三参、重入、抛错与接收者，并恢复旧脚本到期后向 clearTimeout 传 null 的行为。全量应用测试因依赖克隆缺少主干刚加入的 Prettier 2.8.8 首轮失败，按锁文件补齐后通过。回退本批并运行 `npm run build:vendor` 可恢复四个旧输入。下一组按实际依赖处理参数包装与迭代回调适配。

## className、escape、fileSize 和 toNum

基线 `ab0aa5e5`。保留四个 `licia/*` 深入口、Node/browser 索引及公开声明；从实际调用方的输入和兼容测试独立实现：

- `className` 组合组件的 class 标记，保留顺序、嵌套组的空段和类数组标志对象的索引遍历；不修剪也不去重。继续使用 Licia 的数组识别 fallback。
- `escape` 转义投屏和应用列表等位置拼入 HTML 的六种字符。不改变实体拼写，保留 `unescape` 读取的原有运行时映射。
- `fileSize` 为概览、进程和截图格式化二进制字节单位，亦保留反向解析和旧边界行为（包括超出单位范围的数值结果）。
- `toNum` 用于 HDC 参数和设置等，保留数值及对象的历史转换规则，含负零、对象 `valueOf` 的接收者以及默认 primitive hint。

Windows x64 / Node 22.21.1 上，9 项新增契约在基线和候选均通过。独立审查发现初版绕过了数组识别 fallback，已修复，并以隔离浏览器 bundle 在缺少 `Array.isArray` 时验证真实数组和带数组标签的类数组。这四个模块及 `unescape` 的上游用例在生产和隔离 fallback 各 7/7 通过。保留原上游测试与许可。回退本批并重建 vendor 可恢复四个旧输入；本批不涉及安装制品或 UI 实窗验收。

## 集合、回调、对象赋值和路径（30 项）

基线 `236b88be`。桌面端直接调用 `contain each defaults filter find isEmpty map noop castPath strTpl rpad toStr`，其余模块覆盖这些入口的运行时依赖与公开深路径。按使用方、旧声明和常规／fallback 行为分为四组：

| 分组 | 模块 | 兼容边界 |
| --- | --- | --- |
| 集合与键 | `isArr has keys allKeys values each map filter find findKey findIdx isEmpty contain` | 原生数组识别和键枚举可用时保留原函数引用，缺失或强制 fallback 时使用旧替代语义；保留稀疏槽、继承索引、回调三参数、快照长度、有序键和反向搜索。 |
| 回调与匹配 | `identity noop optimizeCb safeCb matcher isMatch` | 保留绑定接收者和参数个数、属性及条件简写，以及自有条件快照和目标属性存在性检查。 |
| 对象赋值 | `createAssigner defaults extend extendOwn` | 分别保留继承键／自有键和仅填 undefined 的规则。由 `callMode: legacy` 保留只读属性写入及 setter 异常的旧语义，不改合法输入边界。 |
| 属性路径与字符串 | `property safeGet castPath toStr strTpl rpad repeat` | 保留字面键优先、引号转义、空段、路径数组消费、模板规则及补齐与重复的边界；`castPath` 保留原语法来源说明。 |

本批只替换 30 个旧 JS 输入，累计 109 个 TS 和 347 个旧 JS。Licia 构建为 TS 输出注入同一 `LICIA_TEST` 构建时布尔值，不向运行期引入全局变量。保留包的深路径、Node/browser 索引、上游测试和 notices。

Windows x64 / Node 22.21.1：11 项新增行为契约在旧实现和候选上通过，同时新增一个构建时 flag 单测。隔离构建的常规和 fallback 分别与基线对照 10,376 个结果或异常；两种构建各生成 917 份 JS/声明，只有这 30 项对应的 60 份文件变化。Node 入口引用相同，browser 生成索引含全部 30 项；隔离浏览器 bundle 验证缺少原生函数时的两条 fallback。严格 TypeScript 消费验证 30 项与旧声明双向兼容，并检查根、Node、browser 入口。

本批 30 个模块的上游定向用例在两种模式各 43/43 通过。最终 Windows `npm test` 应用 1790 通过、6 个平台跳过，Licia 常规和 fallback 各 606 通过、4 个外部夹具待测。main、preload、renderer 三项生产构建与 lint/i18n 通过。独立审查复核了观察顺序、非严格写入、双模式回退及带或不带 `.js` 的类型入口，无阻塞项。

回退本批并重建 vendor 可恢复旧实现；下一批可继续处理已定位的日期格式、设置存储和键盘事件依赖。未做真实设备、Electron 实窗或安装包验收。

## 日期、文本、集合和运行时辅助函数（29 项）

本批基于远端 `master` 的 `8ab7c681`（PR #268 已合入）。只替换下列 29 个旧输入；本批源码为 138 个 TypeScript、318 个旧 JavaScript，公开模块总数仍为 456。保留 MIT 声明、原始来源清单和上游测试。

| 分组 | 模块 | 主要兼容边界 |
| --- | --- | --- |
| 日期和文本 | `dateFormat lpad splitCase upperFirst lowerCase camelCase kebabCase` | 日期别名、可替换的区域名表、UTC/GMT、引号字面量、时区和毫秒舍入；大小写、缩写切分和左补齐不改用语义不同的原生方法。 |
| 集合和回调 | `toArr toBool findLastIdx unique restArgs mergeArr` | 保留反向访问、数组洞和继承索引访问、去重保留最后一项、回调接收者、偏移与参数数组，以及合并的非严格赋值。 |
| 原型、宿主和序列化 | `getProto create inherits clone invert freeze isNaN isBuffer type isBlob isFile isEl root isMiniProgram uniqId stringify` | 保留原型和冻结 fallback、宿主识别、可观察的类型标签以及只把祖先引用标记为循环的 JSON 输出。 |

Windows x64 / Node 22.21.1：新增 11 项契约在旧实现及本批通过。上游定向 Node 用例 26 个模块，在常规与 fallback 各 39 项通过。两套隔离构建分别与旧版对照 3,945 组输出或异常；每套均保留 917 份生成文件，仅这 29 个模块对应的 58 份有变化。严格 TypeScript 检查了新旧声明的双向可赋值性，以及深路径（含 `.js`）、根、Node 和 browser 入口。Chrome 无头模式用真实 DOM、Blob 和 File 跑过两套浏览器用例；VM 另验证了宿主切换与缺少原生能力时的 fallback。

完整 Windows `npm test`：应用 1,801 项通过、6 项平台跳过；Licia 常规和 fallback 各 606 项通过，4 项既有外部夹具待测。lint/i18n 与 main、preload、renderer 的生产构建通过。未做真机、Electron 实窗及安装包验收。回退本批并重新构建 vendor 可恢复旧实现。 独立审查发现的两处兼容差异已补上基线回归：覆写日期方法时保留各字段的强制转换顺序，对象式数组传入字符串索引时按数值推进去重扫描。

### 全量重写的剩余工作

以远端 `master` 中 `vendor/packages/licia/src/` 的同名 `.js`/`.ts` 输入为准。每批记录实际替换名单、公开类型和环境索引、上游测试与新增的兼容证据，合入后重新计数。产物、扩展名替换、删除公开入口均不能算作重写。下一批优先处理应用仍引用的存储、事件和日志辅助模块：`Store` / `FileStore`、`Class` / `SingleEmitter`、`Logger` / `Enum`；然后处理 URL、键盘、浏览器和二进制等其余应用依赖。继续按依赖清理其他公开模块，包括仅 Node、浏览器、小程序或需外部夹具的模块；后者必须单列验证边界，不以 Node 测试跳过计为通过。

## 存储、日志和类构造（6 项）

本批基于远端 `master` 的 `e78338a1`（PR #269 已合入），替换 `Class`、`Store`、`FileStore`、`Enum`、`Logger` 和 `SingleEmitter`。本批源码为 144 个已重写输入、312 个旧输入，总数仍为 456。主进程直接使用 `Store` 和 `FileStore`，共享日志使用 `Logger`，`Class` 仍支撑 `Emitter` 等已迁移和旧实现。

- `Class` 使用普通可调用构造器，保留初始化器返回值、原型、父类调用、静态／实例方法安装和小程序回退。名称只作显示元数据，不再作为代码求值。不允许动态代码的 CSP 下，合法构造器名现在也能保留；不支持 Unicode 属性转义的宿主用区段表校验名称，不能定义名称的宿主继续保留构造器回退名。这一变更仅针对 `Class` 深路径，不代表整个浏览器入口不使用动态代码。
- `Store` 保留按键通知的时序、旧值、数据引用和可覆盖的 `save`；`FileStore` 保留读取失败时的默认值、300ms 去抖和空数据删除。`FileStore` 仍是 Node 专用入口。
- `Logger` 保留先发 `all` 再按阈值分发、事件参数副本与格式器接收者，以及字符串 `TRACE` 对零阈值的历史差异。`Enum` 保留成员和大小的冻结语义；`SingleEmitter` 保留可混入接口与监听器快照。

Windows x64 / Node 22.21.1：旧版通过六项兼容契约，本批生产及隔离 fallback 各通过八项（含禁用动态编译、不支持 Unicode 属性转义的宿主模拟）。上游定向各 16 项通过；全量 `npm test` 应用 1,809 项通过、6 项平台跳过；Licia 两种模式各 606 项通过、4 项既有外部夹具待测。两代公开类型的构造器和实例均可双向赋值，fallback 构建保留 917 份输出，仅上述六个模块对应的 12 份产物变化。Chrome 深路径验证了严格 CSP 下的构造和命名。三个生产构建及 lint/i18n 通过；未做真机或安装包验收。

下一批按应用依赖继续迁移 `Url` / `getUrlParam`、`hotkey` / `keyCode`、`fullscreen` / `ResizeSensor` 等，其余公开深路径继续列为未完成。回退本批后重新构建 vendor 可恢复六个旧输入。


## URL、输入、浏览器能力和运行时（18 项）

基线是已合入 PR #270 的远端 `master`（`e6fbabf8`，144 个 TS、312 个旧 JS）。只替换下列 18 项，保留 456 个历史模块、公开声明、环境索引、上游测试和 MIT 来源。

| 分组 | 模块 | 兼容范围 |
| --- | --- | --- |
| URL | `Url getUrlParam` | 相对引用、缺省端口、路径关系、重复查询参数、可写字段和序列化。 |
| 输入与 DOM 事件 | `hotkey keyCode Select delegate` | 键码别名、旧宿主事件绑定路径、监听顺序、作用域以及事件清理。 |
| 浏览器能力 | `fullscreen ResizeSensor prefix Blob` | 功能识别、供应商前缀、构造形态和监听器回收；强制 fallback 仍走滚动式尺寸探测。 |
| 运行时与编码 | `uuid randomBytes random getPort types utf8 ucs2 some` | 随机源优先级、端口句柄关闭、无效 Unicode、稀疏输入及类型专用入口。 |

本批共增加 38 项定向用例，在 Windows 上的常规和隔离 fallback 产物均通过；其中键盘和事件行为另在真实无头 Chrome 做了定向验证。URL 组做了 3,234 组行为对照，UTF-8/UCS-2 做了 282,144 组对照。隔离 fallback 的 917 个 JS/声明文件清单不变，差异限于本批模块；独立审查发现 Vite/Rollup 会把原先的裸 `require` 别名改写成会抛错的加载器。定向测试重现后，改用 Node 内建加载器及旧版 CommonJS 模块回退；仅在旧 Node bundle 缺少这些加载路径时保留原有晚绑定查找。Vite CommonJS 产物和禁用动态代码生成的浏览器环境均补齐回归。未做真机、Electron 实窗或安装包验收。

`node script/licia-migration-status.mjs --ref scrcpy-plus/master --json` 从原始来源清单核对每个模块是否恰好有一个实现；省略 `--ref` 时只统计工作树。每个后续批次在合入后以远端计数为准。应用及本地包中直接和递归可解析的字面深路径，下一批优先收尾 `query`、`pluck`、`I18n`、`fuzzySearch`、`levenshtein`；非应用依赖的全部历史公开模块仍在迁移范围内。回退本批并重建 vendor 可恢复旧实现。


## 查询、集合、翻译与搜索（24 项）

| 分组 | 替换的输入 | 保留的行为 |
| --- | --- | --- |
| 查询与链接 | `query isAbsoluteUrl isUrl sameOrigin fileUrl extractUrls linkify isEmail` | 不把 `+` 当空格；保留重复键、裸键、端口和 URL 提取顺序；`isEmail` 仍是非锚定启发式匹配。 |
| 集合 | `compact concat difference intersect union flatten every reject reduce reduceRight mapObj pluck size` | 保留稀疏槽、继承索引、键快照、严格成员比较及首末项顺序；`flatten` 仍递归展开，`pluck` 区分路径与字面键。 |
| 翻译与搜索 | `I18n fuzzySearch levenshtein` | 缺失翻译返回空串，不自动跨语言回退；保留同分搜索顺序和原始记录引用，距离按 UTF-16 码元计算。 |

独立审查发现旧宿主缺少 `Object.create` 时链接提取与替换会失败；改用保留末次匹配的去重算法，并加入关闭该宿主能力的专项回归。24 项合并候选的 35 个定向测试和 28 个上游 Node 用例在常规及隔离 fallback 各自通过。两套构建各有 917 个同名 JS/声明，变化仅限于本批的 48 个文件。`src`、`script` 和本地 vendor 包的 54 个字面深路径、递归解析得到的 139 个模块均使用 TypeScript 输入；动态路径不在该扫描范围，全部 456 个公开模块的迁移仍未完成。未做真机、安装包和 Electron 实窗验收。回退本批并重建 vendor 可恢复 24 个旧输入。



## 数值、文本和排序（49 项）

| 分组 | 替换的输入 | 保留的行为 |
| --- | --- | --- |
| 数值 | `average max min sum precision toInt clamp isClose isEven isOdd isInt isFinite isNumeric isPrime fibonacci gcd isLeapYear ordinal range` | 保留窄类型强制转换、舍入与边界、无效范围、稀疏数组和可观察回调顺序。 |
| 文本 | `capitalize upperCase ltrim rtrim centerAlign pad dotCase spaceCase snakeCase pascalCase indent stripIndent stripBom stripNum escapeRegExp escapeJsStr replaceAll` | 保留大小写、历史空白和控制字符边界，以及替换串和回调语义。 |
| 排序 | `binarySearch bubbleSort heapSort insertionSort mergeSort naturalSort quickSort selectionSort shellSort sortBy sortKeys isSorted swap` | 保留稀疏数组、原位/拷贝、默认比较器、比较次序和同分顺序。 |

各子组的原有定向用例在常规与 fallback 构建分别通过 24、19、16 项。各子组在两种模式分别与旧版做了 28,006、11,928、41,372 组行为对照，保留公开声明和运行时索引。未做真实设备、Electron 实窗或安装包验证；撤回本批并重建 vendor 可恢复旧实现。后续继续浏览器能力和 DOM 批次、编解码和异步函数、数据结构及 Node 工具。

独立审查复现了三类旧契约差异：快速排序的递归失效行为、没有原生 reduce 时的数字折叠，以及替换方法读取得先于模式计算。已补对应回归，不修改应用调用端。


## 浏览器能力与 DOM（25 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 浏览器能力 | `cssPriority cssSupports dpr isDarkMode isRetina isShadowRoot loadCss loadJs meta orientation prefetch` | 窗口和媒体查询、资源加载、供应商前缀与清理。 |
| DOM 与宿主 | `container css Delegator detectBrowser emulateTouch evalCss html isMobile MediaQuery morphDom MutationObserver scrollTo selector trigger` | 保留构造与挂载行为、事件顺序、DOM 节点身份与监测器回退；container 仍为 Node-only。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。隔离的 VM/jsdom 两种构建均通过 20 项；此前隔离集成在真实无头 Chrome 两种模式各通过 61 项上游用例。container 的 Linux 采样仅使用替身。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查发现只读宿主属性会让 CSS 探测和 XHR 预取提前抛错。已保留宽松赋值并以只读替身覆盖两条分支。


## 异步函数与字节工具（30 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 字节和校验 | `atob btoa convertBase crc1 crc16 crc32 crc8 fnv1a strHash vlq` | 保留原生或软件 Base64、校验种子／有符号结果和编码边界。 |
| 函数与异步 | `after before callbackify compose curry hookFn negate parallel partial pipe promisify through times toAsync tryIt universalify use waitUntil waterfall wrap` | 保留接收者、求值顺序、流式组合、错误传播以及回调时机。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查补齐了 use 依赖求值早于读取回调 apply 的兼容约定。

组合复审核对了 times/parallel 的只读索引行为，以及 waitUntil 缺省参数不会读取继承索引。


## 对象、集合与数据结构（37 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 对象与集合 | `arrToMap combine defined fill intersectRange isJson isPromise isStream isTypedArr methods omit pairs pick remove` | 稀疏项、属性快照、宽松写入与运行时类型判定。 |
| 数据结构 | `BloomFilter Caseless HashTable Heap LinkedList Lru PriorityQueue PseudoMap Queue QuickLru Stack Trie Wrr` | 保留缓存回收、比较顺序、无 Map 回退和 Class 继承。 |
| 对象算法 | `cloneDeep extendDeep freezeDeep isCyclic isEqual jsonClone invariant safeDel safeSet topoSort` | 保持共享引用、循环检测、拓扑次序和历史路径约束；不改变历史的信任边界，不用于不可信路径。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查补齐了对象装配器的宽松属性写入、pairs 的稀疏结果、默认参数对继承索引的处理和 HashTable 建桶时的偏移读取。


## 扩展文本、时间和 Node I/O（36 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 扩展文本 | `abbrev deburr durationFormat format fraction highlight isFullWidth longest ms normalizePhone slugify stripAnsi stripCmt stripColor stripHtmlTag strWidth tildify truncate unescape wordWrap` | 保留 Unicode、宽度、格式化、标记和文本边界。 |
| Node I/O | `isDir isDocker isPortFree isRelative isRunning mkdir rmdir shebang` | 保留进程探针、句柄释放、回调和错误分类。 |
| 时间和队列 | `cmpVersion nextTick now perfNow raf ric timeAgo timeTaken` | 保留原生入口引用、时钟顺序、宿主调度和手动测试标记。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查保留了 deburr 在没有 Object.keys 时加载，以及 mkdir.sync 的历史函数形参数量。


## 平台、存储和网络（26 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 浏览器网络 | `ajax fetch jsonp normalizeHeader Socket isIp` | 保留请求、回调、状态转换和宿主回退；替身测试不使用外部网络。 |
| 存储 | `FileBlobStore LocalStore SessionStore ReduceStore safeStorage memStorage cookie rmCookie JsonTransformer` | 保留同步与异步存储、隔离的临时目录及宿主回退。 |
| 跨平台 | `cgroup fs isNative kill lazyImport lazyRequire cacheRequire delRequireCache open openFile uncaught` | 保留进程、打开器、动态加载及异常钩子约定；涉及外部安装的历史用例沿用排除规则。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查补齐了 Ajax 内容类型读取顺序、XHR 异常响应头以及不具备 Reflect.construct 的懒加载回退；三个修正均以可重复的本地合成夹具验证。


## 格式、命令行与资源编解码（30 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 资源编解码 | `unzip zip md5 sha1 rc4 dataView compressImg mime fileType morse` | 保留旧格式和算法兼容，不把旧散列或加密算法视作安全机制。 |
| 格式与命令行 | `cliHelp parseArgs ini sizeof splitPath table template moment toDate Validator` | 保留公开解析、格式化与选项约定。 |
| 颜色与浏览器 | `Color hslToRgb rgbToHsl randomColor ansiColor Tween easing theme notify parseHtml` | 保留颜色转换、缓动及浏览器对象生命周期；通知仅使用替身。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。三组分别在各自基线和候选的两个构建中通过定向契约。压缩与图片组在真实 Chrome 处理合成 PNG；颜色组的系统通知使用替身。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查复现缺少 Object.keys 或原生数组迭代方法的旧宿主回归。修正五个模块的键枚举、数组访问与闭合标签扫描，补八项隔离宿主回归。


## 基础类、运行时内省与宿主（28 项）

| 分组 | 替换的输入 | 兼容边界 |
| --- | --- | --- |
| 基础类 | `Benchmark Channel HeapSnapshot Promise Semaphore Trace Tracing` | 保留调度、队列和 Promise 的原生或 JS 回退。 |
| 运行时内省 | `bind debug define defineProp deprecate detectMocha evalJs extractBlockCmts fnArgs fnParams golangify stackTrace stringifyAll toSrc` | 保留注册、对象属性、调用包装和源码处理约定。 |
| 随机和宿主 | `randomId randomItem sample seedRandom shuffle workerize wx` | 保留随机数映射、Worker 消息与小程序宿主回退。 |

保留原来的 CommonJS 深路径、公开声明、环境索引、上游测试和 MIT 来源。原始外部网络和懒加载夹具仍保留 pending，先前批次以本地替身验证这些路径；真实微信小程序宿主仍未验收。未验证实际设备、Electron 实窗或安装包；不据此标记此类验收已完成。回退本批并重建 vendor 可恢复旧输入。

独立审查补齐了 Vite CommonJS 的 deprecate 原生加载、旧宿主缺少数组方法的兼容回退、Trace 可覆写的线程事件接口及历史参数个数。清单核对测试验证全部 456 个模块都有唯一 TS 输入、CommonJS 产物、声明和原上游测试。保留混合构建夹具供历史基线对照，不将其计入生产输入。


### 456 个历史深路径的整体验证

候选树 456 个 TS 输入、0 个旧 JS 输入。常规和 fallback 各保留相同的 917 个 JS／声明文件；Node 与 browser 的运行时和类型索引及根类型入口逐字节一致，456 个公开深路径的声明类型双向兼容。上游测试、来源清单、upstream 归档和 MIT 许可均未改动。

Windows 全量应用 2,230 通过、15 跳过；上游常规与 fallback 各 606 通过、4 个外部夹具 pending。最终集成的 128 项专项在两模式均通过，含真实无头 Chrome 的浏览器、DOM 与图片样本；main、preload、renderer 生产构建和 lint/i18n 通过。真实微信小程序、实际设备、安装和 Electron 实窗未验收；不发布版本。

正式统计只依据拉取后的远端 master：`node script/licia-migration-status.mjs --ref scrcpy-plus/master`。候选不计入合入进度。
