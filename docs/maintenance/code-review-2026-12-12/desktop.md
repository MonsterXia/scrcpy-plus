# 桌面工作区、投屏交互和窗口生命周期

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

基线为 `40db0801dbe9a272e2d4781a046d5daa8f7ef62b`。本批审查 251 个跟踪文件，含 `src/renderer` 165 个、`src/share` 74 个、`src/preload` 3 个、`src/main/window` 9 个。按模块追踪入口、事件订阅与释放、操作目标、状态切换和失败后重试，跨目录核对 IPC 实际接收端及对应测试。样式、图标、语言包与许可文件按引用关系核对。

## UI-01 · P1 · 同一次拖入的多个 APK 可安装到不同 Android 用户

[工作区拖放](https://github.com/MonsterXia/scrcpy-plus/blob/40db0801dbe9a272e2d4781a046d5daa8f7ef62b/src/renderer/lib/useHapDrop.ts#L12-L18)只传设备键及可选连接代际。[安装循环](../../../src/renderer/lib/util.ts#L33-L86)逐个调用 IPC，[接收端](../../../src/main/lib/devices/androidTools.ts#L39-L42)透传可选的 `androidUserId`。[安装逻辑](../../../src/main/lib/devices/android.ts#L331-L367)会检查每个文件传输前后的用户，但没有给整次拖放固定同一用户。用户在两个文件之间切换账号时，后续包可以写入另一个用户的环境。应用页使用了目录返回的范围，但[空目录不会保存范围](../../../src/renderer/main/components/application/useApplicationCatalog.ts#L37-L52)，[安装按钮](../../../src/renderer/main/components/application/Application.tsx#L161-L165)也存在回退路径。

**合成复现**　组合 [拖放测试](../../../test/hap-drop.test.cjs) 与 [Android 测试](../../../test/plus-devices.test.cjs#L699)的替身，调用实际 `installDroppedBundles → android:installBundle → installAndroidApk`。同一设备一次拖入两个临时文件。在第一个文件清理时将模拟用户从 12 切换为 24。记录到两次安装派发，目标用户依次为 `[12, 24]`。显式传入 `androidUserId='12'` 的对照组仅派发给 12。该对照下安装循环仍返回 true，表示已有文件成功，不能据此断言全部成功。未在真机执行安装。该时序与[前次排查的上传途中换用户](../code-review-2026-12-10/follow-up/devices.md#dev2-01-android-用户切换后旧确认可能清除另一用户的应用数据)不同。

**建议与回归**　拖放和文件选择入口应在批次开始时固定用户，空应用列表也应保存已解析的用户范围。每次派发前核对，遇到用户变化停止剩余操作，区分已完成、失败与未开始。补充同一设备多用户切换的批次测试，断言切换后的用户安装次数为零，保留已有的单文件上传中切换测试。

## UI-02 · P2 · 鸿蒙重启投屏后首帧到达前仍可发出触控

[重启](../../../src/renderer/screencast/lib/ScreencastClient.ts#L76-L103)会创建新一轮采集，首帧计数归零，画布和此前的显示尺寸仍在。[键盘输入](../../../src/renderer/screencast/lib/ScreencastClient.ts#L162)检查当轮是否接受输入及已绘制帧数，[指针输入](../../../src/renderer/screencast/lib/ScreencastClient.ts#L409-L438)仅据保留的尺寸换算坐标。[状态遮罩](../../../src/renderer/components/MirrorStatus.module.scss#L22-L27)允许卡片外的指针事件穿透。[主进程](../../../src/main/lib/hdc/captureSessions.ts#L318-L330)有了新采集租约后，用户在旧画面上点按可能作用于尚未展示的新界面。

**合成复现**　用 [投屏测试](../../../test/screencast.test.cjs)绘制首轮画面，再调用客户端 `start()`，在下一帧送达前向画布派发一对按下和抬起。将触控转接至[采集处理器替身](../../../test/helpers/capture-handlers.cjs)中已切至第 2 代的真实处理器。此时客户端为 `generation=2, frames=0, codec=null`，传输替身仍收到 `startCaptureScreen → touchDown → touchUp`。验证覆盖事件处理器到主进程派发，不含真实鼠标命中测试。

**建议与回归**　只允许当前轮已成功绘制且仍有效时开始手势。让手势绑定采集代际，重启时清理旧手势，禁止迟到的移动或抬起写入新会话。回归覆盖首帧前点击、缩放重启、拖动中重启和首帧后的正常点击。

## UI-03 · P2 · Android 画面已恢复，自动化会话仍处于错误状态

[原生投屏组件](../../../src/renderer/native-mirror/App.tsx#L111-L145)在解码失败时调用 `frames.reset('error')`。同一视频格式和几何代际继续收到未标记重置的关键帧时，[后续帧处理](../../../src/renderer/native-mirror/App.tsx#L175-L186)可复用[保留参数集的解码器](../../../src/renderer/screencast/lib/H264Decoder.ts#L55-L94)。成功重绘会清除提示、上报 `presented`，但[首次绘制确认](../../../src/main/lib/devices/android.ts#L523-L531)已经发送。[自动化控制器](../../../src/main/automation/controller.ts#L38-L59)会丢弃错误态中的 `presented`，[截图等操作](../../../src/main/automation/controller.ts#L101-L104)继续被拒绝。后续出现有效重置或重连才可能恢复。

**合成复现**　用[原生渲染测试](../../../test/plus-native-renderer.test.cjs)的解码回调替身与[控制器测试](../../../test/automation-controller.test.cjs)的主进程处理器联调。同一 `geometryEpoch=5` 下，依次注入首次绘制、解码错误、未重置的关键帧绘制。记录到上报值与会话状态依次为 `presented/running → error/error → presented/error`。恢复提示已清除，`capture` 返回 `UNAVAILABLE`。此次验证模拟解码回调，未验证特定硬件解码器的出错概率。

**建议与回归**　区分可恢复的解码暂停与连接终止。仅对仍有效的同代视频流允许重新开始呈现，并再次确认新帧。用上述序列断言恢复后可截图，同时验证断连、停止或旧代迟到的帧不能恢复会话。

## UI-04 · P2 · 鸿蒙第二根手指能移动并结束第一根手指的手势

[指针监听](../../../src/renderer/screencast/lib/ScreencastClient.ts#L406-L443)只保留一份位置，未核对发起手势的 `pointerId`。触摸屏上，次指的移动会改写主指位置，次指的抬起、离开或取消会结束主指的拖动。

**合成复现**　首帧后向同一画布依次派发主指 1 在 `(100,180)` 按下、次指 2 在 `(240,400)` 移动并抬起、主指在原地抬起。实际设备调用参数为 `down(200,596) → move(760,1476) → up(760,1476)`。主指抬起已无对应手势。与 UI-02 的重启场景相互独立。

**建议与回归**　参照[原生投屏](../../../src/renderer/native-mirror/App.tsx#L303-L320)记录按下者，仅接受相同指针后续事件。覆盖次指按下、移动、取消、离开以及主指失去捕获，确保每次有效按下只产生一次配对释放。

## UI-05 · P2 · 原生投屏页初次加载失败后重复打开仍停在启动中

[原生窗口](../../../src/main/window/nativeMirror.ts#L121-L172)先登记 `starting` 和 `ready=false`，成功导航后才设置就绪。它处理了渲染进程退出，缺少主文档加载失败的收尾。[页面加载](../../../src/share/main/lib/window.ts#L76-L85)也没有把失败传回。再次打开同一 Android 或 USB iOS 目标会复用原窗口，仅当已就绪且状态为错误或断开才重新打开后端。

**合成复现**　使用[原生窗口测试](../../../test/plus-native-window.test.cjs)的模拟窗口，把首次成功导航事件替换为主文档 `did-fail-load`，错误码 −6。对同一目标连续调用两次 `start`，仍只有一个窗口、零次后端启动，会话列表为 `['starting']`。这会让用户重复点击无效，需额外关闭或重建窗口。

**建议与回归**　对当前主文档的终止性加载失败释放会话并结束等待，或提供可重新加载页面的错误状态。仅改变会话错误标记仍会被 `ready` 拦截。回归覆盖首次失败后再开成功、被新导航替代、子帧失败、进程退出，以及关闭时的监听器回收。

## UI-06 · P2 · iOS 和鸿蒙投屏均会截获正反两个方向的 Tab 导航

[原生按键处理](../../../src/renderer/native-mirror/App.tsx#L324-L335)只为 Android 保留了本地 Shift+Tab。USB iOS 的 Tab 与 Shift+Tab 都被阻止，均派发键码 61，[iOS 接收端](../../../src/main/lib/devices/ios.ts#L338)将其映射为制表符。[鸿蒙输入框](../../../src/renderer/screencast/lib/ScreencastInput.ts#L146-L169)也会阻止这两种导航。仅用键盘的用户无法经常规 Tab 导航从画面返回本地控件，还可能向设备输入非预期字符。

**合成复现**　分别使用[原生组件](../../../test/plus-native-renderer.test.cjs)和[鸿蒙输入](../../../test/screencast-input.test.cjs)的 JSDOM 测试环境，聚焦画布或输入框后发送两次可取消的键盘事件。iOS 两次均 `defaultPrevented=true`，焦点仍为 `CANVAS`，输入记录 `[61,61]`。鸿蒙两次 `dispatchEvent` 均返回 false，焦点仍为 `TEXTAREA`，派发 `[2049]` 和 `[2047,2049]`。这里验证了事件拦截，未评测系统级辅助技术。

**建议与回归**　跨平台提供并标注可退出远端输入的本地快捷键，保留明确的设备 Tab 操作。断言退出时焦点落在可见可操作的本地控件且无对应设备写入，再验证可以返回画面。

## UI-07 · P3 · 已打开的独立更新窗口收不到语言切换

[语言变更](../../../src/share/main/lib/language.ts#L14-L25)依赖 [sendAll](../../../src/share/main/lib/window.ts#L72-L74) 遍历命名窗口。[独立更新窗口](../../../src/main/window/update.ts#L57-L76)直接创建 BrowserWindow，没有加入[命名窗口表](../../../src/share/main/lib/window.ts#L210)。它有[单独的主题通知](../../../src/main/window/update.ts#L143-L145)，语言更新没有对应入口。[渲染端](../../../src/renderer/lib/language.ts#L11-L19)初始化后依赖变更事件，因此更新窗口与主界面可暂时显示不同语言。

**合成复现**　使用[更新窗口测试](../../../test/update-window.test.cjs)打开独立窗口，加载真实语言设置监听器，将设置从 `en-US` 改为 `zh-CN`。记录到广播 `updateLanguage, zh-CN`，更新窗口事件列表仍为 `[]`。此处验证事件链，未对各系统窗口做视觉验收。

**建议与回归**　将独立窗口纳入语言通知，关闭后及时解除引用。窗口打开时正反切换中英文，验证标题、正文、操作和焦点保持。窗口关闭后切换语言应无发送错误，重新打开应使用当前语言。

## UI-08 · P2 · 鸿蒙最后一次自动重试不等首帧就报告失败

[采集启动逻辑](../../../src/renderer/screencast/lib/ScreencastClient.ts#L196-L229)在第三次启动请求已成功返回、首帧尚未画出时直接切换为 `failed`。前两次均有 5 秒等待时间，第三次没有。界面会提前显示重试操作，[帧状态](../../../src/renderer/screencast/lib/ScreencastClient.ts#L168-L173)同时上报错误。该轮仍可继续收帧，因此可能随即恢复画面，自动化控制器仍会按 UI-03 所述规则拒绝错误态下的首次呈现。

**合成复现**　使用[生命周期测试](../../../test/screencast-lifecycle.test.cjs#L569-L600)的模拟时钟，让前两轮请求均成功但无画面，各推进 5 秒。第三轮刚返回时，状态已从 `loading` 变为 `failed`，剩余定时器为 0。无需再推进时钟，立即送入该轮 JPEG 并完成绘制，界面回到 `ready`，帧状态依次为 `starting × 3 → error → presented`。已有测试只检查长时间无首帧的最终状态。

**建议与回归**　把是否还能发起下一次重试与当前轮是否已超时分开。第三轮正常返回后仍须等待首帧。覆盖首帧在 0 毫秒、4,999 毫秒内到达、5 秒仍未到达，以及最后一次请求直接失败。前三轮以外不得增加自动启动次数。

## UI-09 · P2 · iOS 文件页显示媒体目录，刷新却反复请求已移除的应用

[文件页](../../../src/renderer/main/App.tsx#L55-L61)刷新时并发读取共享应用清单和目录。[清单更新](../../../src/renderer/main/components/ios/IosDeviceTools.tsx#L85-L113)只替换 `apps`，未清除已失效的 `bundleId` 和路径。当前应用被卸载或不再提供文件共享后，[下拉框](../../../src/renderer/main/components/ios/IosDeviceTools.tsx#L117-L122)的选项中不再有该值，显示第一项媒体目录。反复刷新仍会请求旧应用。没有其他共享应用时，用户也无法通过改选另一项再切回媒体目录来纠正状态。

**合成复现**　通过[工作区渲染工具](../../../test/helpers/workspace-renderer.cjs)挂载实际组件，初始清单仅含一个共享应用 `example.app`。选中后让清单返回空数组，再刷新两次。下拉框的值为 `''`，可见选项为 `iosToolsMedia`，最后两次目录请求都仍带 `bundleId='example.app'`。验证的是请求目标，未假设设备返回了其他应用的文件。

**建议与回归**　成功刷新清单后核对已选位置，失效则提示并回到媒体根目录，撤销旧请求，禁止迟到结果覆盖新位置。清单读取失败与确认应用已消失应分别处理。覆盖只剩媒体、多应用仍可选、子目录中失效和旧请求迟到四种场景。

## 覆盖与验证

| 审查范围 | 核对要点 |
| --- | --- |
| 主工作区与预加载 | 从入口和桥接导出追到设置恢复、最新发现、断线重选、面板切换、安装归属及文件操作请求。检查 Android、鸿蒙、iOS 的分流和工具卸载时的取消。 |
| 应用与调试工具 | 核对列表刷新与选择、详情及确认、设备文件、进程、Shell、日志、端口、WebView、布局树及截图入口。进程表选择状态的跨库问题归入 [LIB-04](libraries.md#lib-04--p3--进程页切回后仍高亮重新点击同一行也无法停止)，此处不重复计数。 |
| 投屏及窗口 | 跟踪启动、帧到达、画布尺寸与输入、重试、关闭、自动化帧回报、窗口复用、合并与平铺、独立更新窗口。对照当前测试中真实生产模块与替身边界。 |
| 共享渲染及资源 | 从公共 Dialog、ConfirmDialog、DialogFooter 检查键盘焦点、长文本与底部按钮。核对语言及主题通知、共享窗口注册、图标样式引用和日志等辅助视图。 |

**全量静态核对**　以 `git ls-files -z src/renderer src/share src/preload src/main/window` 取文件清单。用 esbuild 逐文件转换 78 个 TS、62 个 TSX 及 2 个 CSS，用 Sass 编译 52 个 SCSS，解析 2 个 JSON，检查 46 个 SVG 的根标签及 3 个 PNG 的文件标识。以上步骤均未报错，扫描到的带扩展名相对资源引用均能解析。其余 6 个文件为许可或说明。该步骤未涉及二进制内容的视觉比对。

**定向测试**　在仓库根目录用 Node.js `v22.22.3` 执行以下命令，268 项通过，失败、跳过及取消均为 0。此结果是全仓测试的子集。下方额外构造的情形不在这 268 项内。

```sh
node --test --test-concurrency=2 test/{automation-controller,hap-drop,ios-device-logs,plus-devices,plus-native-renderer,plus-native-window,screencast,screencast-input,screencast-lifecycle,target-refresh-order,update-view,update-window,workspace-dialog,workspace-navigation}.test.cjs
```

**公共对话框**　用 esbuild 打包生产 Dialog、ConfirmDialog、双语词典和经 Sass 编译的公共样式，在 Chrome `158.0.8127.109` 无头临时上下文中挂载嵌套确认框，禁用页面网络请求。320×400 视口，中英文各用深浅两种主题，正文重复 14 次并追加 120 字符连续字符串。4 组均无横向溢出，两颗按钮完整落在视口内，焦点默认在取消，正反 Tab 留在确认框内。连续两次 Esc 依次回到父窗打开按钮和外部入口。这是公共组件的布局与交互检查，未对全部业务弹窗逐一做像素验收。

**另需现场判断的失败路径**　用[发现顺序测试](../../../test/target-refresh-order.test.cjs)单独注入首次 `getMainStore('panel')` 拒绝，随后连续两次 `changeTarget` 均成功返回设备。实测记录一次未处理拒绝，`ready=false` 且 `targets=[]`。[初始化](../../../src/renderer/main/store/index.ts#L264-L284)只有全部读取成功才置位，[刷新](../../../src/renderer/main/store/index.ts#L138-L147)会丢弃置位前返回的数据。[主进程](../../../src/main/window/main.ts#L44-L48)正常情况下读取内存中的设置，未证实当前版本运行中会自然出现一次性拒绝。建议补充偏好读取失败时的降级测试，此项暂不计入缺陷数。

**验证边界**　没有接入真实手机、账号、ADB 或 HDC 服务，没有执行安装、卸载、真实输入和系统更新。多显示器、系统级焦点与屏幕阅读器、实际触摸硬件、编解码及设备故障频率仍需真机或安装版复核。行号随基线固定。

<details>
<summary>复跑 UI-01 至 UI-09 的八组合成观察</summary>

在基线仓库根目录用 zsh 或 bash 执行。脚本仅在内存中加载测试辅助函数，使用模拟传输和临时文件。输出里的解码错误为刻意注入。第 2 组记录 UI-02 与 UI-04，第 3、6 组共同验证 UI-06。脚本是否运行完毕和缺陷是否修复需分别判断，请将输出与各条观测值对照。

```sh
node <<'NODE'
const fs = require('node:fs'), path = require('node:path')
const {createRequire} = require('node:module')
const {test} = require('node:test')
function read(name, expose, adjust = x => x) {
  const file = path.resolve('test', name + '.test.cjs')
  const raw=fs.readFileSync(file,'utf8'); const head = name === 'plus-devices' ? raw.split("\ntest('video backpressure")[0] + '\nfunction androidFixture' + raw.split('function androidFixture')[1].split("\ntest('USB close")[0] : raw.split(/\n(?:test\(|for \(const staleFails)/)[0]
  return Function('require', '__dirname', adjust(head) + '\nreturn {' + expose + '}')(createRequire(file), path.dirname(file))
}
test('one desktop drop', async t => {
  const {androidFixture,directory,packageUserOutput,load} = read('plus-devices','androidFixture,directory,packageUserOutput,load', x=>x)
  const root = directory(t), adb = androidFixture(root)
  const lease = await adb.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  let id = '12'
  const sent = []
  Object.assign(lease.adb, {
    sync: async () => ({ async write({file}) { for await(const chunk of file) {} }, async dispose(){} }),
    subprocess: {noneProtocol: { async spawn(cmd) {
      const user = packageUserOutput(cmd, id)
      if (user) return user
      if (cmd.startsWith('pm install')) sent.push(cmd.split(' ')[3])
      if (cmd.startsWith('rm -f')) id = '24'
      return {output: new ReadableStream({start(c){c.enqueue(Buffer.from('Success'));c.close()}}),exited:Promise.resolve(),kill(){}}
    }}}
  })
  const handlers = {}
  const contents = Object.assign(new (require('node:events').EventEmitter)(), {mainFrame: {url:'http://localhost:8080/'}})
  const tools = load('src/main/lib/devices/androidTools.ts', {
    electron: {ipcMain:{handle:(name,fn)=>handlers[name]=fn}}, 'share/common/util':{isDev:()=>true},
    'share/main/lib/util':{}, 'share/main/lib/window':{sendAll(){}},
    './android':adb,'./androidApps':{},'./androidInspection':{},'./androidWebviews':{},'./androidStreams':{}
  })
  tools.initAndroidTools(contents)
  const {fixture} = read('hap-drop','fixture')
  const {util} = fixture({installBundle:(...args) => handlers['android:installBundle']({sender:contents,senderFrame:contents.mainFrame}, ...args)})
  const items = ['one.apk','two.apk'].map(n=>{const nativePath = path.join(root,n);fs.writeFileSync(nativePath,'test');return {nativePath}})
  await util.installDroppedBundles('android:a', items)
  console.log('android users',sent)
  id='12';sent.length=0
  const ok = await util.installDroppedBundles('android:a', items,{androidUserId:'12'})
  console.log('pinned',sent,ok)
})
test('Harmony pointer & restart',async t => {
  const {fixture} = read('screencast','fixture')
  const f = await fixture()
  await f.draw()
  f.listeners.pointerdown({type:'pointerdown',button:0,pointerId:1,isPrimary:true,clientX:100,clientY:180})
  f.listeners.pointermove({type:'pointermove',pointerId:2,isPrimary:false,clientX:240,clientY:400})
  f.listeners.pointerup({type:'pointerup',pointerId:2,isPrimary:false,clientX:240,clientY:400})
  f.listeners.pointerup({type:'pointerup',pointerId:1,isPrimary:true,clientX:100,clientY:180})
  console.log('two pointers',f.calls)
  f.calls.length = 0
  const h = require('./test/helpers/capture-handlers.cjs').captureHandlers(async (_module,api,args)=>({}))
  const sid=await h.create();await h.start(sid,0.5,1);await h.start(sid,1,2)
  const bridge = []
  for(const key of ['touchDown','touchUp']) f.context.main[key]=(_device,x,y)=>{ const task=h.invoke(key,['synthetic-target',x,y]);bridge.push(task);return task}
  await f.client.start()
  for(const type of ['pointerdown','pointerup'])f.listeners[type]({type,button:0,pointerId:1,isPrimary:true,clientX:60,clientY:50})
  await Promise.all(bridge)
  console.log('before second frame',f.client.getCaptureStats(),h.calls.slice(-3))
  await h.stop(sid)
})
test('keyboard and decoder', async t => {
  const {fixture,act}=read('plus-native-renderer','fixture,act')
  const ios=await fixture(t,'ios','usb')
  const canvas=ios.host.querySelector('canvas')
  canvas.focus()
  for(const shiftKey of [false,true]) {
    const event=new window.KeyboardEvent('keydown',{key:'Tab',shiftKey,bubbles:true,cancelable:true})
    await act(async()=>{canvas.dispatchEvent(event)})
    console.log({shiftKey,prevented:event.defaultPrevented,active:document.activeElement.tagName})
  }
  console.log('ios',ios.inputs.map(x=>x.keyCode))
  const android=await fixture(t)
  const c=android.host.querySelector('canvas')
  c.getContext=()=>({drawImage(){}})
  const {fixture:controller,ctx,target}=read('automation-controller','fixture,ctx,target',s=>s.replace('controller,windows,present,calls','controller,windows,present,calls,handlers'))
  const f=controller(),a=await f.controller.start(target.key,ctx()),sender=f.windows[0].webContents
  const states=[]
  android.main.automationFrameState=async report=>{
    f.handlers.get('automationFrameState')({sender,senderFrame:sender.mainFrame},report)
    states.push([report.state,f.controller.sessions.get(a.sessionId).state])
  }
  for(const sequence of [1,2,3]) {
    const pkt={sessionId:'owned-session',sequence,geometryEpoch:5,data:new Uint8Array([1]),reset:sequence===1,keyFrame:sequence!==2}
    await act(async()=>android.listeners.get('nativeMirrorFrame')(pkt))
    await act(async()=>sequence===2 ? android.decoderErrors[0](Error('synthetic decoder drop')) :
        android.outputs[0]({displayWidth:480,displayHeight:800,timestamp:sequence,close(){}}))
  }
  console.log('decode',states, 'recovery notice still displayed?',android.host.textContent.includes('plusVideoRecovering'))
  await f.controller.capture(a.sessionId,{},ctx()).catch(e=>console.log('capture',e.code))
})
test('native window load',async () => {
  const {fixture,target}=read('plus-native-window','fixture,target',s=>s.replace("emit('did-navigate')","emit('did-fail-load', {}, -6, 'synthetic', '', true)"))
  const f=fixture()
  await f.nativeMirrors.start(target())
  await f.nativeMirrors.start(target())
  console.log('load',f.nativeMirrors.list().map(s=>s.state),f.windows.length,f.backends.length)
})
test('languages',()=>{
  const {fixture,state,vm,transformSync,EventEmitter}=read('update-window','fixture,state,vm,transformSync,EventEmitter')
  const f=fixture(),s=new EventEmitter(),broadcast=[]
  let language='en-US'
  s.get=()=>language
  const imports={electron:{app:{}},'../../../main/lib/store':{getSettingsStore:()=>s},
    '../../common/i18n':{i18n:{locale(){}},resolveLocale:value=>value},'./window':{sendAll:(...args)=>broadcast.push(args)},'./util':{handleEvent(){}}}
  const box={exports:{}}
  vm.runInNewContext(transformSync(fs.readFileSync('src/share/main/lib/language.ts','utf8'),{loader:'ts',format:'cjs'}).code,
    {module:box,exports:box.exports,require:id=>imports[id]})
  box.exports.init()
  f.api.showUpdateWindow(state,()=>{})
  language='zh-CN'
  s.emit('change','language',language)
  console.log('broadcast',broadcast,'standalone',f.events)
})
test('Harmony keyboard',async () => {
 const {fixture,tick}=read('screencast-input','fixture,tick')
 const f=fixture(),results=[f.key('Tab'),f.key('Tab',{shiftKey:true})]
 await tick()
 console.log('Harmony keys', results,f.sends,f.dom.window.document.activeElement.tagName)
 f.input.destroy?.()
})
test('third startup', async t=>{
 const {fixture,flush}=read('screencast-lifecycle','fixture,flush')
 const reports=[],states=[]
 const f=await fixture(t,{}, {reset:(x='starting')=>reports.push(x),presented:()=>reports.push('presented'),dispose(){}})
 f.client.subscribeState(s=>states.push(s))
 await flush()
 await f.tick(5000)
 await f.tick(5000)
 console.log('third accepted',reports,states,f.timers.size,f.calls)
 f.frame();f.images.at(-1).onload()
 await flush()
 console.log('third rendered',reports,states,f.timers.size)
})
test('file selector', async t=>{
 const {setup,load,React}=require('./test/helpers/workspace-renderer.cjs')
 const createRoot=setup(), reads=[]
 let apps=[{name:'Demo',bundleId:'example.app',fileSharing:true}]
 const main={runIosWorkspace:async (_key,req)=>{
   if(req.op==='apps')return apps
   reads.push(req)
   return []
 },cancelIosWorkspace:async()=>{}}
 const Tools=load('src/renderer/main/components/ios/IosDeviceTools.tsx',{'common/util':{t:key=>key},'../workspace/ConfirmDialog':()=>null},{main}).default
 const el=document.body.appendChild(document.createElement('div'))
 const root=createRoot(el)
 t.after(async()=>{await React.act(async()=>root.unmount()); el.remove()})
 await React.act(async()=>root.render(React.createElement(Tools,{deviceKey:'ios:fixture', panel:'shell'})))
 const select=el.querySelector('select'), retry=[...el.querySelectorAll('button')].find(b=>b.textContent==='refresh')
 await React.act(async()=>{select.value='example.app';select.dispatchEvent(new window.Event('change',{bubbles:true}))})
 apps=[]
 await React.act(async()=>retry.click())
 await React.act(async()=>retry.click())
 console.log('select',select.value,select.selectedOptions[0].textContent,reads)
})

NODE
```

</details>
