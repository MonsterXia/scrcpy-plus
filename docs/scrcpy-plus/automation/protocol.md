# 自动化协议 v1

来源：`src/common/automation/protocol.ts` 与 `descriptions.json`。后者为机器接口的稳定英文描述，不随桌面界面语言变化；中文操作说明见本目录。

## 本地传输

仅当启动桌面时设置 `SCRCPY_PLUS_WDA_MODE=external`，`doctor` 才在 data 中返回 `wdaMode: "external"`。此实例使用已运行的 WDA，禁用受管理的 WDA 准备、恢复和续签。常规实例的行为和返回格式保持不变。

Electron 服务仅在 `127.0.0.1` 随机端口监听。`<profile>/automation/discovery.json` 保存 apiVersion、endpoint、instanceId、pid 和私有 token；不可复制到问题报告。请求使用 `Authorization: Bearer <token>` 和 `X-Scrcpy-Instance`；Host 必须匹配实例 endpoint，Origin 请求被拒绝，无 CORS。客户端检查服务进程存在，握手校验实例，避免只按端口连接。

服务依赖 Electron 的同 profile 单实例锁；另有 `server.lock` 防止服务重复启动。仅已取得 Electron 单实例锁的启动路径可回收确认进程已死亡的锁。身份无法确认时失败，不按进程名称批量清理。

