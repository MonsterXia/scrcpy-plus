# Licia 浏览器 DOM 深路径

## 元素集合与 DOM 操作

从 `bf584cf4` 的 `src/share/renderer/lib/util.ts` 可追到自定义标题栏高度的 `$('.cet-titlebar').offset().height`。Luna 的工具栏、设置、弹窗、虚拟列表、日志和性能面板也通过 `licia/$.js` 构造元素包装。第一批替换包装器依赖的六个深路径。旧 JS 可以从该基线恢复。Licia 1.49.0 的历史作者、LICENSE 和导入哈希见[维护说明](../../vendor/packages/licia/MAINTENANCE.md)和[来源清单](../../vendor/manifest.json)。新实现使用项目 MIT 文本，生成的第三方声明同时列出六个模块及上游来源。

| 深路径 | 核对的行为 |
| --- | --- |
| `$safeEls` | 字符串查询、单元素、静态 NodeList、实时 HTMLCollection 和 Licia 包装对象。保留输入数组的引用，对实时集合创建快照。空串返回空数组，错误的选择器抛出 DOM 异常。 |
| `$offset` | 使用第一个匹配元素，坐标包含页面滚动偏移，保留小数。宽高取整，空集合保留 TypeError。 |
| `$property` | 读取首项的 HTML、文本或值，向整组写入。空集合读取为空串，无 value 的元素按原属性返回。遇到只读属性继续后续写入，setter 主动抛出的异常传回调用方。 |
| `$insert`、`$remove` | 四个插入位置均支持 HTML 字符串和已有元素。字符串在每个目标解析，节点在多个目标之间移动。可移除实时列表和已脱离文档的元素。 |
| `$show` | 只修改计算 display 为 none 的元素。按标签探测和缓存默认值，默认也隐藏时使用 block。自定义元素改变探针的父节点后仍可清理。 |

### 验证

- macOS arm64、Node 22.22.3、Chrome 158.0.8127.89。独立工作树通过锁文件安装依赖后完成 `npm run build:vendor`。与基线相比，917 份生成 JS 和声明中只有六对同名深路径发生变化。browser、node 和根类型入口逐字节一致。严格 TypeScript 样例检查深路径、有扩展名的导入、browser 和根类型入口，并验证 Node 索引没有加入浏览器模块。
- 在独立浏览器页分别加载基线和候选的常规、fallback 完整 browser 索引。四份索引均导出 432 项，六个模块与深路径引用相同。真实页面滚动、亚像素尺寸、四种插入位置、节点身份、属性、显示和移除的结果一致。使用 Mocha、Chai 和 jQuery 3.7.1 测试夹具运行六个模块的原始浏览器用例，四份构建各通过 13/13。
- [应用定向回归](../../test/licia-dom-elements.test.cjs)通过 7/7。`npm test` 应用 1,636 项通过，两种 Licia Node 模式各 606 项通过、4 项既有外部夹具 pending。lint 与 i18n 检查通过。Vite 的 main、preload、renderer 三个生产入口均构建成功。六个模块均出现在 renderer 生成 chunk 的实际渲染代码中。
- 独立审查在初版复现了 getter-only 元素中断后续写入的问题。修复后复核常规及 fallback 基线和候选，各自有、无 Reflect 的八种组合。只读属性、原生 file input 和自定义 setter 抛错、不可扩展对象以及继承属性的结果一致。

下一批从同一包装器的属性、data、类名、CSS 和事件方法继续，核对生产调用与监听器移除。仓库的 DOM 就绪模块名是 `ready`。后续核对 `ready`、`viewportScale` 和直接使用的其他浏览器方法。两平台安装包与 CLI tgz 仍按发行批次联合验收。
