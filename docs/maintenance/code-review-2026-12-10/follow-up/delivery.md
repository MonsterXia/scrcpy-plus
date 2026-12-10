# 第二轮审查 · 构建、更新验收与本地协议依赖

状态为已修复，专门的无设备回归通过。正式安装包的签名、Windows/macOS 安装升级与真实 USB 设备仍待验证。第一轮构建修复见[原交付 Runbook](../build-dependencies.md)。

## BUILD2-01 安装版更新验收重复切换 Beta 菜单

- **P2 · 本机真实 Electron 45 与空白配置复现。** 新安装版探针先设置复选框到期望状态，再调用 Electron 菜单点击函数。Electron 的包装会再次切换复选框，应用实际收到相反状态。验证打开 Beta 时，回调读到了 false。工作流因此可能检查错误通道或误判设置未保留。[安装验收点击逻辑](../../../../script/check-plus-packaged-update.mjs#L133-L139)、[菜单保存](../../../../src/main/lib/menu.ts#L58-L68)、[第一轮 BUILD-02](../build-dependencies.md#build-02-安装版更新验收仍固定旧版-harmony-安装器)
- **处理与验收。** 让真实菜单完成一次状态切换，读取生效后的菜单和配置再发起更新检查。覆盖打开、关闭、状态已一致以及原位升级后沿用状态。
- **修复和验证。** 验收探针使用 Electron 包装完成一次切换，每次请求前核对菜单状态和配置文件。合成更新探针覆盖打开、关闭、重复请求和写入失败。本机 Electron 45.0.0 使用隔离配置，按打开、重复打开、关闭顺序执行，真实菜单只收到打开和关闭两次事件，配置最后保存为关闭。[探针](../../../../script/check-plus-packaged-update.mjs)、[验收回归](../../../../test/plus-packaged-update.test.cjs)

## BUILD2-02 iOS 冻结制品包含清单以外的残留文件

- **P2 · 真实校验器与临时目录复现。** 校验只遍历清单列出的文件。缓存复用也只核对已列哈希，打包暂存则整目录复制。向合成冻结输出加入普通的未登记文件后，生产校验继续返回有效。因而旧构建在同目录遗留的文件可能随包进入。打包阶段也没有独立重查全部 iOS 暂存内容。[iOS 清单校验](../../../../script/ios-provisioning-resources.mjs#L4-L14)、[缓存复用](../../../../script/build-ios-provisioning.mjs#L45-L50)、[整目录暂存](../../../../script/build.mjs#L40-L46)、[打包前校验](../../../../script/pack.mjs#L89-L98)
- **处理与验收。** 用清单约束完整文件树，明确登记框架别名等必要符号链接。缓存复用与打包时都核对。测试无关文件、半完成暂存、合法 Python 框架链接及 Windows 冻结输出。
- **修复和验证。** 生成与验证共用资源遍历，清单包含每个普通文件的摘要、空目录和符号链接的原始目标。缓存复用、复制后的暂存及封装前均独立核对。通过未登记文件、损坏文件、合成 Python.framework、暖缓存和打包拦截回归。[资源验证](../../../../script/ios-provisioning-resources.mjs)、[缓存回归](../../../../test/ios-build-cache.test.cjs)、[封装回归](../../../../test/release-pack.test.cjs)

## BUILD2-03 WDA 源码缓存损坏后重复构建无法恢复

- **P3 · 实际脚本副本在临时工作区复现。** 下载缓存采用原地写入，读到已存在文件时优先使用，即使缓存长度已截断。向临时目录放入损坏缓存，连续尝试均报源码校验不一致，隔离回环归档端点收到 0 次请求。[归档读取与保存](../../../../script/ios-wda.mjs#L92-L100)
- **处理与验收。** 先校验缓存再复用，损坏时有限度重新获取，校验正确后原子替换。测试已存在且有效、截断、下载中断和重新构建成功。
- **修复和验证。** 有效暖缓存不重写。损坏缓存从固定来源重新下载，流式限制大小并验证摘要，以同卷重命名替换。合成下载中断和摘要失败均保留既有缓存，成功后只获取一次。[归档缓存](../../../../script/ios-wda.mjs)、[缓存回归](../../../../test/ios-build-cache.test.cjs)

## BUILD2-04 CLI 增量构建会把已经删除的技能参考带入独立客户端包

- **P3 · 实际构建和打包清单复现。** CLI 构建递归覆盖技能输出，独立包将整个技能目录带入。临时暖构建放入一份代表已删除源文件的残留参考，再运行真实构建和 npm 打包清单检查，旧文件仍在安装包文件列表中。[复制技能目录](../../../../script/build-cli.mjs#L74-L79)
- **处理与验收。** 重新创建所属技能输出或按确定文件清单复制。比较冷暖两次包内文件，测试删文件、重命名和输出目录有额外文件。
- **修复和验证。** 只重建 CLI 输出中由脚本拥有的自动化技能目录。临时暖构建注入已移除参考文件后，技能成员与冷构建一致。[CLI 构建](../../../../script/build-cli.mjs)、[暖构建回归](../../../../test/cli-skill-stage.test.cjs)

## DEP2-01 Tango ADB SYNC 推送丢失写入错误

- **P2 · 生成的 Tango 模块与合成 SYNC 复现。** 推送把管道和 DONE 写入错误留在独立 Promise，主流程只等 OKAY。注入 DONE 写失败后，生成的模块报告未处理 rejection，推送仍等待且未释放锁。桌面 Android 文件上传和投屏服务上传使用该路径。[推送](../../../../vendor/tango/adb/src/commands/sync/push.ts#L33-L67)、[桌面上传入口](../../../../src/main/lib/devices/deviceFileTransport.ts#L44-L54)
- **处理与验收。** 联合监控写流和回执，任一方失败就回收所属通道，保证锁正常释放。覆盖 DATA、DONE、flush、无回执和回执失败。
- **修复和验证。** 推送合并写入和回执的完成状态，任一分支失败让通道退休，终止管道后释放锁。合成 DONE 写失败在没有回执时立即拒绝并清理。[推送实现](../../../../vendor/tango/adb/src/commands/sync/push.ts)、[端点回归](../../../../test/tango-delivery.test.cjs)

## DEP2-02 Android 直连 ADB 断开后，等待 OPEN 或发送许可的请求仍挂起

- **P2 · 生成的 Tango dispatcher 与合成传输复现。** 传输 EOF 后 dispatcher 标记断开并回收活动 socket，但未完成的 OPEN 初始化器没有被拒绝。已连接的 socket 关闭时也没有唤醒等待写入许可的操作。两个合成用例分别在正常发出 OPEN、正常写入一包后再断开，连接关闭可见，相关 Promise 仍挂起。产品在已确认断开时可以不再显式关闭 Tango。[OPEN 等待和 dispatcher 清理](../../../../vendor/tango/adb/src/daemon/dispatcher.ts#L395-L411)、[dispatcher 回收](../../../../vendor/tango/adb/src/daemon/dispatcher.ts#L485-L491)、[等待写许可](../../../../vendor/tango/adb/src/daemon/socket.ts#L116-L124)、[Socket 关闭](../../../../vendor/tango/adb/src/daemon/socket.ts#L171-L174)、[桌面断连清理](../../../../src/main/lib/devices/android.ts#L364-L381)
- **处理与验收。** 显式关闭、端点 EOF、读错误和对端 CLSE 都结算等待打开、等待发送和活动流。确保清理仅结算一次，断开的设备不会再收到写入。验证 OPEN 前断连、等待 ACK 断连及再次连接。
- **修复和验证。** 上下层分别负责打开请求和写许可的结算。传输 EOF 回收等待中的 OPEN，活动 socket 的可读流和写许可同步结算。合成 EOF 验证两个具有真实包顺序的等待请求都拒绝。[分发器](../../../../vendor/tango/adb/src/daemon/dispatcher.ts)、[端点回归](../../../../test/tango-delivery.test.cjs)

## DEP2-03 Android 投屏启动忽略诊断流失败

- **P2 · 生成的 adb-scrcpy 模块及模拟子进程复现。** 启动同时监听进程输出、退进程和获取投屏通道，但只用后两项控制启动结果。诊断流先失败时，错误成为未处理 rejection，等待的通道和清理不受影响。桌面最后可能依赖外围启动超时才结束。[诊断管道和启动等待](../../../../vendor/tango/adb-scrcpy/src/client.ts#L154-L189)
- **处理与验收。** 立即观察诊断错误，与启动阶段的其它失败整合，保留正常 EOF 和保留输出的既有语义。测试错误时通道静默、成功镜像、子进程自然退出及只读日志正常结束。
- **修复和验证。** 诊断错误直接竞争启动结果，触发进程清理。正常 EOF 只结束日志。合成诊断失败与无进展通道同时发生时，启动拒绝且各执行一次清理。[启动实现](../../../../vendor/tango/adb-scrcpy/src/client.ts)、[端点回归](../../../../test/tango-delivery.test.cjs)

## DEP2-04 直连 USB 忽略传输状态与短传输

- **P2 · 生成的 USB 连接与合成传输复现。** 写入分支未检查 WebUSB OUT 返回的状态和实际字节数。读取在检查状态之前访问数据。合成 OUT stall 时两次提交均未成功传输，但写 Promise 正常完成。合成 IN stall 时读取抛出 TypeError。输入操作可能因此误认为已发送，等待响应的命令只能由外围超时结束。[USB 写入](../../../../vendor/tango/adb-daemon-webusb/src/device.ts#L139-L158)、[USB 读取](../../../../vendor/tango/adb-daemon-webusb/src/device.ts#L174-L204)、[桌面 USB 使用](../../../../src/main/lib/devices/android.ts#L66-L81)
- **处理与验收。** 检查端点状态、预期长度和零长度包，对 stall 或短包统一报告传输失败或有限恢复。覆盖 IN/OUT、头部、数据段、零长度包和随后正常设备操作。
- **修复和验证。** USB OUT 核对状态及实际长度，USB IN 核对状态、头部和数据段长度，并保留合法零长度分隔包。通过 OUT 和 IN 端点停滞、Windows 延迟断开及重连的合成回归。[USB 传输](../../../../vendor/tango/adb-daemon-webusb/src/device.ts)、[端点回归](../../../../test/tango-delivery.test.cjs)、[断连回归](../../../../test/android-webusb-recovery.test.cjs)

## DEP2-05 Tango ADB SYNC 拉取提前退出且排空失败时不释放锁

- **P3 · 生成的 Tango 模块与合成 SYNC 复现。** 迭代器提前退出时先排空未读包，再到释放锁。读到一个数据包后主动结束迭代，模拟排空期间断连，测试发现释放次数为零。桌面文件下载使用独立同步通道，会由外围通道清理，这个缺陷直接影响复用该通道的调用方。[拉取收尾](../../../../vendor/tango/adb/src/commands/sync/pull.ts#L35-L46)、[桌面同步通道生命周期](../../../../src/main/lib/devices/deviceFileTransport.ts#L16-L35)
- **处理与验收。** 在嵌套收尾中保证释放锁。排空不完整时退役不再安全复用的通道。覆盖正常完成、提前返回、排空期间 EOF 和下一次拉取。
- **修复和验证。** 取消后以嵌套收尾释放锁，无法排空的通道被标记退休并拒绝后续借用。合成 DATA 后取消与排空 EOF 验证锁和通道各结算一次。[拉取实现](../../../../vendor/tango/adb/src/commands/sync/pull.ts)、[端点回归](../../../../test/tango-delivery.test.cjs)

## Tango 逐文件审查与协议回归

逐一检查了 9 个本地包的 382 个 TypeScript 源文件。其中 209 个位于版本目录或版本入口。对每个文件单独运行 TypeScript 语法解析、相对导入解析和构建产物模块加载，再以严格模式和 `exactOptionalPropertyTypes` 检查完整类型图。四项均为零错误。语义审查集中在 ADB 握手与端点状态、SYNC 与 shell 传输、投屏子进程及通道所有权、旧协议选项与控制编解码、公共缓冲和流。对所有 32 个版本执行了默认参数序列化和分片视频头兼容回归。H.265、AV1 和 UHID 仍以源码与文件级检查为主，真机解码、旧服务运行和历史 USB 设备需另行验证。[Tango 来源](../../../../vendor/tango/SOURCE.json)、[版本回归](../../../../test/tango-delivery.test.cjs)

| 包 | 源文件数 | 专门验证范围 |
| --- | ---: | --- |
| adb | 59 | 服务通道、打开、写许可、SYNC 失败和取消 |
| adb-daemon-webusb | 6 | 传输状态、断开与重连 |
| adb-scrcpy | 56 | 32 个版本的启动参数、转发重试和诊断失败 |
| async | 5 | 挂起请求最终结算 |
| event | 6 | 事件和清理接口的源码与文件检查 |
| no-data-view | 8 | 大小端协议值的分片测试路径 |
| scrcpy | 196 | 32 个版本的视频头、选项和 1.21 起的剪贴板 ACK |
| stream-extra | 31 | 管道失败、取消及缓冲成员释放 |
| struct | 15 | 版本头、SYNC 响应和剪贴板 ACK 的结构化读写 |

### DEP2-06 禁用剪贴板自动同步后无法主动写剪贴板

- **P2 · 已修复。** 1.21 至 3.3.3 的选项把主动写入 ACK 和自动同步绑定。禁用自动同步时，序列化主动写入直接抛出 TypeError，关闭稀疏解析表还可能再抛异常。协议服务端独立发送主动写入 ACK。控制开启时始终注册 ACK，自动同步仍只订阅剪贴板事件，清理只调用一次已注册的解析器。[代表性旧版选项](../../../../vendor/tango/scrcpy/src/1_21/options.ts)、[解析表](../../../../vendor/tango/scrcpy/src/base/device-message.ts)、[版本回归](../../../../test/tango-delivery.test.cjs)

### DEP2-07 旧版协议入口缺失或握手版本不匹配

- **P3 · 已修复。** ADB 包有 2.1.1 和 2.3.1 源码，但未从公共入口导出，2.6.1 缺同名连接入口，2.2 默认传入带前缀的版本字符串。补齐公共入口和类型声明，2.2 改用服务端版本字符串。32 个协议版本逐一验证可实例化和默认握手版本。[ADB 包入口](../../../../vendor/tango/adb-scrcpy/src/index.ts)、[2.2 版本选项](../../../../vendor/tango/adb-scrcpy/src/2_2.ts)、[版本回归](../../../../test/tango-delivery.test.cjs)

### DEP2-08 转发握手失败与无 codec 头音频取消遗漏释放

- **P3 · 已修复。** 等待旧版首字节时遇到 EOF，原逻辑直接重试，未关闭前一通道。音频关闭 codec 头时会重新拼接已读字节，原实现未传递取消，读端可能一直持锁。转发重试关闭失败通道，音频及其缓冲传递取消并归还读取锁。合成旧版握手证实失败通道关闭、下一通道保留首个视频数据字节。音频回归覆盖回填及取消。[转发](../../../../vendor/tango/adb-scrcpy/src/connection.ts)、[音频](../../../../vendor/tango/scrcpy/src/2_0/impl/parse-audio-stream-metadata.ts)、[旧协议回归](../../../../test/tango-delivery.test.cjs)

### DEP2-09 取消后向投屏连接遗漏待接收通道和已接收通道

- **P3 · 已修复。** 后向连接释放原本只删除 ADB 转发规则。合成连接收到视频通道后，若控制通道一直静默，释放操作会留下未完成的接收及视频 socket。后向连接现在取消队列，关闭尚未交给客户端的 socket，并仅移除自己获得的转发规则。部分启动和后向回退错误也会释放连接。在独立临时目录重编 Tango 后，通过连续两次释放仍只关闭前一通道一次的回归。[后向连接](../../../../vendor/tango/adb-scrcpy/src/connection.ts)、[回归](../../../../test/tango-delivery.test.cjs)

## 本机验证

- 构建、缓存、CLI 制品、更新与封装脚本目标测试共 46 项通过。可使用 `node --test test/build.test.cjs test/ios-build-cache.test.cjs test/ios-wda-setup.test.cjs test/plus-packaged-update.test.cjs test/release-pack.test.cjs test/cli-skill-stage.test.cjs` 复跑。
- Tango 构建与 13 项目标测试通过。可使用 `node script/build-tango.mjs` 后执行 `node --test test/tango-delivery.test.cjs test/android-webusb-recovery.test.cjs test/tango-build.test.cjs` 复跑。
- 增补后向连接清理后，在独立临时目录重新编译并执行 `test/tango-delivery.test.cjs`，11 项通过。Windows 清单兼容补验见[脚本逐文件复核](../full/delivery-scripts.md)。
- 发布流水线、已签名安装包实装、macOS/Windows iOS 冻结原生制品、Android 和 iOS 真机连接仍待发布平台验收。
