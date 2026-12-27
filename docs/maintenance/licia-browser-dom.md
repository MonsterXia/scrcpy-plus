# Licia 浏览器 DOM 深路径

## 元素集合与 DOM 操作

从 `bf584cf4` 的 `src/share/renderer/lib/util.ts` 可追到自定义标题栏高度的 `$('.cet-titlebar').offset().height`。Luna 的工具栏、设置、弹窗、虚拟列表、日志和性能面板也通过 `licia/$.js` 构造元素包装。第一批替换包装器依赖的六个深路径。旧 JS 可以从该基线恢复。Licia 1.49.0 的历史作者、LICENSE 和导入哈希见[维护说明](../../vendor/packages/utilities/MAINTENANCE.md)和[来源清单](../../vendor/manifest.json)。新实现使用项目 MIT 文本，生成的第三方声明同时列出六个模块及上游来源。

| 深路径 | 核对的行为 |
| --- | --- |
| `$safeEls` | 字符串查询、单元素、静态 NodeList、实时 HTMLCollection 和 Licia 包装对象。保留输入数组的引用，对实时集合创建快照。空串返回空数组，错误的选择器抛出 DOM 异常。 |
| `$offset` | 使用第一个匹配元素，坐标包含页面滚动偏移，保留小数。宽高取整，空集合保留 TypeError。 |
| `$property` | 读取首项的 HTML、文本或值，向整组写入。空集合读取为空串，无 value 的元素按原属性返回。直接加载 CommonJS 时遇到只读属性继续后续写入，setter 主动抛出的异常传回调用方。严格外层脚本的后续复核见下节。 |
| `$insert`、`$remove` | 四个插入位置均支持 HTML 字符串和已有元素。字符串在每个目标解析，节点在多个目标之间移动。可移除实时列表和已脱离文档的元素。 |
| `$show` | 只修改计算 display 为 none 的元素。按标签探测和缓存默认值，默认也隐藏时使用 block。自定义元素改变探针的父节点后仍可清理。 |

### 验证

- macOS arm64、Node 22.22.3、Chrome 158.0.8127.89。独立工作树通过锁文件安装依赖后完成 `npm run build:vendor`。与基线相比，917 份生成 JS 和声明中只有六对同名深路径发生变化。browser、node 和根类型入口逐字节一致。严格 TypeScript 样例检查深路径、有扩展名的导入、browser 和根类型入口，并验证 Node 索引没有加入浏览器模块。
- 在独立浏览器页分别加载基线和候选的常规、fallback 完整 browser 索引。四份索引均导出 432 项，六个模块与深路径引用相同。真实页面滚动、亚像素尺寸、四种插入位置、节点身份、属性、显示和移除的结果一致。使用 Mocha、Chai 和 jQuery 3.7.1 测试夹具运行六个模块的原始浏览器用例，四份构建各通过 13/13。
- [应用定向回归](../../test/utilities-dom-elements.test.cjs)通过 7/7。`npm test` 应用 1,636 项通过，两种 Licia Node 模式各 606 项通过、4 项既有外部夹具 pending。lint 与 i18n 检查通过。Vite 的 main、preload、renderer 三个生产入口均构建成功。六个模块均出现在 renderer 生成 chunk 的实际渲染代码中。
- 独立审查在初版复现了 getter-only 元素中断后续写入的问题。修复后复核常规及 fallback 基线和候选，各自有、无 Reflect 的八种组合。只读属性、原生 file input 和自定义 setter 抛错、不可扩展对象以及继承属性的结果一致。