POSIX 目录使用 0700，凭据文件使用 0600，并拒绝符号链接目录和非当前用户的凭据文件。Windows 通过 .NET 为自动化目录设置独立 ACL，禁用目录的权限继承，仅授予当前用户 SID 完全控制权限。目录内新建的凭据文件继承这条规则，设置失败时拒绝启动服务。Windows 自动化测试读取实际目录及凭据文件的 ACL。实现接口见 [Microsoft Directory.SetAccessControl](https://learn.microsoft.com/en-us/dotnet/api/system.io.directory.setaccesscontrol?view=netframework-4.8.1)。

## 请求与结果

`POST /v1/call`，Content-Type 为 application/json，请求体最多 1 MiB：

```json
{"apiVersion":1,"requestId":"example-1","clientId":"cli:example","operation":"devices.list","params":{},"timeoutMs":30000}
```

`requestId` 和 `clientId` 仅允许 1—128 个字母、数字、下划线、点、冒号和连字符。操作、参数及类型严格按 schema 校验，不支持通用 IPC 调用。

成功：`{apiVersion:1,requestId,ok:true,data:...}`。
失败：`{apiVersion:1,requestId,ok:false,error:{code,message,retryable,outcome}}`。

`outcome` 为 not-started/completed/unknown；无对应确认时不能把 timeout/cancelled 当作已回滚。意外后端异常转换为通用错误，不回传原始堆栈、设备日志或密钥。普通结果上限 1 MiB；截图成功响应使用下述二进制契约。

服务在收到完整请求后启动剩余期限；CLI 从命令开始计时并扣除准备耗时。连接断开、截止或退出会传播 AbortSignal。旧后端若不支持取消，不因此谎报设备操作已撤销。requestId 仅关联诊断，不提供持久去重。

对 `screen.snapshot`，如果 HTTP 响应必须结束，而 Windows HDC 包装器的传输仍可能运行，服务返回 `OUTCOME_UNKNOWN`、`outcome: unknown`、`retryable: false`。后台取消继续等待有界的进程树清理。包装器启动前或确认停止后仍沿用普通截止结果。CLI 和 MCP 保留有效的服务响应。如果请求已经发出而客户端无法得到有效结果，客户端无法确认传输进度，返回同一组不可重试的未知结果。请求尚未发出时沿用原有取消和超时分类。

## 代码定位

- 契约与退出码：`src/common/automation/protocol.ts`。
- 能力：`src/common/automation/capabilities.ts`。
- `src/main/automation/{server,auth}.ts` 处理服务端传输和鉴权。`src/automation/{discovery,client}.ts` 负责服务发现和本地客户端连接。
- 业务注册与设备适配：`src/main/automation/service.ts`。
- 生命周期/profile：`src/main/automation/{lifecycle,profile}.ts`、`src/main/index.ts`。
- 响应编码：`src/common/automation/wire.ts`。两个 bin 的响应解码、二进制长度与 artifact 校验：`src/common/automation/wireReader.ts`。
- `src/cli/` 处理命令行参数和输出，`src/mcp/` 管理工具和权限。桌面、CLI 和 MCP 在 `src/automation/workflowRunner.ts` 执行脚本。

协议不兼容的更改必须调整版本；兼容新增操作同步 schema、CLI 参考、能力矩阵和对应测试。

## 截图与会话契约

`screen.capture` 成功的 Content-Type 为 `application/vnd.scrcpy-plus.frame`。正文为 4 字节大端无符号 envelope 长度、UTF-8 JSON 成功 envelope（data.frame）和原始 PNG；JSON ≤1MiB，PNG ≤32MiB。失败仍为 JSON。主机输出路径只由 CLI 处理，服务不接收 output 参数。

`data.frame` 包含 sessionId、frameId、sequence、generation、capturedAt、clock=host、width、height、displayRevision、rotation、mimeType=image/png 和 stale。capturedAt 为画布呈现时间。位图已按显示方向导出，点按、滑动直接使用位图像素坐标，无需再旋转。USB iPhone 的 rotation 记录 WDA 界面方向，即使宽高未变，方向改变也会使旧引用失效。最后 16 份已导出引用最多保留 60 秒。

原生投屏可附带 `geometryEpoch`，表示画布上这幅图所属的显示代次。客户端仍用 `frameId` 指定点按、滑动和滚动的参考图。Android 视频配置改变后，即使宽高相同，也要等新画面绘制完成。等待期间，`screen.capture` 会等待当前代次的画面，`allowStale` 只放宽画面年龄限制。新画面显示后，旧截图引用和旧观察令牌均失效。

Android 首帧须经后端确认属于当前视频配置，会话才进入 `running`。输入排队后会再次检查画面，即使视频配置不变，解码器重置也会使排队中的旧操作失效。若输入因画面变化在派发前被拒绝（`outcome=not-started`），请重新截图并核对操作目标。滑动途中画面失效时，后续移动会停止，已按下的触点会尝试在最后派发的位置释放。此时 `outcome=unknown`，应先核对操作结果。若操作已完成但无法建立观察令牌，服务返回 `OUTCOME_UNKNOWN`，请先核对设备状态，避免重复操作。

USB iPhone 旋转时，ReplayKit 可能切回 WDA 截图。已发送的输入继续等待设备确认，尚未发送的旧画面操作会被拒绝。若画面在签发 `observationToken` 后切换，`--after-action` 可能返回 `INVALID_ARGUMENT`。等待会话进入 `running`，不带旧令牌重新取帧并核对操作结果。不要据此重发输入。

会话入口：`runtime.ts` / `sessionOperations.ts` / `controller.ts`；租约：`sessions.ts`；帧验证和引用：`frameBridge.ts` / `frames.ts`；平台输入：`adapters/{android,harmony}.ts`。专用 preload 的 automationFrameRequest/Result/State 只接受已注册窗口、当前 mainFrame 和匹配请求 ID，不开放任意 renderer 执行。

已呈现帧的元数据读取与 PNG 导出使用独立请求位。其他客户端正在截图时，已完成输入仍可建立下一次观察所需的令牌。每个文档同时最多导出一张截图。WDA 的 PNG 在成功绘制后可以直接导出。下一帧为视频或画面重置时会清除这份 PNG。所有方式均校验帧的新鲜度、方向和显示代际。

释放最后一份租约且 GUI 未接管时，服务立即撤销输入并开始关闭后端。Android 和 USB iPhone 最多等待 5 秒确认，鸿蒙最多等待 15 秒。超时或关闭失败返回 `OUTCOME_UNKNOWN`。原客户端可用 `sessions.leases` 找到原租约，再用 `sessions.release` 重试清理。若关闭仍在进行，重试会等待同一次关闭完成。

确认关闭前，`sessions.start` 对同一设备返回 `BUSY`。即使会话显示为 `error`，GUI 也不能接管，设备发现不会重建这次投屏。确认关闭后，已释放租约的 ID 保留 5 分钟，重复释放旧 ID 不影响新租约。

输入队列按设备串行，取消时仍独立尝试最多 5 秒的触点释放；无法确认则隔离该代际。输入成功只签发新观察屏障，不证明设备业务动作成功。

Harmony 关闭时会取消该捕获 scope 的原生启动/升档首帧等待，再确认正常 onEnd 与资源回收。首帧已经成功的连接由显式停止负责，不因同一时刻的取消提前销毁。此修复减少静止/息屏时无意义的等待，不保证所有设备故障都能在预算内清理成功。

Android 的 `apps.list`、`apps.info`、`apps.install`、`apps.start`、`apps.stop`、`apps.uninstall`、`apps.clear-data` 和 `apps.clear-cache` 可传 `androidUserId`（CLI 为 `--android-user-id`，整数 0 到 2147483647）。传入预期的当前用户 ID 后，后端核对用户再执行，不会切换账号。省略时沿用原有当前用户行为。非 Android 目标传入该参数会返回 `INVALID_ARGUMENT`。

Android 设备发现结果可含 `androidAttachment`，用于本次桌面进程内判断 USB 连接是否连续。不要保存此值或把它传入命令。工作流租约在主进程固定操作目标，输入与启动应用在出队后复核。目标已变化或发现中断导致连接标记失效，且尚未发出命令时，返回 `NOT_FOUND` 和 `not-started`。原投屏通道仍连接且当前画面已绘制时，可以继续手动控制。

`apps.install` 成功的 data 为 `{completed:true,cleanupConfirmed:boolean}`。前者确认设备安装，后者独立报告主机暂存清理；false 不表示安装失败，也不是重装依据。安装本身失败时保留原错误，清理异常不覆盖设备结果。

## MCP 适配

`phone_*` 在 [MCP 简化和多设备自动化模式](mcp.md)注册，使用已有 v1 操作管理会话、帧和输入。编号由单个 stdio 进程维护，不能当作 `frameId` 传给服务。`phone.` 前缀加 UUID 是临时客户端身份，服务在空闲超时后回收其租约。现有 CLI 和完整 MCP 的持久身份规则不变。

[自动化测试与回放](workflows.md)由客户端串联已有的 44 个 v1 操作，不新增通用脚本执行接口。服务在鉴权后根据 v1 的 `clientId` 识别临时客户端，请求中不能指定角色。每个运行目标使用 `phone.workflow.<uuid>` 独立获取和释放租约。`phone.<uuid>` 交互客户端的投屏仍可使用，脚本运行后应重新观察再点击。服务拒绝与正在运行的脚本竞争的输入和启动应用操作。用户在投屏窗口接管后，该设备的后续自动操作会被取消。一次运行的设备列表和变量仅在运行期使用。

Android 的 `apps.list` 可传 `withAndroidUser:true` 返回 `{bundles,androidUserId}`，便于从应用枚举到启动固定同一用户。所有平台的 `apps.list` 可传 `matchLabel`，返回显示名去除首尾空白、忽略大小写后完整匹配的标识数组。`layout.dump` 可传 `withDisplay:true`。Android 在 XML 附件元数据中提供当前 `wm size`（优先覆盖尺寸），根据 XML rotation 为 1 或 3 时交换宽高。鸿蒙提供当前显示尺寸。iOS JSON 保留屏幕点尺寸和可获取的 `enabled`、`visible`、`focused` 布尔值。

## 有限文件结果

screen.snapshot、mirrors.capture、webviews.dom、logs.capture 和 layout.dump 使用 `application/vnd.scrcpy-plus.blob`，同样为 4 字节 envelope 长度 + JSON + 原始字节；data.artifact 包含 artifactId、mimeType、byteLength，日志另含 durationMs/truncated。日志与布局最多 1 MiB，允许空日志。独立截图最多 32 MiB，artifact 的 MIME 类型为 image/png 或 image/jpeg，不携带 frameId。CLI output 不进入服务参数。

CLI 默认以无覆盖方式发布生成文件，依次尝试硬链接和系统独占重命名。目标卷无法安全发布时，错误包含完整暂存文件的位置。发布结果未知时同时提示检查目的路径和暂存路径。
