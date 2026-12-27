# 本地依赖与调用边界

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

基线为 `40db0801dbe9a272e2d4781a046d5daa8f7ef62b`。本批覆盖 1,873 个跟踪文件。按模块审查源码、导出、构建结果和测试，沿关键调用链复现问题。登记 9 项，其中 P2 有 3 项直连传输问题，P3 有 6 项局部交互和兼容性问题。测试使用独立输入，未连接设备。

## 应优先处理的传输问题

### LIB-01 · P2 · 直连 ADB 在读端较慢时丢失关闭前的数据

[Android 直连入口](../../../src/main/lib/devices/android.ts#L309) 使用 [Tango 默认协商](../../../vendor/tango/adb/src/daemon/transport.ts#L51)，两端支持 delayed ACK 时允许连续发送多个数据包。[分派器](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L156) 允许写入异步排队，但 [CLSE 处理](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L220) 直接销毁通道。[读取队列关闭](../../../vendor/tango/stream-extra/src/push-readable.ts#L226) 会唤醒正在等待空间的写入并返回 false。[socket.enqueue](../../../vendor/tango/adb/src/daemon/socket.ts#L145) 丢弃该返回值，[上层](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L375) 随后还会回送 OKAY。

在真实 `AdbPacketDispatcher` 上接入内存流，窗口设为 4096 字节，建立一个通道后连续送入两个单字节 WRTE 和 CLSE。等到 `socket.closed` 再读，得到 `[1]` 后直接 EOF。发包顺序为 `OPEN → OKAY → CLSE → OKAY`。单个 WRTE 的对照组读到全部数据，3、4 包组都只读到首包。若设备关闭时仍有未消费的数据，转发或命令输出可能静默截断。未测量实际设备上这种时序的发生率。

建议按通道区分远端有序结束和本地主动取消。前者保留已收到的队列直到可读端消费完毕，后者及时清理。禁止在本通道已关闭时再发 OKAY。回归应包含慢消费者、主动取消和另一通道同时工作的场景，防止一个通道阻塞全部连接。

### LIB-02 · P2 · OPEN 的本地完成通知晚于对端回复会断开整条连接

[createSocket](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L410) 同时等待握手结果和发送完成，随后才将通道加入 `#sockets`。[OKAY 处理器](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L255) 在返回握手结果后即可继续读包。若此时收到首个 WRTE，[查找通道](../../../vendor/tango/adb/src/daemon/dispatcher.ts#L365) 会抛错，进而结束整个分派器。直连 USB 的输入和输出是独立异步传输，见 [WebUSB 实现](../../../vendor/tango/adb-daemon-webusb/src/device.ts#L112)。

实测让内存写端记录 OPEN 后暂缓完成，读端依次交付 OKAY、WRTE，再放行写端。连接的 `disconnected` 拒绝原因为 `Unknown local socket id: 1`，建连返回 `ADB transport closed`。对照组先完成 OPEN 写入就能读到首包。实际 USB 调度仍待真机验证。

建议在接受 OKAY 时同步建立可收包的通道状态，发送仍未完成时允许首包进入该通道。发送失败、超时、对端立即关闭的分支都要回收同一状态。回归应分别交换本地写完成和远端回复的先后顺序，并验证其他已打开的通道继续工作。

### LIB-03 · P2 · 分片写入间断开后，发送者可能一直等待 ACK

[发送循环](../../../vendor/tango/adb/src/daemon/socket.ts#L100) 分片调用 `#writeChunk`。它先等待可写额度才检查关闭标志。[断开处理](../../../vendor/tango/adb/src/daemon/socket.ts#L154) 只拒绝当时存在的等待者。第一片仍在发送时断开，第二片可能在清理结束后才创建等待者。此时没有对端可再提供额度。

实测关闭 delayed ACK，最大负载 1024，单次写入 1025 字节。暂停首片发送完成，给读流 EOF，等待 `socket.closed` 后放行首片。`disconnected` 已正常结束，但 `writer.write` 和 `writer.closed` 分别观察 100 ms 都未结算。[现有用例](../../../test/tango-delivery.test.cjs#L30) 覆盖第二次写已经在等 ACK 的情况，没有覆盖一次写内部的分片间隙。应用中的 [USB 端口转发](../../../src/main/automation/adapters/usbPorts.ts#L24) 直接将流交给 Node，具体分片取决于协商的负载和上游块长。

建议在每次新建等待者前检查关闭和取消状态，保留得到额度后的检查。回归至少包含两片之间的断连、部分 ACK 后立即关闭和本地取消。断开后所有挂起写入都应拒绝。

## 桌面控件联动

### LIB-04 · P3 · 进程页切回后仍高亮，重新点击同一行也无法停止

[进程页](../../../src/renderer/main/components/process/Process.tsx#L57) 在面板失活或读取失败时清空 React 的选择。[快照](../../../src/renderer/main/components/process/useProcessSnapshot.ts#L24) 保留原行。[DataGrid](../../../vendor/packages/ui-data-grid/src/data-grid/index.ts#L196) 刷新时按 identity 复用节点，[选中相同节点](../../../vendor/packages/ui-data-grid/src/data-grid/index.ts#L218) 不再发出 select。

用 [debug-workspaces 夹具](../../../test/debug-workspaces.test.cjs#L99) 的真实 React、MobX、生成版 Luna 和模拟 IPC，选中 `com.example.app` 后分别执行「切到 shell 再切回」和「手动刷新失败，再次刷新成功」。两次复现的状态都如下。未实际停止进程。

| 阶段 | 高亮 | 停止按钮 |
| --- | --- | --- |
| 选中目标 | 有 | 可用 |
| 切回或恢复 | 有 | 禁用 |
| 再点原行 | 有 | 禁用 |
| 先点其他行，再点原行 | 有 | 可用 |

建议为网格提供显式清空选择的方法，在面板失活、加载失败时同步清除两边状态。回归需保证同一行可再次选择，原有 PID 被其他进程复用时仍清空选择，旧确认框不能重新生效。

## 兼容包边界

LIB-05 至 08 在基线的 `src/` 下没有发现直接使用。LIB-09 只涉及旧版共享 ADB 的兼容分支。对这些 API 的复现不外推为当前桌面端普遍故障。

### LIB-05 · P3 · 提前退出目录遍历会把上一目录的条目交给下一次查询

[SYNC LIST 和 LIS2 的生成器](../../../vendor/tango/adb/src/commands/sync/list.ts#L30) 在 finally 里直接释放锁，未像 [pull](../../../vendor/tango/adb/src/commands/sync/pull.ts#L37) 那样排空未消费的回复。用库内的条目结构序列化目录 A 的 A1、A2、DONE，随后是目录 B 的 B1、DONE。遍历 A 时读到 A1 就 break，在同一个模拟通道上遍历 B，V1 和 V2 均返回 A2，未返回 B1。

建议在调用方提前结束后排空至 DONE，若排空失败就关闭该通道，并确保锁只释放一次。回归需对两种协议检查第二次查询确实返回 B1。

### LIB-06 · P3 · 同路径、等长源码变更后可能继续运行旧代码

[cacheRequire](../../../vendor/packages/utilities/src/cacheRequire.ts#L105) 默认启用编译缓存，只按文件名读写 `vm.Script` 的缓存数据。[现有测试](../../../test/utilities-platform-rewrite.test.cjs#L299) 两次运行的源码一致。

Node 22.22.3 下，在临时目录启用 `{dir, requirePath:false}`，不启用源文本缓存。每轮启动独立 Node 子进程，依次将同一文件改为 `module.exports = 42`、`module.exports = 43` 和 `module.exports = 777`，实际得到 42、42、777。第二次输出错误，文件长度变化后恢复。

建议同时验证编译输入内容摘要、运行时版本和必要的编译参数，缓存不匹配时按当前源码编译并更新记录。回归应分别验证同长度、不同长度和未修改三种情况。

### LIB-07 · P3 · 小数权重会让轮询器长期跳过有正权重的节点

[Wrr.set](../../../vendor/packages/utilities/src/Wrr.ts#L36) 接受非负有限小数，[轮转逻辑](../../../vendor/packages/utilities/src/Wrr.ts#L61) 用浮点余数求出的公约数降低阈值。取权重 0.1 和 0.7 时，降幅为 `2.7755575615628914e-17`，从 0.7 减去它仍等于 0.7。实测连续 10,000 次 `next()` 的计数为 0 和 10,000。整数 2 和 3 的对照为 4,000 和 6,000。

建议明确权重精度。若只支持整数，写入前校验安全整数。若保留小数，按规定精度转成整数或使用可保证推进的调度算法。回归应覆盖 0.1 和 0.7、整数、零权重、更新失败后继续轮转。

### LIB-08 · P3 · ADB 设备观察器的状态过滤与增删事件不一致

[观察器](../../../vendor/tango/adb/src/server/observer.ts#L43) 调用 [parseDeviceList](../../../vendor/tango/adb/src/server/client.ts#L40) 时未传入 offline，因此该状态在分发前就已被丢弃。增删仅按 transport ID 判断，忽略同一设备的状态变更。[删除通知](../../../vendor/tango/adb/src/server/observer.ts#L75) 计算了过滤结果，却传入未经筛选的整个数组。

以模拟 `readString()` 依次交付三台设备 D、U、O，状态分别为 device、unauthorized、offline，再交付空表。只监听 offline 的观察器首屏为空，只监听 device 的观察器收到删除 D 和 U。接着让状态为 unauthorized 的 X 保持相同 transport ID 转成 device，后者的 current 已包含 X，却未收到新增事件。应用[常规发现](../../../src/main/lib/devices/androidServer.ts#L51)使用显式列举状态的 getDevices，不经过该观察器。

建议解析全量支持状态，再针对各订阅者计算过滤前后两次可见集合的差集。回归覆盖混合删除、同设备授权变化和仅订阅 offline。

### LIB-09 · P3 · 旧版共享 ADB 的断开等待可能错过目标消失或取消

[waitForDisconnect](../../../vendor/tango/adb/src/server/client.ts#L408) 在 ADB 服务版本小于 41 时，通过观察器等待目标删除。该监听安装前，观察器已读取初始列表。如果目标早已离开，删除事件不会再次发生。[取消监听](../../../vendor/tango/adb/src/server/observer.ts#L193) 只调用 stop，外层等待也不会收到取消原因。

用真实 `AdbServerClient` 替换版本读取和连接创建，版本固定为 40，目标 ID 为 7。首屏即空、随后再发空表，等待 100 ms 仍未结束。初始包含目标再调用 abort，流已释放一次，等待 100 ms 仍未结束。先有目标再发空表的对照组正常完成。外层 [Transport](../../../vendor/tango/adb/src/server/transport.ts#L73) 的主动关闭另有独立结算路径。

建议绑定监听后立即检查 current，目标已不在时直接完成，并在信号取消时拒绝等待。用共用的结束函数清理订阅，保证主动关闭、设备消失和取消竞争时只结算一次。

## 范围及验证

| 批次 | 范围与操作 | 结果和限制 |
| --- | --- | --- |
| Tango | 796 个文件，9 个包，382 个 TS 源文件。追踪 ADB USB、共享服务器、SYNC 读写、scrcpy 启停、握手和流控。 | 以真实 ESM 模块配内存流验证 LIB-01 至 03、05。协议回归涵盖 32 个 scrcpy 版本的默认序列化和视频元数据。没有接入物理 USB。 |
| Luna | 16 个包 141 个文件及 `vendor/luna-controls/` 的 6 个文件。检查网格、图标、拖选、布局树、预览、分隔条、日志、虚拟列表、性能监视器、工具栏、菜单、通知、弹窗、设置、标签和命令面板。 | 重点核对事件解绑、选择身份、React 同步与可见区域更新。LIB-04 用 jsdom 复现。没有据此验收 Electron 视觉表现、真实窗口焦点或 Vue 宿主。 |
| Licia | 925 个文件，其中 456 个 TS 模块、459 个上游测试及其夹具文件。核对编译、模块环境、应用导入、存储、事件、调度、格式化和二进制转换。 | 两个模式各选择 382 个模块，各 606 项通过，4 项 pending。另在临时目录提供 Sinon 19.0.5 和 underscore 1.12.1，分别用正式和 fallback 产物单独运行 ajax、fetch、lazyImport、lazyRequire 的上游用例，两组各 20 项通过。默认套件保留原有 pending。仅浏览器、手动用例不在 Node 套件内。 |
| glob 适配与原生视频资源 | `vendor/glob-legacy-api/` 2 个文件、`vendor/native-video/` 3 个文件。核对 ASAR 与 rimraf 调用形式及视频资源清单。 | ASAR 和清理测试通过。调用 `validateNativeResources` 确认可用缓存中 6 个库的大小和 SHA-256，以及说明、许可证和清单的字节一致。未对闭源库内部实现或设备加载作结论。 |

使用 TypeScript 解析 456 个 Licia 模块、45 个 Luna TS/TSX 源文件、382 个 Tango TS 源文件以及共享控件。按导入路径统计，应用源码直接引用 35 个 Licia 模块，连同本地依赖引用共 38 个入口，沿相对依赖可达 118 个模块，含类型导入。按 `script/build-tango.mjs` 的参数逐个对 382 个源码做内存转译，与本机 ESM 输出逐字节比较，差异为零。在临时目录调用 `buildLicia` 重新生成 917 个正式 JS 和声明文件，与本机输出差异为零。产物一致不能证明运行语义正确。其余模块的覆盖深度以解析、导入和既有回归为主。

在仓库根目录、已生成本地依赖的环境执行。定向组 62 项全过，包含在应用回归范围内，不能与全量应用测试重复相加。

```sh
node script/test-licia.mjs
node script/test-licia.mjs --fallback
node --test --test-concurrency=1 test/tango-delivery.test.cjs test/tango-build.test.cjs test/luna-*.test.cjs test/desktop-production-lock.test.cjs
```

复现用例单独使用内存或临时目录运行，未写入回归套件。历史兼容测试明确保留的行为，例如 PriorityQueue 的假值处理、fetch 已返回后运行超时计时器、jsonp 的迟到回调，未作为新的应用故障登记。

## 直连传输复现命令

在基线仓库根目录执行。输入和输出均为内存流。LIB-01 预期能完整读到 1、2，LIB-02 预期首包与对照组一致，LIB-03 预期两个写端 Promise 都能及时以错误结束。

```sh
node --input-type=module <<'JS'
import { AdbPacketDispatcher } from './vendor/tango/adb/esm/daemon/dispatcher.js'
import { AdbCommand as C } from './vendor/tango/adb/esm/daemon/packet.js'
import { Consumable } from './vendor/tango/stream-extra/esm/consumable.js'
import { setImmediate as turn, setTimeout as delay } from 'node:timers/promises'

const outcome = p => p.then(() => 'ok', e => e.message)
const sample = p => Promise.race([outcome(p), delay(100, 'pending')])
async function setup(hold, window = 0) {
  const gate = Promise.withResolvers()
  const sent = []
  let peer
  const adb = new AdbPacketDispatcher({
    readable: new ReadableStream({ start(c) { peer = c } }),
    writable: new Consumable.WritableStream({ write(packet) {
      sent.push(Object.keys(C).find(k => C[k] === packet.command))
      if (packet.command === hold) return gate.promise
    } }),
  }, { initialDelayedAckBytes: window, maxPayloadSize: 1024 })
  const push = (command, payload) => peer.enqueue({ command, arg0: 18, arg1: 1, payload })
  const disconnected = outcome(adb.disconnected)
  const opened = adb.createSocket('fixture')
  const result = outcome(opened)
  await turn()
  push(C.Okay, window ? Uint8Array.of(0,16,0,0) : new Uint8Array())
  return { adb, peer, sent, opened, result, push, disconnected, resume: gate.resolve }
}
{
  const p = await setup(undefined, 4096)
  const socket = await p.opened
  for (const i of [1, 2]) p.push(C.Write, Uint8Array.of(i))
  p.push(C.Close, new Uint8Array())
  await socket.closed
  await turn()
  const received = []
  for await (const bytes of socket.readable) received.push(...bytes)
  console.log('LIB-01', received, p.sent)
  await p.adb.close()
}
for (const hold of [undefined, C.Open]) {
  const p = await setup(hold)
  if (!hold) await p.opened
  p.push(C.Write, Uint8Array.of(65))
  await turn()
  p.resume()
  if (!hold) {
    const socket = await p.opened
    console.log('LIB-02 control', (await socket.readable.getReader().read()).value)
    await p.adb.close()
  } else {
    console.log('LIB-02', await p.disconnected, await p.result)
  }
}
{
  const p = await setup(C.Write)
  const socket = await p.opened
  const writer = socket.writable.getWriter()
  const written = writer.write(new Uint8Array(1025))
  await turn()
  p.peer.close()
  await socket.closed
  p.resume()
  console.log('LIB-03', await p.disconnected, await sample(written), await sample(writer.closed))
}
JS
```
