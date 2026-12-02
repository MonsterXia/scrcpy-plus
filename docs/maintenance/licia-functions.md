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
