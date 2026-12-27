# 全仓审查、修复与验收总表

2026-12-10，以本地提交 `428f31e91159144f94e463c72177209fc6a88adf` 及当前工作区为基线。第一轮记录 31 项，第二轮最初记录 41 项，逐文件复核和完整回归追加 54 组，合计 **126 组**。同一根因涉及多个入口时合并登记。其中 123 组当时有工作区实现及本机验证记录，3 组当时只交付了第三方重建补丁。PR #322 合入后，在 `0ec20a66` 上将这三项接入安装器打包，另登记 5 组，共计 **131 组**。Windows 原生安装和真机验收见文末。

## 问题与处理记录

| 阶段或专题 | 问题组数 | 查阅入口 |
| --- | ---: | --- |
| 第一轮 | 31 | [五个专题及交接表](../README.md) |
| 第二轮最初登记 | 41 | [设备 15、桌面 10、自动化 4、文件 3、交付 9](../follow-up/README.md) |
| 追加设备、桌面 | 7 | [DEV2-16 至 20](../follow-up/devices.md)、[UI2-11 和 12](../follow-up/desktop.md) |
| 追加 Tango、测试及发布脚本 | 7 | [DEP2-06 至 09](../follow-up/delivery.md)、[BUILD2-05、TEST-01 和 02](delivery-scripts.md) |
| hdckit、Luna、Licia | 10 | [VEND2-01 至 10](../follow-up/vendor.md) |
| Licia 各模块续查 | 16 | [A–I 等 4 组](licia-a-i.md)、[J–R 6 组](licia-j-r.md)、[S–Z 6 组](licia-s-z.md) |
| 应用、自动化与构建 | 11 | [FULL-01 至 11](application-and-build.md) |
| 归档源码 | 3 | [ARC-01 至 03 的对应源码与打包接入](archives.md) |
| 主干合入后复核 | 5 | [鸿蒙采集 DEV2-21](../follow-up/devices.md#dev2-21-鸿蒙采集会话未绑定窗口选定的连接代际)、[安装器 ARC-04 至 07](archives.md) |

## 文件范围

清单已核对 **3,756 个工作区文件和 704 个归档成员**，路径及 SHA-256 差异为 0。仓库文件包括 Git 跟踪文件和未忽略的新文件，含源码、测试、脚本、工作流、配置、历史参考、文档、媒体和已入库二进制。两份逐文件哈希清单自身不参与哈希，以便复验。ZIP 成员以解压后的字节另外校验。未入库的 node_modules、构建缓存与临时产物不在仓库源码范围，重建结果由编译和运行检查覆盖。

| 范围 | 可核查的记录 |
| --- | --- |
| 所有文件和归档 | [工作区逐文件检查与 SHA-256](files.tsv)、[3 个 ZIP 的 704 个文件成员](archives.tsv)。每行标明工具、规则命中和哈希。二进制只对有证据的格式、来源和构建作结论。 |
| 应用、桌面和设备 | [桌面、样式及资源 251 项](desktop-files.tsv)、[设备与原生实现 191 项](device-files.tsv)、[其余 CLI、MCP、公共协议与主进入口 58 项](runtime-files.tsv)。各表可能包含同一链路的不同文件，不能用相加结果代替仓库总数。 |
| 本地依赖 | [18 个包及共享控件](../follow-up/vendor-source-coverage.tsv)。456 个 Licia 模块逐项核对行为与历史契约。[235 项](licia-a-i.tsv)、[111 项](licia-j-r.tsv)、[110 项](licia-s-z.tsv)。[Tango 382 个 TS 源文件](tango-files.tsv)标出实现、转发、声明与依赖，另有[32 个版本的协议回归](../follow-up/delivery.md)。 |
| 构建、测试与发布 | [153 个脚本和交付文件](delivery-files.tsv)、[326 个测试与夹具文件](test-files.tsv)。记录测试入口、断言范围、平台条件，以及通过替身验证的边界。 |

JS/TS 全树使用 TypeScript 语法树、ESLint 结构规则和相对导入解析，另用类型感知规则检查 Promise。HTML、SCSS 及嵌入脚本按语言解析。Python 使用 AST 和 Ruff，工作流使用 actionlint 和 ShellCheck，C/C++ 归档使用语法解析、Cppcheck 与项目引用核对。规则命中单独登记，例如测试故意创建的稀疏数组、读取赋值后再用的 Win32 输出参数、上游保留的非严格模式八进制样例。仅有静态扫描或摘要的文件按该深度登记。

## 验证结果

| 验证 | 本机结果 |
| --- | --- |
| 整仓 Node 测试，启用真实 Chrome | 2,673 项，2,669 通过，4 项只在 Windows 运行的 HDC 命令包装器用例跳过，0 项失败。 |
| Licia 上游 Node 用例 | 正式输出与后备分支各 606 通过。默认套件各留出 4 个外部夹具模块。按上游目录布局在独立临时目录安装 Sinon 19.0.5 与 underscore 1.12.1，四个模块的原始用例在两种输出下各 20 项全部通过。 |
| 构建、检查与安装后的客户端 | 完整构建、ESLint、双语词条和应用 TypeScript 检查通过。独立 CLI 与安装后 MCP 验证通过，发现 44 个工具。 |
| 原生实现 | Python iOS 助手 70 项、Rust 签名器 9 项通过。Android SDK 35 完成 AIDL、javac 和 D8，另检查实际 dex 的内部类。macOS 两种架构 libusb 重建成功，Windows x64 libusb 交叉编译成功。Nsis7z 的 174 个 C/C++ 输入交叉构建为 x86 DLL，并经测试安装包验证实际嵌入字节。 |

在仓库根目录可复验文件清单、构建和主要测试。真实 Chrome 路径与 Xcode 环境按本机安装位置设置。

```sh
python3 docs/maintenance/code-review-2026-12-10/full/verify-coverage.py
npm run lint
npm run check:types
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer npm run build
LICIA_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node --test --test-concurrency=4 test/*.test.cjs
node script/test-licia.mjs
node script/test-licia.mjs --fallback
npm run check:automation-package
```

## Windows 复核（2026-12-11）

在 `master` 基线 `d38465aa` 上核对合入情况：131 组登记项的实现已随 [PR #322](https://github.com/MonsterXia/scrcpy-plus/pull/322) 和 [PR #323](https://github.com/MonsterXia/scrcpy-plus/pull/323) 合入。两份哈希清单对应审查结束时的快照；从 `e9f073f9` 的 Git 对象读取原始字节后，3,756 个文件和 704 个 ZIP 成员与清单逐项一致。[基线主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48589353942) 的测试及 lint 通过，双平台打包任务按条件跳过。

Windows 全量 Node 测试首轮发现一处 macOS 未暴露的回归测试故障：TypeScript 使用正斜杠请求内存中的测试文件，Licia 测试用反斜杠路径作精确匹配，导致声明契约未得到检查。统一解析为本机绝对路径后，2,673 项中 2,653 通过、20 跳过、0 失败，包括 macOS 跳过的 4 项 Windows HDC 包装器用例。复验命令为 `node --test --test-concurrency=4 test/*.test.cjs`。[声明契约用例](../../../../test/utilities-j-r-contract.test.cjs)

本机缺少 MSBuild 和 Visual Studio Installer，原 Nsis7z 重建脚本在查找工具时直接报文件不存在。现在会检查 PATH 和标准安装位置，找不到工具时列出所需组件。已验证工具发现分支、缺少工具时的实际退出结果，以及锁定源码 ZIP 可应用补丁。原生 DLL 编译及安装、升级和卸载仍待具备工具链的 Windows 环境验证。[重建脚本](../../../../vendor/nsis/rebuild-nsis7z.py)

## 待现场验收

- Windows x64 安装、升级、卸载，以及真实 HDC 设备的 USB 拔插、驱动与冻结助手行为。Nsis7z 交叉链接、安装器宏及双层测试包已验证。Windows MSBuild 和完整应用安装链待现场验证。[归档与二进制记录](archives.md)
- Android、HarmonyOS 和 iOS 真机的同键换机、切用户、长传输、摄像头或音频异常、编码器恢复。现有回归使用合成设备或原生编译，现场验收步骤在各专题。[设备](../follow-up/devices.md)、[桌面](../follow-up/desktop.md)、[文件](../follow-up/files.md)
- 签名、公证、真实升级源、远端 CI 和跨平台图形交互。本文记录工作区修复及本地验收，发布候选的提交、签名制品和现场结果按主 Runbook 回填。[交付](../follow-up/delivery.md)、[维护入口](../../../../RUNBOOK.md)
