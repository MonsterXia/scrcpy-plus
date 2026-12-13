# 桌面依赖声明和 ASAR 核对

2026-12-13，MIT 任务 B 对应 [#361](https://github.com/MonsterXia/scrcpy-plus/issues/361)。基线 `10fcf956cfa9c56514207d279e474036fed1626b`，原实现分支 `codex/mit-b-desktop-notices`。声明核查实现 `af36d7958bab596dc8c1cafb2eb79d4594b6446c`，更新器替换 `87fcf376bce6f15e24747e3ac8fe7e8893e52067`，Tango 求逆替换 `31fc8d1c6c33dfc8f2952edb06cd9c5a9d7c080c`。[#367](https://github.com/MonsterXia/scrcpy-plus/pull/367) 已合入 `5756b8b7`。**三路生产构建和双目标隔离 ASAR 已验证，两平台实际安装仍待验收。** 桌面组合许可保持 AGPL-3.0，独立 CLI 和签名流程未改。

## 从缺件到成品

在干净工作树按锁安装，先用基线的 `vendorNotices` 和 `harmonyNativeNotices` 组合 Windows x64、macOS arm64 文本。两份均缺下表前三项的完整 LICENSE 和相应版权行。锁定 Vite 6.4.6 用三个生产配置和 `write: false` 核对实际贡献，修复后又按这三个配置落盘。没有由早期生成文本推断历史安装包缺件。

由 `@electron/asar` 提取两目标的 `app.asar/THIRD_PARTY_NOTICES.txt`，在各自的组件段落查找对应 npm 包的完整原文。行号仅用于定位本次结果。下表的渲染端分块是动态入口。

| 组件 | 生产文件 | 本轮声明起始行 | 独立原件 |
| --- | --- | ---: | --- |
| fs-extra 11.4.1 | `main/index.js` | 2587 | `node_modules/fs-extra/LICENSE`，JP Richardson，2011–2024 |
| plist 5.0.0 | `main/index.js` | 4537 | `node_modules/plist/LICENSE`，Nathan Rajlich |
| @xmldom/xmldom 0.9.12 | `main/index.js`、`renderer/assets/App-ZSwEHpWq.js` | 1168 | `node_modules/@xmldom/xmldom/LICENSE`，Christopher J. Brody、@jindw 及贡献者 |
| fs-extra 10.1.0 | `main/index.js` | 2520 | `node_modules/electron-updater/node_modules/fs-extra/LICENSE`，JP Richardson，2011–2017 |

两次构建的 `custom-electron-titlebar` 均由 main 和 preload 引入，同版声明只展示一次。清单含 108 个包路径、41 个输出文件、8 个动态入口。外置 `usb@2.19.1` 来自主进程的 `createRequire`，发行依赖还带入 `node-addon-api@8.9.2`、`node-gyp-build@4.8.4` 和 `@types/w3c-web-usb@1.0.14`。最后一项实际随附许可和包元数据。各目标归档共 227 个文件条目，其中 156 个对应磁盘上的 `app.asar.unpacked`。USB 的 libusb 1.0.30 单列 AUTHORS 和 COPYING，与鸿蒙主机所用的库区分。

## 更新器的惰性缓存

`af36d795` 的主进程打入 `lazy-val@1.0.5`。锁定的 npm 包只有 MIT 元数据和作者信息，缺少完整许可文本和独立版权行。后续提交 `87fcf376` 在[主进程配置](../../script/lib/desktop-vite.ts)中精确匹配 `/^lazy-val$/`，让 `electron-updater@6.8.9` 使用[自有实现](../../src/main/lib/updaterLazy.ts)。随包自有实现段保留 MIT 正文、文件路径及原有贡献者署名。已移除旧补充件、专用读取分支和该项复核摘要。

[打包回归](../../test/desktop-vite.test.cjs)用同一个 Vite 配置加载真实 CommonJS `AppUpdater`，用本地夹具提供 Electron 接口、配置、灰度用户 ID 和更新服务。并发检查只加载一次配置、生成一次 ID，切换配置路径后仅重新加载配置。[缓存回归](../../test/updater.test.cjs)覆盖同步异常重试、异步失败后复用同一 Promise、预设及覆盖值。[声明回归](../../test/desktop-notices.test.cjs)验证暂存和归档同时缺少新署名时验包会失败。未通过实际更新服务下载或安装更新。

对照 `af36d795` 和 `87fcf376` 的产物图，`main/index.js` 仅将 `node_modules/lazy-val/out/main.js` 换为 `src/main/lib/updaterLazy.ts`，preload 和 renderer 图完全相同。`--review-inputs` 生成的候选摘要仅少原包一项。两平台隔离归档的 41 个输出均逐个提取并核对摘要，JS、随包声明、归档路径及解包目录均未检出 `lazy-val`。

根锁文件和暂存锁文件仍保留该包的开发期记录，打包工具及直接经 Node 加载的更新器仍按 npm 解析。发行目录的生产安装未装该包，锁文件不进 ASAR。验包报告将该路径归入 `excluded.noDesktopInput`。升级更新器时应重跑打包回归，核对它使用的接口和别名是否仍然匹配。

## Tango 的模逆元

`fc7fa1ed` 的 [Tango ADB](../../vendor/tango/SOURCE.json) 在 `crypto.ts` 内联函数中标注了 [Dipu 的回答](https://stackoverflow.com/a/51562038)。该提交保留历史补充说明和 CC BY-SA 4.0 原文。新实现只改变当前源码和后续构建的输入，历史版本仍须按各自实际材料复核。

`31fc8d1c` 删去旧函数和专用的余数辅助函数。独立实现者仅依据数值接口和数学定义编写[新模块](../../vendor/tango/adb/src/daemon/mod-inverse.ts)，未查阅旧函数、其编译结果或外部实现。它用 BigInt 在一次扩展欧几里得迭代中同步更新余数及系数，无需存储步骤再回溯。[原入口](../../vendor/tango/adb/src/daemon/crypto.ts)保留同名导出及公钥字段的符号和字节序，类型声明不变。参数限定为安全整数，模数至少为 2。无效参数或无逆元返回 `NaN`，包括旧实现有时接受的超出安全范围的整数。ADB 只用模数 `2 ** 32` 和公钥模数的低 32 位。

- 运行 `npm run build:tango` 和 `node --test test/tango-*.test.cjs test/desktop-vite.test.cjs`，39 项通过。[数学和编码回归](../../test/tango-mod-inverse.test.cjs)穷举模数 2 至 64、输入从 `-2m` 至 `2m` 的 8,379 组组合，并覆盖安全整数边界。使用内存中临时生成的 RSA 密钥核对 ADB 公钥的负逆元、模数、指数、两种缓冲区写法及签名兼容性。签名本身不调用求逆函数。两个 TS 源文件通过单独的严格类型检查。
- 用 Python 3.13.5 的 `random.Random(361)` 先生成 10,000 个 32 位无符号数，固定模数为 `2 ** 32`，再生成 10,000 对安全整数，模数从 2 至最大安全整数。逐项对照编译后公开导出和 `pow(a, -1, m)`，11,178 组可逆、8,822 组不可逆，全部一致。
- 与 `fc7fa1ed` 相比，三路生产图仅主进程新增 `vendor/tango/adb/esm/daemon/mod-inverse.js` 输入。清单保留 `@yume-chan/adb@2.6.4`、Simon Chan 的完整 MIT 原文和项目改动说明，写明新模块的自有 MIT 许可。候选摘要仅移除旧求逆实现对应的两项补充材料。两套隔离 ASAR 均直接提取核对，未再随附旧段落。
- `node --test test/desktop-notices.test.cjs test/desktop-asar.test.cjs` 通过 11 项。对替换前的 Windows 隔离归档及同次产物图运行新检查，按预期报 `Missing local modInverse`。这可拦截仍使用旧内联实现的缓存。另一次独立只读审查覆盖数值接口、导出、声明和回归，未发现阻塞问题。

## 生成与复验

1. [构建插件](../../script/lib/desktop-output.mjs)在 Vite 写出产物后记录各块的贡献模块、动态引用、资源和摘要，另存 `desktop-audit/{main,preload,renderer}.json`。包含 CommonJS 代理对应源、别名、链接包和 CSS 处理器解析的资源。用 `removed` 标注无输出贡献的输入。UI 图标由 [45 个 SVG、掩模样式及默认图](../../src/renderer/icon/README.md)对应的 MIT 原文覆盖。[品牌图](image-provenance.md)由[图标清单](../../build/mac-icon/manifest.json)核对，随包声明注明 Scrcpy Plus 原创图标适用 MIT，不授予商标权。
2. [构建入口](../../script/build.mjs)在发行目录执行 `npm ci --omit=dev` 后，[清点程序](../../script/lib/desktop-inventory.mjs)逐级解析外置模块、实际筛入的文件与锁定来源。`noDesktopInput` 列出没有进入桌面输出或生产安装的锁条目，包括仅构建工具。Node 内置模块和 Electron API 另列，参照 [Electron 运行库记录](electron-runtime.md)。Vite 注入的运行时辅助代码使用其核心和 CommonJS 插件的许可段落。
3. [原文核对](../../script/lib/desktop-materials.mjs)按实际包读取许可、版权、NOTICE、样式及代码内附加声明。与[复核摘要](../../vendor/desktop-notices/reviewed.json)逐文件比较并核对版本、来源和锁定完整性。缺件、改动或新增未核准的交付项会阻止构建。相同来源、版本、声明和修改说明才合并，保留输入目录和各入口。原有 Echo、surunzi、[历史来源](../../vendor/manifest.json)、自有实现、[#362](https://github.com/MonsterXia/scrcpy-plus/pull/362)、Android 与鸿蒙段落继续随包。
4. [验包程序](../../script/lib/desktop-notice-check.mjs)不调用声明生成器。它重新读取图、发行依赖和上游原文，按段落核对，另将[实际 ASAR](../../script/lib/desktop-asar.mjs)与同次暂存逐文件比较。核实外置包版本、目标预构建和解包文件集合。仅接受原始元数据或锁定打包器的精简结果。macOS 重签的 binding 还要核对签名前摘要、同次签名副本和系统验签。普通检查报告在 `dist/desktop-audit/`，不随安装包分发。
5. 完整构建和安装复查独立复制的 Android、鸿蒙、iOS 声明与平台图标。继续使用原生专项检查核对可执行文件、安装器和运行库。[Windows 安装检查](../../script/check-windows-install.ps1)和 [macOS 安装检查](../../script/check-macos-install.mjs)在当前包安装后运行验包，历史升级基线不套用本次来源。冒烟流程再比对运行中读取的声明和同次构建文件。

普通 [CI](../../.github/workflows/ci.yml) 在应用测试后进行双目标隔离装配。使用锁定的 electron-builder 文件过滤、包元数据转换和 ASAR 写入器，保留各目标单独的暂存目录。两目标共用本次生产安装的副本，使用各自的 USB 预构建。未启动 Electron，也不包含 WDA、设备资源、签名或完整安装器。完整打包任务和 [Release Build](../../.github/workflows/build.yml) 通过安装入口复查成品。

```sh
npm ci --no-audit --no-fund
npm run check:desktop-notices
# 用上步输出的目录替换 <session>，每个目标单独复验
node script/check-desktop-notices.mjs <session>/win32-x64/desktop-audit/isolated win32-x64 <session>/win32-x64 --isolated
node script/check-desktop-notices.mjs <session>/darwin-arm64/desktop-audit/isolated darwin-arm64 <session>/darwin-arm64 --isolated
# 同提交实际安装后，不加 --isolated
node script/check-desktop-notices.mjs <安装资源目录> <win32-x64或darwin-arm64> <同次构建的暂存目录>
```

依赖变更时可运行 `npm run check:desktop-notices -- --review-inputs`，只在隔离目录生成待复核的 `review-candidate.json`。检查对应的三路图、包内文本、嵌入源码和上游修订，确认新增、删除与修改原因后再更新复核摘要。此命令不能替代正常检查，不自动接受新材料。

## 许可原文和待核事项

2026-12-13，以 `f872aef9` 为基线，复核四项改编的直接来源和当前交付路径。下表区分锁定的直接依赖和更早的参考修订。移植者未注明具体提交时，只记录能核对的范围。四项均保留原署名和许可。

| 来源 | 当前使用范围 | 核对结果 |
| --- | --- | --- |
| [mz](evidence/mz-async-limiter.md#fs-extra-中的-mz) | 主进程两份 fs-extra 的 `lib/fs/index.js`，11.4.1 和更新器嵌套的 10.1.0 | 初次移植的 30 个方法名及顺序与 2.6.0 一致。2.6.0、2.7.0 的 MIT 正文相同。保留两份改编头及[许可](../../vendor/desktop-notices/mz-LICENSE)。 |
| [VS Code](evidence/vscode-derivatives.md) | 渲染进程的 xterm 及插件，主进程和预加载的 custom-electron-titlebar | 7 份入口映射中，25 处 Microsoft 署名对应 21 个不同源文件，匹配各自发布修订。保留 Microsoft MIT、原作者和逐文件署名。没有将所有 Microsoft 文件归为 VS Code 复制件。 |
| [async-limiter](evidence/mz-async-limiter.md#ws-中的-async-limiter) | 主进程 ws 8.23.2 的 `lib/limiter.js`，由 `permessage-deflate.js` 使用 | 找到以本地队列替换依赖的提交。1.0.0、1.0.1 的实现和许可各自相同，已保留 [Samuel Reed 署名及 MIT](../../vendor/desktop-notices/embedded/ws@8.23.2.txt)。 |
| [dd-plist](#二进制属性列表解析器) | [iOS USB 入口](../../src/main/lib/devices/ios-usbmux.ts)调用 bplist-parser 0.5.0 的 `parseBuffer`，进入主进程 | 追到 2012 年初次移植指向的 Java 文件，补保留 2011 年版权行及[历史来源](../../vendor/desktop-notices/embedded/bplist-parser@0.5.0.txt)。 |

`bplist-parser`、`https-proxy-agent` 和后者的嵌套 `agent-base` 从各自的 README 提取完整 MIT 段。[附加署名](../../vendor/desktop-notices/embedded/)继续保留 xterm 样式头、标题栏、MobX、entities、get-intrinsic 等材料。仓内代码、Licia 补充声明与三份补丁见[源码复核](evidence/vendor-sources.md)。原生二进制及安装验收沿用[原生审计](mit-source-audit.md)。

### 二进制属性列表解析器

1. 重新获取 [bplist-parser 0.5.0](https://registry.npmjs.org/bplist-parser/-/bplist-parser-0.5.0.tgz)，按锁文件校验 SHA-512，归档 SHA-256 为 `a18c441d1f6a1a56883093f433b2e498e5225c9dbceeb53c9aee1d8020e5b3a2`。8 个文件与本机安装目录逐字节相同。两种模块入口的映射均含 [bplistParser.ts](https://github.com/joeferner/node-bplist-parser/blob/3174d14349a33f845518349c6283b6c4ec80b743/bplistParser.ts#L76-L159)，Git blob 为 `38fcbe8e4fce75ee4e6ea19f34d04a9c38b7cd16`，生产图使用 `dist/index.mjs`。
2. [2012-08-06 的 JavaScript 初稿](https://github.com/joeferner/node-bplist-parser/blob/e1cd7d13623d64feea5876bbbf867c445ee4c5cd/bplistParser.js#L3)引用 Google Code 主线的 `BinaryPropertyListParser.java`，未固定修订。对照 [dd-plist 移植前的快照](https://github.com/3breadt/dd-plist/blob/4a500636dc436ca8bb2e8f3748a933531f70f18f/src/com/dd/plist/BinaryPropertyListParser.java#L95-L123)，三者都从尾部 32 字节读取偏移宽度、引用宽度、对象数、根索引和偏移表位置，再按对象标记解析数组及字典。Java 类本身未随包交付。
3. Java 文件在 [2011 年改用 MIT](https://github.com/3breadt/dd-plist/commit/52dd48d4064868cfdd35e47ef7611cbef0c052c1)。2012 快照的文件头与[后来独立发布的许可](https://github.com/3breadt/dd-plist/blob/26b2288685ae34ab205cf8699444b900344f1fc0/LICENSE.txt)去掉注释前缀和空白差异后许可正文一致。分别保留 Daniel Dreibrodt 的 2011、2011–2014 文件署名和 2016 许可署名，另附 Node 实现自身的 MIT 声明。

## 本地证据与下一步

以下为合入前 `31fc8d1c` 的本地记录。Windows x64，Node 24.24.0 直接启动 npm 10.9.4，隔离 npm、Electron 和构建器缓存。根锁文件 Git blob 为 `b662c6c779c0b2d111923ced9044c40bffb1106a`。锁定 Vite 6.4.6、Rollup 4.64.12、electron-builder 26.15.3、@electron/asar 3.4.1。以下为隔离装配摘要，不是安装器摘要。

| 目标 | THIRD_PARTY_NOTICES.txt SHA-256 | app.asar SHA-256 |
| --- | --- | --- |
| Windows x64 | `7d7dd7e27b261662cb32fc944add7d98f42911403552782883a6ed59d8f73805` | `7dc418e987fb85bcb97b4afa0ca635ef252328808323b27beb1e2d0f6a67df01` |
| macOS arm64 | `54da2b7067ac59921e008ce6627de8e606f9f4619f6ba2f163bcc59c92ed81cb` | `e5106c587cc552ab81b8212bc763aada0e8ca90a0a924a1e08707dce63633ebe` |

- 在实现提交 `31fc8d1c` 上两次执行 `npm run check:desktop-notices`，每个目标的声明和 ASAR 摘要均重复得到上表数值。第二次另用独立命令复验两个归档。
- `npm test` 最终应用测试通过 2,937 项、跳过 25 项。Licia 生产和 fallback 各通过 606 项、各有 4 项外部夹具待测。此前更新器替换期间，`test/automation-server.test.cjs` 报 `ECONNRESET`，单独复测和完整重跑均通过。未改该模块。
- `npm run lint`（含国际化）、`npm run check:types`、`tsc -b tsconfig.node.json` 通过。[受控构建与篡改回归](../../test/desktop-notices.test.cjs)和 [ASAR 回归](../../test/desktop-asar.test.cjs)覆盖只在 preload 使用的包、动态块、链接包、同名不同版本和署名、不同目录、裁剪项、外置依赖、缺件、版本错配、双份同时漏整段和仅篡改归档。两目标另执行 `node script/check-luna-package.mjs <资源目录> <对应暂存目录>`，均识别 16 份 Luna 声明，未检出旧字体。
- 替换前的 `npm run build` 到 `build:ios` 时明确要求由 macOS 提供同提交的未签名 `IOS_WDA_IPA`。本机没有该输入，替换后只重复桌面隔离装配。该阶段尚无远端 CI 或实际安装证据。

## 主干集成复验

2026-12-13，`5756b8b7` 与 [#367](https://github.com/MonsterXia/scrcpy-plus/pull/367) 的 `b04d0a8c` 对应同一 Git 树 `13046644`。在 Windows x64 用 Node 24.24.0、npm 10.9.4 和锁定的 Vite 6.4.6 重跑 `npm run check:desktop-notices`。每个目标均核对 108 个包位置、4 个外置项、41 个生产输出和 8 个动态块。归档有 227 个成员，解包目录有 156 个成员。从 ASAR 直接提取声明并计算 SHA-256，和检查报告一致。

| 隔离目标 | THIRD_PARTY_NOTICES.txt SHA-256 | app.asar SHA-256 |
| --- | --- | --- |
| Windows x64 | `4e5970dd2aa6a0f2b476b098b00f5ce510ec8634fdb9c1557738cfe9a9e99206` | `ec6a9875c9afec614d6a4bc4e1feb98915279a3f3c7e0e0883099d306417f649` |
| macOS arm64 | `e2003b89f447f5acfceb79b01f96f0c9a53e01089271c3a31c8af5d1e4f09784` | `5b6d6e8ab3b568854ea6ce4fe6bc7180d09985a107e3e1e55f09ea57d6fda433` |

[PR 的 Linux 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49015594798/job/150764880033)应用测试 2,972 项通过、6 项跳过，两个隔离目标也通过。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49016096266) 通过。Linux 作业的两组声明与 ASAR 摘要均与上表不同，差异原因待核。上表只用于追溯这次 Windows 主机的隔离装配。发布验收应对照各平台同次暂存和实际安装内容。

## 补充声明复验

2026-12-13，Windows x64，Node 24.24.0、npm 10.9.4、Vite 6.4.6。更新 dd-plist 与 Licia 声明及[复核摘要](../../vendor/desktop-notices/reviewed.json)后，运行 `npm run check:desktop-notices`。两个目标各核对 108 个包路径、4 个外置项、41 个生产输出、8 个动态块、227 个 ASAR 成员和 156 个解包成员。

| 隔离目标 | THIRD_PARTY_NOTICES.txt SHA-256 | app.asar SHA-256 |
| --- | --- | --- |
| Windows x64 | `a42062c7081a13078109a7ea0b384f83c2eb7409ceb05e803a2c7cba38075810` | `0042dbb5aac1dffc822f4e765b2e2a980c99b21ee4610bdd9a1770c927f8b792` |
| macOS arm64 | `c43bc4c529d0f5818d9360ceb5523de6c1c6956da07226f966bd071967f465aa` | `e57b32fb1d5efc7d37bbca358af08f26f2e87d69c13a79a493c2d566ad4d650e` |

从两份 ASAR 直接提取声明。mz 原文分别出现在两个 fs-extra 段落。xterm 主包、标题栏、ws、bplist-parser 与 Licia 的 Lodash 补充声明各出现一次。Licia 另两组仅供仓内源码对照的材料未进入成品图。

下一步由同提交的 macOS 作业构建 WDA，在两台对应的托管 runner 上走完整 build、pack、安装和冒烟流程。留存提交、锁文件、两份安装器 SHA-256、验包报告和 CI 链接。
