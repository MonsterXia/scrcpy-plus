# 主进程、自动化与更新

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

对应 `40db0801`。审查时四项均已复现。[本地复核脚本](probes.cjs)使用仓库的 esbuild 加载器执行生产模块。只有 CORE-01 读取真实构建目录。其余探针使用内存设备、窗口、账号和发布元数据，均不调用手机、登录服务或 GitHub。

## CORE-01 · P1 · macOS 构建认可的助手清单被运行时拒绝

**影响**　使用本次构建的资源时，iOS 签名、准备 Runner 和依赖 Python 助手的 USB 工作区操作在启动子进程之前就会失败。菜单里能看到 iPhone 不能证明这些功能可用，概览还有独立读取路径。建议在下一次 macOS 发版前解决。

[构建清单生成器](../../../script/ios-provisioning-resources.mjs#L14-L40)给普通文件记录 SHA-256，给符号链接记录类型和相对目标，给空目录记录类型。[构建校验](../../../script/ios-provisioning-resources.mjs#L50-L82)分别接受这三种记录。[IosHelper.verify](../../../src/main/lib/ios-provisioning/helper.ts#L30-L49) 第 38 行却对每条记录都检查 64 位十六进制摘要。即使[安装版关闭原生文件逐个重算](../../../src/main/lib/ios-provisioning/index.ts#L20-L23)，仍先执行这条检查。错误会从 [deviceExecutable](../../../src/main/lib/devices/ios-workspace-operations.ts#L39) 或 [run](../../../src/main/lib/ios-provisioning/helper.ts#L56-L60) 传出。

**证据**　macOS arm64 隔离构建的 `dist/resources/ios-provisioning` 和本地未签名 `.app/Contents/Resources/ios-provisioning` 各有 7,294 项，其中普通文件 7,276、符号链接 18、空目录 0。两份目录的 `validateIosProvisioning` 均成功。对同一目录分别按开发版和安装版参数调用 `deviceExecutable()`，四次均返回 `helper-unavailable`。第一个链接为 `device/_internal/libXau.6.dylib`。这项检查没有启动应用或连接手机，也没有检验线上发行附件。

**建议**　让构建与运行时共用清单结构校验，按类型验证成员，保留路径归属、链接目标、必需文件和 WDA 摘要检查，保留签名后原生文件的处理差异。给 [构建缓存测试](../../../test/ios-build-cache.test.cjs) 增加使用同一清单调用真实运行时的往返测试，包含相对链接、空目录和错误目标。打包验收也应从包内资源取得可执行路径。目前 [工作区 IPC 测试](../../../test/ios-workspace-ipc.test.cjs#L15)直接替换了这一步。

## CORE-02 · P2 · 释放租约后仍能执行尚未派发的输入

**触发**　客户端 A、B 共享一个投屏会话。A 发起按键，等渲染进程回传尺寸期间释放自己的租约。B 仍持有会话，所以窗口和设备输入队列存活。此时 A 的旧按键可能落在 B 新打开的页面。

[输入控制器](../../../src/main/automation/controller.ts#L126-L141) 在入队和出队时按 `clientId` 查租约，随后等待 IPC，派发前只检查取消信号与帧信息。[释放逻辑](../../../src/main/automation/sessions.ts#L133-L153) 在还有其他所有者时直接移除旧租约。[输入队列](../../../src/main/automation/input.ts#L118-L131)没有绑定租约 ID。重新取得的租约还会被排队中的旧操作接受。

**证据**　固定在首个元数据请求处等待。A 的两个按键为 Home、Back，释放时已派发 0 次，释放后 A 的租约数为 0。继续回传元数据，实际派发 Home，Back 才报 `UNAUTHORIZED`。若 A 在回传前取得新 ID，两次旧按键均派发并返回成功。两组均只记录后端调用。

**建议**　把租约代次与排队操作绑定。出队、等待元数据后和第一次设备写入前均校验同一租约。释放时取消该租约尚未派发的动作，已按下的触点仍须执行抬起清理。分别验证仅 B 留存、A 重新取得租约、GUI 留存及最后所有者关闭。

## CORE-03 · P2 · iOS 配置写入失败仍改变内存中的签名团队与设备归属

[选择团队](../../../src/main/lib/ios-provisioning/manager.ts#L97-L107)在保存前修改共享 `data.team`，[准备设备](../../../src/main/lib/ios-provisioning/manager.ts#L166-L183)同样先修改 `data.devices`。当目录不可写或原子替换失败，[落盘队列](../../../src/main/lib/ios-provisioning/index.ts#L46-L52)会拒绝请求，但旧内存状态没有恢复。后续交互优先取 [team](../../../src/main/lib/ios-provisioning/manager.ts#L126)，[后台续期](../../../src/main/lib/ios-provisioning/manager.ts#L246-L254)也会枚举未成功保存的设备。

**证据**　使用两个合成团队，令 `save` 拒绝。切换至第二个团队返回 `write-failed`，随后再次准备仍用第二个团队的 Bundle ID 检查。设备绑定也保存失败后，`managed(udid)` 为 `true`。这是内存与持久状态分叉，模拟安装没有产生真实签名或设备变更。

**建议**　构造下一份配置快照，持久化成功才发布到内存。若设备操作已经完成而保存失败，记录需要重新核对的状态，避免自动重复安装。补测首次绑定失败、替换旧绑定失败、恢复写入以及新进程重读。

## CORE-04 · P3 · 检查更新的准备阶段会读到点击后的 Beta 设置

[菜单](../../../src/main/lib/menu.ts#L43-L68)只禁用检查项，Beta 仍可切换。[协调器](../../../src/share/main/lib/updater.ts#L168-L184)先显示检查窗口，等待可能未结束的上一项工作，再调用更新器。[版本提供方](../../../src/main/lib/ReleaseProvider.ts#L23-L32)仅提前记录取消令牌，到 [getLatestVersion](../../../src/main/lib/ReleaseProvider.ts#L46-L57) 才读当前偏好。与[项目约定](../../../.agents/skills/scrcpy-plus-project/references/architecture.md)中“检查中改选项仅影响下一次检查”的边界不一致。

**证据**　用锁定的 `AppUpdater` 开始一次关闭 Beta 的检查，将本地灰度 ID 读取挂起一轮，再打开 Beta 并返回 ID。模拟源提供 `1.0.1` 和 `1.0.2-beta.1`。第一次检查选择了后者。若已经进入提供方并开始请求，偏好就已固定。没有发生下载或安装。

**建议**　在接受一次新检查时就保存偏好，随该次检查传给提供方。测试覆盖等待旧下载、灰度 ID 读取和首个请求已发出的时点，补充开到关的反向用例。

## 覆盖与复验

- 从主进程启动、配置写入与菜单追到窗口和退出逻辑。检查 CLI 参数、标准输入、文件输出、服务发现和取消，MCP 工具名与协议映射、二进制响应、租约回收、帧引用、Android 与 iOS 转发、HDC 命令及各平台安装适配器。设备侧结果统一见[设备报告](devices.md)。
- 更新覆盖 API 和网页回退、平台元数据、分段断点重试、200 整包回退、合并校验、错误窗口和 Windows 退出顺序。重跑 [下载测试](../../../test/update-download.test.cjs) 所含的真实 NSIS 更新器加本地传输夹具，未启动安装器。平台原生交接待验。
- 在基线源码根目录安装锁定依赖后运行下列命令。省略最后的目录只跑后三项。检查打包目录时将参数换成包内 `Contents/Resources/ios-provisioning`。脚本打印观察值，退出成功只代表探针执行完毕。

```sh
node docs/maintenance/code-review-2026-12-12/probes.cjs dist/resources/ios-provisioning
```
