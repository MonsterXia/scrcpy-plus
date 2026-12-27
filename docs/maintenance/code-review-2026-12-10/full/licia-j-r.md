# Licia J–R 源码专项复核

覆盖 `vendor/packages/licia/src/` 下文件名以 J 至 R 开头的 111 个模块，字母不区分大小写。逐个读取实现、公开类型或模块契约及对应的正常和边界测试。清单记录上游夹具入口与环境、可验证的异常路径和兼容边界，包含当前桌面项目没有直接导入的公共工具。[逐文件清单](licia-j-r.tsv)

## LIC-JR-01 LinkedList 可重复移除已出队节点

旧节点的 `list` 与前后指针在 `pop` 或 `shift` 后仍可读。原 `rmNode` 只比较 `list`，之后删除旧引用会再次改动 size 和存活链。现在依据存活链的双向指针及端点确认成员，并提供公开类型原已声明的 `delNode` 别名。空链的 `head` 与 `tail` 在类型中允许 null，Lru 的插入路径同步使用正确的节点契约。测试保留对旧节点的读行为，拒绝重复删除且核对剩余项。[LinkedList](../../../../vendor/packages/utilities/src/LinkedList.ts)、[Lru](../../../../vendor/packages/utilities/src/Lru.ts)、[回归](../../../../test/utilities-j-r-contract.test.cjs)

## LIC-JR-02 JsonTransformer 声明缺少常用根操作

上游用例使用无参构造、单参数替换根值和根级 map、filter、compute，原 TypeScript 声明却拒绝这些正常调用。补齐运行时已有的重载，TypeScript 测试通过编译真实生成的声明验证。[实现在此](../../../../vendor/packages/utilities/src/JsonTransformer.ts)、[类型回归](../../../../test/utilities-j-r-contract.test.cjs)

## LIC-JR-03 ResizeSensor 的过期销毁影响新传感器

同一元素重建传感器后，对旧引用再次调用 `destroy` 会删除新登记。滚动后备实现还会尝试移除已脱离 DOM 的旧节点并抛错。两条实现现分别校验登记是否指向当前实例，避免旧引用清理新实例。原生观察器替身与滚动后备均覆盖销毁、重建及再次销毁旧引用。[实现](../../../../vendor/packages/utilities/src/ResizeSensor.ts)、[双路径回归](../../../../test/utilities-browser-capability-rewrite.test.cjs)

## LIC-JR-04 文件选择取消和预取失败遗漏结算

- 文件输入只处理 change，现代浏览器取消选择时会遗留隐藏 input，返回的 Promise 也不会完成。新增 cancel 监听和共用清理，取消返回空列表，保留成功选择返回的原 FileList。[文件选择](../../../../vendor/packages/utilities/src/openFile.ts)、[回归](../../../../test/utilities-platform-rewrite.test.cjs)
- XHR 预取没有监听网络错误、取消和超时，任一事件都会留下未完成 Promise。现把这三种事件与 link 分支一样传给 reject，HTTP 非 200 的既有返回保持。测试逐个注入三种浏览器事件。[预取](../../../../vendor/packages/utilities/src/prefetch.ts)、[回归](../../../../test/utilities-browser-primitives-rewrite.test.cjs)

## LIC-JR-05 文字名称被解释为选择器或继承属性

- meta 名称原被直接放进 CSS 选择器，带引号的合法名称会抛异常。现在以属性值作字面比较，保留重复名称的首项语义与空内容。回归覆盖写入、读取和删除同个带引号的名称。[meta](../../../../vendor/packages/utilities/src/meta.ts)、[回归](../../../../test/utilities-browser-primitives-rewrite.test.cjs)
- query.parse 读取普通对象的继承成员作为已有参数，一些合法参数会被合并到错误的现值。normalizeHeader 的固定缩写表也会返回继承成员。memoize 的特殊键会触发默认对象访问器而无法正常缓存。现在比较自有字段，并以普通可枚举字段保存特殊的文字名称，保留原输出对象及既有 API。回归检查重复参数、header 文本和缓存身份。[query](../../../../vendor/packages/utilities/src/query.ts)、[normalizeHeader](../../../../vendor/packages/utilities/src/normalizeHeader.ts)、[memoize](../../../../vendor/packages/utilities/src/memoize.ts)、[回归](../../../../test/utilities-j-r-contract.test.cjs)

## LIC-JR-06 Licia Promise 的重复回调和相互收养

旧 all 对同一个 thenable 的多次回调反复扣减剩余项，可能在另一个输入完成前错误返回。内部相互收养还可能使采纳链走成循环。all 复用单次结算控制，内部循环保持待处理状态且不会阻塞不相关的 Promise。保留既有数组身份、稀疏输入、拒绝传播和 race 输入规则。测试覆写一项 thenable 的回调序列，并单独核对相互收养后的独立结果。[Promise](../../../../vendor/packages/utilities/src/Promise.ts)、[定向回归](../../../../test/utilities-j-r-contract.test.cjs)、[原基础设施回归](../../../../test/utilities-infrastructure-rewrite.test.cjs)

## 验证及兼容范围

- 在临时位置分别从当前源码构建标准和 fallback 模块，测试从指定输出加载，不修改共享构建产物。8 个目标测试文件在标准模式中通过 99 项，使用真实 Chrome。fallback 模式通过 98 项，只有真实 Chrome 的条件用例跳过。随后扩展了两处类型验证和相互收养测试，两种模式下专门合约文件各 5 项通过。Chrome 以外的系统原生浏览器、Windows shell 和旧浏览器须使用对应环境验收。
- 当前源码运行 `node script/test-licia.mjs --fallback`，上游 Node 套件 606 项通过，4 项保留为显式 pending。并行的其他 Licia 修订也包含在该轮源码中。
- 沿用仓库已有的兼容断言，包括 PriorityQueue 丢弃 falsy 出队值、无 callback 的 loadJs 失败、mkdir 的旧异步文件碰撞回调、特定字面值的 mime 回退、MutationObserver 空实现及 JSONP 后到回调。这些保留行为均在逐文件清单记明。

全仓收尾已在隔离目录按上游夹具布局补跑四个默认跳过的模块，含 lazyImport 和 lazyRequire。[总体验证](README.md)
