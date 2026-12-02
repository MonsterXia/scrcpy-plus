# Licia 对象与集合深路径

## 对象检查和原型

基线 `50c3f8a7`。桌面、hdckit 与多个 Luna 控件通过 Licia 内部的集合及事件工具到达 `has keys isArr getProto create`。`isPlainObj` 由两个完整索引提供。按已有深路径声明、公开用例和实际运行结果独立实现六项。此基线加上本批后为 64 个 TS、392 个旧 JS，原始文件与来源哈希仍可从基线和 vendor manifest 恢复。

| 接口 | 已核对的深路径行为 |
| --- | --- |
| `has`、`keys` | has 支持空原型、覆盖同名方法的对象和不可枚举自有属性。keys 在常规环境直接导出宿主 Object.keys；fallback 枚举自有可枚举字符串键，null 和 undefined 返回空数组。 |
| `isArr`、`isPlainObj` | 常规数组入口保留 Array.isArray 的函数身份。fallback 使用对象标签，接受自定义 Array 标签，普通对象判断随之区分。覆盖跨 realm 对象、函数、空原型、构造器覆写。 |
| `create`、`getProto` | 对象原型按引用保留。无有效原型时 create 返回普通对象。getProto 对非对象返回 undefined；现代入口可以区分 null 原型。fallback 按对象提供的旧式原型属性和构造器查找。 |

### 生成和验证

- TS 编译器用内存中的 const enum 表示本次是否强制 fallback，直接内联到生成 JS。常规与隔离包的公共运行时文件和索引键保持一致。无头 Chrome 和 Node 分别加载全部 432、390 项；两种构建各自对照基线的普通值、空原型、代理、异常、自定义标签和宿主对象。关闭四个宿主原生方法后也实际运行了生产深路径。
- 每种模式对照基线 917 份 JS 和声明，905 份逐字节相同。四份函数声明只有空白变化。`keys` 与 `isArr` 声明改为同签名的可调用常量，保留数组类型收窄；严格 TS 消费样例经深路径、有扩展名导入、Node、browser、根索引验证。生成 notices 同时提供六项的项目 MIT 来源及上游 Licia 记录。
- `node --test test/licia-object-inspection.test.cjs test/licia-type-predicates.test.cjs test/vendor.test.cjs` 通过 11/11。六项上游测试在常规和 fallback 各通过 10/10。三个 Vite 生产配置构建成功，main 和 renderer 均实际渲染 `create getProto has isArr keys`，preload 无本批模块。lint/i18n 通过。
- 本地用 `node --test --test-concurrency=2 test/*.test.cjs` 运行全量应用回归，1,724/1,724 通过。两种 Licia 完整测试各 606 通过、4 个既有外部夹具 pending。

回退本批并执行 `npm run build:vendor` 恢复旧源码和生成规则。下一步按调用闭包迁移数组和对象遍历、映射及筛选。
