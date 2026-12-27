# 通用工具库维护

私有包 `@scrcpy-plus/utilities` 保留上游 Licia 1.49.0 的模块子路径、Node/browser 入口和类型契约。原始导入文件的哈希在 `vendor/manifest.json`。456 个历史模块在本版本均由 `src/*.ts` 实现。复核远端进度用 `node script/utilities-migration-status.mjs --ref origin/master`，不带引用时仅统计当前工作树。独立替换进度、调用清单和验证见[平台与通用工具记录](../../../docs/maintenance/licia-platform-migration.md)和[浏览器 DOM 记录](../../../docs/maintenance/licia-browser-dom.md)。上游 MIT 原文和作者保留在本目录 LICENSE。

## 修改一个模块

1. 独立实现写在 `src/<名称>.ts`，通过相对导入连接其他已迁移模块，使用 TypeScript 的 `export =` 保持 CommonJS 深路径。生成器检查这些模块的类型并发出 ES5 JS 与声明。干净安装与 fallback 使用相同编译流程；同名双份源文件会使构建失败。
2. 原有 `test/<名称>.js` 是上游测试，不是包的入口，也不因源码全量迁移而删除。独立实现以调用方、公开接口与可观察结果为契约。
3. 在仓库根目录运行 `npm run test:utilities -- <名称>`；兼容分支使用 `npm run test:utilities -- --fallback <名称>`。提交前运行 `npm test`、lint 和应用构建。

`npm run build:vendor` 生成包根目录的 CommonJS JS、`.d.ts`、`node.js`/`browser.js` 及类型入口。这些文件不提交，也不应手改。`npm run dev` 监听 `src/` 并自动重编译；等待编译和 Vite 重启就绪后，手动刷新 renderer，主进程使用的模块改变后重启 Electron。

文件名须为合法标识符。模块默认面向所有环境，也可以在 `module` 元数据中给出空格分隔的 `env` 和 `test`。需要沿用旧脚本调用语义的 TS 模块可声明 `callMode: legacy`，只移除生成 JS 顶部的严格模式指令，保留原 CommonJS 回调的接收者转换与赋值行为。入口索引由输入的环境元数据生成。源码或类型报错时，已生成的上一版继续可用。

## 本地构建边界

`script/lib/utilities-build.mjs` 汇总声明和环境索引；TS 交给 `script/lib/utilities-typescript.mjs` 与锁定的 TypeScript 编译器。遗留 JS 的 Babel 分支仅用于旧源码对照及混合输入测试夹具，不是当前依赖包的生产输入。上游 `build.js`、`util.js`、`source-package.json`、环境索引与测试模板只作历史对照。测试表由本地 `script/lib/utilities-test-cases.cjs` 执行。

升级上游时同时对照原始模块、生成规则和测试；更新来源与导入哈希，单独记录本地补丁。生成器与上游同步仍是维护责任，不能把一次输出对照当作未来升级自动兼容的保证。

## 测试范围

`script/test-utilities.mjs` 按源码 `module.test`/`module.env` 选择 Node 测试，用本地生成的模块运行原始用例。默认检查生产产物，`--fallback` 在临时目录重建整包，为当前独立 TS 模块注入 `UTILITY_TEST_FALLBACK=true`；生产构建注入 `false`。`UTILITY_TEST_FALLBACK` 是保留的构建时标志，不在运行时定义全局变量。TS 模块需要选择兼容分支时可用 `declare const UTILITY_TEST_FALLBACK: boolean`。不使用标志的平台工具在两轮均运行同一实现。文件及压缩样本在唯一临时目录内运行，结束清理。四项外部夹具依赖单独排除。

四项原始测试暂不自动运行：`ajax`、`fetch` 需要上游 Sinon 夹具；`lazyImport`、`lazyRequire` 依赖特定 underscore 安装及目录布局。它们保留原文件，并在完整测试中显示 pending；指定这些模块会说明原因，不会悄悄跳过或下载依赖。完整的浏览器和手工测试需另行验收。将环境变量 `UTILITIES_TEST_CHROME` 设为本机 Chrome 可执行文件的绝对路径后，`node --test test/utilities-browser-primitives-rewrite.test.cjs test/utilities-dom-rewrite.test.cjs` 会额外执行两组保留的上游浏览器用例。

网络请求、懒加载等四项在本仓另有不依赖下载的本地替身契约，不能替代原始夹具。真实微信小程序、全部浏览器 manual 用例和实际设备仍不属于本次验收。
