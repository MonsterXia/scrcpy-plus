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
