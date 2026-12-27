# 全量续查 · 自动化、文件和构建入口

以下条目独立于[第二轮的自动化](../follow-up/automation.md)和[文件工作区](../follow-up/files.md)。无真机夹具只使用临时目录、模拟时钟和进程替身。

| 编号 | 后果与修复 | 回归与验收 |
| --- | --- | --- |
| FULL-01 · P2 | 手工 Android 构建把 Java 文件名映射成顶层 class，漏掉内部类和匿名实现。还会删除当前调用目录中的 `classes.dex`，目标路径含空格时提前失败。脚本现在使用私有构建目录，归档 javac 的完整输出，再由 D8/dx 处理，成功后才替换最终文件。[手工构建](../../../../vendor/scrcpy-server/server/build_without_gradle.sh) | 使用 SDK 35 和 Build Tools 35.0.0，从带有同名标记文件的外部临时目录启动，将输出设为带空格的路径。AIDL、javac、D8 依次成功。dexdump 包含 `Server$Completion` 和显示监听器 Stub/Proxy，调用目录标记保持原内容。旧 dx 入口需相应 SDK。 |
| FULL-02 · P2 | 桌面实际使用的 JavaScript 构建器在所有运行间复用 classes、gen 与参数文件。一个构建清理时可能删除另一个构建的输入。每次编译现有自己的暂存目录，最终服务由同卷重命名发布，异常也会清理。[JavaScript 构建器](../../../../script/lib/android-server-build.mjs) | [构建入口测试](../../../../test/android-server-build.test.cjs)覆盖 macOS 与 Windows 参数边界和内部类，另用本机 SDK 执行完整桌面构建。 |
| FULL-03 · P2 | CLI 的空数字值会由 `Number('')` 转成 0，空坐标可能成为有效点击。协议还把显式的空截止值当成默认值。现在在操作分派前拒绝，0 仍可作为合法坐标。[CLI](../../../../src/cli/index.ts) · [协议](../../../../src/common/automation/protocol.ts) | [真实 CLI 用例](../../../../test/automation-cli.test.cjs)与[遍历全部公开操作的契约测试](../../../../test/automation-protocol.test.cjs)。 |
| FULL-04 · P2 | 自动化服务启动探测与可执行文件检查可能耗尽截止时间，此时还会启动桌面。子进程因信号退出也未计为失败。现在派生进程前再核对期限，并识别因信号终止的子进程。[CLI 启动](../../../../src/automation/start.ts) | [CLI 测试](../../../../test/automation-cli.test.cjs)在可执行文件检查期间推进截止时间，断言不会派生子进程。 |
| FULL-05 · P2 | 安装源打开后正常并发截断，读取流会提前 EOF，旧逻辑仍把短副本交给平台安装器。安装前现在比对已打开源与暂存的长度，并复核源修改时间。[暂存实现](../../../../src/main/automation/adapters/installSource.ts) | [安装源测试](../../../../test/automation-install-source.test.cjs)在初检后截断临时 APK，确认安装回调没有被调用。 |
| FULL-06 · P2 | 二进制产物缺少标识或 MIME 类型时仍能通过校验，MCP 可据此生成无效资源说明。现在输入和输出共同校验两项必填字段，按 MIME 类型检查负载上限。[协议读取器](../../../../src/common/automation/wireReader.ts) | [二进制协议](../../../../test/automation-binary.test.cjs)和[MCP 工具](../../../../test/automation-mcp.test.cjs)回归。 |
| FULL-07 · P3 | Windows 更新验收、模拟 iOS 渲染器与 UI 预览的 Electron 初始化或导航失败时，异常脱离调用链，外层可能一直等到超时。各入口现在观察失败并以状态 1 退出。HDC 初始化也由主入口接收异常并记入日志。[Windows 验收](../../../../script/check-nsis-jump-list.cjs) · [iOS 渲染器](../../../../script/check-windows-ios-renderer.cjs) · [预览](../../../../script/ui-preview/main.cjs) · [HDC 启动](../../../../src/main/index.ts) | 用 Electron 替身让导航或 Jump List 初始化失败，检查三个脚本的退出状态。HDC 启动与其他桌面服务的交互由[生命周期测试](../../../../test/desktop-lifecycle.test.cjs)覆盖。Windows Shell 仍需安装版验收。 |
| FULL-08 · P3 | 准备 NSIS 对应源码时直接覆写 ZIP，写盘异常会破坏上一次可用归档。现在先在同一卷完成并关闭 ZIP，再替换目标。[归档生成器](../../../../script/prepare-nsis-sources.py) | 先生成只有一个文件的有效 ZIP，模拟新归档写入时磁盘错误，验证旧成员仍可读且目录里没有半成品。 |
| FULL-09 · P3 | 设备文件名检查允许孤立 UTF-16 代理码元，编码为 UTF-8 时会变成另一个文件名。现在拒绝无法无损编码的名称。[文件名校验](../../../../src/common/deviceFiles.ts) | [文件请求测试](../../../../test/device-files.test.cjs)覆盖孤立代理、正常补充平面字符和替换字符。 |
| FULL-10 · P3 | GUI 长时间保留投屏时，已释放租约同时留在活动客户端表和五分钟重试表。重试窗口过后仍可能保存每一个旧客户端。现在退还租约时同步移出活动表。[租约登记](../../../../src/main/automation/sessions.ts) | [时钟回归](../../../../test/automation-sessions.test.cjs)验证 299999ms 时重复释放仍成功，300000ms 时已回收，原 GUI 会话继续存在。 |
| FULL-11 · P2 | 工作区临时选择异步持久化失败时，全局保存辅助函数吞掉错误，显式等待保存的调用者也得到成功。将后台记录错误限定在选择器调用处，保存函数继续返回真实结果。[调用方](../../../../src/renderer/main/store/index.ts)、[保存辅助函数](../../../../src/renderer/lib/util.ts) | 从完整套件定位到普通值写入和 IPC 拒绝回归，核对 MobX 快照、成功回执与原始拒绝。[回归](../../../../test/hap-drop.test.cjs) |
