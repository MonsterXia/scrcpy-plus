# hdckit 本地客户端独立重写

2026-12-01，分支 `codex/mit-rewrite-hdckit`。基线 `87e36e54`，首批候选 `9a94ea88252466e9506cac73d3ec32d3a6175568`。本批替换一次性设备枚举和持续增删通知。上游 hdckit 0.12.1 的 gitHead 为 `f9196ba9bff030c7f155cea5bfb7ddf07aa1b40e`，本地首次源码导入点为 `3d0720b`。2026-12-01 的目标覆盖整个 JS 客户端。原始来源、归档和导入文件哈希继续保存在 [vendor/manifest.json](../../vendor/manifest.json)。

## 设备发现候选

| 替换路径（相对 `vendor/packages/hdckit/src/hdc/`） | 调用与契约 |
| --- | --- |
| `command/targets.ts` 的 `ListTargetsCommand`、新增 `targetList.ts`，`util.ts` 转导出 `readTargets` | `Client.listTargets()` 在独立、不带设备键的连接上等待写完 `list targets`，读取一帧 UTF-8，返回 `Promise<string[]>`。含大小写敏感的 `Empty` 子串时整帧为空列表。其余按 LF 分隔，只丢弃空行，保留 CR、空格、重复、顺序和网络端口。其他状态文本作为原样条目交给调用方。写入或读取失败沿 Promise 拒绝。 |
| `Tracker.ts`，由既有 `TrackTargetsCommand` 启用 | `Client.trackTargets()` 在新连接等待 `alive` 写完，返回仍支持 Licia Emitter 的 Tracker。立即查询，然后在上一份结果完成 1000 ms 后再查询。同一跟踪连接最多一个快照在途，手动刷新可以并行使用另一个连接。按新列表顺序发 `add(key)`，再按旧列表顺序发 `remove(key)`。成员关系按键判断，事件保留原始重复数。 |
| 同一 Tracker 的终止路径 | socket 错误传递原 Error，远端 FIN 报 `Connection closed`，轮询读写失败停止并发 `error`。主动 `end()` 半关闭所属连接，忽略在途的迟到结果。回调中结束时，当前已开始派发的快照完成。候选同时清理定时器、移除自己的 socket 监听，重复结束只关闭一次。新 Tracker 的成员列表从空开始。 |

实现依据为包公开入口、桌面调用方、既有回环帧样例，以及在基线生成包上观测的命令、回调顺序和错误。保留 `247b793` 对写入顺序、跟踪故障和切换服务后迟到快照的修复。项目对新实现采用 [Scrcpy Plus MIT 文本](../../LICENSES/MIT.txt)，桌面 notices 生成器同时列出新代码、hdckit 原作者和原提交。在设备发现批次，`util.ts` 中的 PID 与端口解析仍来自上游，后续替换见分批记录。独立回退实现提交后运行 `npm run build:main` 即可恢复上批源码及生成入口；本批无持久数据迁移。

## 入口和分发路径

- 桌面 renderer 通过 preload 的 `getTargets` / `getDevices` 调 IPC。主进程 `src/main/lib/hdc.ts` 确定本地端点、调用 `listTargets`、用独立的有截止时间的 shell 读取每台设备参数。跟踪器负责增删通知。换端口时关闭旧跟踪器，未完成的旧跟踪器创建结果也会被关闭。跨平台发现会合并在途查询，并为鸿蒙发现设置 6500 ms 等待上限。[主进程](../../src/main/lib/hdc.ts) · [跨平台发现](../../src/main/lib/devices/index.ts)
- 独立 CLI 与 MCP 把 `devices.list` 发给桌面自动化服务。`src/main/automation/service.ts` 分派到 runtime 注入的同一个 `getDevices`。有限时长的 shell、日志、文件及端口操作另按请求绑定设备上下文，部分直接调用原生 HDC。桌面交互 shell、日志订阅和投屏各自持有长连接。[自动化接线](../../src/main/automation/runtime.ts) · [端口适配](../../src/main/lib/hdc/port.ts)
- 根依赖通过 `file:vendor/packages/hdckit` 解析。vendor 构建从 `src/` 递归编译 CommonJS 与声明，`dist/index.js` 为包主入口。包没有 exports 限制，子路径跟随源码结构。桌面 Vite 将客户端 JS 打入 `dist/main/index.js`。根入口只导出 default Hdc、具名 Hdc、Client、UiDriver；`Target` 由 `Client.getTarget` 返回。本批修正参数读取适配器的类型引用，并由声明消费样例覆盖根与深路径。[包编译](../../script/lib/vendor-build.mjs) · [类型样例](../../test/fixtures/hdckit-discovery-types.ts)
- 主机原生 `hdc[.exe]`、其 USB 库和设备端 Hypium/HOScrcpy 各有来源。hdckit 包内的默认 agent 为 `uitestkit_sdk/uitest_agent_v1.1.0.so`，实测 SHA-256 `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b`。应用构造 CaptureUiDriver 时显式传入 `resources/uitestkit_sdk` 中下载的 agent。桌面构建分别从 `resources/hdc`、`resources/uitestkit_sdk` 和 `resources/native-video` 收集发行资源，须对实际副本及平台分别验收。[资源获取](../../script/resources.mjs) · [发行收集](../../script/build.mjs) · [现有原生清单](dev5-native.md)

## 剩余批次

下表路径相对包的 `src/`；同名 `dist/**/*.js` 和 `.d.ts` 随每批重建。保留 [原包 metadata](../../vendor/packages/hdckit/upstream-package.json)、[上游 MIT 署名](../../vendor/packages/hdckit/LICENSE) 及历史 manifest。可运行源码、声明、原生材料分别跟踪。

