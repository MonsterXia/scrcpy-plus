# 审查验证记录

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

[返回审查总表](README.md) · [逐文件清单](coverage.tsv) · [构建与平台限制](delivery.md)

## 本机执行结果

2026-12-12，基线 `40db0801`，macOS arm64，Node.js 22.22.3，npm 10.9.8，TypeScript 6.0.3，Electron 45.0.0。应用测试使用已按仓库流程生成的本地包。固件、驱动、商店账号和线上服务的行为不在这些结果内。

| 验证项 | 结果 | 解释 |
| --- | --- | --- |
| 项目静态检查 | 通过 | `npm run lint` 含可见文案、翻译键和占位符，`npm run check:types` 完成 `tsc --noEmit`。额外诊断另列于下。 |
| 全部顶层 Node 测试 | 2,703 项，2,699 通过、4 跳过、0 失败、0 取消 | 耗时约 68 秒。跳过的是 Windows HDC `.cmd` 的端点与参数、前台进程取消、树终止超时、结果未知。桌面 268 项和依赖 62 项定向组均已包含。 |
| [桌面对话框](desktop.md#覆盖与验证) | 4 组通过 | Chrome 无头模式，320×400，中文、英文分别覆盖深浅主题，检查长文本、按钮、焦点循环和分层退出。 |
| [iOS、Android](devices.md#覆盖与验证) | Python 70 项、Rust 8+1 项通过，Android SDK 35 构建通过 | 默认 Python 缺少 `pymobiledevice3` 等依赖，首次得到 20 个错误、1 个失败。换用项目助手虚拟环境重跑完整套件。Java 8 目标和弃用 API 有编译提醒。 |
| [Licia 与本地依赖](libraries.md#范围及验证) | 两种模式各 606 通过、4 待定 | 为外部夹具单建临时环境，ajax、fetch、lazyImport、lazyRequire 两种模式各另跑 20 项通过。默认套件保留待定状态。 |
| 工作流与原生脚本 | 9 个工作流 actionlint、4 个 Shell 脚本 ShellCheck、2 个 Swift 文件 `swiftc -typecheck` 通过 | 另核对 4 个本地 Action 的配置和引用。缺少 `pwsh`，未执行 PowerShell 安装验收。 |
| [生产构建与打包](delivery.md#构建链核对) | 连续 2 次构建及 macOS arm64 未签名打包成功 | 隔离导出基线，复用本地资源与未签名 WDA 缓存，禁用发布。解包目录复现 CORE-01 和 BUILD-01。macOS 两个架构的 libusb 重建摘要一致，Windows 交叉编译限制见专题。 |
| 自动化分发 | 通过 | `npm run check:automation-package` 检查离线 CLI、安装态 MCP、44 个工具和依赖封装。测试时无后台服务。 |

在具备仓库依赖与工具链的源码根目录可重跑以下检查。Chrome 为本机实际路径。构建隔离和设备模拟命令见各专题。

```sh
npm run lint
npm run check:types
LICIA_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node --test --test-concurrency=4 test/*.test.cjs
build/ios-provisioning/venv/bin/python -B -m unittest discover -s native/ios-device
cargo test --manifest-path native/ios-sign/Cargo.toml --locked --offline
npm run check:automation-package
```

## 清单判读

`path` 为仓库相对路径，ZIP 成员用 `!/` 拼接。`batch` 对应总表的八批。`sha256` 来自 Git 原始对象或解压后的成员字节。按路径逐一核对当前扫描输入和固定基线，归档读取时同时检查 CRC。范围不含本次新增文档、忽略的安装依赖、构建目录或本机缓存。这些外部输入只在需要验证运行或构建行为时使用。

`previous` 与 2026-12-10 的[文件清单](../code-review-2026-12-10/full/files.tsv)和[归档清单](../code-review-2026-12-10/full/archives.tsv)按路径和 SHA-256 比较。Git 文件中 3,674 项同路径同内容，71 项同路径内容变化，226 项此前未列。旧表另有 11 条路径不在本次基线。704 个归档成员均相同，仍重新解析。该对照受历史清单自身收录范围影响，不能用来计算两次提交间的新增或删除数量。历史问题没有累计至本次 32 项。

`checks` 记录按文件执行的主要检查或所属构建项目。`cargo-project` 等标记表示所属项目已参与构建，不能据此推断所有可选特性都被编译。`text-build-input` 表示按构建用途分类。710 行仅标有 `sha256`，其中 693 个 Git 文件、17 个归档成员，包括文档、许可及资源。其余路径也都核过摘要。

`signals` 保存主扫描器的规则名和次数，`-` 代表这些规则没有记录提示。Ruff、Cppcheck、编译器及行为测试单独判读。不能用有提示的文件数推断缺陷数，也不能凭空白提示判定功能正确。复核清单可在任意工作区状态下运行，要求当前仓库中存在原提交。

```sh
python3 -B docs/maintenance/code-review-2026-12-12/verify.py
```

## 额外检查与尚未排除的风险

- **JavaScript 与 TypeScript**。对 2,481 个文件做语法树解析、39 条额外 ESLint 规则检查、带类型的 Promise 检查和相对引用解析，含 380 个声明文件。首轮 366 条诊断中，283 条涉及 Promise 构造回调返回值，36 条涉及稀疏数组，22 条涉及普通字符串中的模板符号。解析器对 [Licia 的八进制输入](../../../vendor/packages/utilities/test/isNumeric.js#L6)重复报错，该测试特意使用旧式字面量。带类型检查另报 2,361 条未消费 Promise、31 条等待非 Promise、1 条相同的解析错误。未消费 Promise 提示中 2,358 条来自仓库测试与夹具，其余 3 条在 Licia 测试。常见情形为顶层注册 `test()`。按引用和执行路径复查，未将规则命中自动登记为产品故障。
- **相对引用**。4,015 处通过路径候选或 Node 解析。另 3 处人工追踪到[从工作目录创建的 require](../../../script/check-release-source.mjs#L12)、[由 Vite 处理的 SVG 查询](../../../src/share/main/lib/fileIcon.ts#L7)和 [Licia 旧版上游构建入口](../../../vendor/packages/utilities/upstream/build.js#L6)引用的 `index.json`。最后一处未接入当前生产构建，单独执行旧脚本需另备上游材料。
- **配置与嵌入代码**。检查 318 个 JSON 的语法和重复键，解析 18 份 YAML、6 份 TOML 或 Cargo 锁文件、59 份 XML 类文件。用 PostCSS 复核 70 份样式，用 JSDOM 提取 3 个 HTML 的内嵌脚本并交给 Node 解析，同时解析填入模块名后的 JS 模板。
- **Python**。30 份源码和规格文件通过 AST 解析。额外执行 Ruff 的 `E9,F,B,ASYNC` 规则后返回非零，共 9 条。包括两处轮询、一次测试内同步路径操作、三处循环闭包、两处 `zip` 未声明严格匹配和一处异常链提示。已核对当前闭包调用顺序及输入长度约束。未从这些提示单独证实新的运行故障。
- **多语言语法树**。Tree-sitter 覆盖 186 份 Rust、92 份 Java、70 份样式、3 个 HTML、2 份 Swift、4 份 Bash、1 份 PowerShell 和 605 份 C/C++ 源码或头文件。2,131 处语法提示中，2,045 处来自 C/C++，84 处来自 SCSS，另各 1 处来自 PowerShell 与 Bash。条件编译、宏与语法支持影响识别结果，使用实际编译、其他解析器和人工追踪交叉判断。C++ 另有两处同操作数提示。已补查 Nsis7z 应用本地补丁后的 174 个编译输入以及 Cppcheck 的清理路径提示，部分 Windows 宏需近似展开。未穷尽全部平台组合，详见[归档复核](delivery.md#归档与测试判读)。

## 仍需现场验收

| 场景 | 验收重点 |
| --- | --- |
| macOS 正式签名包 | 核验包内 iOS 助手的真实清单、启动及签名后文件处理，再做升级与重启。 |
| Windows 本机 | 补齐 4 项 HDC 测试、MSBuild 与 NSIS、两种安装范围、UAC 取消和退出重启。对 BUILD-02 做分配故障注入。 |
| 鸿蒙与 Android 真机 | 同键设备重连、多用户批量安装、重命名与断线重叠、直连 USB 慢读及流中断。检查实际操作归属和恢复记录。 |
| iOS 真机 | 广播首帧前旋转、WDA 暂存残留及重试、账号团队选择和设备管理持久化。 |
| 桌面环境 | 多显示器、真实键盘和触控、系统辅助功能、视频解码以及窗口恢复。 |

上述场景仍待验证。当前证据覆盖本地构建、实际生产模块在测试替身下的行为及源码控制流，不能推定公开版本、每种真机或全部系统配置都会出现同一结果。
