# 任务 A 共享源码与 IPC 类型

2026-12-13 · [#360](https://github.com/MonsterXia/scrcpy-plus/issues/360) 已关闭，但 [#363 合入后的基线](https://github.com/MonsterXia/scrcpy-plus/commit/10fcf956cfa9c56514207d279e474036fed1626b) 仍有旧控件、三个空替身和旧类型。分支 `codex/mit-a-shared-source`，独立工作树 `838f/scrcpy-harmony`。实现和测试候选为 `6666360823814bcf564095de3bd629356e3bc578`。后续交接提交仅涉及文档和复验工具。

**本地实现与验证通过，尚未集成。** [62 项处置表](evidence/electron-share.tsv)按导入路径列出使用方、移除或替换依据。候选不再跟踪其中 11 个路径，另 51 个路径有本批或既往的替换记录。现有 `src/share` 共 66 个文件，含导入后新增的 15 项。未更改根许可、分发声明、IPC 权限或设备控制策略。

## 来源和适用范围

- `git ls-tree 2b1439ff -- src/share` 指向 [liriliri/electron-share 固定提交](https://github.com/liriliri/electron-share/tree/f9898acb070bbadb7d9b9ea2b72ec2e40c26e943)。按[上游核对步骤](echo-migration.md#两个外部-gitlink-的来源核对)重查 GitHub 提交及递归树。清单未截断，62 个 blob，根树 `f80d3edd705bd9666bb6c61e15a053c29a4ef64a` 等于 `git rev-parse 3d0720b:src/share`。路径中无 LICENSE 或 COPYING，快照文本未找到单独许可授予。
- [GitHub 的许可说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository#choosing-the-right-license)区分公开访问和许可授权。本批未获该快照的单独 MIT 改授。保留 [Echo / surunzi 的 AGPL 历史署名](../../script/lib/vendor-notices.mjs)、[原始修订](../../vendor/manifest.json)和[原版许可](../../LICENSES/AGPL-3.0.txt)。历史提交、旧制品和第三方材料沿用原有条款。若要重新分发原实现，仍需确认对应权利。
- 本项目有权授权的独立实现、测试及文档适用[根许可中的 MIT 条款](../../LICENSE)。未用源码重合度推断授权。桌面组合包仍为 AGPL-3.0。构建输入只证明本次编译范围，未检查发行包内的声明、资源或 ASAR。

## 控件与复制路径

基线 `git grep -n CopyButton 10fcf956 -- src test` 仅有控件定义和 `everyday-tools`、`layout-tree-keyboard`、`layout-workspace` 三个测试的空替身。检查 [Vite 别名和主进程入口](../../script/lib/desktop-vite.ts)、[页面懒加载](../../src/renderer/main.tsx)、转导出、测试加载器及动态导入，未见其他调用。旧文件的导入行可与其他 React 文件重合，下文另列。

| 使用方 | 保留的操作及验证 |
| --- | --- |
| [布局工作区](../../test/layout-workspace.test.cjs) | 复制原 XML、切换设备后阻止旧写入回退。 |
| [布局树](../../test/layout-tree-keyboard.test.cjs)、[属性详情](../../test/layout-detail.test.cjs) | 让原生按钮经 `copyPanelText` 调用[复制助手](../../src/share/renderer/lib/clipboard.ts)，拦截浏览器写入并检查实际 XPath 与原始属性值。小写 `copyButton()` 仅查询 DOM。 |
| [日常工具](../../test/everyday-tools.test.cjs)、[截图](../../test/screenshot-clipboard.test.cjs) | 保留截图解码、PNG 转换、等待写入、拒绝与过期设备反馈。测试使用模拟剪贴板。 |

候选的 `src`、`test` 已无旧模块或对应替身。历史审查表、来源表和审计脚本保留名称用于定位。日志页另有 `renderer/terminal/store.ts`，去掉署名后仅余导入和导出单例两条旧语句。当前唯一使用方是 [Terminal.tsx](../../src/share/renderer/terminal/components/Terminal.tsx)。本批移除转接文件，按[关于窗口](../../src/share/renderer/about/App.tsx)的做法在模块加载时创建一次 [BaseStore](../../src/share/renderer/store/BaseStore.ts)。语言与主题仍独立监听，重新渲染不创建新实例。

## 调用契约

核查者先从使用方整理签名，独立编写者只读取当前处理器、预加载、调用方及锁定 Electron 类型，未读取旧声明和历史。集成时将同步命令、文件选择和进程用量分别复用，核对基线导出。[新声明](../../src/share/common/types.ts)保留 2 个可扩展接口和 22 个 IPC 类型，所有导入均为类型导入。没有新增运行时模块。

| 契约 | 依据与边界 |
| --- | --- |
| 弹窗 | [应用详情](../../src/renderer/main/components/application/BundleInfoModal.tsx)扩展 `IModalProps`，[概览工具](../../src/renderer/main/components/overview/Overview.tsx)与它组合。必须传布尔 `visible` 和无参关闭回调。 |
| 窗口和偏好 | [主进程注册](../../src/share/main/lib/ipc.ts)及[跨窗发送](../../src/share/main/lib/window.ts)规定 URL、可选名称和可选尺寸。仅选取 Electron 窗口选项的宽、高及最小宽、高。发送需窗名和频道，后续可带任意数量的载荷。语言、主题为字符串，标题栏为布尔值。存储键为字符串，写入值必传。保留原有动态存储值、菜单模板和消息载荷的类型边界。 |
| 路径和文件 | [文件图标](../../src/share/main/lib/fileIcon.ts)异步返回字符串，启动文件保留 `string \| void`，资源路径为字符串。打开、保存各自传必需的选项对象，返回完整的 [Electron 异步结果](https://www.electronjs.org/docs/latest/api/dialog)，分别检查 `canceled`、`filePaths` 或 `filePath`。路径、外链及显示视频命令沿用无结果的公开约定。 |
| 日志 | [主进程](../../src/share/main/window/terminal.ts)的 `getLogs(requestId?)` 同步给出保留的全部文本块，清空返回 0。可选字符串标记只向请求日志窗口发送 `terminalLogBoundary`，用于排序。级别和字面文本由[查看器](shared-log-terminal-migration.md)筛选。 |
| 桌面进程 | [采样与操作](../../src/share/main/window/process.ts)和[进程工具栏](../../src/share/renderer/process/components/Toolbar.tsx)使用数字 pid、名称、类型、CPU 和内存。`webContentsId`、`creationTime` 和 `managed` 可省略。总量和列表异步返回。停止时可带创建时间，原窗口身份与当前进程复核不变。[设备进程](../../src/common/types.ts)的可选字符串 pid 另行定义。 |
| 两层桥接 | [共享方法](../../src/share/preload/main.ts)经 [invoke](../../src/share/preload/util.ts)将同步应答包为一层 Promise，异步应答保留原有返回类型。[桌面入口](../../src/preload/main.ts)组合这些方法并复用主窗、设置及投屏存储签名。按 [Electron 调用契约](https://www.electronjs.org/docs/latest/api/ipc-renderer)保留拒绝传播。`on` 同步返回仅移除本次订阅的函数。 |

[编译样例](../../test/fixtures/shared-ipc.ts)与[测试入口](../../test/shared-ipc-types.test.cjs)使用项目编译选项，21 个应拒绝调用用 `@ts-expect-error` 校验。另以 TypeScript 6.0.3 同一 Program 加载 `git show 10fcf956:src/share/common/types.ts` 的临时副本和候选文件。用 `getExportsOfModule` 对照名称、接口属性集合，再以 `isTypeAssignableTo` 双向核对声明及调用返回类型，检查顶层和返回值的 any 标记。24 项全部相容。行为测试独立核对频道、顺序、取消、异常、退订和过期结果。

## 词典与样式

按[词典与偏好记录](shared-preferences-migration.md)核查 `80b07b4d`，以及应用日志 `bd5dfc63`、更新 `3ba07002` 的新增键。候选两份共享词典保持各自的 `.license`。以 [i18n 注册](../../src/share/common/i18n.ts)、[菜单](../../src/main/lib/menu.ts)、[设置](../../src/renderer/main/components/settings/SettingsContent.tsx)和工具窗口为使用依据。逐键差异由[核查脚本](evidence/check-electron-share.py)打印，英文与中文分别比较，不用 fallback 填补缺项。

| 语言 | 导入 | 同键同值 | 同键改写 | 已移除 | 后增 | 当前 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| en-US | 48 | 30 | 12 | 6 | 55 | 97 |
| zh-CN | 48 | 30 | 12 | 6 | 55 | 97 |

- 两种语言均相同的值为编辑和菜单动作、外观设置及进程列名，例如 `copy`、`selectAll`、`appearance`、`memory`。只在英文相同的有 `dark`、`filter`、`hideOthers`、`inspect`、`toggleDevtools`。只在中文相同的有 `browse`、`debugMainProcess`、`mainProcess`、`openUserDataDir`、`totalProcess`。保留常用操作名称、菜单对应关系与数量占位符。长提示和确认文案按本项目操作及参数核对。
- 旧共享 `terminal` 已移除。复查直接引用、设置选项和更新分支后，两种语言一并删除 `donate`、`updateAvailable`、`updateErr`、`updateNotAvailable`、`useNativeTitlebar`。保留动态选用的 `requireReload`。`m0-3-update-check/` 的六份历史 JSON、[旧版断言](../../script/check-packaged-update.mjs)及[更新记录](update-check-recovery.md)保留 1.0.1、1.0.2 的可见输出和匹配短语，沿用历史范围，未作为新词库来源。
- 13 份导入 SCSS 中，[两个旧设置样式](echo-shared-runtime.md#四份非运行时文件清理)已移除。其余逐项见处置表。[全局和 Luna](echo-shared-runtime.md#实现依据)按主题变量和组件外观重写，`346f1781` 的混入输出应用与 Luna 变量。[关于](shared-about-migration.md)、[预览与视频](shared-preview-migration.md)、[进程](shared-process-migration.md)、[日志](shared-log-terminal-migration.md)分别约束其模块样式。新增的[弹窗](shared-dialog-migration.md)和[工具窗](shared-tool-window-migration.md)样式无同路径导入原件。
- 三份历史构建日志把 Sass 警告指向的原行和改写建议带入跟踪树。本批只摘除 [HiLog](m3-3-hilog/build.log) 第 62–84、89–96、101–108 行区间中的源码和建议，[dev1](../scrcpy-plus/evidence/dev1/build.log) 与 [mac-local](../scrcpy-plus/evidence/mac-local/build.log) 对应区间各加 52。每处标明基线与原始行号，九处之外逐行相同。警告、文档地址、源位置和构建结果保留。原件可用 `git show 10fcf956:<仓库路径>` 读取。

## 跨文件复核

在 `66663608` 读取全部 4,138 个 Git blob。3,861 个 UTF-8 文本参与片段扫描，其余 277 个含 NUL 或非 UTF-8 的文件只参与整文件对照。导入端除两份单独比对的词典和字体外共 59 个文本。去除 Sass 诊断行号、空白、引号与分号，按标识符、数字、标点寻找最长连续相同序列，保留至少 18 个词元的结果。共 70 处，同路径 36 处，跨路径 34 处。脚本打印每次命中的源、目标和行号。下表按目标归类，包含同一目标命中多个来源的情况。

| 目标路径或范围 | 次数 | 核对依据和处置 |
| --- | ---: | --- |
| `script/check-ios-ui.mjs`、`src/main/lib/hdc/webview.ts`、`src/main/window/update.ts` | 3 | 切换主题类、工具窗选项和预加载入口。保留当前 Electron 窗口配置和翻译验证。 |
| `src/renderer/_lunaControls.scss` | 1 | 控件焦点和命令面板层级，与[本地 Luna 样式](luna-styles-migration.md)及预览窗口对照。 |
| `src/renderer/main` 下的 HiLog、Process、`lib/util.ts` | 3 | 分别为复制菜单、[设备内存比较器](device-process-panel-migration.md)、PNG 写入的 ClipboardItem 与 Blob 参数。保留事件检查、文件大小比较与等待写入的调用约定。 |
| `src/share/common` 类型和工具 | 2 | 无参查询签名、Vite 开发模式和平台入口。由调用方约束。 |
| `share/main/lib` 语言、主题、更新器、工具 | 12 | 设置、Electron 与包元数据导入，系统主题监听，IPC 转发及扩展名函数入口。来源见 #118、[主进程重写](echo-migration.md#共享主进程更新器和发行工作流)、#358。 |
| `share/main/lib/window.ts`、`main/window/process.ts` | 5 | [窗口工厂](shared-window-manager-migration.md)的导入、跨窗签名、显示器矩形四边包含判断和进程窗最小尺寸。50 词元的包含判断对应矩形边界条件。 |
| `share/preload` 的 node、preload | 2 | 本地服务的 listen、close 调用和标题栏导入。保留[预加载契约](shared-preload-migration.md)。 |
| `share/renderer` 的关于、确认框、`lib/util.ts`、`main.ts` | 5 | 图标和 React 导入、通知方法、MobX 转普通对象、平台类。旧复制控件命中确认框和进程入口的 React 导入，未检出复制实现。 |
| `share/renderer` 的 luna、main、mixin 样式 | 10 | 标题栏偏移，Windows 字体，滚动条、按钮状态和 Sass 导入。最长 74 词元对应 `main.scss` 152–169 的标题栏菜单。按 [#358 的独立实现与布局对照](echo-shared-runtime.md#复验)保留。`custom-electron-titlebar@4.4.1` 的按钮、标题、容器、菜单项类名及边距、直角和阴影由现有外观要求决定，组件保留 Alex Torres 的 MIT 声明。 |
| `share/renderer/process`、`store/BaseStore.ts`、`terminal` | 21 | 图表、表格、工具栏和日志视图的导入，进程状态字段及 MobX 默认字段注册。保留 #140、#136、#358 的实现，主题与语言乱序应答和订阅清理由回归覆盖。 |
| `vendor/packages` 的 Licia、Luna | 6 | [Licia](licia-functions.md) 的 I18n 签名两处和 Logger 事件一处，[Luna 日志](luna-stream-migration.md) 的 13 色顺序，[设置组件](luna-styles-migration.md)的数字选项和复选框属性。按本地实现与包接口保留，沿用各包 MIT 及 liriliri 署名。 |

另按原文长行、关键函数、选择器、去掉许可头的内容和目录变迁复查短于阈值的相似实现。匹配规则会漏掉改名、重排和非文本变形，须结合调用点与既往重写记录判断。对保留的技术接口、普通短语及样式惯例不作独占性或再许可保证。

## 复验与交接

Windows x64，Node 24.24.0，npm 10.9.4，TypeScript 6.0.3，Vite 6.4.6，Electron 45.0.0。默认 npm 启动器会选到本机 Node 22.21.1。本次在进程 PATH 首位放置 24.24.0 的目录，使用该 node 执行 npm 的 `bin/npm-cli.js`，用 `npm version` 和 `npm run env` 确认 npm 内的 Node 也是 24.24.0。缓存独立位于工作树忽略目录，`npm ci` 安装 641 包并重建 18 个本地包和 Tango。以下命令在已选对版本的环境运行。历史核查需要完整的相关 Git 对象，窗口脚本使用本批交接提交的版本。

```sh
npm ci --no-audit --no-fund
npm run check:types
npm run lint
npm run check:i18n
node node_modules/eslint/bin/eslint.js script/audit-echo-assets.mjs
node --test "test/shared*.test.cjs" "test/i18n*.test.cjs" "test/layout-*.test.cjs" test/everyday-tools.test.cjs test/screenshot-clipboard.test.cjs test/tool-window-lifecycle.test.cjs test/update-menu.test.cjs
npm test
git grep -n CopyButton HEAD -- src test
python -B docs/maintenance/evidence/check-electron-share.py 66663608
node script/audit-echo-assets.mjs
node script/check-luna-style-inputs.mjs
npm run runtime
node node_modules/vite/bin/vite.js build --config vite.preload.ts
node node_modules/vite/bin/vite.js build
node node_modules/electron/cli.js docs/maintenance/evidence/check-shared-windows.cjs
node script/check-luna-styles.mjs task-a
git diff --check 10fcf956 HEAD
```

- 类型、lint、词条和差异检查通过。`git grep` 预期无输出并返回 1。定向 177 项通过。沙箱限制本地通信及文件链接，首轮全量中止。正常权限下应用测试通过，Licia 的 waitUntil 首轮 51 ms 超过 50 ms 上限。未改阈值，干净提交重跑 `npm test` 通过，应用 2,920 项通过、25 项跳过，Licia 常规和 fallback 各 606 项通过、4 项待测。
- [素材和生产输入](../../script/audit-echo-assets.mjs)在内存中构建三路，通过 Rollup 模块集合与监听文件的并集核对实际输入。基线中 `src/share` 的 main、preload、renderer 输入分别 21、4、44 个，未见控件及共享声明。候选分别 21、4、43 个，减少日志转接模块。导入快照同路径中有 JS 贡献的分别 17、4、29 个。两份快照合计 199 个文件未检出原样 blob，45 个图标掩模、12 个排除路径和默认图通过。41 项输出的排序摘要为 `59b63327b63270c8c71375109f746a9082599ed65556cba24c5f4bfe4b8fceff`。词条和渲染输入已改变，未要求基线产物逐字节相同。
- [窗口脚本](evidence/check-shared-windows.cjs)用隐藏窗口、隔离配置、真实生产 preload 和 renderer、模拟主进程应答。两种语言 × 两种主题 × 日志和进程两页全部通过，核对标题、按钮、内容、主题、水平溢出和日志 Ctrl+A。首轮探针误选隐藏的镜像标题，改为工具窗口内标题后复验。Luna 三份样式输入检查及 4 组 Electron 控件验收通过。构建提示已有大分块，未修改分块策略。
- 独立复审未发现阻断问题。复审指出旧版核查脚本读取工作树清单，已改为从被核提交读取。相同工作树下，缺表的 `10fcf956` 按预期失败，`66663608` 的 62 项记录通过。集成复验将命令中的版本替换为新的候选 SHA，并人工核对新的片段匹配。
- 不含真机、系统剪贴板、原生文件选择器、macOS 或正式安装包验收。后续随集成候选重跑来源核查，由任务 B 和发行批次核对实际随包声明及解包内容。独立回退时先撤回交接记录，再撤回实现提交，不涉及持久化数据转换。