| 状态与下一批 | 源码、调用和验收契约 |
| --- | --- |
| 已合入 #153，设备发现 | `hdc/Tracker`、`hdc/command/targets.ListTargetsCommand`、`hdc/targetList` 以及 `hdc/util.readTargets`。根 Client 调用关系保留；兼容 `dist/hdc/{Tracker,util,command/targets}`。真机拔插与桌面切换 HDC 服务仍待实测。 |
| 已合入 #172，握手与连接 | `hdc/{ChannelHandShake,Connection,Command}`。主机通道 4 字节大端长度，问候以 OHOS HDC 开头，已有 16/44 字节样例，响应 12 字节 banner 加 32 字节设备键。保留 `connect/end/write/send/readBytes/readValue/readAll` 及公开 `socket/options`，覆盖分帧、并帧、0 长、EOF、reset 和半关闭。`readAll` 收集到 EOF；旧路径遇到中途 EOF 可能保留已读帧，有限 shell 有独立错误契约。ECONNREFUSED 时本连接仅尝试一次启动配置的 bin，再连原端点。用 finite-shell、shell-timeout 及发现套件复核。 |
| 已合入 #177，客户端门面、端点与服务生命周期 | `index`、`Hdc`、`types`、`hdc/Client`、通过 `hdc/util` 转导出的 `serverPid.getLastPid`，以及 `hdc/command/targets.TrackTargetsCommand` 与 `Tracker.start`（保留 `247b793` 的等待写入顺序）。`Hdc.createClient({host,port,bin})` 默认回环/8710/hdc，兼容环境端口。`new Client()` 的旧默认端口为 5037。保留 `ClientOptions`、`Parameters` 深路径、只读 options、同步验证非空键的 `getTarget`、每次新建的 `connection`、全局端口清单及 `kill` 的 PID 文件语义。桌面仅按退出设置和当前端口决定是否停服。以隔离进程验证服务启动/失败，另测 DevEco 既有服务与端点切换。 |
| 已合入 #179，目标与 shell | `hdc/Target` 的 `client/connectKey/transport/shell/getParameters`、`hdc/command/{ShellCommand,GetParametersCommand}`。首次就绪探测发送 `shell echo ready\n`，同一 Target 合并在途探测，遇 E000004 轮询，就绪后命令各建目标连接。交互终端直接消费 socket，普通 shell 返回连接，库的参数接口解析 `key = value`。应用的 `finiteShell.ts` 实现独立的端点、限时和取消，`parameters.ts` 会拒绝设备错误文本。并发测两台设备、断连恢复及无应答期限。 |
| 已合入 #182，端口命令 | `hdc/command/{forward,reverse}`、`hdc/util.readPorts` 和 Client/Target 转发方法。两种列表读 `fport ls`，按方向解释端点，再按键过滤，形状为 `{target,local,remote}`。建立为 `forward(local,remote)/reverse(remote,local)`；两种移除均发 `fport rm`。创建检查含 `OK`，移除检查含 `success`，失败传回应答。保留 `IForward` 深路径。桌面应用层先前的 MIT 端口适配仍依赖此层，自动化适配另走 host。 |
| 已合入 #183，文件与安装 | `hdc/ExecCommand`、`hdc/command/{file,install}`、Target 的 `sendFile/recvFile/install/uninstall`。execa 传 argv，使用所选 bin、`-s host:port` 和 `-t key`；文件本地路径绝对化，输出须含 `finish`。安装含 `-r` 并校验成功文本，大写 HAP 先暂存小写副本，两种结局均清理。覆盖 `ef00a63` 的覆盖安装和 `247b793` 的端点选择，另测拒绝和并发暂存。 |
| 已合入 #184，连续 HiLog | `hdc/Hilog`、`hdc/command/HilogCommand` 和 `Target.openHilog({clear})`。可先清日志，命令返回 reader；流按记录起始切分，跨帧缓存尾记录，发 `entry`（date、pid、tid、level、type、domain、tag、message），`end` 关闭连接。桌面另做 PID 补全、暂停与退订，CLI 有限日志使用独立进程。覆盖 EOF、取消在途读取及监听释放。 |
| 已合入 #186，主机 RPC；待办为 UiDriver 控制和设备代理生命周期 | `hdc/UiDriver`、`Target.createUiDriver(sdkPath?,sdkVersion?)`。保留 `start/stop/startCaptureScreen/stopCaptureScreen/captureLayout/getDisplaySize/touchDown/touchMove/touchUp/inputText`、`message` 事件以及 CaptureUiDriver 的受保护扩展点。先拆 RPC 请求 ID、分帧、并发、关闭与截止（连接 3 s，请求默认 10 s，停止捕获回复 3 s），再拆 SDK 协议族判断、已有 daemon 保护与转发所有权。保留 `f86fb09`、`bb08b3f`、`7349df1`、`6e67148`、`0417d5d` 的捕获/重连/SDK 修复，不重放结果未知的输入。沿用 uitest-stream/connection、native-video、capture-sessions 回归，最后真机验 JPEG/H.264、输入与拔插。 |

## Licia 对接契约

候选的键解析与集合比较用 JS 内置操作。Tracker 的事件基类仍是 `licia/Emitter`。设备发现批次对 hdckit 源码盘点的直接深路径导入共 18 种，集成时保留这些 CommonJS 模块的默认导入和生成声明。

| 深路径模块（在 `licia/` 下） | hdckit 需要的行为 |
| --- | --- |
| `Emitter` | 可继承；按注册顺序同步派发参数，监听有独立实例状态，支持 `on/off/once/emit/removeAllListeners`。无监听的 error 可发送；捕获与日志按同一函数引用退订。 |
| `singleton`、`waitUntil`、`sleep` | 同一包装器共享在途 Promise，成功或拒绝后清除。条件可异步，按间隔等 truthy，传播拒绝；就绪探测传 10000/1000 ms。对单次卡住的条件，旧 waitUntil 本身没有独立看门狗。sleep 以毫秒返回 Promise。 |
| `contain`、`startWith`、`trim`、`isStrBlank` | 字符串包含和前缀大小写敏感，trim 处理设备文本两端，空串和 ASCII 空白键被拒。端口与命令结果仍使用 contain。 |
| `each`、`map`、`filter`、`idxOf` | 对日志条目和端口行保序遍历与变换；filter 保留匹配设备的项目；idxOf 对未知日志类型返回 -1。 |
| `isNaN`、`toNum`、`toStr`、`cmpVersion` | 识别解析环境端口得到的 NaN；读 PID、端口与含小数的 epoch 秒时转换为数，传递服务端口环境变量时转字符串；版本比较按数值段，同族补丁可向前兼容。 |
| `fs`、`getPort` | 提供可 await 的 `exists/readFile(path,'utf8')` 供临时目录 PID 文件使用；无参数 getPort 返回临时监听关闭后的可用端口号，调用方另行建立 HDC 转发。 |

