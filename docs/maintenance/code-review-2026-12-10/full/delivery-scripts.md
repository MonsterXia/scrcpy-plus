# 发布、构建和验收脚本复核

逐文件复核覆盖 `script/` 和 `.github/` 下现有 153 个跟踪或待纳入的文件，包含 14 个 GitHub 配置和工作流、138 个脚本或配套文档，以及 1 个预览 PNG。表中记录每个入口的职责、已检查的异常分支和合适的验证边界。路径集合与当前 Git 列表逐一对照，缺失和重复均为 0。[逐文件记录](delivery-files.tsv)

## BUILD2-05 Windows 离线媒体审计不兼容 iOS 清单成员类型

- **P2 · 已修复。** 资源清单开始记录空目录和符号链接后，Windows 离线媒体审计仍对所有 `device/` 成员直接读取文件摘要。新清单包含空目录时会抛 `KeyError: 'sha256'`，即使普通文件完整也会中断升级验收。审计现在识别成员类型，继续逐文件验证 SHA-256，检查已登记的链接及其目标并保留对未登记文件的拒绝。安装器可省略空目录。[审计入口](../../../../script/audit-windows-ios-media.py)、[资源清单](../../../../script/ios-provisioning-resources.mjs)
- **证据。** `node --test test/windows-ios-media-audit.test.cjs` 在修复前以 `KeyError` 失败，修复后通过。合成 Windows 冻结输出带一项空目录，仍可完成 PE/PYZ 清点，添加未登记文件后会拒绝。原生 PE/PYZ 读取由 fixture 替换，真实 Windows 成品仍由安装验收覆盖。[回归](../../../../test/windows-ios-media-audit.test.cjs)

## 验证边界

- GitHub YAML 和嵌入 shell 复用本轮 actionlint 与 shellcheck 结果。Node/TypeScript 和 Python 复用本轮语法、Promise 与语义检查结果。
- `swiftc -typecheck script/check-macos-folder-picker.swift` 和 `swiftc -typecheck script/check-macos-menu-input.swift` 在本机均通过。原生菜单和文件选择器实际操作仍需要 macOS 图形会话和无障碍权限。
- Windows PowerShell、已签名平台制品、历史安装包、真实设备和公开更新源保留现场或既有 CI 验收入口。此处的合成和离线验证未覆盖这些环境。
- 第二轮构建和本地 Tango 运行库修复及端点验证见[交付 Runbook](../follow-up/delivery.md)。历史安装验收与当前 Plus 安装验收分别保留原入口。

## 测试目录复核

复核覆盖 `test/` 的 326 个文件，包括 290 个测试模块、25 个夹具及 11 个 helper。逐文件记录源测试的范围、同一文件中的异常路径和外部依赖。纳入本轮新增 Licia 断言后，TypeScript AST 识别 2,318 处静态测试注册及 10,389 处内联断言。运行时根据数据展开的参数化用例、子用例和子进程内断言由实际测试数体现。补查动态夹具、Windows/POSIX 和 Chrome 跳过条件，以及 Promise 规则命中项。模块级 `node:test` 注册交由测试框架，捕获竞争用例的 `observed` 在 `Promise.all` 中等待。仅将源码形状、生成文件或替身行为用作对应范围的证据。[逐文件测试复核](test-files.tsv)、[捕获回归](../../../../test/capture-sessions.test.cjs)

### TEST-01 两个 404 回归能在未调用模拟服务时通过

- **P3 · 已修复。** 测试若只等待 workflow 代码执行，提前返回同样会满足 404 被忽略的预期。现在分别要求读取前失败只有 `get`，删除阶段失败已经执行 `get` 和 `delete`。在临时目录中将本地 workflow 主体替换成空返回，修复前两条回归通过，修复后两条均失败。使用真实 workflow 和合成 GitHub I/O 的 59 项用例通过。[Sourcery 测试](../../../../test/sourcery-quota-comments.test.cjs)

### TEST-02 两个 Chrome runner 没有逐模块确认保留用例已注册

- **P3 · 已修复。** DOM runner 原来只断言总数至少等于模块数。浏览器原语 runner 使用固定总数，依然缺少每个模块的注册判定。一个模块完全漏测时，其他模块的用例数可掩盖缺口。两个 runner 现在拒绝没有注册任何用例的模块，再检查已有总数。添加空注册的合成模块后，修复前两项都因未拒绝而失败。修复后使用本机真实 Chrome 运行两个测试文件，共 25 项通过、0 跳过。DOM runner 实测保留的 45 条上游用例仍全部执行。[DOM 回归](../../../../test/licia-dom-rewrite.test.cjs)、[浏览器原语回归](../../../../test/licia-browser-primitives-rewrite.test.cjs)