[PR #220](https://github.com/MonsterXia/scrcpy-plus/pull/220) 最终提交 `ef1e9419` 的 Ubuntu CI 通过，合入 `f18e6264`。

## 选择器包装、事件、就绪与缩放

本批从上述合入点开始，在 `b31f2272` 上完成集成。八个旧 JS 模块由独立 TS 实现替换。Luna 工具栏的按钮通过 `off('click', previous)`、`on('click', next)` 更换处理器，设置项也用此接口注册点击。共享渲染器继续通过同一构造入口取得标题栏。基线中的就绪模块名是 `ready`。所有替换保留原深路径、环境索引和历史来源。

| 深路径 | 验证内容 |
| --- | --- |
| `$` | 直接创建的 Select 和包装器共享原型，find/each 及链式写入保留身份。读取首元素，支持位置选择、父元素和原有空集合行为。 |
| `$attr $data $css $class` | 首项读取、整组写入、属性对象和删除列表、内联与计算样式、数字单位、多个类和重复类。SVG 的只读 className 与自定义只读样式均按宿主的赋值模式处理。 |
| `$event` | 直接和委托形式的注册、移除、处理器顺序、身份与 curTarget。公开方法保留两组重载及可替换性。 |
| `ready viewportScale` | DOMContentLoaded 之前按序排队，加载后及回调内的再注册异步执行。缩放随当前 viewport meta 重新读取，检查默认值、上下界、重复字段和格式异常。 |

旧 JS 对只读属性赋值时，独立 CommonJS 静默跳过，外层严格脚本抛 TypeError。在两种脚本中分别运行首批前的 `$property` 与当前候选，验证后续输入框是否收到写入及抛错结果。主干新增的 `callMode: legacy` 现用于 property、class、css 和 show。生成器先从旧 JS 提取本次声明，在内存中供 TS 相对导入，再在 TS emit 后应用调用模式。干净构建、fallback、memoize/once 原有模式及无效声明阻止发布均已复核。

- Chrome 158 中，常规和 fallback 基线与候选的完整 browser 索引各有 432 项。八项导出和深路径引用一致，链式调用、原生点击委托、SVG、computed style 与 viewport 的对照一致。八个模块的原始浏览器用例四份构建各 31/31。
- 917 份生成 JS 和声明中有 19 份改变，包括八对新实现，以及上一批的三个 JS。所有环境索引逐字节一致。严格 TypeScript 消费样例覆盖有、无扩展名的入口、嵌套类型、浏览器组件方法、替换窄参数事件监听器及 Node 环境的排除项。
- 独立审查确认生成器与并行合入的调用模式兼容。DOM、vendor 定向回归 20/20。首次并行全量运行中五项 HDC 时间约束用例超时，定向复跑 79/79。完成集成后以两个测试文件并发运行全量应用用例，1,676/1,676 通过。Licia 常规和 fallback Node 模式各 606 通过、4 项既有外部夹具 pending。lint/i18n 和三个 Vite 生产入口通过。renderer 实际包含本批六个 `$` 系列模块，main 与 preload 没有本批模块。
- 下一批从实际 renderer 深路径继续，包括截图保存和预览、通知元素构造以及布局树查询。两平台安装包与 CLI tgz 仍随发行批次联合验收。

[PR #243](https://github.com/MonsterXia/scrcpy-plus/pull/243) 最终提交 `323c4112` 的 Ubuntu CI 通过，合入 `20155db3`。

## 剪贴板、截图与布局树

本批基线为 `20155db3`。截图面板用 `loadImg` 读取预览、用 `download` 保存 Blob。布局画布通过 `pointerEvent` 配对注册与移除事件。布局树通过 `xpath(node, true)` 生成所选节点的路径。终端通过 `isHidden` 判断可见性，日志与概览通过 `copy` 复制文字，通知通过 `h` 创建宿主元素。`createUrl` 是下载路径的间接依赖。认领时应用列表用 `toEl` 构造菜单标签，`7f045060` 更新应用列表后该方法保留为兼容入口。

旧 XPath 输入的 `getXpath` 曾引用 Chromium DevTools 的 DOMPath。其历史引用与原 Licia MIT 署名一并保留。此批 TS 按路径查询、同名兄弟索引、文本与注释节点以及优化 ID 路径的运行结果编写。[旧 Licia 输入](https://github.com/MonsterXia/scrcpy-plus/blob/20155db3/vendor/packages/licia/src/xpath.js) · [原注释引用的 DOMPath](https://github.com/ChromeDevTools/devtools-frontend/blob/main/front_end/panels/elements/DOMPath.ts)

- Chrome 158 的常规及 fallback 基线与候选各通过 15/15 个原始浏览器用例。四份完整 browser 索引均为 432 项，九个深路径与索引导出引用相同；真实浏览器下载验证中文文件名和 UTF-8 内容，读取 Blob MIME 和图片尺寸，并验证图片失败回调。复制测试使用真实 DOM 选择范围及受控的 execCommand，未改宿主剪贴板。
- 缺少原生 Blob 时，四份包均通过旧 MozBlobBuilder 接口传递所有分片和 MIME。定向回归另覆盖没有 createRange、没有 PointerEvent 的触摸与鼠标环境，以及 HTML 和 XML 树的节点类型和兄弟顺序。
- 917 个生成文件中仅九对 JS 和声明有变化。九个深路径、扩展名导入、browser 和根类型入口通过严格 TypeScript 检查，Node 导出排除浏览器模块。三个 Vite 生产入口通过。renderer 实际包含除 `toEl` 外的八项，main 与 preload 无本批模块。
- 定向回归 8/8。首次全量应用双文件并发运行有一项 HDC 聚合输出测试达到两秒超时，该文件独立复验 42/42，最终按文件串行复跑完整应用 1,699/1,699。Licia 两种 Node 模式各 606 通过、4 项既有外部夹具 pending，lint/i18n 通过。独立复核通过运行行为、类型与历史来源记录。
- 下一批继续检查共享窗口键盘绑定、全屏和尺寸监听，以及仍在浏览器调用链上的选择、委托事件和 CSS 前缀方法。
