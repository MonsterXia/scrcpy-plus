# Echo 清单中的 Vite 配置

基线为 `bf584cf4`，历史来源为 Echo / surunzi 的 [2b1439f](https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b)。本批依照根包 scripts、Electron 窗口的加载路径、预加载桥、React 页面入口和基线生产产物独立编写。三个 `vite*.ts` 及其共用的 `script/lib/desktop-vite.ts` 采用[项目 MIT 正文](../../LICENSES/MIT.txt)。沿用本仓已有的 `vendor-vite.mjs` 处理本地 CommonJS 依赖和开发重载。桌面整体继续采用现行许可，README 及发行署名保留历史来源。

| 组件 | 生产输入和调用方 | 产物验收 |
| --- | --- | --- |
| main | 根包入口及窗口从 `dist/main` 启动。Node 内置模块和 Electron 由运行时提供，Android 通过 `createRequire` 载入原生 usb。plist 使用 Node 的 XML 解析器。 | `src/main/index.ts` 打成单一 CommonJS `dist/main/index.js`；检查外部依赖和实际参与输出的 plist 解析模块。 |
| preload | 窗口在 contextIsolation 中载入 `../preload/index.js`。预加载入口从本地代码及 share 别名组装桥。 | `src/preload/index.ts` 打成单一 CommonJS，保留 Electron 及 Node 内置模块导入，暴露 main、preload、node。 |
| renderer | 本地 `index.html` 加载 `src/renderer/main.tsx`。共用 common/share 别名，本地 file 包参与 CommonJS 转换。React 页面按查询参数延迟加载。 | HTML 相对引用脚本和样式。检查 8 个动态页面、所有分块的导入目标、编译期产品名与版本，并按字节比对应用回退 SVG。开发端口 8080，关闭 HMR，预打包 Licia 深路径并注册 vendor 重载插件。 |

macOS arm64 / Node 22.22.3 上在同一路径、锁文件和依赖下，先后用基线与候选运行 `npm run build:main`、`npm run build:preload`、`npm run build:renderer`。两棵输出树共 42 个对应文件（main 1、preload 1、renderer 40），逐文件路径及字节完全一致。main 的 SHA-256 为 `ff7183261a9dae9ac0566692929ee3c4ee7646d9c9198496e84d4f636064ae65`，preload 为 `f7fb62d7ba4fa0caa254aab6a536c96980eb52130e148c51162dde54158c2425`。依赖构建后执行 `node --test test/desktop-vite.test.cjs` 可复验三个生产模块图及开发配置，macOS 四项通过。[Windows 专项工作流](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46846581875)在含空格和中文的实际检出目录上通过相同测试和 Node 配置工程编译。[PR #215](https://github.com/MonsterXia/scrcpy-plus/pull/215) 已合入 `ff70e6f6`。

独立复核发现旧的 Node 配置工程无法解析新增的 JSON 和共用模块。按 Vite 配置实际导入的文件重写了 `tsconfig.node.json`，使用 Bundler 解析，声明写入本地依赖缓存。在 TS 6.0.3 上，`npx --no-install tsc -b tsconfig.node.json --force` 及 `npx --no-install tsc -p tsconfig.node.json --noEmit` 均通过。该工程只检查构建配置。

回退本批 PR 并重新执行上述三个生产命令即可恢复基线配置。应用 TS、ESLint 与格式配置见[源码工具记录](echo-source-tooling.md)。安装器、设备连接及其他 Echo 来源的验收另见[组件登记表](echo-migration.md)。
