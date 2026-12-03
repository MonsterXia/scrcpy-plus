# Echo 清单中的源码工具配置

基线为 Vite 配置合入点 `ff70e6f6`。历史文件来自 [Echo / surunzi](https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b)。本次依据根包命令、应用导入路径、抽样的工具输出与既有源码用法，独立编写应用 TS 工程、ESLint 配置及 Prettier 设置。这些配置及本批测试使用[项目 MIT 正文](../../LICENSES/MIT.txt)，历史署名保留在[组件来源表](echo-migration.md)。桌面及 CLI 的整体许可沿用现行声明。

| 使用方 | 配置与可复验结果 |
| --- | --- |
| TypeScript、Vite、esbuild | 逐个解析应用导入，原 `baseUrl` 命中的根目录只有 `common`、`share`，现用显式别名。应用覆盖 main、preload、renderer，沿用 React JSX、隔离转译与无输出检查。Node 与 WebUSB 的类型直接声明在开发依赖中。 |
| ESLint | `npm run lint` 及 i18n 检查通过。在 main TS、renderer TSX、共享声明、构建脚本及被忽略的 wire 声明五个路径，对照两版的解析器、全部规则及 Node 全局变量，结果一致。定向用例同时验证 TSX、未使用变量、any 和 TS 注释。 |
| Prettier | 原 `@liriliri/lsla@0.3.0` 的 CLI 将参数交给其 Prettier 2.x。现由锁文件直接提供 Prettier 2.8.8，使用根包的 Prettier 设置。四个 TS、JS、SCSS、JSON 样本与同版本读取基线配置的结果逐字节一致。以源码、根配置和脚本的隔离副本执行实际 `npm run format`，359 个文件均可处理。 |

在 Node 22.22.3 / TypeScript 6.0.3 上，基线应用配置直接运行会遇到 `baseUrl` 和 `esModuleInterop: false` 两个弃用诊断。为比较实际源码诊断，在基线上加 `--ignoreDeprecations 6.0` 得到 39 项。候选直接执行 `npx --no-install tsc -p tsconfig.json` 得到 35 项，仅去掉原来 Android TS 中的四个 WebUSB 名称缺失。剩余包括 HDC 类型推断、Android 调用签名、Luna 样式入口和选择类型、Blob 等。修复这些诊断需由相应组件接手。Vite Node 配置工程单独通过 `npx --no-install tsc -b tsconfig.node.json --force`。

macOS 上三个生产构建均成功。preload 与 renderer 的 41 个文件和基线逐字节一致。main 读取根 package.json，构建会纳入变动后的开发工具元数据；用三进程的 `node --test test/desktop-vite.test.cjs` 继续核对产物契约。源码工具回归命令为 `node --test test/source-tooling.test.cjs`。回退本批 PR 可恢复原 TS、lint、format 入口及其工具依赖。