## 2026-12-01 验证记录

Windows x64，Node 22.21.1、npm 10.9.4。以独立检出的锁文件离线安装依赖并重建，`require.resolve('hdckit')` 指向本检出的 vendor dist。

| 检查 | 结果及复验入口 |
| --- | --- |
| 基线、候选对照 | 从 `git archive 87e36e54:vendor/packages/hdckit` 导出原包，用仓库的 `buildPackage` 在隔离目录编译为该目录的 `node_modules/hdckit`。将同一测试及其 `helpers/overview-fixture.cjs` 放在相邻 test 目录。两版各跑 `node --test test/hdckit-discovery.test.cjs`，8/8。包含虚拟时钟、故障注入和真实 Windows 回环 TCP 并发枚举、跟踪及 FIN。 |
| 候选定向 | 下列命令 99/99，通过桌面 IPC、网络设备键、恢复、单设备超时、CLI 本地服务、自动化控制器和 vendor 入口。 |
| 包与类型 | `npm run build:main` 成功（含 prebuild:vendor）。候选 22 个 TS 模块生成 22 个 JS 和 22 个声明，旧版 21 对。对下列消费样例运行严格 TypeScript 检查，退出 0。 |
| 实际桌面输入 | 用相同的 `vite.main.ts` 调用 Vite build，设 `build.write=false`，读取 Rollup entry chunk 的 `modules`，筛选 `/vendor/packages/hdckit/dist/` 下无查询串、`renderedLength > 0` 的模块。得到 21 个 JS 输入，含 `Tracker.js`、`command/targets.js`、`targetList.js`、混合来源的 `util.js`；`types.js` 只承载类型。entry 的 code 与磁盘主进程文件逐字节相同，SHA-256 `5b0feccc4a38f987d116cc8bd3dbd470d9bd3deadff184dd241e73a20f6e2c17`。 |
| 独立 CLI/MCP、署名 | `npm run build:cli -- --metafile-dir dist/cli-audit` 成功；`index.cjs.json` 的 10 个输入与 `mcp.cjs.json` 的 116 个输入各有 0 个 hdckit。调用 `vendorNotices(process.cwd())` 核对本批范围、Scrcpy Plus MIT、hdckit 0.12.1、原 gitHead 和 liriliri 版权均存在。 |

```sh
node --test --test-concurrency=2 test/hdckit-discovery.test.cjs test/network-targets.test.cjs test/target-refresh.test.cjs test/target-deadline.test.cjs test/target-parameters.test.cjs test/targets.test.cjs test/vendor.test.cjs test/automation-controller.test.cjs test/automation-cli.test.cjs
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target es2022 --esModuleInterop --module node16 --types node test/fixtures/hdckit-discovery-types.ts
```

