# 设备连接、文件传输与原生助手

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

基线为 `40db0801dbe9a272e2d4781a046d5daa8f7ef62b`。下述复现用本机合成设备、内存流和临时目录，未操作手机、账号、真实 HDC 或 ADB 服务。行号对应基线。跨模块项按产生错误结果的设备操作登记一次。

## DEV-01 · P1 · 自动化安装 HAP 可能派发到同键替换设备

[工具适配器](../../../src/main/automation/adapters/harmonyTools.ts#L35-L81)在发现设备后把设备键加入操作上下文，未将 `connectionGeneration` 传给主机命令。[暂存安装包](../../../src/main/automation/adapters/installSource.ts#L19-L35)会异步复制并复核文件。其间若旧设备退出、同键设备进入，或 HDC 改用另一服务，[自动化运行时](../../../src/main/automation/runtime.ts#L98-L111)在派发时重新取当前端点。[安装分支](../../../src/main/lib/hdc/bundle.ts#L220-L248)接受匹配的键就调用 `context.host`。桌面入口已有的代际核对未覆盖该路径。

**合成复现**　用 `test/helpers/load-automation.cjs` 加载实际运行时和路由模块，替换设备发现、窗口及主机命令。调用 `dispatch` 的 `apps.install`，临时 HAP 只含四字节 ZIP 头，用于走完本地暂存。对照组发现 8710 端口上的第 1 代，唯一一次派发仍为 8710、第 1 代。在复制后的暂存文件 `stat` 完成时让 `invalidateHdcTarget` 撤销原代，并把端点切换至 8711。原代信号已取消，主机替身仍收到一次面向第 2 代的安装请求，服务返回 `ok=true, completed=true, cleanupConfirmed=true`。实测确认派发参数和返回值，未执行安装。

**建议与回归**　发现后用 [bindHdcRoute](../../../src/main/lib/hdc/base.ts#L90-L130) 绑定所选代际，沿用其端点并组合请求和路由取消信号。暂存和每次实际派发前复核。已撤销且尚未发送的任务应返回未开始，已发但未确认的任务保留结果未知。扩展 [工具测试](../../../test/automation-tools.test.cjs)，覆盖仅换代、换端口、同端口换守护进程以及正常安装，前三种在派发前发生时对新目标写入次数均应为零。

## DEV-02 · P1 · Android 重命名失败后可能丢失原文件的恢复路径

[重命名](../../../src/main/lib/devices/deviceFileOperations.ts#L138-L170)先把原文件放到独立目录的 `original`，发布或回滚状态未知时通过 `DeviceFileFailure` 返回路径。[Android 传输](../../../src/main/lib/devices/deviceFileTransport.ts#L70-L87)复用 [withAndroidAdb](../../../src/main/lib/devices/android.ts#L197-L217)。最后一个使用者释放租约时若关闭也抛错，`finally` 的异常会替换原异常。[文件 IPC](../../../src/main/lib/devices/deviceFiles.ts#L98-L113)只保存带路径的错误。用户可能在原目录看不到原文件，恢复列表也无记录。这一结果不能证明文件已被删除。

**触发限制**　[工具页](../../../src/renderer/main/App.tsx#L42-L52)通常另持一份 [工作区租约](../../../src/main/lib/devices/androidTools.ts#L22-L37)。[切换目标或退出工具区](../../../src/renderer/main/App.tsx#L107-L111)会释放该租约。若更名已进入提交阶段，[取消请求](../../../src/main/lib/devices/deviceFiles.ts#L49-L54)不会打断操作。只有文件操作成为最后持有者，且更名需要恢复、关闭也失败时，才触发此路径。

**合成复现**　用 [IPC 用例](../../../test/device-files-ipc.test.cjs)的主窗口替身调用真实 `runDeviceFiles`，加载真实文件操作、传输、Android 租约和 Shell 模块。先为工作区取得额外租约。把 `/sdcard/a` 更名为 `b`，在 Shell 派发时请求取消并释放工作区租约，再回送 `SCRCPY_FILES:renameRecovery`。正常关闭时返回 `renameRecovery` 及 `/sdcard/.scrcpy-plus-rename-<uuid>/original`，随后列出 1 项。仅令 ADB 的 `close()` 拒绝，返回即变成 `failed`，列出 0 项。若工作区一直持有租约直到操作返回，随后关闭失败仍保留 1 项。三组均只派发一次。

**建议与回归**　将操作结果和传输关闭状态分开，出现双重故障时优先保留带路径的业务错误，另记清理失败并保留连接回收义务。成功完成的设备写入也应避免被关闭失败诱导重试。给重命名、上传和下载各补双重故障及重载后仍可查看路径的断言。

## DEV-03 · P2 · ReplayKit 等待首帧时旋转，视频和输入使用不同方向

[视频启动与 PNG 轮询](../../../src/main/lib/devices/ios.ts#L124-L161)允许等待视频时继续刷新截图。截图更新镜像的 `geometry`，但 [创建视频时](../../../src/main/lib/devices/ios.ts#L203-L220)已经保存了此前的尺寸和方向，[视频帧](../../../src/main/lib/devices/ios-video.ts#L80-L89)沿用旧方向。首帧绘制后巡检比较的是新截图方向与当前设备方向，两者相等便不回退。[触摸校验](../../../src/main/lib/devices/ios.ts#L299-L314)会拒绝依据当前视频发起的点击。

**合成复现**　加载真实 `IosMirror`、`IosVideo` 及视频解析器，以合成 WDA 和内存 socket 延后关键帧 1 秒，在此期间让设备从 0° 转到 90°，交换测试 PNG 文件头中的宽高供尺寸解析。收到视频包时模拟绘制回执。帧依次为 PNG 0°、PNG 90°、视频 0°。进入 `video` 后 1.6 秒内又读了两次方向，停止次数为 0。携带视频方向的触摸按下被拒绝，错误为 `iOS display changed; capture again`。未测试实际解码或系统广播。

**建议与回归**　单独保存创建该视频的几何信息，升档提交前和运行期都以它核对方向及尺寸。若启动期间已变更，先确认关闭旧采集，恢复新方向的截图，再按模式选择重试。[镜像测试](../../../test/plus-ios-mirror.test.cjs)已有启动前和运行中旋转，需加上配置完成至首帧确认之间的 90° 和 180° 旋转。

## DEV-04 · P2 · WDA 上传中断后重试会重复使用同一个设备目录

[签名助手](../../../native/ios-sign/src/main.rs#L399-L417)调用 Rust 的 [install_app](../../../native/ios-sign/forks/isideload/src/sideload/install.rs#L29-L62)。设备路径仅使用签名包的目录名，标准包为 `PublicStaging/WebDriverAgentRunner-Runner.app`。若已创建目录但在提交给安装服务前断开，设备可能保留该目录。下次[上传](../../../native/ios-sign/forks/isideload/src/sideload/install.rs#L152-L159)对同一目录执行 `mk_dir`，[AFC 客户端](../../../native/ios-sign/forks/idevice/src/services/afc/mod.rs#L649-L666)将已存在视为错误。主进程为子进程分配的独立临时目录只隔离本机文件。普通 IPA 的 [Python 暂存恢复](../../../native/ios-device/workspace.py#L157-L207)只识别自己的文件标记。

**合成复现**　用 `rustc` 加载本仓库 `install.rs` 的 `afc_upload_dir`，链接本次离线编译的 `idevice`，以 `tokio::io::duplex` 提供 AFC 对端。对同一空目录连续调用两次，模拟首次创建成功且残留，第二次收到已存在。两次发出的操作均为 9，路径完全相同。返回状态 0 时成功，状态 16 时在 `install.rs:154` 返回 `IdeviceError(Afc(ObjectExists))`。实际系统是否保留目录、保留多久及各固件是否返回 16 尚待真机验证。

**建议与回归**　每次安装使用独立暂存父目录，保留内部 `.app` 名称。登记本次上传的归属，在确认尚未派发或已收到终态后清理自己的目录。回执丢失时保留记录供核对。测试中断重试、首次残留、同名外部目录和成功安装后的回收。

## DEV-05 · P2 · HarmonyOS 自动化端口命令会把异常回执报告为成功

[自动化端口分支](../../../src/main/lib/hdc/port.ts#L17-L36)把空白输出当作空清单。[写入分支](../../../src/main/lib/hdc/port.ts#L49-L60)只搜索独立的 `OK` 或 `success` 并排除行首 `[Fail]`。[工具适配器](../../../src/main/automation/adapters/harmonyTools.ts#L114-L121)据此报告完成。历史 [DEV2-06](../code-review-2026-12-10/follow-up/devices.md#dev2-06-harmonyos-端口界面把失败文本当成成功或空列表)修复了桌面 [hdckit 回执](../../../vendor/packages/hdc-client/src/hdc/portMapping.ts#L54-L75)。自动化仍有独立解析逻辑。

**合成复现**　经实际自动化 `dispatch`，主机命令替身模拟正常退出但给出以下输出。未建立或删除真实转发。

| 操作 | 模拟输出 | 实际结果 |
| --- | --- | --- |
| 正向列表 | 空字符串 | 成功且清单为空，与明确的 `[Empty]` 相同 |
| 新增 | `[E000004] not OK` | `completed=true` |
| 删除 tcp:1000 至 tcp:2000 | `Remove forward ruler success, ruler:tcp:4000 tcp:5000.` | `completed=true` |
| 新增对照 | `[Fail] not OK` | `OUTCOME_UNKNOWN` |
| 正常对照 | 新增 `Forwardport result: ok`，删除 `success` | 均完成 |

**建议与回归**　两个入口共享完整回执格式与端点校验，保留受支持的大小写，只有明确空标记才作为空库存。写入未确认时不自动重试。将上表加入 [自动化端口测试](../../../test/automation-ports.test.cjs)，同时验证反向规则和 [WebView 清理](../../../src/main/lib/hdc/webviewInspection.ts#L119-L143)不会因静默回复提前释放保留项。

## DEV-06 · P2 · 自动化应用清单将静默断流报告为空

[应用列表](../../../src/main/lib/hdc/bundleList.ts#L18-L27)使用首行之后的文本作为包名。[桌面入口](../../../src/main/lib/hdc/bundle.ts#L279-L291)另检查退出标记，自动化 `apps.list` 经 [运行时](../../../src/main/automation/runtime.ts#L111-L114)直接进入共享读取逻辑。[有限 Shell](../../../src/main/lib/hdc/finiteShell.ts#L136-L147)在帧边界收到 EOF 可返回空字符串。自动化路径未核对命令是否完成，脚本可能据此误判安装状态。

**合成复现与建议**　给实际 `dispatch` 的 HarmonyOS Shell 替身返回空字符串，`apps.list` 得到 `ok=true, data=[]`。这与 [DEV2-18](../code-review-2026-12-10/follow-up/devices.md#dev2-18-harmonyos-桌面应用清单把空回执错误回执显示成空清单)处理的桌面入口分开。建议提取两端共用的标记核验及清单解析逻辑，覆盖静默 EOF、截断的最后一行、非零退出、确认成功的空清单和带完整标题的正常清单。

## DEV-07 · P2 · Android 部分枚举失败时会主动停止仍在运行的镜像

[Android 发现](../../../src/main/lib/devices/android.ts#L127-L166)并行查询原生 USB 和本地 ADB。USB 枚举报错或超过 5 秒时，只要本地 ADB 还列出任意一台设备，就返回这部分清单。[统一发现](../../../src/main/lib/devices/index.ts#L50-L76)随后对清单中缺失的每个 Android 会话调用 `stop`。只经 USB 直连的设备即使没有发生断连，也会因为另一台设备仍可枚举而被停止。

**合成复现**　用真实 `discoverAndroid` 和 `getDevices`，以替身提供 USB、ADB 及镜像列表，记录 `stop`。首次刷新为 USB 的 A 和本地 ADB 的 B，给 A 加入运行中的镜像。第二次仅令 USB 抛错，得到 B、`errors=[]` 和一次停止 A。第三次恢复 USB，A 又出现在清单中。对照组在第二次让本地 ADB 也返回空列表，得到 `errors=["android"]` 且没有停止请求。另一对照组 USB 成功返回空数组、B 正常时停止一次，符合明确移除的预期。

**建议与回归**　返回可用设备时一并标出每个发现来源是否成功。只有确认对应来源已移除该设备，或者收到传输断开事件，才按离线回收会话。不应沿用未核实的键启动新操作。[现有测试](../../../test/plus-devices.test.cjs#L806-L835)验证单个来源异常时另一个仍可用，需补上述三轮刷新与反向的 ADB 异常。

## DEV-08 · P2 · HDC 跟踪器的旧回复可撤销重新连接后的同键路由

[手动刷新](../../../src/main/lib/hdc.ts#L137-L170)有自己的查询序号。[跟踪器](../../../vendor/packages/hdc-client/src/hdc/Tracker.ts#L50-L67)单独轮询，以前后两份清单的差集发出 `remove`。如果跟踪查询早于两次手动刷新发起、却在它们之后才收到旧的空清单，[订阅回调](../../../src/main/lib/hdc.ts#L62-L103)只检查订阅实例是否一致，依然会使同一设备键的最新路由失效。[UITest](../../../src/main/lib/hdc/uitest.ts#L78-L89)也会按键回收输入驱动与采集会话。

**合成复现**　结合 [HDC 服务夹具](../../../test/targets.test.cjs#L8-L67)和 [跟踪器测试的延迟回复](../../../test/hdc-client-discovery.test.cjs#L23-L77)，调用实际 `Hdc.createClient().trackTargets()`，替换连接读写，用夹具记录代际。首次刷新和跟踪都看到 `same`。保留跟踪器第二次读取期间，主动刷新先得到空清单，再得到 `same`，代际由 1 变成 2，新快照的 `ownsTarget("same")` 为真。随后向仍在等待的读取交付 `[Empty]`，同一个键再次触发移除，快照立刻变为不拥有此键。下一次仍读到该键却建立了第 3 代。未连接真实 HDC 守护进程。

**建议与回归**　将两类枚举结果交给同一处按发起次序和设备代际判断。收到与较新清单冲突的旧事件时，重新确认当前连接，避免在未核实期间继续派发输入或错误撤销新一代。覆盖此次乱序、正常拔出、同键重新接入、其他设备不受影响和跟踪器被替换。

## 覆盖与验证

本批从 Git 基线登记 449 个路径，含依赖源码、测试夹具、许可证、配置和二进制。按代码职责追踪调用方并审查关键实现，表中数量表示覆盖范围，不等于逐行人工复核数。跨模块引用的自动化、窗口、预加载及仓库 `test/` 文件另在总清单登记。

| 范围 | 路径数 | 本批检查内容 |
| --- | ---: | --- |
| `src/main/lib/devices/` | 28 | 三平台发现与会话归属、Android 授权和共享连接、应用和进程、输入及流、文件发布和恢复、USB iOS 工作区、WDA、ReplayKit 与背压 |
| `src/main/lib/hdc.ts` 及 `hdc/` | 35 | 设备代际、服务器选择、Shell 与日志、应用/端口、临时转发、采集会话、预热、驱动恢复和清理 |
| `vendor/packages/hdckit/` | 39 | 连接、帧协议、单次请求、跟踪器、UITest 初始化与命令确认 |
| `native/ios-device/`、`native/ios-sign/` | 228 | Python USB 服务和工作区、Rust 签名入口、四个本地 crate 的来源和调用关系，重点追踪实际启用的设备上传与终态判断 |
| `vendor/scrcpy-server/`、`harmony-host/`、`ios-wda/`、`ios-sign/` | 119 | 对照桌面使用的 Android 服务端、HDC 主机库、WDA 会话补丁、签名相关声明及清单 |

在仓库根目录执行以下基线检查。Python 为 70 项通过，Rust 单元 8 项、独立标准输入输出测试 1 项通过。Android 服务端在本机 SDK 35 完成 AIDL、Java 和 D8 编译，归档中有一个 206,148 字节的 `classes.dex`。编译器提示 Java 8 目标过旧和 `WorkspaceApps.java` 使用弃用 API。另用 Python 的 `ast.parse` 检查本批 16 份 `.py` 或 `.spec` 文件，并用 `hashlib.sha256` 逐项核对 [libusb 清单](../../../vendor/harmony-host/libusb/manifest.json) 中 3 份材料及 3 个平台库，均匹配。上述故障注入来自临时探针，验证步骤和观察值随各项记录。

```sh
build/ios-provisioning/venv/bin/python -B -m unittest discover -s native/ios-device
cargo test --manifest-path native/ios-sign/Cargo.toml --offline --locked -j 2
BUILD_DIR="$(mktemp -d)/server-build"
ANDROID_HOME="$HOME/Library/Android/sdk" ANDROID_PLATFORM=35 ANDROID_BUILD_TOOLS=35.0.0 \
  BUILD_DIR="$BUILD_DIR" bash vendor/scrcpy-server/server/build_without_gradle.sh
unzip -l "$BUILD_DIR/scrcpy-server"
```

仍需真实设备复验同键重连时的 HAP 安装隔离、Android USB 中断后的恢复路径、iOS 广播启动期间旋转和 WDA 上传中断后的 AFC 行为。未验证真实账号签名、系统安装服务、各平台驱动及预编译二进制的运行行为。

<details>
<summary>复跑 DEV-01 至 DEV-08 的设备模拟</summary>

先完成本地包编译及上述 Rust 测试。在仓库根目录用 Bash 执行下面一组命令。脚本在独立临时目录生成短期夹具和 AFC 测试程序，退出时删除该目录。输出按 DEV-01/05/06、02、03、07、08、04 排列。需要 Node 22、rustc 以及同一工具链编译的调试依赖。

```bash
set -e
export NODE_PATH="$PWD/node_modules"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cat > "$work/probe.js" <<'FIXTURE'
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('events'),{pathToFileURL}=require('url')
const {transformSync}=require('esbuild')
function load(file,mocks={},globals={}){let module={exports:{}};vm.runInNewContext(transformSync(fs.readFileSync(file,'utf8'),{loader:'ts',format:'cjs'}).code,{module,exports:module.exports,__filename:path.resolve(file),AbortController,AbortSignal,Error,console,process,Buffer,setTimeout,clearTimeout,setInterval,clearInterval,ReadableStream,WritableStream,TextDecoder,TextEncoder,...globals,require:id=>Object.hasOwn(mocks,id)?mocks[id]:require(id)});return module.exports}
const d=(file,mocks={},globals={})=>load('src/main/lib/devices/'+file+'.ts',mocks,globals)
const h=(file,mocks={},globals={})=>load('src/main/lib/hdc/'+file+'.ts',mocks,globals)
module.exports={load,d,h,fs,path,EventEmitter,pathToFileURL,vm}
FIXTURE
cat > "$work/harmony.cjs" <<'FIXTURE'
const {fs,path}=require('./probe')
const load=require(path.resolve('test/helpers/load-automation.cjs'))
const mocks={'share/main/lib/util':{handleEvent(){}},'share/main/lib/window':{sendAll(){}},'share/common/log':()=>console,'licia/getPort':()=>0}
const base=load('src/main/lib/hdc/base.ts',mocks)
const device='same-key',opts={host:'127.0.0.1',port:8710,bin:'fake'}
base.init({options:opts})
const first=base.bindHdcRoute(device)
const target={key:device,state:'ready',platform:'harmony',connectionGeneration:first.generation}
let reply='',history=[],swap=false
const runtime=load('src/main/automation/runtime.ts',{
 ...mocks,
 'node:fs/promises':{...fs.promises,async stat(file,opt){
  const stat=await fs.promises.stat(file,opt)
  if(swap&&path.basename(file)==='package.hap'){base.invalidateHdcTarget(device);opts.port=8711}
  return stat
 }},
 'electron':{},'../lib/hdc/hilog':{},'../lib/hdc/uitest':{},'../lib/hdc/hostCommand':{runHostCommand:async(endpoint,key,args)=>{
  history.push({port:endpoint.port,generation:base.bindHdcRoute(key).generation,args:args.slice(0,2)});return reply
 }},
 './adapters/androidTools':{},'./adapters/iosTools':{createIosTools:()=>({tools:{}})},'./adapters/webTools':{},'./adapters/usbPorts':{createUsbPorts:()=>({tools:{}})},
 '../lib/hdc':{automationHostEndpoint:()=>({...opts}),automationShell:async()=>reply},
 '../lib/hdc/base':base,'./base':base,'./onlineBundleInfo':{},'../window/mergedMirrors':{},'./mergedCapture':{},'../window/main':{},'./sessionOperations':{registerSessionOperations(){}},
 './controller':{AutomationController:class{}},'./input':{},'../window/nativeMirror':{nativeMirrors:{setAutomationHooks(){}}},'../window/screencast':{setAutomationHooks(){}},
 '../lib/devices':{getDevices:async()=>({targets:[target],errors:[]})},'../lib/hdc/captureSessions':{setCaptureInputGate(){}},'../lib/hdc/screencastInput':{},'./adapters/android':{},'./adapters/harmony':{}
}).createAutomationRuntime('mock','1')
const dispatch=(operation,params={})=>runtime.dispatch({operation,apiVersion:1,requestId:'one',clientId:'test',params:{device,...params}},{clientId:'test',signal:new AbortController().signal,deadline:Date.now()+30000})
;(async()=>{
 for(const [action,response] of [['list',''],['list','[Empty]'],['add','[E000004] not OK'],['add','Forwardport result: ok'],['remove','Remove forward ruler success, ruler:tcp:4000 tcp:5000.'],['remove','success'],['add','[Fail] not OK']]){
  reply=response;const result=await dispatch('ports.'+action,{direction:'forward',...(action==='list'?{}:{local:'tcp:1000',remote:'tcp:2000'})});console.log(action,JSON.stringify(reply),JSON.stringify(result))
 }
 reply='';console.log('silent apps.list',await dispatch('apps.list'))
 const file=path.join(__dirname,'fixture.hap')
 fs.writeFileSync(file,Buffer.from([0x50,0x4b,3,4]))
 reply='install bundle successfully'
 for(swap of [false,true]){history=[];const result=await dispatch('apps.install',{path:file});console.log({expected:target.connectionGeneration,expired:first.signal.aborted,history,result})}
})()
FIXTURE
cat > "$work/recovery-dual.cjs" <<'FIXTURE'
const {load,d,fs,path,EventEmitter,pathToFileURL}=require('./probe')
async function probe(closeError,leave){
 const shell=d('androidShell')
 let writes=0
 const adb={disconnected:new Promise(()=>{}),close:async()=>{if(closeError) throw Error('transport close failed')},subprocess:{noneProtocol:{spawn:async command=>{
   writes++;
   if (leave) {
     await handlers.get('cancelDeviceFiles')(event,'id')
     await workspace.release()
   }
   return {output:new ReadableStream({start(c){c.enqueue(Buffer.from('SCRCPY_FILES:renameRecovery'));c.close()}}),kill(){},exited:Promise.resolve()}
 }}}}
 const android=d('android',{'./androidShell':shell,'./androidOverview':{},'./androidServer':{connectLocalAdb:async()=>adb},'@yume-chan/adb':{Adb:class{}},'@yume-chan/adb-daemon-webusb':{},'@yume-chan/adb-scrcpy':{},'@yume-chan/stream-extra':{},'share/main/lib/util':{}})
 const files=load('src/common/deviceFiles.ts')
 const proto={UnconfirmedProcessCleanup:class extends Error{}}
 const ops=d('deviceFileOperations',{'../../../common/deviceFiles':files,'../../../common/automation/protocol':proto,'./deviceFileSave':{},'../../automation/adapters/directoryListing':{}})
 const transport=d('deviceFileTransport',{'./androidShell':shell,'./android':android,'./androidDisconnect':d('androidDisconnect'),'./deviceFileOperations':ops,'../hdc/base':{},'../hdc/finiteShell':{},'../hdc/hostCommand':{},'common/automation/protocol':proto,'@yume-chan/stream-extra':{}})
 const handlers=new Map(),contents=Object.assign(new EventEmitter(),{isDestroyed:()=>false,mainFrame:{url:pathToFileURL(path.resolve('renderer/index.html')).href,send(){}}})
 const api=d('deviceFiles',{electron:{ipcMain:{handle:(channel,handler)=>handlers.set(channel,handler)}},'common/deviceFiles':files,'share/common/util':{isDev:()=>false},'share/main/lib/util':{resolve:path.resolve,getUserDataPath:()=>''},'../SettingsStore':class{get(){return []}set(){}},'./deviceFileOperations':ops,'./androidShell':shell,'./deviceFileTransport':transport})
 api.initDeviceFiles(contents,key=>({key,platform:'android',state:'ready'}))
 const event={sender:contents,senderFrame:contents.mainFrame}
 const workspace=await android.acquireAndroidAdb('android:fake')
 const result=await handlers.get('runDeviceFiles')(event,'android:fake',{op:'rename',path:'/sdcard',name:'a',newName:'b'},'id')
 await workspace.release().catch(()=>{})
 console.log({leave,closeError,writes,result,recoveries:handlers.get('listDeviceFileRecoveries')(event).length})
}
probe(false,true).then(()=>probe(true,true)).then(()=>probe(true,false))
FIXTURE
cat > "$work/rotation.cjs" <<'FIXTURE'
const {d,EventEmitter,fs}=require('./probe')
const png=fs.readFileSync('test/fixtures/ios-screen.png')
const states=[],frames=[]
let rotation=0,stops=0,reads=0
const socket=Object.assign(new EventEmitter(),{destroy(){},resume(){}})
const manager={waitForSetup:p=>p}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
class WdaClient {
 async request(method,path,body){
  let value=null
  if(path==='/status')value={ready:true,scrcpyPlusProtocolVersion:1,scrcpyPlusRunnerId:'runner-0001'}
  if(path==='/session')value={sessionId:'session'}
  if(path.endsWith('/wda/screen')) value={screenSize:{width:390,height:844}}
  if(path.endsWith('/rotation')){value={z:rotation};reads++}
  if(path.endsWith('/screenshot')){const out=Buffer.from(png);if(rotation===90){out.writeUInt32BE(png.readUInt32BE(20),16);out.writeUInt32BE(png.readUInt32BE(16),20)}value=out.toString('base64')}
  if(path.endsWith('/broadcast'))value={state:'connected',sessions:[],audioSessions:[]}
  if(path.endsWith('/start'))value={id:1,codec:'h264',framing:'scrcpy',port:1}
  if(path.endsWith('/keyframe')){
   rotation=90;await wait(1000)
   const packet=Buffer.alloc(18);packet.writeBigUInt64BE(1n<<62n,0);packet.writeUInt32BE(6,8);packet.set([0,0,0,1,0x65,2],12);socket.emit('data',packet)
  }
  if(path.endsWith('/stop'))stops++
  return {value}
 }
}
const ownership=d('ios-ownership')
const wda=d('ios-wda',{'./ios-usbmux':{},'../ios-provisioning/manager':manager})
const video=d('ios-video',{'./ios-usbmux':{connectIos:async()=>socket},'../ios-provisioning/manager':manager,'./ios-ownership':ownership})
const {IosMirror}=d('ios',{ '../../automation/input':{},'./ios-layout':{},'./ios-wda':{...wda,WdaClient},'./ios-ownership':ownership,'./ios-video':video })
;(async()=>{
 const mirror=new IosMirror({key:'ios:01234567',connectionId:'01234567',transport:'usb',model:'iPhone14,5'})
 await mirror.start(f=>{frames.push([f.format||'video',f.rotation]);if(f.format!=='png')mirror.framePainted()},s=>states.push(s))
 await mirror.setVideo(true)
 reads=0;await wait(1600)
 const touch=await mirror.input({type:'touch',action:'down',x:.5,y:.5},{width:780,height:1688,rotation:frames.at(-1)[1]}).then(()=>true,e=>e.message)
 console.log({states,frames,stops,reads,touch})
 await mirror.close()
})()
FIXTURE
cat > "$work/android.cjs" <<'FIXTURE'
const {load,d,fs,path,EventEmitter,pathToFileURL}=require('./probe')
async function probe(second){
 let usb=[{serial:'a',raw:{serialNumber:'a'}}],local=[{serial:'b',state:'device'}]
 const stop=[],ses=[]
 const android=d('android',{'node:module':{createRequire:()=>()=>({WebUSB:class{}})},'./androidShell':{},'./androidOverview':{},'./androidServer':{discoverLocalAdb:async()=>local},'@yume-chan/adb':{Adb:class{}},'@yume-chan/adb-daemon-webusb':{AdbDaemonWebUsbDeviceManager:class{async getDevices(){if(!usb)throw new Error('synthetic USB error'); return usb}}},'@yume-chan/adb-scrcpy':{},'@yume-chan/stream-extra':{},'share/main/lib/util':{}})
 const devices=d('index',{'../ios-provisioning':{},'electron':{},'share/main/lib/util':{},'../hdc':{getHarmonyTargetSnapshot:async()=>({targets:[]})},'./android':android,'./ios-usbmux':{discoverIos:async()=>[]},'../../window/nativeMirror':{nativeMirrors:{list:()=>ses,stop:async id=>stop.push(id),reconcileIos(){}}},'../../window/screencast':{listSessions:()=>[]}})
 async function refresh(){let {targets,errors}=await devices.getDevices();return {online:targets.map(x=>x.key),errors,stop:[...stop]}}
 let result=[await refresh()]
 ses.push({id:'mirror-a',deviceKey:'android:a',platform:'android'})
 let old=usb
 if(second==='failOnly')local=[]
 usb=second==='empty'?[]:undefined
 result.push(await refresh())
 usb=old
 result.push(await refresh())
 console.log(second,JSON.stringify(result))
}
probe('fail').then(()=>probe('failOnly')).then(()=>probe('empty'))
FIXTURE
cat > "$work/tracker.cjs" <<'FIXTURE'
const fs=require('node:fs')
const {setImmediate:nextTurn,setTimeout:delay}=require('node:timers/promises')
const {Hdc}=require('hdckit')
const {EventEmitter}=require('events')
const {loadTargets,parameters}=new Function('require',fs.readFileSync('test/targets.test.cjs','utf8').split("test('a failed device")[0]+'\nreturn {loadTargets,parameters}')(require)
;(async()=>{
 let current=['same'],tracker,events=[],reads=[],client=Hdc.createClient()
 const socket=new EventEmitter()
 socket.destroy=()=>{}
 client.connection=async()=>({
   socket,async send(){},end(){},
   readValue(){const wait=Promise.withResolvers();reads.push(wait);return wait.promise}
 })
 let api=await loadTargets({
   listTargets:async()=>current,readParameters:async()=>parameters(),
   trackTargets:async()=>tracker=await client.trackTargets()
 },undefined,{schedule:()=>{}})
 const snapshot=await api.getSnapshot()
 api.deviceEvents.on('remove',key=>events.push(key))
 await nextTurn()
 reads[0].resolve(Buffer.from('same'))
 await nextTurn()
 await delay(1060)
 if(!reads[1])throw Error('missing second poll')
 current=[]
 const empty=await api.getSnapshot()
 current=['same']
 const replacement=await api.getSnapshot()
 console.log('before',snapshot.targets[0].connectionGeneration,empty.targets.length,replacement.targets[0].connectionGeneration,replacement.ownsTarget('same'),events)
 reads[1].resolve(Buffer.from('[Empty]'))
 await nextTurn()
 console.log('after',replacement.ownsTarget('same'),events,(await api.getSnapshot()).targets[0].connectionGeneration)
 tracker.end()
})()
FIXTURE
cat > "$work/afc.rs" <<'FIXTURE'
pub use isideload::SideloadError;
include!(concat!(env!("SCRCPY_REVIEW_ROOT"), "/native/ios-sign/forks/isideload/src/sideload/install.rs"));
use tokio::io::{AsyncReadExt,AsyncWriteExt};
use idevice::Idevice;
#[tokio::main]
async fn main() {
 let source = std::env::args().nth(1).unwrap();
 let (fixture,mut stream) = tokio::io::duplex(4096);
 let mut client=AfcClient::new(Idevice::new(Box::new(fixture),"synthetic"));
 let run=tokio::spawn(async move{
  // The first invocation creates a staging directory. Interrupt before file upload.
  // The next invocation receives an existing-directory status for the same path.
  for status in [0u64,16] {
   let mut hdr=[0u8;40];
   stream.read_exact(&mut hdr).await.unwrap();
   let n=u64::from_le_bytes(hdr[8..16].try_into().unwrap());
   let mut path=vec![0;n as usize-40];
   stream.read_exact(&mut path).await.unwrap();
   println!("operation={} path={} reply={}",u64::from_le_bytes(hdr[32..40].try_into().unwrap()),String::from_utf8_lossy(&path),status);
   hdr[8..16].copy_from_slice(&48u64.to_le_bytes());hdr[16..24].copy_from_slice(&48u64.to_le_bytes());hdr[32..40].copy_from_slice(&1u64.to_le_bytes());
   stream.write_all(&hdr).await.unwrap();stream.write_all(&status.to_le_bytes()).await.unwrap();
  }
 });
 for iteration in 0..2 {
  let mut count=0;
  let path=Path::new(&source);
  let dir=format!("PublicStaging/{}",path.file_name().unwrap().to_string_lossy());
  let result=afc_upload_dir(&mut client,path,&dir,&|_|{},&mut count,1.0).await;
  println!("{iteration} {result:?}");
 }
 run.await.unwrap();
}
FIXTURE
cat > "$work/probe.sh" <<'FIXTURE'
set -e
dir=$(dirname "$0")
deps=native/ios-sign/target/debug/deps
args=()
for lib in isideload isideload_vfs idevice plist_macro plist rootcause tokio; do
  file=$(ls -t "$deps"/lib"$lib"-*.rlib | head -1)
  args+=(--extern "$lib=$file")
done
SCRCPY_REVIEW_ROOT="$PWD" rustc "$dir/afc.rs" --edition 2024 -L dependency="$deps" "${args[@]}" -o "$dir/afc"
mkdir -p "$dir/WebDriverAgentRunner-Runner.app"
"$dir/afc" "$dir/WebDriverAgentRunner-Runner.app"
FIXTURE
for name in harmony recovery-dual rotation android tracker; do
  node "$work/$name.cjs"
done
bash "$work/probe.sh"
```

</details>