剩余验收包括已授权鸿蒙真机的设备列表与拔插、桌面实窗和安装版。整库关闭时在同一提交的干净检出重建 vendor、桌面主进程与 CLI 双入口，逐项关联上述源文件、生成声明、深路径和 Rollup/esbuild 输入；解开 Windows x64 安装包、macOS arm64 安装包及 CLI tgz，核对 ASAR、unpacked、原生资源、LICENSE、notices 及双方哈希，再登记发行结论。设备发现提交及远端验收状态见 [PR #153](https://github.com/MonsterXia/scrcpy-plus/pull/153)。

## 2026-12-02 主机通道批次

设备发现 [PR #153](https://github.com/MonsterXia/scrcpy-plus/pull/153) 已合入 `dc324072`。本批从该提交拆出主机通道。依据公开深路径的声明、客户端与交互 shell 的调用、已有回环握手样例和可观察的读写结局，独立实现 `hdc/ChannelHandShake.ts`、`hdc/Connection.ts`、`hdc/Command.ts`。桌面继续通过 Client 创建通道，原生 HDC 启动命令、设备 agent 及目标命令本身留在各自批次。

- 主机读写使用 4 字节大端帧长。问候的 banner 和目标字段分别占 12 和 32 字节，保留 UTF-8 整字符边界。读取只消耗本次需要的字节，交互 shell 仍可在握手后直接读取原始 socket。每个完整读取按调用顺序占用通道，帧头和载荷属于同一次请求。
- 连接拒绝时以原 bin 和端口环境启动服务一次，然后重连。一个 Connection 在启动或握手期间拒绝再次 connect；不同 Connection 独立。主动 end 保持半关闭语义。readAll 在远端 FIN 时返回已完整接收的帧，reset 传递原错误。旧版裸 socket 的 destroy() 无 error 不会终止已等待的 readAll；有截止要求的应用路径使用独立 finiteShell。
- 新通道继续继承 `licia/Emitter` 以兼容深路径使用者。删去此层对 `licia/startWith` 与 `licia/toStr` 的导入，包内直接 Licia 深路径由 18 项减至 16 项。原包 gitHead、作者和许可继续出现在 notices；新主机通道按 Scrcpy Plus MIT 登记。
- Windows x64 定向回归 87/87。新增用例覆盖真实 TCP 分片和并帧、并发读、空帧、之后的原始字节、EOF 与注入的拒连/启动；其他用例重验既有半关闭、延迟输出、超时和设备刷新。独立审查后补测未连接与 FIN 的区别、读取长度上限、空帧聚合及 write 子类兼容性。问候编码另作 750 组新旧对照。严格类型检查覆盖生成声明的消费者和通道源文件，退出 0。`npm run build:main` 成功，本次本地 `dist/main/index.js` SHA-256 为 `2108a5d66a1c2b319840803e1f4d07cf0eeb3661f2f5bd4b828751b1297e3436`。
- 本机未发现运行中的原生 hdc 或匹配的鸿蒙/HDC USB 接口。真机握手、物理拔插、安装版另行验证。回退本批并重建 vendor 与 main 可恢复旧通道；随后可单独处理客户端门面、服务退出与 PID 路径。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-channel.test.cjs test/hdckit-discovery.test.cjs test/shell-timeout.test.cjs test/finite-shell.test.cjs test/target-deadline.test.cjs test/target-refresh.test.cjs
```

## 2026-12-02 客户端入口与服务退出

主机通道 [#172](https://github.com/MonsterXia/scrcpy-plus/pull/172) 经独立复审、远端 test 成功后合入 `04793d72`。本批覆盖上表第三行。根据根与深路径声明、桌面切换端点的调用、基线观测实现客户端分派。四个主机查询共享创建独立通道的路径；跟踪器在 alive 写入完成后启动。保留直接 new Client() 的 5037、工厂回环 8710、显式 port 与环境端口的优先顺序、ASCII 空白键的同步拒绝。端口解析与目标侧命令仍在后续批次。

服务退出读取操作系统临时目录的 .HDCServer.pid，文件缺失或目录无法遍历时返回 0，已定位记录的读取错误按原样拒绝，其余文本继续执行数值转换。只向正整数 PID 发送 SIGKILL，忽略已退出进程的信号错误。此处新增 PID 范围校验，避免将损坏记录当作进程组。测试重定向临时目录并替换 process.kill，未停止本机服务。包内直接导入的 Licia 深路径从 16 种降到 13 种，移除了 fs、isNaN、isStrBlank。

Windows x64 基线上的根入口、设备键、PID 三项契约通过。候选执行下列七个套件，共 48/48；包含桌面发现、跟踪启动失败、多通道、端口分派与生成物。npm run build:main（包含 vendor）、现有严格声明消费命令均成功，主进程 SHA-256 为 `4426c2a9df5b56de903de1b33d77be4283ec855495f56d71dc5d76a8f82b9f45`。除原深路径，新增生成的 hdckit/dist/hdc/serverPid.js 和 .d.ts。保留上游 gitHead、MIT 署名及历史输入。回退本批并重建即可恢复原门面。与 DevEco 既有服务共存、实机退出和安装包验证待验。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-client.test.cjs test/hdckit-channel.test.cjs test/hdckit-discovery.test.cjs test/network-targets.test.cjs test/target-refresh.test.cjs test/target-parameters.test.cjs test/vendor.test.cjs
```

## 2026-12-02 目标就绪、shell 与参数

客户端入口 [#177](https://github.com/MonsterXia/scrcpy-plus/pull/177) 合入 `7ffdc275`。本批按调用方、两版 TCP 行为与公开声明实现 Target 的构造、transport、shell、getParameters 和两个同名深路径命令。每台 Target 独立缓存就绪状态，只合并进行中的单次探测；每次业务命令使用自己的目标连接。含 E000004 时每秒重试，收到未就绪回复且用时达到十秒才超时。正常但迟到的回复仍可恢复；一次不返回的探测保留原行为。有限桌面操作使用应用层 finiteShell 的独立截止时间。

shell、探测及参数命令在写入完成后交还连接或开始读取，写失败会结束通道并将错误返回调用方。参数沿用普通对象、重复键覆盖和跨行键语义。桌面参数适配器仍先检查错误文本。后续端口、日志、安装、文件和 UiDriver 的 Target 方法继续保留原来源。Licia 的 waitUntil 已无直接导入；其余 12 个深路径由其他边界使用。

Windows x64 三项基线契约通过，参数解析在初始归档与候选上比较 2744 份输入，结果一致。下列六套共 88/88；包括虚拟时钟、独立设备、并发、写失败、真实回环延迟、超时与桌面恢复。生成包、主进程构建与严格声明消费通过。独立审查发现 noCheck 声明推断将 shell 返回值拓宽至 any，已显式声明两级 Promise<Connection> 并逐级检查 IsAny。本次主进程 SHA-256 为 `7f0152b6227ef32cb1db044cee0d2a842750b4207cac11ecdded438efed2f095`。回退本批并重建即可恢复旧实现。交互实窗、真实设备断连与安装版待验。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-target-shell.test.cjs test/shell-timeout.test.cjs test/finite-shell.test.cjs test/target-parameters.test.cjs test/target-deadline.test.cjs test/target-refresh.test.cjs
```

## 2026-12-02 端口映射

目标 shell [#179](https://github.com/MonsterXia/scrcpy-plus/pull/179) 合入 `87f0b85e`。本批以桌面 IPC、自动化适配、深路径声明和基线解析输出为依据，替换 command/{forward,reverse}、util.readPorts 和 Target 的六个映射方法。portMapping.ts 集中编码请求、解释应答和列表。两个列表均读一帧 fport ls，保留原方向子串、空标记、行顺序、重复、未规整的空白和缺列行为。正反向删除按调用方向保留端点次序。写入失败会结束连接并传播错误，已收到的失败文本原样进入 Error。桌面 IPC 筛选当前目标，自动化上下文仍经其独立的原生命令适配。类型保留 Client 的 IForward[] 与 Target 和旧深路径的宽返回类型，消费样例覆盖历史子类覆写。

Windows x64 在未替换版本上运行三个契约测试通过；初始归档与候选对 2000 份方向和列表输入结果一致。独立审查发现新辅助方法可能与既有 Target 子类冲突。删除命令改为模块内函数，就绪探测的两个内部成员改为真正的私有成员；子类的同名方法和字段由运行与类型测试覆盖。下列七个套件 45/45，覆盖裸协议、写入失败、桌面 IPC、面板生命周期和自动化路径。hdckit 编译、主进程构建和严格声明检查通过，主进程 SHA-256 为 `778e2182b441ebb1107f1417d9244cbc63c8ac687df90b73c9d419edeaa6a6d3`。直接 Licia 深路径降为 10 种，已移除 map、filter。原生 hdc 及真机映射仍单列，前次应用层真机记录见总 runbook 的 #115。回退本批并重建恢复旧客户端。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-ports.test.cjs test/hdckit-client.test.cjs test/hdc-port-ipc.test.cjs test/automation-ports.test.cjs test/port-mapping-lifecycle.test.cjs test/probe-forward.test.cjs test/hdckit-target-shell.test.cjs
```

## 2026-12-02 文件收发与应用安装

端口映射 [#182](https://github.com/MonsterXia/scrcpy-plus/pull/182) 合入 `94fdd419`。依据桌面截图取回、软件包操作、深路径声明、既有安装回归和可观察 argv，替换 ExecCommand、command/{file,install} 及 Target 的四个文件/软件包方法。保留可覆写的 run、原 execa 句柄和选项、传入 argv 数组的就地前缀行为。每次按当前客户端端点设置主机与目标；文件本地路径绝对化，远端路径保持原字符串。安装始终使用替换参数，混合大小写 HAP 暂存于每次调用独有的目录，失败和成功都清理。只有对应的区分大小写的成功文案才确认操作。进程失败向上传递。自动化上下文通过自身的 host 路径调用 hdc。

在基线上运行四项原生边界契约通过；候选用受控 execa 替身和临时文件验证命令与资源生命周期，全程未安装、卸载或传送真实设备文件。Windows x64 下列六套共 69 项，68 项通过，1 项按平台跳过（POSIX shell 中 ability 名称的美元符号，test/bundles.test.cjs）。hdckit 生成包、主进程与严格消费声明通过，主进程 SHA-256 为 `4c974cf3a26c855bb9bbc3d55b74a957b4346ef03e0c46cb036e9609f585e61d`。剩余 10 种 Licia 深路径，文件/安装命令已无 Licia 导入。原生 hdc 二进制仍单列。回退本批并重建可恢复旧命令，真实端点和安装包待验。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-native.test.cjs test/hap-install.test.cjs test/automation-cli-files.test.cjs test/hdckit-client.test.cjs test/vendor.test.cjs test/bundles.test.cjs
```

## 2026-12-02 持续 HiLog

原生文件与安装 [#183](https://github.com/MonsterXia/scrcpy-plus/pull/183) 合入 `54576ddb`。本批按桌面订阅接口、现有日志样例和基线可观察的条目独立实现 Hilog、command/HilogCommand 与 Target.openHilog。clear 为真时先清日志并读完应答，随后在独立目标通道启动流。持续读取保留 epoch、PID、TID、级别、类型、domain、tag、message 和旧版的记录边界。下一条头部出现后才确认前一条；远端 FIN 时释放最后一条未确认的尾记录。跨帧保留不完整的头与 UTF-8 字节。主动停止或读取错误均结束读取并只通知一次 end；非 FIN 错误另外发 error。桌面收到 end 会移除会话、监听并使在途 PID 补全失效。独立审查补齐了自然断开向 renderer 发送一次 hilogEnded 的接线，使面板退出实时状态并显示中断；主动关闭先解绑。

Windows x64 基线两项契约通过；旧包与候选的 42 种级别/类型组合产生相同的 25 条完整记录。下列五个套件 47/47，包含每个字节分割位置、流内回调停止、写失败、真实 TCP 闲置读取的主动关闭和远端 FIN，以及桌面会话生命周期。hdckit 重建、主进程与严格生成声明检查通过，本次主进程 SHA-256 为 `880276250bcaf3f52e9ab9fbfee170ac1e4be78b00e644d1d7755ed84d240be5`。HiLog 继续使用 licia/Emitter 的订阅接口；包内直接 Licia 深路径剩 8 种。自动化限时日志保留其原生程序路径。真机持续订阅、桌面实窗与安装版仍待验。回退本批并重建可恢复上一版。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/hdckit-hilog.test.cjs test/hilog-lifecycle.test.cjs test/hdckit-target-shell.test.cjs test/hdckit-channel.test.cjs test/debug-workspaces.test.cjs
```

## 2026-12-02 UITest 主机 RPC

持续 HiLog [#184](https://github.com/MonsterXia/scrcpy-plus/pull/184) 合入 `831f981e`。本批按已有 RPC 应答、图像帧样例、连接回归与 UiDriver 调用提取并独立实现主机控制通道。UiTestConnection.ts 将请求 ID、定时器、结果和错误关联在一张表内；uiTestFrames.ts 按前导标记、两个 32 位大端字段、载荷和尾标记处理包。跨 TCP 块暂存实际输入，完整载荷就绪后才组合。二进制回复与未知 ID 的异步图像均保留原字节。显式关闭、远端关闭或单个请求超时会终止连接并清理全部请求。传输错误只标记调用名，用户输入不写入诊断。UiDriver 继续控制启动、重连与设备资源，本批保留其其余来源。

用未替换版本跑分帧/应答六项契约通过。基线与候选对空载荷、72,000 字节的模拟图像、文本及 UTF-8 数据按六种块长投递，24 个输出逐字节相同。实机 JPEG 对照脚本现通过实际构建的客户端解析候选，历史比较使用此仓可解析的首次源码导入 `3d0720b`；已用模拟输入验证两端可加载。Windows x64 以下六套共 108 项，107 通过，1 项 POSIX 设备 shell 测试按平台跳过。验证包含本机 TCP、同时在途控制请求、超时、JPEG/控制交错、原生视频流及停止后恢复。新旧构建输入、两份新增源码的严格类型检查及现有声明消费者均已核对。本地主进程 SHA-256 为 `07b67211f15fee255938ed5af648d4b171b2fa8b73e547858b9b5c908bd4a4eb`。回退本批并重建可恢复原单文件传输。真机流、设备代理再分发与安装版待验。

```sh
node --test --test-concurrency=1 --test-reporter=spec test/uitest-stream.test.cjs test/uitest-connection.test.cjs test/capture-sessions.test.cjs test/native-video-stream.test.cjs test/native-video-protocol.test.cjs test/probe-forward.test.cjs
```

## macOS 鸿蒙 USB 只读验收（2026-12-02）

验收源码为 `0a0c8667`，即 [#186 的合入点](https://github.com/MonsterXia/scrcpy-plus/pull/186)。环境为 macOS 27.2.1 arm64、Node 22.22.3、HDC 3.1.0b 和一台已授权 OpenHarmony 7.0.0.111 手机。dev.5 安装版的自动化 CLI 确认设备就绪。下列探针加载由该源码生成的 hdckit，通过已运行的本地 HDC 端点与设备通信。

| 实测路径 | 结果 |
| --- | --- |
| 设备发现与 shell | `Client.listTargets()` 的单台设备与原生 `hdc list targets` 一致。指定同一台设备读取 `const.ohos.fullname`，两条路径返回相同固件版本。 |
| HiLog 主动关闭与重开 | 两次以 `clear: false` 打开独立订阅，每次收到 50 条含有效时间和进程、线程编号的记录。每次主动结束仅触发一次 end。探针输出计数，不保存日志正文。 |
| UITest 主机 RPC | 复用设备原有的 TCP 8012 转发。在两个独立连接中分别创建 Driver，每次并发发出两个显示尺寸请求。每对回包的 ID 不同，四次均返回 1084 × 2412，与原生 RenderService 的物理尺寸一致。探针按当前设备读取参照值，并使用 RPC 默认的 10 秒应答时限。每次关闭自己的连接仅触发一次关闭回调。 |
| 状态读回 | 完成两轮后，目标、正向和反向映射清单逐项与开始时一致。 |

在已运行 HDC 服务、仅连接一台鸿蒙设备且已有 UITest TCP 转发时，于仓库根目录运行：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build:vendor
node script/check-hdckit-live-reads.cjs '/Applications/Scrcpy Plus.app/Contents/Resources/hdc/hdc'
node --test --test-concurrency=1 test/uitest-stream.test.cjs test/uitest-connection.test.cjs test/capture-sessions.test.cjs test/native-video-stream.test.cjs test/native-video-protocol.test.cjs test/probe-forward.test.cjs test/hdckit-hilog.test.cjs test/hilog-lifecycle.test.cjs test/hdckit-target-shell.test.cjs test/hdckit-channel.test.cjs test/debug-workspaces.test.cjs
```

按锁文件离线安装、重建 vendor 后，上述 11 个主机测试文件共 155 项通过。另用接受连接后静默的本地端点加速触发 60 秒看门狗，探针以 124 退出，对端观测到连接关闭。模拟原生命令失败时退出码为 1，输出仅包含阶段。真机验收覆盖设备发现、只读 shell、HiLog 和控制回复。双设备隔离、物理拔插、JPEG/H.264 真机流、设备输入及同源安装包仍待验收。

## UiDriver 查询、手势与文本命令

基线 `21dbe0fe` 已包含 #187 的 JPEG 监听和 #190 的主机 RPC 真机验收。本批依据构建声明、桌面和自动化调用方及基线受控应答独立实现两个查询、三个触摸方法、文本输入和 RPC 请求构造。查询保留任意形状的 result，写入成功交还 void。文本位置默认分别为零，并在连接握手成功后取得同一驱动的接收者标识。超时、连接错误和拒绝仍直接传播，输入不会重发。JPEG 的三秒停止截止及测试/实窗夹具所用的 send 接缝保留。新增实现列入 MIT notices，混合来源文件中其余方法继续按原来源登记。

macOS arm64、Node 22.22.3。八个新增命令契约先通过基线再通过候选，覆盖完整 RPC、坐标、空文本、Unicode、返回值和失败次数。候选八套 120/120。主进程生产构建通过。真机用候选包的公开 UiDriver 方法并发获取 1084 × 2412 显示尺寸及结构化布局。只提供读取进程、代理标识及枚举已有映射的目标适配；结束自己的控制连接后，映射清单与开始时一致。布局正文未保存。手势、文本写入本批以受控 RPC 验证。Windows 真机、物理断连和同源安装版待验。下一批处理 UiDriver 的连接引导、设备代理检查及启停资源归属。回退本批并重建 hdckit 可恢复六个旧方法。

```sh
npm run build:main
node --test --test-concurrency=1 test/{hdckit-driver-commands,hdckit-screen-capture,uitest-stream,uitest-connection,capture-sessions,native-video-stream,native-video-protocol,probe-forward}.test.cjs
```

## UiDriver 控制连接引导与重连

基线 `8e62487c` 包含 [#205](https://github.com/MonsterXia/scrcpy-plus/pull/205) 的六个命令（合入 `a776b2dc`）。本批从回环握手、既有冷启动和超时回归独立实现控制连接的创建、缓存、失败清理及重连。每个实例合并在途握手，已建立连接可复用。仅在刚启动 daemon 时重试 Driver.create；业务请求仍只发送一次。移除了 hdckit 对 licia/singleton 和 licia/sleep 的导入。新增控制连接代码列入 MIT notices。

新增回环契约在基线重现一个关闭竞态：若在 Driver.create 回包前关闭，该回包仍能重新挂上旧连接。候选关闭时撤销本次引导并结束其 socket，迟到的回包无法取得连接，等待者收到拒绝，后续显式请求重新握手。设备准备仍使用原有 start 方法。独立审查复现了关闭后立即重开的请求误接已取消 Promise。修正后，关闭会立即拒绝旧等待者；新一代请求复用仍在进行的设备准备，只在自己的通道握手。

macOS arm64、Node 22.22.3，主进程构建通过。真机使用既有映射，两次分别并发获取尺寸 1084 × 2412，中间主动关闭主机通道，第二轮建立新连接，映射清单未变。在 #205 的候选包上另复验 #187 的真机 JPEG 捕获：确认无活动控制对端及原生视频监听后请求 0.25 缩放，两秒内收到一帧 JPEG（首尾标记完整），停止获确认并关闭连接，映射保持一致。没有保存帧。此处的重连证据覆盖主机通道，物理拔插仍待验。

```sh
npm run build:main
node --test --test-concurrency=1 test/{hdckit-driver-bootstrap,hdckit-driver-commands,hdckit-screen-capture,uitest-stream,uitest-connection,capture-sessions,native-video-stream,native-video-protocol,probe-forward}.test.cjs
```

一次真实回环定时器测试在 40 毫秒阈值内未调度到第二个应答，独立复跑通过。该回归现在使用虚拟时钟推进超时，继续通过真实 socket 收发。后续处理设备侧代理检查、daemon 启停和映射归属；回退本批并重建可恢复原引导实现。

## UiDriver 设备代理兼容判断

[#219](https://github.com/MonsterXia/scrcpy-plus/pull/219) 合入 `73e95d08`。其控制连接引导最终 head 为 `3c3cf65b`，macOS 123/123。以该合入点为基线，本批独立实现 agentCompatibility 的只读检查命令、检查回执及版本判断，移除 hdckit 对 licia/contain 和 licia/cmpVersion 的导入。适用范围已列入 MIT notices。打包的代理二进制继续使用其已有来源记录。

确认文件不存在或已检查但无标记时才建议更新。正常版本和带兼容前缀的版本以最终版本判断协议族；同族按数值补丁版本决定是否升级，活动服务异族时拒绝替换。检查完成标记必须独占最后一行，意外诊断、重复/畸形版本、读取中断均拒绝。此项收紧避免不完整输出触发代理替换。

macOS arm64 上，两个新增兼容契约的基线场景先通过，另补两种不完整回执。独立审查发现不可遍历父目录和悬空链接也能使命令的不存在判断成立，已要求父目录可遍历并排除链接。用临时目录实测缺文件、悬空链接及无执行权限的父目录。六套主机回归 103/103，涵盖通过真实 POSIX shell 注入 grep 读失败。主进程生产构建、新模块 strict TypeScript 检查通过。候选在已连接鸿蒙 USB 真机上读取现有代理，确认满足 1.1.0 要求且端口映射没有变化。没有替换设备文件。回退本批并重建即可恢复旧判断。启动/退出、代理写入、映射分配与 Target 的驱动工厂留给下一批。

```sh
npm run build:main
node --test --test-concurrency=1 test/{hdckit-agent-compatibility,hdckit-driver-bootstrap,hdckit-driver-commands,hdckit-screen-capture,uitest-connection,capture-sessions}.test.cjs
```

## UiDriver 工厂与控制端口

[#240](https://github.com/MonsterXia/scrcpy-plus/pull/240) 的兼容判断合入 `5c22ea31`。本批依据 Target 生成声明、SDK 覆写及端口观察结果独立实现异步驱动工厂、UiDriver 初始化与 controlPort。多个驱动持有同一目标时各自拥有连接状态。列表中已有匹配远端端口时复用第一条；非 TCP 或越界的本地端口拒绝。新建映射先向系统分配回环临时端口，关闭临时监听后才调用 HDC；HDC 确认前不更新驱动的端口。移除 getPort 和 toNum 两种 Licia 深路径。

macOS arm64 上，基线三项工厂/端口契约通过。候选另覆盖畸形映射，八套 112/112，主进程生产构建与严格声明消费通过。现场只选择已有 UITest 路由的鸿蒙 USB 目标，工厂返回的驱动复用其 8012 映射；另对未占用的远端测试端口建立临时映射，按目标及两端端口读回后解除，原目标映射清单逐项一致。首次单目标探针因枚举到第二条连接而提前退出，未向第二个目标发命令。

同时补记上批候选的桌面捕获适配器真机联测：预检已有控制服务无活动对端，确认原生视频监听空闲。半尺寸请求先交付 1 个 JPEG，首个原生候选未能进入监听，自动尝试后续库后交付 2 个非配置 H.264 数据包。主动释放自有会话后进程 PID 和目标映射恢复原值。采样无设备标识、帧文件或解码画面。Windows、物理拔插及安装版仍待验。

```sh
npm run build:main
node --test --test-concurrency=1 test/{hdckit-driver-route,hdckit-agent-compatibility,hdckit-driver-bootstrap,hdckit-driver-commands,hdckit-screen-capture,uitest-connection,capture-sessions,hdckit-ports}.test.cjs
```

回退本批并重建即可恢复原工厂及分配器。剩余 UiDriver 的实现范围为设备准备、代理写入、启停和资源归属。包内直接 Licia 依赖剩 Emitter 与 trim。

## UiDriver 设备命令回执与进程清单

基线 `10c16800`。根据 `Target.shell().readAll()` 的缓冲区接口、UiDriver 调用方和模拟回包，重写两个主机侧边界：

- `deviceCommand.ts` 按 UTF-8 读取设备命令回执，原样返回成功内容；遇到 HDC 失败标记或权限错误时只返回原有通用错误，不回显设备输出。打开通道与读取失败继续原样传播。
- `daemonInventory.ts` 复用同一套 `pidof uitest` 解析供 `start()` 和 `stop()` 使用。空白表示没有进程；非空回执中的每个 PID 都必须是 `pid_t` 范围内、无前导零的十进制正整数（例如 `0042` 会被拒绝）。换行和制表符只作为 PID 分隔符，传给现有停止命令前以普通空格连接，避免将回执中的换行传入 shell。去掉 hdckit 对 `licia/trim` 的直接导入，包内仅保留对 `licia/Emitter` 的直接导入。

Windows x64 / Node 22.21.1：新增 6 项模拟回归在基线 3 通过、3 失败，重写后 6/6 通过。hdckit、UITest、投屏会话及本地依赖合计 178 通过、2 个平台相关用例跳过，主进程生产构建与 lint/i18n 通过。全量 `npm test` 的应用阶段 1749 通过、6 跳过、2 失败，故未进入 Licia 两轮：主题生成断言比较生成的 LF 与检出的 CRLF；应用 TS 工程断言比较 Windows 路径的正反斜杠。两个失败已单独复现，相关测试、输入和配置与 `10c16800` 相同，未在本批修复。没有连接设备或运行设备端命令。未变更设备端代理上传、启停顺序或资源归属策略；这些工作和真机验收继续待办。回退本批并重建 vendor 即恢复该边界的旧实现。

后续修复了上述两个 Windows 断言：主题测试仅将检出文件的 CRLF 归一化为 LF，仍逐字比较生成器输出；TS 工程测试按本机路径规则归一化文件清单，仍检查三个入口和两个别名。未修改生成器、主题产物或 TS 配置，Windows 两个测试文件共 4/4 通过。完整 `npm test` 复跑通过：应用 1751 通过、6 个平台跳过，Licia 常规与 fallback 各 606 通过、4 个外部夹具待测。

## UiDriver 启动准备与代理写入

基线 `ec38377f`。分别按既有设备命令顺序和 UiDriver 调用契约重写两个主机侧步骤：

- `daemonPreparation.ts` 独立处理守护进程复用、已有代理的冷启动、缺失代理的安装和旧进程替换。已有进程需要更新时，在读取代理兼容性结果后检查是否允许重启，未获允许时继续抛出 `UITEST_SDK_UPDATE_REQUIRED`，不开始写入。调用方仍在准备完成后发布控制端口，返回值继续表示是否启动了新进程，供握手策略使用。
- `agentInstall.ts` 管理已有的代理替换顺序：先等待远端删除命令的回执通过既有 shell 检查，再调用 HDC 的 `sendFile` 传输到同一路径。shell 已识别的删除失败或上传异常继续向上传递，不能继续启动或建立路由。该替换不是原子操作，不新增重试、临时文件或回滚语义。

Windows x64 / Node 22.21.1 上，13 项新契约测试在基线和候选上均通过。使用模拟 HDC 通道和延迟完成的上传夹具验证调用顺序、权限、删除失败回执、等待上传和转发失败时不发布端口。`npm test` 应用测试 1764 通过、6 个平台跳过；Licia 生产与 fallback 各 606 通过、4 个外部夹具待测。主进程生产构建及 lint/i18n 通过，生成的随包声明含本批模块。没有进行实际设备写入。独立重写不涉及停止后的资源归属、所有者确认或跨会话清理，这些工作及真机/安装包验收继续待办。

## UiDriver 显式停止守护进程

基线 `ab0aa5e5`。`daemonStop.ts` 负责显式 `UiDriver.stop()` 的设备命令：UiDriver 仍先关闭本地主机控制连接，然后用既有 PID 清单校验读取 `pidof uitest`；非空清单以单条 `kill -9` 提交，等待设备回执。空清单不发停止命令；清单未确认或设备读写失败时不继续，也不吞掉错误。

Windows x64 / Node 22.21.1 上，5 项模拟回包契约在基线和候选均通过。显式停止沿用原有授权语义，不使用自动启动/更新的重启许可，也不新增 PID 归属确认、捕获监听清理或转发清理。未连接真机；跨会话资源归属和真机/安装包验收仍待办。回退本批并重建 vendor 可恢复原入口实现。

## 设备代理文件的暂存与替换

基线为 [#249](https://github.com/MonsterXia/scrcpy-plus/pull/249) 合入点 `2510cb6d`。基线在发送文件前删除现有代理，受控传输中断可复现原文件丢失。依据 SDK 文件、设备版本检查、Target.sendFile 与设备 shell 回执独立实现 installAgent。已兼容时不写；需要更新时为本次上传建立专属目录，按本地文件的 SHA-256 校验设备收到的副本。发布端使用短时目录锁串行化本项目客户端的比较与重命名，再核对原文件摘要和当前 daemon 状态，同一文件系统内替换并清理暂存。无法取得锁时保留现有锁。设备连接中断或进程异常终止导致清理无法确认时，残留的暂存目录或发布锁需按归属核实。其他工具没有遵守该锁的义务。

macOS arm64 九套主机回归 118/118，主进程构建通过。真实 POSIX 临时目录覆盖上传拒绝、摘要不符、另一方更换原文件、活动 daemon 和已有发布锁。独立审查发现 pidof 仅写 stderr 且返回 1 时仍可能发布，修正后须同时确认退出码与合并输出，新增回归验证原文件及暂存清理。鸿蒙 USB 验证使用专属临时目录与无可执行内容的标记文件。真实 HDC 上传后，活动 daemon 阻止发布并清理暂存；再仅将此夹具的进程名指向不存在的测试进程，确认该目录内替换及清理，最后读回原设备代理摘要及 daemon PID 均与开始时一致。实际运行代理的替换与冷启动待在可重置设备上复验。

```sh
npm run build:main
node --test --test-concurrency=1 test/{hdckit-agent-install,hdckit-driver-route,hdckit-agent-compatibility,hdckit-driver-bootstrap,hdckit-driver-commands,hdckit-screen-capture,uitest-connection,capture-sessions,hdckit-native}.test.cjs
```

回退本批相对主干的改动并重建可恢复先删除再上传的路径，已完成的替换仍使用同一 agent.so 位置。主干已接入 daemonPreparation 和 daemonStop，本批沿用这两个入口。

#262 冲突复验以 `002cf6da` 为主干基线。保留现有 agentInstall.ts 的 replaceAgentFile 入口、UiDriver 的设备回执检查、daemonPreparation 和 daemonStop。本批将暂存替换接入该入口，并将主干准备套件原先断言的直接删除/上传更新为快照、再次检查、暂存上传、发布和清理。macOS arm64 重新构建生产主进程，合并后的十套主机回归 135/135；其中准备套件继续按阶段验证失败不启动、异步上传完成后才发布端口。此轮使用受控设备回执，前述 USB 专属目录证据来自冲突前的候选。
