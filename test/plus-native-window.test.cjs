const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const fixture = require('./helpers/native-mirror-window.cjs')
const loadAutomation = require('./helpers/load-automation.cjs')
const config = Uint8Array.from([0,0,0,1,0x67,0x42,0,0x1f,0,0,0,1,0x68,0x11])
const key = Uint8Array.from([0,0,0,1,0x65,1])
const androidDisplay = { width: 240, height: 400, rotation: 0, geometryEpoch: 1 }
const target = (id = 'a') => ({ key: `android:${id}`, connectionId: id, name: 'Same model', platform: 'android' })

test('reports follow the originating mirror document across a merge and reject the host and stale frames', async () => {
  const f = fixture()
  const host = { webContents: { mainFrame: {} } }
  const source = sender => f.nativeMirrors.reportSource({ sender, senderFrame: sender.mainFrame })
  for (const key of ['a', 'b']) {
    await f.nativeMirrors.start(target(key))
    const win = f.windows.at(-1)
    await f.invoke('nativeMirrorOpen', win)
    const view = win.mirrorView.webContents
    assert.equal(source(view).target.key, target(key).key)
    win.mirrorHost = host
    assert.throws(() => f.nativeMirrors.reportSource({ sender: view, senderFrame: {} }))
  }
  assert.throws(() => source(host.webContents))
  const origins = f.windows.map(win => source(win.mirrorView.webContents))
  assert.deepEqual(origins.map(origin => origin.target.key), ['android:a', 'android:b'])
  assert.ok(origins.every(origin => origin.connected()))
  f.backends[0].state('disconnected')
  assert.equal(origins[0].connected(), false)
  assert.equal(origins[1].connected(), true)
  await f.nativeMirrors.dispose()
})

for (const cause of ['main frame', 'promise', 'crash']) test(`a failed native mirror load (${cause}) releases the session before reopening`, async () => {
  let first = true
  const f = fixture({}, Date, contents => {
    if (!first) return contents.emit('did-navigate')
    first = false
    if (cause === 'promise') throw Error('initial navigation failed')
    if (cause === 'crash') return contents.emit('render-process-gone')
    contents.emit('did-fail-load', {}, -6, 'missing', 'file:///view', true)
  })
  await f.nativeMirrors.start(target())
  await f.nativeMirrors.start(target())
  assert.equal(f.windows.length, 2)
  assert.ok(f.windows[0].isDestroyed())
  for (const event of ['did-start-navigation', 'did-navigate', 'did-fail-load', 'render-process-gone']) {
    assert.equal(f.windows[0].mirrorView.webContents.listenerCount(event), 0)
  }
  await f.invoke('nativeMirrorOpen', f.windows[1])
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  assert.equal(f.backends.length, 1)
  await f.nativeMirrors.dispose()
})

test('a replaced navigation and a failed subframe leave the new native document usable', async () => {
  const initial = Promise.withResolvers()
  const f = fixture({}, Date, contents => {
    contents.emit('did-start-navigation', { url: 'file:///old', isMainFrame: true })
    return initial.promise
  })
  await f.nativeMirrors.start(target())
  const contents = f.windows[0].mirrorView.webContents
  contents.emit('did-start-navigation', { url: 'file:///new', isMainFrame: true })
  contents.emit('did-fail-load', {}, -3, 'aborted', 'file:///old', true)
  contents.emit('did-fail-load', {}, -6, 'missing', 'file:///old', true)
  initial.reject(Error('aborted'))
  await new Promise(setImmediate)
  contents.emit('did-navigate')
  contents.emit('did-fail-load', {}, -6, 'missing', 'file:///new', false)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  await f.nativeMirrors.dispose()
})
test('native shutdown waits for other mirrors and snapshots after one close fails', async () => {
  const f = fixture()
  for (const id of ['a', 'b']) await f.nativeMirrors.start(target(id))
  for (const win of f.windows) await f.invoke('nativeMirrorOpen', win)
  const snapshotRead = Promise.withResolvers()
  f.Android.prototype.workspaceSnapshot = () => snapshotRead.promise
  const phone = { ...usbIphone('01234567'), state: 'ready' }
  const snapshot = f.nativeMirrors.iosWorkspaceSnapshot(phone, 'screenshot', new AbortController().signal)
  const otherClose = Promise.withResolvers(), snapshotClose = Promise.withResolvers()
  f.backends[0].close = async () => { throw Error('synthetic cleanup rejection') }
  f.backends[1].close = () => otherClose.promise
  f.backends[2].close = () => snapshotClose.promise
  let completed = false
  const shutdown = assert.rejects(f.nativeMirrors.dispose(), error =>
    error.name === 'AggregateError' && error.errors.some(cause => cause.message === 'synthetic cleanup rejection'))
    .finally(() => { completed = true })
  void shutdown.catch(() => {})
  try {
    await new Promise(setImmediate)
    assert.equal(completed, false)
    otherClose.resolve()
    await new Promise(setImmediate)
    assert.equal(completed, false)
    snapshotRead.resolve({})
    snapshotClose.resolve()
    await snapshot
    await shutdown
  } finally {
    otherClose.resolve()
    snapshotRead.resolve({})
    snapshotClose.resolve()
  }
})
test('closing an iPhone window during backend cleanup cannot start deferred provisioning',async()=>{
 const calls=[]
 const f=fixture({iosSetup:async()=>{calls.push('prepare');return {phase:'ready'}}})
 await f.nativeMirrors.start({key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',name:'iPhone'})
 const w=f.windows[0];await f.invoke('nativeMirrorOpen',w)
 let release;f.backends[0].close=()=>new Promise(r=>release=r)
 const pending=f.invoke('iosSetup',w,{action:'prepare'});await Promise.resolve()
 f.backends[0].close=async()=>{};await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 release();await assert.rejects(pending)
 assert.equal(w.destroyed,true);assert.deepEqual(calls,[])
})
test('cancelling a queued login preserves the managed-device inspection that owns mirror startup', async () => {
  const phone = usbIphone('01234567')
  const revision = 'a'.repeat(64)
  const binding = { teamId: 'TEAM123456', bundleId: 'io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.TEAM123456', revision }
  const operations = []
  let finishInspection
  const provisioning = require('./helpers/load-ios.cjs')('src/main/lib/ios-provisioning/index.ts', {
    electron: { app: { getPath: () => '/synthetic', getAppPath: () => '/synthetic' } },
    'node:fs/promises': {
      readFile: async file => JSON.stringify(file.endsWith('manifest.json')
        ? { files: [{ file: 'WDA.ipa', sha256: revision }] }
        : { devices: { [phone.connectionId]: binding } }),
      mkdir: async () => {}, writeFile: async () => {}, rename: async () => {},
    },
    '../devices/ios-wda': { WdaClient: class {} },
    './helper': { IosHelper: class {
      async run(_kind, request) {
        operations.push(request.op)
        if (request.op === 'account') return { authenticated: true, teams: [] }
        assert.equal(request.op, 'inspect')
        return new Promise(resolve => { finishInspection = resolve })
      }
    } },
  })
  const f = fixture(provisioning)
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  const starting = f.invoke('nativeMirrorOpen', win)
  await new Promise(setImmediate)
  const login = f.invoke('iosSetup', win, { action: 'login', email: 'a@example.test', password: 'test' })
  assert.equal((await f.invoke('iosSetup', win, { action: 'cancel' })).phase, 'cancelled')
  assert.equal((await login).phase, 'cancelled')
  finishInspection({ ready: true, installed: true, expiresAt: Date.now() + 7 * 86400000 })
  await starting
  assert.deepEqual(operations, ['account', 'inspect'])
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  await f.nativeMirrors.dispose()
})

test('discovery cannot reopen an iPhone reserved by manual setup', async () => {
  let started, finish
  const invoked = new Promise(resolve => { started = resolve })
  const f = fixture({ iosSetup: async () => {
    started()
    return new Promise(resolve => { finish = resolve })
  } })
  const phone = usbIphone('01234567')
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const pending = f.invoke('iosSetup', win, {action: 'prepare'})
  await invoked
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.backends.length, 1)
  assert.equal(f.backends[0].closed, true)
  await assert.rejects(f.invoke('nativeMirrorOpen', win), /setup in progress/)
  await assert.rejects(f.invoke('iosSetup', win, {action: 'prepare'}), /busy/)
  finish({phase: 'cancelled'})
  await pending
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.backends.length, 1)
  await f.invoke('nativeMirrorOpen', win)
  assert.equal(f.backends.length, 2)
  await f.nativeMirrors.dispose()
})
test('closing a window aborts the lifecycle signal of its active setup call',async()=>{
 let signal,finish
 const f=fixture({iosSetup:async(_udid,_action,s)=>{signal=s;return new Promise(r=>finish=r)}})
 await f.nativeMirrors.start({key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',name:'iPhone'})
 const pending=f.invoke('iosSetup',f.windows[0],{action:'prepare'});await Promise.resolve()
 await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 finish({phase:'cancelled'});await pending
 assert.equal(signal?.aborted,true)
})
test('closing an iPhone during automatic preparation aborts its operation signal',async()=>{
 let signal,finish
 const f=fixture({prepareManagedIos:async(_udid,s)=>{signal=s;return new Promise(r=>finish=r)}})
 await f.nativeMirrors.start({key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',name:'iPhone'})
 const pending=f.invoke('nativeMirrorOpen',f.windows[0]);await new Promise(setImmediate)
 const rejected=assert.rejects(pending)
 const stopping=f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 finish();await rejected;await stopping
 assert.equal(signal?.aborted,true);assert.equal(f.backends.length,0)
})
test('closing an idle window does not issue device-wide cancellation of background work',async()=>{
 let cancelled=0
 const f=fixture({cancelIosSetup:()=>cancelled++})
 await f.nativeMirrors.start({key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',name:'iPhone'})
 await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 assert.equal(cancelled,0)
})
for (const reason of ['gui', 'force']) test(`native ${reason} stop blocks new automation owners until cleanup finishes`, async t => {
  const f = fixture()
  const { AutomationController } = loadAutomation('src/main/automation/controller.ts')
  const controller = new AutomationController({ instanceId: 'stop-race', ipc: { handle: (key, handler) => f.handlers.set(key, handler) },
    discover: async () => ({ targets: [{ ...target(), state: 'ready' }], errors: [] }), open: (device, gui) => f.nativeMirrors.start(device, gui) })
  f.nativeMirrors.setAutomationHooks(controller.attach)
  await f.nativeMirrors.start(target())
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const presented = () => f.invoke('automationFrameState', win, { state: 'presented', metadata: { width: 2, height: 3, generation: 1, sequence: 1, rotation: 0, geometryEpoch: 1, capturedAt: Date.now() } })
  await presented()
  const id = controller.sessions.list()[0].sessionId
  assert.equal(controller.sessions.get(id).state, 'running')
  let finish
  const pending = new Promise(resolve => { finish = resolve })
  f.backends[0].close = () => pending
  const stopping = f.nativeMirrors.stop(f.nativeMirrors.list()[0].id, reason)
  t.after(async () => { finish(); await stopping; await f.nativeMirrors.dispose() })
  assert.equal(controller.sessions.get(id).state, 'stopping')
  const context = () => ({ clientId: 'new-client', deadline: Date.now() + 1000, signal: new AbortController().signal })
  await assert.rejects(controller.start(target().key, context()), { code: 'BUSY' })
  assert.throws(() => controller.sessions.claimGui(id), { code: 'UNAVAILABLE' })
  await presented()
  assert.equal(controller.sessions.get(id).state, 'stopping')
  assert.equal(controller.sessions.leases('new-client').length, 0)
  finish(); await stopping
  assert.equal(controller.sessions.get(id).state, 'stopped')
  const reopened = await controller.start(target().key, context())
  assert.notEqual(reopened.sessionId, id)
  assert.equal(controller.sessions.leases('new-client').length, 1)
  await controller.sessions.releaseLease(reopened.leaseId, context())
})
test('starting an existing failed session retries its backend without duplicating the window', async () => {
  const f = fixture(); let attempts = 0
  f.Android.prototype.start = async function(frame,state) { if (++attempts === 1) throw Error('Device disconnected'); state('connected') }
  await f.nativeMirrors.start(target())
  await assert.rejects(f.invoke('nativeMirrorOpen',f.windows[0]),/connection failed/)
  assert.equal(f.nativeMirrors.list()[0].state,'error')
  await f.nativeMirrors.start(target())
  assert.equal(f.windows.length,1);assert.equal(f.backends.length,2)
  assert.equal(f.nativeMirrors.list()[0].state,'running')
  await f.nativeMirrors.dispose()
})
test('reopening a destroyed window waits for cleanup instead of focusing a stale session', async () => {
  const f = fixture(); await f.nativeMirrors.start(target()); await f.invoke('nativeMirrorOpen', f.windows[0])
  let finish
  f.backends[0].close = () => new Promise(resolve => { finish = resolve })
  f.windows[0].destroy()
  const opening = f.nativeMirrors.start(target())
  assert.equal(f.windows.length, 1)
  f.backends[0].close = async () => {}
  finish(); await opening
  assert.equal(f.windows.length, 2)
  assert.equal(f.nativeMirrors.list().length, 1)
  assert.equal(f.windows[0].focused, undefined)
  await f.nativeMirrors.dispose()
})
test('native window fits portrait and landscape video within the display, including controls', async () => {
  const f = fixture(); await f.nativeMirrors.start(target())
  const win = f.windows[0]; let fitted, aspect
  Object.assign(win, { isMaximized: () => false, isFullScreen: () => false,
    getBounds: () => ({ x: 100, y: 100, width: 480, height: 800 }),
    getContentBounds: () => ({ width: 480, height: 772 }),
    setMinimumSize() {}, setAspectRatio: (ratio, inset) => { aspect = { ratio, inset } }, setBounds: bounds => { fitted = bounds } })
  for (const [width, height] of [[1080, 2340], [2340, 1080]]) {
    await f.invoke('nativeMirrorFit', win, width, height, 180, 16)
    assert.ok(fitted.x >= 0 && fitted.y >= 0 && fitted.x + fitted.width <= 1440 && fitted.y + fitted.height <= 900)
    assert.ok(Math.abs((fitted.width - aspect.inset.width) / (fitted.height - aspect.inset.height) - width / height) < .01)
  }
  await assert.rejects(f.invoke('nativeMirrorFit', win, 0, 2340, 180, 16), /dimensions/)
  await assert.rejects(Promise.resolve().then(() => f.handlers.get('nativeMirrorFit')({ sender: win.mirrorView.webContents, senderFrame: {} }, 1080, 2340, 180, 16)), /document/)
  await f.nativeMirrors.dispose()
})
test('native mirrors keep the restored size on the first matching frame, then fit a rotation', async t => {
  const f = fixture(), device = target('placement')
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(device)
  const win = f.windows[0]
  assert.equal(win.options.mirrorTarget, device)
  assert.equal(win.options.name, 'native-mirror-android%3Aplacement')
  let fitted, minimum
  Object.assign(win, { isMaximized: () => false, isFullScreen: () => false,
    getBounds: () => ({ x: 950, y: 95, width: 475, height: 690 }),
    getContentBounds: () => ({ width: 475, height: 662 }),
    setMinimumSize(...sizes) { minimum = sizes },
    setAspectRatio() { assert.ok(minimum); fitted = { width: 330, height: 690 } }, setBounds: bounds => { fitted = bounds },
    useMirrorPlacement: ratio => ratio === 0.5 })
  await f.invoke('nativeMirrorFit', win, 540, 1080, 25, 0)
  assert.deepEqual(minimum, [280, 320])
  assert.deepEqual({ ...fitted }, { x: 950, y: 95, width: 475, height: 690 })
  await f.invoke('nativeMirrorFit', win, 1080, 540, 25, 0)
  assert.ok(fitted.width > fitted.height && fitted.x >= 0 && fitted.x + fitted.width <= 1440)
  assert.ok(fitted.y >= 0 && fitted.y + fitted.height <= 900)
})
test('native windows retain device identity and reject input or acknowledgements from other documents', async () => {
  const f = fixture(), manager = f.nativeMirrors
  await manager.start(target()); await manager.start(target('b'))
  await Promise.all(f.windows.map(win => f.invoke('nativeMirrorOpen', win)))
  assert.equal(manager.list().length, 2)
  assert.equal((await f.invoke('nativeMirrorInfo', f.windows[0])).target.key, 'android:a')
  await f.invoke('nativeMirrorInput', f.windows[0], { type: 'key', keyCode: 4, display: androidDisplay })
  assert.equal(f.backends[0].inputs.length, 1); assert.equal(f.backends[1].inputs.length, 0)
  const shell = f.windows[0].webContents
  await assert.rejects(Promise.resolve().then(() => f.handlers.get('nativeMirrorInput')({ sender: shell, senderFrame: shell.mainFrame }, { type: 'key', keyCode: 4 })), /document/)
  await assert.rejects(f.invoke('nativeMirrorInput', f.windows[0], { type: 'touch', action: 'down', x: NaN, y: .1 }), /position/)
  f.backends[0].frame({ data: config, config: true, timestamp: 0 })
  f.backends[0].frame({ data: key, timestamp: 1 }); f.backends[0].frame({ data: key, timestamp: 2 })
  const sent = () => f.windows[0].frames.filter(([name]) => name === 'nativeMirrorFrame')
  assert.equal(sent().length, 2)
  await f.invoke('nativeMirrorAck', f.windows[1], sent()[0][1].sequence)
  f.backends[0].frame({ data: key, timestamp: 3 }); assert.equal(sent().length, 2)
  await f.invoke('nativeMirrorAck', f.windows[0], sent()[0][1].sequence)
  f.backends[0].frame({ data: key, timestamp: 4 }); assert.equal(sent().length, 3)
  await manager.stop(manager.list()[0].id)
  assert.equal(f.windows[0].destroyed, true); assert.equal(f.windows[1].destroyed, undefined)
  await manager.dispose()
})
test('wireless iOS is rejected before a window or backend is created', async () => {
  const f = fixture()
  await assert.rejects(f.nativeMirrors.start({ ...target(), platform: 'ios', transport: 'receiver' }), /Unsupported mirror transport/)
  assert.equal(f.windows.length, 0)
  assert.equal(f.nativeMirrors.list().length, 0)
})
test('closing during startup cancels the backend and late frames cannot reach a destroyed window', async () => {
  const f = fixture(), manager = f.nativeMirrors
  f.Android.prototype.start = function(frame) { this.frame = frame; return new Promise(resolve => { this.finish = resolve }) }
  await manager.start(target())
  const starting = f.invoke('nativeMirrorOpen', f.windows[0]); await new Promise(setImmediate)
  await manager.stop(manager.list()[0].id); await starting
  const count = f.windows[0].frames.length
  f.backends[0].frame({ data: key, timestamp: 1 })
  assert.equal(f.windows[0].frames.length, count)
  assert.equal(manager.list().length, 0)
})
test('Android and iOS application modules contain no executable-launch fallback', () => {
  for (const file of ['android.ts','ios-usbmux.ts','index.ts']) {
    assert.doesNotMatch(fs.readFileSync(`src/main/lib/devices/${file}`, 'utf8'), /node:child_process|execFile\(|spawn\(/)
  }
})

test('a failed backend stop can be retried without losing the window session', async () => {
  const f = fixture(), manager = f.nativeMirrors
  await manager.start(target()); await f.invoke('nativeMirrorOpen', f.windows[0])
  let attempts = 0
  f.backends[0].close = async () => { if (++attempts === 1) throw new Error('temporary cleanup failure') }
  const id = manager.list()[0].id
  await assert.rejects(manager.stop(id), /temporary cleanup failure/)
  assert.equal(f.windows[0].destroyed, undefined)
  assert.equal(manager.list()[0].state, 'error')
  await manager.stop(id)
  assert.equal(manager.list().length, 0)
  assert.equal(f.windows[0].destroyed, true)
})

test('startup cleanup failure still publishes an error and allows a later reconnect', async () => {
  const f = fixture(), manager = f.nativeMirrors
  const start = f.Android.prototype.start, close = f.Android.prototype.close
  let starts = 0, closes = 0
  f.Android.prototype.start = async function(...args) {
    if (++starts === 1) throw new Error('connection failed')
    return start.apply(this, args)
  }
  f.Android.prototype.close = async function() {
    if (++closes === 1) throw new Error('cleanup failed')
    return close.call(this)
  }
  await manager.start(target())
  await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0]), /connection failed/i)
  assert.equal(manager.list()[0].state, 'error')
  await f.invoke('nativeMirrorOpen', f.windows[0])
  assert.equal(manager.list()[0].state, 'running')
  await manager.dispose()
})
test('automation attachment shares the native window and can retain it on GUI close',async()=>{
 const f=fixture();const events=[];let attachment
 f.nativeMirrors.setAutomationHooks(value=>{attachment=value;return {state:s=>events.push(s),closed:()=>events.push('closed'),closeRequested:()=>true,guiOpened:show=>events.push(show===false?'claim-only':'gui'),input:(_phase,operation)=>{events.push('input');return operation()}}})
 await f.nativeMirrors.start(target(),false)
 assert.equal(attachment.gui,false);assert.equal(attachment.target.key,'android:a')
 await f.invoke('nativeMirrorOpen',f.windows[0]);assert.ok(events.includes('connected'))
 await f.invoke('nativeMirrorInput',f.windows[0],{type:'key',keyCode:4,display:androidDisplay});assert.ok(events.includes('input'))
 let prevented=false;f.windows[0].emit('close',{preventDefault(){prevented=true}});assert.equal(prevented,true)
 f.nativeMirrors.getSources()[0].claimGui();assert.ok(events.includes('claim-only'))
 await f.nativeMirrors.start(target());assert.ok(events.includes('gui'));assert.equal(f.windows.length,1)
 await attachment.close();assert.ok(events.includes('closed'))
})

test('USB claim failure exposes a safe actionable issue and clears it on retry', async () => {
  const f = fixture(); let attempts = 0
  f.Android.prototype.start = async function(frame, state) {
    if (++attempts === 1) throw new Error('claimInterface error: Error: LIBUSB_ERROR_ACCESS private detail')
    state('connected')
  }
  await f.nativeMirrors.start(target())
  await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0]), /connection failed/)
  const info = await f.invoke('nativeMirrorInfo', f.windows[0])
  assert.equal(info.connectionIssue, 'usb-access')
  const reported = f.windows[0].frames.filter(([name]) => name === 'nativeMirrorState').at(-1)[1]
  assert.equal(reported.connectionIssue, 'usb-access')
  assert.ok(!JSON.stringify(reported).includes('private detail'))
  await f.nativeMirrors.start(target())
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  assert.equal((await f.invoke('nativeMirrorInfo', f.windows[0])).connectionIssue, undefined)
  await f.nativeMirrors.dispose()
})

test('only Android USB access or busy failures receive the USB issue classification', async () => {
  for (const [platform, message, issue] of [
    ['android', 'LIBUSB_ERROR_BUSY', 'usb-access'],
    ['android', 'Android connection timed out', undefined],
    ['ios', 'LIBUSB_ERROR_ACCESS', 'ios-wda'],
  ]) {
    const f = fixture()
    f.Android.prototype.start = async () => { throw new Error(message) }
    await f.nativeMirrors.start({ ...target(), platform, transport: 'usb' })
    await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0]))
    assert.equal((await f.invoke('nativeMirrorInfo', f.windows[0])).connectionIssue, issue)
    await f.nativeMirrors.dispose()
  }
})

test('USB iPhones keep separate identities and PNG frames reach only their own window', async () => {
  const f = fixture(), manager = f.nativeMirrors
  for (const id of ['01234567','abcdefab']) await manager.start({ key: `ios:${id}`, connectionId: id, name: 'iPhone', platform: 'ios', transport: 'usb' })
  assert.equal(f.windows.length, 2)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  const info = await f.invoke('nativeMirrorInfo', f.windows[0])
  assert.equal(info.target.connectionId, '01234567')
  assert.equal(info.target.transport, 'usb')
  f.backends[0].frame({ format: 'png', data: Uint8Array.from([137,80,78,71]), timestamp: 1, rotation: 0 })
  assert.equal(f.windows[0].frames.filter(([name]) => name === 'nativeMirrorFrame').length, 1)
  assert.equal(f.windows[1].frames.filter(([name]) => name === 'nativeMirrorFrame').length, 0)
  await f.invoke('nativeMirrorInput', f.windows[0], { type: 'touch', action: 'cancel', x: .5, y: .5 })
  assert.equal(f.backends[0].inputs.length, 1)
  await manager.dispose()
})

test('Android playback stays within its view, bounds receipts and never follows a reconnect', async t => {
  const feeds = new Map()
  const f = fixture({ readPlayback: async (mirror, signal, send) => {
    feeds.set(mirror, { signal, send })
    await new Promise(resolve => signal.addEventListener('abort', resolve))
    return 'interrupted'
  } })
  t.after(() => f.nativeMirrors.dispose())
  for (const id of ['a', 'b']) await f.nativeMirrors.start(target(id))
  const [a, b] = f.windows
  await assert.rejects(f.invoke('androidAudio', a, true), /unavailable/)
  for (const win of f.windows) await f.invoke('nativeMirrorOpen', win)
  assert.equal(feeds.size, 0)
  await assert.rejects(f.invoke('androidAudio', a, 'yes'), /Invalid/)
  for (const win of f.windows) await f.invoke('androidAudio', win, true)
  await f.invoke('androidAudio', a, true)
  const one = feeds.get(f.backends[0]), two = feeds.get(f.backends[1])
  const pulse = { timestamp: 5000, data: Buffer.from([0, 4, 0, 0]) }
  const sound = win => win.frames.filter(([channel]) => channel === 'androidAudioData')
  const status = win => win.frames.filter(([channel]) => channel === 'androidAudioState').at(-1)?.[1]
  for (let i = 0; i < 100; i++) one.send({ ...pulse, data: Buffer.alloc(4096) })
  assert.equal(status(a), 'quiet')
  assert.equal(sound(a).length, 8)
  assert.equal(sound(b).length, 0)
  await f.invoke('androidAudioAck', b, 1)
  one.send(pulse)
  assert.equal(sound(a).length, 8)
  assert.equal(status(a), 'playing')
  await f.invoke('androidAudioAck', a, 1)
  one.send(pulse)
  assert.equal(sound(a).length, 9)
  f.backends[0].state('disconnected')
  assert.ok(one.signal.aborted)
  assert.equal(status(a), 'interrupted')
  await f.invoke('nativeMirrorOpen', a)
  one.send(pulse)
  assert.equal(sound(a).length, 9)
  assert.equal(feeds.size, 2)
  two.send(pulse)
  assert.equal(status(b), 'playing')
  await f.invoke('androidAudio', b, false)
  assert.ok(two.signal.aborted)
  assert.equal(status(b), 'off')
  await f.invoke('nativeMirrorInput', b, { type: 'key', keyCode: 4, display: androidDisplay })
  assert.equal(f.backends[1].inputs.length, 1)
})

test('recording dialogs are scoped to the owning view and cannot outlive capture or GUI ownership', async t => {
  let selected, retained = false
  const picker = Promise.withResolvers()
  const f = fixture({ dialog: { showSaveDialog(win) { selected = win; return picker.promise } } })
  t.after(() => f.nativeMirrors.dispose())
  f.nativeMirrors.setAutomationHooks(() => ({
    hasGui: () => !retained, state() {}, closed() {}, closeRequested() { retained = true; return true },
  }))
  await f.nativeMirrors.start(target())
  const win = f.windows[0]
  const record = action => f.invoke('androidRecording', win, action)
  await assert.rejects(record('start'), /unavailable/)
  await f.invoke('nativeMirrorOpen', win)
  await assert.rejects(record('unknown'), /unavailable/)
  await assert.rejects(f.invoke('androidRecording', win, 'start', 'yes'), /Invalid/)
  await assert.rejects(f.invoke('androidRecording', win, 'start', true), /audio unavailable/)
  await assert.rejects(Promise.resolve().then(() =>
    f.handlers.get('androidRecording')({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, 'start')), /document/)
  win.mirrorHost = {}
  const request = record('start')
  await assert.rejects(record('start'), /busy/)
  assert.equal(selected, win.mirrorHost)
  const sender = win.mirrorView.webContents
  const source = f.nativeMirrors.reportSource({ sender, senderFrame: sender.mainFrame })
  assert.ok(f.reportActions.start(sender, source.connected))
  const token = f.reportActions.snapshot(sender).token
  await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id, 'gui')
  assert.equal(f.reportActions.valid(sender, token), false)
  assert.equal(f.reportActions.start(sender, source.connected), false)
  retained = false
  assert.equal(f.reportActions.snapshot(sender), undefined)
  assert.ok(f.reportActions.start(sender, source.connected))
  win.emit('close', { preventDefault() {} })
  retained = false
  assert.equal(f.reportActions.snapshot(sender), undefined)
  retained = true
  picker.resolve({ filePath: 'never-open.mkv' })
  await request
  await assert.rejects(record('start'), /unavailable/)
  assert.deepEqual(win.frames.filter(([name]) => name === 'androidRecordingState').map(([, s]) => s.phase),
    ['choosing', 'idle'])
})

test('actual draw counts require the owning view, live transport and current video generation', async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  const adb = {}, controller = new AbortController()
  const read = () => f.nativeMirrors.androidDraws('android:a', adb, controller.signal)
  assert.equal(await read(), undefined)
  assert.equal(f.windows.length, 0)
  for (const id of ['a', 'b']) await f.nativeMirrors.start(target(id))
  for (const win of f.windows) await f.invoke('nativeMirrorOpen', win)
  const [win, other] = f.windows
  const backend = f.backends[0]
  backend.playbackAdb = () => adb
  assert.equal(await read(), undefined)
  backend.frame({ data: config, config: true })
  backend.frame({ data: key, timestamp: 1 })
  assert.equal(await f.nativeMirrors.androidDraws('android:a', {}, controller.signal), undefined)
  const request = () => win.frames.filter(([type]) => type === 'androidDrawRequest').at(-1)[1]
  const pending = read()
  await f.invoke('androidDraws', other, request(), 1, 202)
  await f.invoke('androidDraws', win, 'stale', 1, 201)
  await f.invoke('androidDraws', win, request(), 1, 10)
  assert.equal((await pending).count, 10)
  const invalid = read()
  await f.invoke('androidDraws', win, request(), 99, 11)
  assert.equal(await invalid, undefined)
  const lost = read()
  backend.state('disconnected')
  assert.equal(await lost, undefined)
  assert.equal(await read(), undefined)
  assert.equal(backend.closed, false)
})

test('concurrent draw requests route replies and cancellation independently on one mirror', async t => {
  const { getEventListeners } = require('node:events')
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(target())
  const [win] = f.windows
  await f.invoke('nativeMirrorOpen', win)
  const adb = {}, [backend] = f.backends
  backend.playbackAdb = () => adb
  backend.frame({ data: config, config: true })
  backend.frame({ data: key, timestamp: 1 })
  function read() {
    const controller = new AbortController()
    const result = f.nativeMirrors.androidDraws('android:a', adb, controller.signal)
    const [type, token] = win.frames.at(-1)
    assert.equal(type, 'androidDrawRequest')
    return { controller, result, token, listeners: () => getEventListeners(controller.signal, 'abort').length }
  }
  const reply = (request, count) => f.invoke('androidDraws', win, request.token, 1, count)
  const first = read(), second = read()
  assert.notEqual(first.token, second.token)
  await reply(second, 22)
  await reply(second, 99)
  await reply(first, 11)
  assert.equal((await first.result)?.count, 11)
  assert.equal((await second.result)?.count, 22)
  assert.equal(first.listeners() + second.listeners(), 0)

  const live = read(), cancelled = read(), invalid = read()
  cancelled.controller.abort()
  await reply(cancelled, 88)
  await reply(invalid, -1)
  assert.equal(live.listeners(), 1)
  await reply(live, 33)
  assert.equal(await cancelled.result, undefined)
  assert.equal(await invalid.result, undefined)
  assert.equal((await live.result)?.count, 33)

  const lost = [read(), read()]
  backend.state('disconnected')
  for (const request of lost) {
    assert.equal(request.listeners(), 0)
    assert.equal(await request.result, undefined)
  }
  backend.state('connected')
  backend.frame({ data: config, config: true })
  backend.frame({ data: key, timestamp: 2 })
  const closing = [read(), read()]
  assert.deepEqual(closing.map(request => request.listeners()), [1, 1])
  await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
  assert.deepEqual(closing.map(request => request.listeners()), [0, 0])
  assert.deepEqual(await Promise.all(closing.map(request => request.result)), [undefined, undefined])
})

test('quality is owned by one Android view and only a new paint commits the preset', async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  for (const id of ['a', 'b']) await f.nativeMirrors.start(target(id))
  const [win, other] = f.windows
  for (const w of f.windows) await f.invoke('nativeMirrorOpen', w)
  const change = preset => f.invoke('androidQuality', win, preset)
  const quality = () => f.nativeMirrors.list()[0].quality
  for (const invalid of ['toString', '__proto__', {}, 'custom']) await assert.rejects(change(invalid), /Unsupported/)
  f.backends[0].busyForQuality = true
  await assert.rejects(change('detail'), /busy/)
  f.backends[0].busyForQuality = false
  win.mirrorHost = {}
  await f.invoke('nativeMirrorFit', win, 540, 960, 0, 0)
  assert.equal(win.mirrorRatio, 540 / 960)
  f.backends[0].frame({ data: config, config: true })
  f.backends[0].frame({ data: key, timestamp: 1 })
  f.Android.prototype.start = async function(frame, state) {
    if (this.preset === 'detail') throw Error('encoder unavailable')
    this.state = state
    this.framePainted = () => state('connected')
    frame({ data: config, config: true })
    frame({ data: key, timestamp: 2, geometryEpoch: 2 })
  }
  await change('smooth')
  assert.equal(f.backends[0].closed, true)
  assert.equal(f.backends[1].closed, false)
  assert.equal((await f.invoke('nativeMirrorInfo', other)).quality.working, 'default')
  await f.invoke('nativeMirrorAck', win, 1, true)
  assert.equal(quality().working, 'default')
  await assert.rejects(f.invoke('nativeMirrorInput', win, { type: 'key', keyCode: 4 }), /painted/)
  assert.throws(() => f.nativeMirrors.inputBackend('android:a'), /unavailable/)
  await assert.rejects(change('detail'), /busy/)
  await f.invoke('nativeMirrorAck', win, 2, true)
  assert.equal(quality().working, 'smooth')
  await assert.rejects(change('detail'), /connection failed/)
  assert.equal(quality().failure, 'startup')
  assert.equal(quality().working, 'smooth')
  await change('default')
  f.backends.at(-1).state('error', 'timeout')
  assert.equal(quality().failure, 'timeout')
  await change('smooth')
  await f.invoke('nativeMirrorAck', win, 4, true)
  assert.equal(quality().failure, undefined)
  assert.equal(quality().working, 'smooth')
  assert.equal(f.windows.length, 2)
})

test('explicit reconnect replaces a running backend after cleanup and validates its flag', async () => {
  const f=fixture();await f.nativeMirrors.start(target());const win=f.windows[0]
  await f.invoke('nativeMirrorOpen',win)
  await assert.rejects(f.invoke('nativeMirrorOpen',win,'yes'),/Invalid reconnect/)
  assert.equal(f.backends.length,1)
  let finish;f.backends[0].close=()=>new Promise(resolve=>{finish=resolve})
  const restarting=f.invoke('nativeMirrorOpen',win,true)
  await new Promise(setImmediate)
  assert.equal(f.nativeMirrors.list()[0].state,'disconnected');assert.equal(f.backends.length,1)
  finish();await restarting
  assert.equal(f.backends.length,2);assert.equal(f.windows.length,1)
  assert.equal(f.nativeMirrors.list()[0].state,'running')
  await f.nativeMirrors.dispose()
})

const usbIphone = id => ({key:`ios:${id}`,connectionId:id,name:'iPhone',platform:'ios',transport:'usb',state:'ready'})
function managedMirror(t, phone) {
  const f = fixture()
  const { AutomationController } = loadAutomation('src/main/automation/controller.ts')
  const controller = new AutomationController({
    instanceId: 'mirror-ownership', ipc: { handle: (name, handler) => f.handlers.set(name, handler) },
    discover: async () => ({ targets: [phone], errors: [] }),
    open: (device, gui) => f.nativeMirrors.start(device, gui),
  })
  f.nativeMirrors.setAutomationHooks(controller.attach)
  t.after(() => f.nativeMirrors.dispose())
  const client = (clientId = 'cli') => ({ clientId, signal: new AbortController().signal, deadline: Date.now() + 5000 })
  const present = () => f.invoke('automationFrameState', f.windows[0], { state: 'presented',
    metadata: { width: 390, height: 844, rotation: 0, generation: 1, sequence: 1, capturedAt: Date.now(),
      ...(phone.platform === 'android' && { geometryEpoch: 1 }) } })
  return { ...f, controller, client, present }
}

test('first Android mirror requires a live GUI draw and a completed manual gesture on that presentation', async t => {
  const phone = { ...target(), transport: 'usb', state: 'ready', androidAttachment: 17, connectionGeneration: 42 }
  const f = managedMirror(t, phone)
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0]
  const progress = () => f.nativeMirrors.list()[0].firstMirror
  const display = { ...androidDisplay, width: 390, height: 844 }
  const touch = action => f.invoke('nativeMirrorInput', win, { type: 'touch', action, x: .2, y: .5, display })
  const press = () => f.invoke('nativeMirrorInput', win, { type: 'key', keyCode: 4, display })
  let painted
  backend.framePainted = epoch => { painted = epoch }
  backend.hasPaintedDisplay = value => !!painted && value?.geometryEpoch === painted
  backend.frame({ data: config, config: true })
  backend.frame({ data: key, ...display, timestamp: 1 })
  await f.invoke('nativeMirrorAck', win, 1)
  await f.invoke('nativeMirrorAck', win, 2, true)
  assert.equal(progress(), undefined)
  await f.invoke('nativeMirrorAck', win, 1, true)
  await f.present()
  assert.deepEqual({ ...progress() }, { phase: 'painted', generation: 17 })
  await f.nativeMirrors.inputBackend(phone.key, display)({ type: 'key', keyCode: 4 }, new AbortController().signal)
  await touch('up')
  await touch('down')
  await touch('cancel')
  assert.equal(progress().phase, 'painted')
  await touch('down')
  const normal = backend.input
  backend.input = async () => {} // A dropped move has no dispatch receipt.
  await touch('move')
  backend.input = normal
  await touch('up')
  assert.equal(progress().phase, 'painted')
  backend.input = async (...args) => { await normal.call(backend, ...args); throw Error('input failed') }
  await assert.rejects(press(), /input failed/)
  assert.equal(progress().phase, 'painted')
  backend.input = normal
  await touch('down')
  await touch('move')
  assert.equal(progress().phase, 'painted')
  await touch('up')
  assert.deepEqual({ ...progress() }, { phase: 'operated', generation: 17 })
  await f.invoke('automationFrameState', win, { state: 'starting' })
  assert.equal(progress(), undefined)
  await f.present()
  assert.equal(progress().phase, 'painted')
  await press()
  assert.equal(progress().phase, 'operated')
  // A lease retains the painted canvas, not the previous GUI's activity.
  win.hide = () => {}
  const { leaseId } = await f.controller.start(phone.key, f.client())
  await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id, 'gui')
  assert.equal(progress(), undefined)
  f.nativeMirrors.getSources()[0].claimGui()
  await f.controller.sessions.releaseLease(leaseId, f.client())
  assert.equal(progress().phase, 'painted')
  await f.invoke('nativeMirrorOpen', win, true)
  await f.invoke('nativeMirrorAck', win, 1, true)
  assert.equal(progress(), undefined)
})

test('first iPhone mirror waits for PNG paint, discards stale input and isolates USB lifetimes', async t => {
  const phone = { ...usbIphone('01234567'), connectionGeneration: 16 }
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(phone, true, true)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const progress = () => f.nativeMirrors.list()[0].firstMirror
  const png = () => f.backends.at(-1).frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1 })
  const type = geometryEpoch => f.invoke('nativeMirrorInput', win, {
    type: 'text', text: 'never retained', display: { ...androidDisplay, geometryEpoch },
  })
  const backend = f.backends[0]
  png()
  await f.invoke('nativeMirrorAck', win, 1)
  assert.equal(progress(), undefined)
  await f.invoke('nativeMirrorAck', win, 1, 'png')
  assert.deepEqual({ ...progress() }, { phase: 'painted', generation: 16 })
  backend.input = async () => {}
  await type(1)
  assert.equal(progress().phase, 'painted')
  const waiting = Promise.withResolvers(), finish = Promise.withResolvers()
  backend.input = async (_input, _display, accepted) => { waiting.resolve(); await finish.promise; accepted() }
  const late = type(1)
  await waiting.promise
  backend.inputRevision = Symbol()
  assert.equal(progress(), undefined)
  png()
  await f.invoke('nativeMirrorAck', win, 2, 'png')
  finish.resolve()
  await late
  assert.equal(progress().phase, 'painted')
  await type(2)
  assert.deepEqual({ ...progress() }, { phase: 'operated', generation: 16 })
  await f.nativeMirrors.reconcileIos([])
  assert.equal(progress(), undefined)
  await f.nativeMirrors.reconcileIos([{ ...phone, connectionGeneration: 18 }])
  png()
  await f.invoke('nativeMirrorAck', win, 2, 'png')
  assert.equal(progress(), undefined)
  await f.invoke('nativeMirrorAck', win, 3, 'png')
  assert.deepEqual({ ...progress() }, { phase: 'painted', generation: 18 })
})

test('first mirror omits hidden automation sessions and invalid device generations', async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  for (const generation of [1, 0, undefined, -1, .5]) {
    await f.nativeMirrors.start({ ...usbIphone(String(f.windows.length)), connectionGeneration: generation }, generation !== 1, true)
    const win = f.windows.at(-1)
    await f.invoke('nativeMirrorOpen', win)
    f.backends.at(-1).frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1 })
    await f.invoke('nativeMirrorAck', win, 1, 'png')
    assert.equal('firstMirror' in f.nativeMirrors.list().at(-1), false)
  }
})

test('failed last iPhone release cannot revive its backend, GUI or lease through discovery', async t => {
  const phone = usbIphone('01234567')
  const f = managedMirror(t, phone)
  const { controller, nativeMirrors, client } = f
  const { sessionId, leaseId } = await controller.start(phone.key, client())
  await f.invoke('nativeMirrorOpen', f.windows[0])
  await f.present()
  assert.equal(controller.sessions.get(sessionId).state, 'running')
  let closes = 0
  f.backends[0].close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  await assert.rejects(controller.sessions.releaseLease(leaseId, client()), { code: 'OUTCOME_UNKNOWN' })
  await nativeMirrors.reconcileIos([phone])
  await nativeMirrors.reconcileIos([])
  await nativeMirrors.reconcileIos([phone])
  assert.equal(f.backends.length, 1)
  assert.equal(closes, 1)
  f.backends[0].state('connected')
  await f.present()
  assert.equal(controller.sessions.get(sessionId).state, 'error')
  assert.equal(nativeMirrors.list()[0].state, 'error')
  assert.equal(nativeMirrors.getSources().length, 0)
  await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0], true))
  await assert.rejects(nativeMirrors.start(phone))
  await assert.rejects(controller.start(phone.key, client()), { code: 'BUSY' })
  await assert.rejects(controller.start(phone.key, client('other')), { code: 'BUSY' })
  assert.equal(f.backends.length, 1)
  await controller.sessions.releaseLease(leaseId, client())
  assert.equal(controller.sessions.get(sessionId).state, 'stopped')
  assert.equal(nativeMirrors.list().length, 0)
  const next = await controller.start(phone.key, client())
  assert.notEqual(next.leaseId, leaseId)
  assert.notEqual(next.sessionId, sessionId)
})

test('an iPhone kept by a client or a GUI still reconnects and awaits a fresh presentation', async t => {
  const phone = usbIphone('01234567')
  const f = managedMirror(t, phone)
  const { controller, nativeMirrors, client } = f
  const { sessionId, leaseId } = await controller.start(phone.key, client())
  await f.invoke('nativeMirrorOpen', f.windows[0])
  await f.present()
  for (const owner of ['client', 'gui']) {
    if (owner === 'gui') {
      nativeMirrors.getSources()[0].claimGui()
      await controller.sessions.releaseLease(leaseId, client())
    }
    await nativeMirrors.reconcileIos([])
    await nativeMirrors.reconcileIos([phone])
    assert.equal(controller.sessions.get(sessionId).state, 'starting')
    await f.present()
    assert.equal(controller.sessions.get(sessionId).state, 'running')
  }
  assert.equal(f.backends.length, 3)
  assert.equal(f.windows.length, 1)
})

test('title-bar close keeps the original native session until backend cleanup is confirmed', async t => {
  const phone = { ...target(), state: 'ready' }
  const f = managedMirror(t, phone)
  const { controller, nativeMirrors, client } = f
  await nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const id = nativeMirrors.list()[0].id
  const original = controller.sessions.forDevice(phone.key)
  let closes = 0
  f.backends[0].close = async () => { if (++closes === 1) throw Error('lost response') }
  let prevented = false
  win.emit('close', { preventDefault() { prevented = true } })
  if (!prevented) win.destroy()
  await new Promise(setImmediate)
  assert.equal(win.isDestroyed(), false)
  assert.equal(controller.sessions.forDevice(phone.key), original)
  assert.equal(controller.sessions.get(original).state, 'error')
  assert.equal(nativeMirrors.list()[0].cleanupOnly, true)
  await assert.rejects(controller.start(phone.key, client()), { code: 'BUSY' })
  await nativeMirrors.stop(id, 'gui')
  assert.equal(win.isDestroyed(), true)
  assert.equal(controller.sessions.get(original).state, 'stopped')
})

test('app quit can close a native window after best-effort shutdown reports persistent backend failure', async t => {
  const phone = usbIphone('01234567')
  const f = managedMirror(t, phone)
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0], close = backend.close
  backend.close = async () => { throw Error('offline during shutdown') }
  try {
    await assert.rejects(f.nativeMirrors.dispose(), { name: 'AggregateError' })
    assert.equal(win.isDestroyed(), false)
    let prevented = false
    win.emit('close', { preventDefault() { prevented = true } })
    if (!prevented) win.destroy()
    assert.equal(win.isDestroyed(), true)
    await new Promise(setImmediate)
  } finally {
    backend.close = close
  }
})

test('GUI starts are not queued behind a slow stop, and timed-out cleanup can be joined', async t => {
  const phone = { ...target(), state: 'ready' }
  const f = managedMirror(t, phone)
  const { controller, nativeMirrors, client } = f
  await nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const id = nativeMirrors.list()[0].id
  const original = controller.sessions.forDevice(phone.key)
  const pending = Promise.withResolvers()
  let closes = 0
  f.backends[0].close = async () => { if (++closes === 1) await pending.promise }
  controller.sessions.cleanupTimeoutMs = 25
  const stop = nativeMirrors.stop(id, 'gui')
  const rejected = assert.rejects(stop, { code: 'OUTCOME_UNKNOWN' })
  const start = nativeMirrors.start(phone).then(() => 'started', () => 'blocked')
  try {
    assert.equal(await Promise.race([start, new Promise(resolve => setImmediate(() => resolve('queued')))]), 'blocked')
    await rejected
    assert.equal(controller.sessions.get(original).state, 'error')
    assert.equal(nativeMirrors.list()[0].state, 'error')
    const reports = win.frames.filter(([channel]) => channel === 'nativeMirrorState')
    assert.equal(reports.at(-1)[1].cleanupOnly, true)
    assert.equal(reports.at(-1)[1].state, 'error')
    await assert.rejects(controller.start(phone.key, client()), { code: 'BUSY' })
    const retry = nativeMirrors.stop(id, 'gui')
    assert.equal(closes, 1)
    pending.resolve()
    await retry
    assert.equal(controller.sessions.get(original).state, 'stopped')
    assert.equal(f.windows.length, 1)
  } finally {
    pending.resolve()
    await Promise.allSettled([start, rejected])
  }
})

test('a failed Android stop accepts an explicit GUI stop retry without granting control', async t => {
  const phone = { ...target(), state: 'ready' }
  const f = managedMirror(t, phone)
  const { controller, nativeMirrors, client } = f
  const { sessionId, leaseId } = await controller.start(phone.key, client())
  await f.invoke('nativeMirrorOpen', f.windows[0])
  const id = nativeMirrors.list()[0].id
  let closes = 0
  f.backends[0].close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  await assert.rejects(controller.sessions.releaseLease(leaseId, client()), { code: 'OUTCOME_UNKNOWN' })
  await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0], true))
  await nativeMirrors.stop(id, 'gui')
  assert.equal(nativeMirrors.list().length, 0)
  assert.equal(controller.sessions.get(sessionId).state, 'stopped')
  await controller.sessions.releaseLease(leaseId, client())
})

test('a destroyed window with rejected cleanup must finish stopping before another start', async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(target())
  await f.invoke('nativeMirrorOpen', f.windows[0])
  const id = f.nativeMirrors.list()[0].id
  let closes = 0
  f.backends[0].close = async () => { if (++closes === 1) throw Error('cleanup failed') }
  f.windows[0].destroy()
  await new Promise(setImmediate)
  assert.equal(f.nativeMirrors.list()[0].state, 'error')
  await assert.rejects(f.nativeMirrors.start(target()), /cleanup/)
  assert.equal(f.windows.length, 1)
  assert.equal(closes, 1)
  await f.nativeMirrors.stop(id, 'gui')
  await f.nativeMirrors.start(target())
  assert.equal(f.windows.length, 2)
})

test('only a painted iPhone frame enables keyboard input after rotation even if the first PNG is dropped', async t => {
  const f = fixture(), phone = usbIphone('01234567')
  const { AutomationController } = loadAutomation('src/main/automation/controller.ts')
  const controller = new AutomationController({
    instanceId: 'ios-paint', ipc: { handle: (name, handler) => f.handlers.set(name, handler) },
    discover: async () => ({ targets: [phone], errors: [] }), open: (device, gui) => f.nativeMirrors.start(device, gui),
    perform: (_source, action) => f.backends[0].input(action),
  })
  let attachment
  f.nativeMirrors.setAutomationHooks(source => {
    attachment = source
    return controller.attach(source)
  })
  t.after(() => f.nativeMirrors.dispose())
  const context = () => ({ clientId: 'cli', signal: new AbortController().signal, deadline: Date.now() + 2000 })
  const { sessionId } = await controller.start(phone.key, context())
  const cli = text => controller.input(sessionId, { type: 'text', text }, undefined, context())
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  let metadata
  const present = sequence => {
    metadata = { width: 390, height: 844, rotation: 0, generation: 1, sequence, capturedAt: Date.now() }
    return f.invoke('automationFrameState', win, { state: 'presented', metadata })
  }
  const contents = win.mirrorView.webContents, sendMessage = contents.send
  contents.send = (name, request) => name === 'automationFrameRequest'
    ? f.invoke('automationFrameResult', win, request.requestId, { ok: true, metadata }) : sendMessage(name, request)
  const backend = f.backends[0]
  const frames = () => win.frames.filter(([name]) => name === 'nativeMirrorFrame').map(([, packet]) => packet)
  const send = rotation => backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation })
  const ack = (n, painted) => f.invoke('nativeMirrorAck', win, n, painted)
  const type = (text, geometryEpoch) => f.invoke('nativeMirrorInput', win, {
    type: 'text', text, display: { width: 390, height: 844, rotation: 0, geometryEpoch },
  })
  send(0)
  await present(1)
  await ack(1, 'png')
  const old = frames()[0].geometryEpoch
  assert.ok(attachment.inputRevision())
  send(0); send(0)
  backend.inputRevision = Symbol()
  send(90)
  assert.equal(frames().length, 3)
  await type('dropped', old)
  assert.equal(attachment.inputRevision(), undefined)
  await assert.rejects(cli('dropped'), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await ack(2, 'png')
  send(90)
  await type('decoding', old)
  await assert.rejects(cli('decoding'), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await ack(3, 'png')
  await ack(4) // Decoding ended without a successful draw.
  assert.equal(attachment.inputRevision(), undefined)
  send(90)
  backend.inputRevision = Symbol()
  send(0)
  await ack(5, 'png')
  await ack(7, 'png') // No such packet.
  assert.equal(attachment.inputRevision(), undefined)
  await present(6)
  await assert.rejects(cli('missing paint acknowledgement'), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await ack(6, 'png')
  assert.equal(attachment.inputRevision(), backend.inputRevision)
  const current = frames().at(-1).geometryEpoch
  assert.ok(old && current && old !== current)
  await type('delayed in renderer', old)
  await type('missing displayed frame', undefined)
  await type('visible', current)
  await cli('cli visible')
  assert.deepEqual(backend.inputs.map(input => input.text), ['visible', 'cli visible'])
})

test('a release without the painted iPhone display cancels the buffered press during fallback', async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(usbIphone('01234567'))
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0]
  backend.frame({ data: config, config: true, timestamp: 0 })
  backend.frame({ data: key, timestamp: 1 })
  await f.invoke('nativeMirrorAck', win, 1, true)
  const display = { width: 390, height: 844, rotation: 0, geometryEpoch: 1 }
  const touch = (action, display) => f.invoke('nativeMirrorInput', win, { type: 'touch', action, x: .2, y: .5, display })
  await touch('down', display)
  await f.invoke('nativeMirrorVideo', win, false, 'decode-error')
  await touch('up', undefined)
  backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 2, rotation: 0 })
  await f.invoke('nativeMirrorAck', win, 2, 'png')
  const next = { ...display, geometryEpoch: win.frames.findLast(([name]) => name === 'nativeMirrorFrame')[1].geometryEpoch }
  await touch('down', next)
  await touch('up', next)
  assert.deepEqual(backend.inputs.map(input => input.action), ['down', 'cancel', 'down', 'up'])
})

test('iPhone reconnect and a reversed video turn require a fresh painted keyframe', async t => {
  const f = fixture()
  let attachment
  f.nativeMirrors.setAutomationHooks(source => {
    attachment = source
    return { state() {}, closed() {}, automaticVideo: run => run(), input: (_phase, run) => run() }
  })
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(usbIphone('01234567'))
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0]
  const packets = () => win.frames.filter(([name]) => name === 'nativeMirrorFrame').map(([, packet]) => packet)
  const ack = (sequence, painted) => f.invoke('nativeMirrorAck', win, sequence, painted)
  const send = data => backend.frame({ data, timestamp: 1, config: data === config, keyFrame: data === key })
  send(config); send(key)
  await ack(1)
  assert.equal(attachment.inputRevision(), undefined)
  await ack(1, true)
  assert.ok(attachment.inputRevision())
  backend.state('disconnected')
  backend.state('connected')
  await ack(1, true)
  assert.equal(attachment.inputRevision(), undefined)
  send(config); send(key)
  await ack(2, true)
  assert.ok(attachment.inputRevision())
  backend.inputRevision = Symbol()
  send(Uint8Array.of(0, 0, 0, 1, 0x41, 1))
  assert.equal(packets().length, 2)
  send(key)
  assert.equal(packets().at(-1).reset, true)
  assert.ok(packets().at(-1).configuration)
  await ack(2, true)
  assert.equal(attachment.inputRevision(), undefined)
  await ack(3, true)
  assert.equal(attachment.inputRevision(), backend.inputRevision)
})

test('a mixed iPhone capture retires GUI input still waiting in the shared device queue', async t => {
  const f = fixture(), entered = Promise.withResolvers(), resume = Promise.withResolvers()
  let hold = false
  f.nativeMirrors.setAutomationHooks(() => ({
    state() {}, closed() {}, automaticVideo: run => run(),
    async input(_phase, run) {
      if (hold) { entered.resolve(); await resume.promise }
      return run()
    },
  }))
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(usbIphone('01234567'))
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const png = () => f.backends[0].frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation: 0 })
  png()
  await f.invoke('nativeMirrorAck', win, 1, 'png')
  hold = true
  const type = (text, geometryEpoch) => f.invoke('nativeMirrorInput', win, {
    type: 'text', text, display: { width: 390, height: 844, rotation: 0, geometryEpoch },
  })
  const old = type('old', 1)
  await entered.promise
  f.backends[0].inputRevision = Symbol()
  png()
  await f.invoke('nativeMirrorAck', win, 2, 'png')
  resume.resolve()
  await old
  await type('new', 2)
  assert.deepEqual(f.backends[0].inputs.map(input => input.text), ['new'])
})

test('unknown iPhone metadata leaves an active mirror alone while confirmed trust loss disconnects it', async () => {
  const f = fixture(), phone = usbIphone('01234567')
  await f.nativeMirrors.start(phone)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  for (let i = 0; i < 3; i++) await f.nativeMirrors.reconcileIos([{ ...phone, state: 'unavailable' }])
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  assert.equal(f.backends[0].closed, false)
  await f.nativeMirrors.reconcileIos([{ ...phone, state: 'unauthorized' }])
  assert.equal(f.nativeMirrors.list()[0].state, 'disconnected')
  assert.equal(f.backends[0].closed, true)
})
test('USB iPhone removal preserves its window and reappearance creates a fresh backend',async()=>{
  const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);const win=f.windows[0]
  await f.invoke('nativeMirrorOpen',win)
  await f.nativeMirrors.reconcileIos([])
  assert.equal(win.destroyed,undefined);assert.equal(f.nativeMirrors.list()[0].state,'disconnected');assert.equal(f.backends[0].closed,true)
  await f.nativeMirrors.reconcileIos([usbIphone('87654321')]);assert.equal(f.backends.length,1)
  await Promise.all([f.nativeMirrors.reconcileIos([phone]),f.nativeMirrors.reconcileIos([phone])])
  assert.equal(f.backends.length,2);assert.equal(f.windows.length,1);assert.equal(f.nativeMirrors.list()[0].state,'running')
  await f.nativeMirrors.dispose()
})
test('USB reappearance retains a failed cleanup and retries after the owned resources are confirmed gone',async()=>{
  const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);const win=f.windows[0]
  await f.invoke('nativeMirrorOpen',win);let offline=true
  f.backends[0].close=async()=>{if(offline)throw Error('USB absent')}
  await f.nativeMirrors.reconcileIos([]);await f.nativeMirrors.reconcileIos([phone]);assert.equal(f.backends.length,1)
  offline=false;await f.nativeMirrors.reconcileIos([phone]);assert.equal(f.backends.length,2)
  assert.equal(f.nativeMirrors.list()[0].state,'running');await f.nativeMirrors.dispose()
})

test('USB recovery restores a previously active video only after the fresh backend starts',async()=>{
 const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win);await f.invoke('nativeMirrorVideo',win,true)
 await f.nativeMirrors.reconcileIos([]);await f.nativeMirrors.reconcileIos([phone])
 assert.equal(f.backends[1].videoEnabled,true);assert.equal(f.nativeMirrors.list()[0].videoMode,'video')
 await f.nativeMirrors.dispose()
})
test('closing a USB window while absent prevents discovery from resurrecting it',async()=>{
 const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);await f.invoke('nativeMirrorOpen',f.windows[0])
 await f.nativeMirrors.reconcileIos([]);await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 await f.nativeMirrors.reconcileIos([phone]);assert.equal(f.backends.length,1);assert.equal(f.nativeMirrors.list().length,0)
 await f.nativeMirrors.dispose()
})

test('iPhone automatic video startup and decoder fallback keep a workflow active until manual takeover', async t => {
  const f = fixture()
  const phone = { ...usbIphone('01234567'), state: 'ready' }
  const { AutomationController } = loadAutomation('src/main/automation/controller.ts')
  const controller = new AutomationController({
    instanceId: 'ios-workflow', ipc: { handle: (name, handler) => f.handlers.set(name, handler) },
    discover: async () => ({ targets: [phone], errors: [] }),
    open: (device, gui) => f.nativeMirrors.start(device, gui),
  })
  f.nativeMirrors.setAutomationHooks(controller.attach)
  t.after(() => f.nativeMirrors.dispose())
  const clientId = 'phone.workflow.00000000-0000-4000-8000-000000000001'
  const context = { clientId, signal: new AbortController().signal, deadline: Date.now() + 5000 }
  const { leaseId } = await controller.start(phone.key, context)
  const win = f.windows[0]
  const requireOwner = () => controller.sessions.assertInputOwner(phone.key, context)
  await f.invoke('nativeMirrorOpen', win)
  assert.equal(f.backends[0].videoEnabled, true)
  assert.equal(requireOwner().aborted, false)
  await f.invoke('nativeMirrorVideo', win, false, 'decode-error')
  assert.equal(requireOwner().aborted, false)
  await f.invoke('nativeMirrorVideo', win, true)
  assert.throws(requireOwner, { code: 'CANCELLED' })
  await controller.sessions.releaseLease(leaseId, context)
  assert.equal(controller.sessions.hasLeases(), false)
})

test('explicit screenshot launch never requests ReplayKit and diagnosis ignores a different USB generation', async () => {
  const f = fixture()
  const phone = { key: 'ios:01234567', connectionId: '01234567', connectionGeneration: 8, name: 'Phone', platform: 'ios', transport: 'usb' }
  await f.nativeMirrors.start(phone, true, true)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  assert.equal(f.backends[0].videoEnabled, undefined)
  assert.equal(f.nativeMirrors.iosDiagnosticSession(phone.key, 8).videoMode, 'screenshot')
  assert.equal(f.nativeMirrors.iosDiagnosticSession(phone.key, 9), undefined)
  await f.nativeMirrors.reconcileIos([])
  await f.nativeMirrors.reconcileIos([{ ...phone, state: 'ready', connectionGeneration: 9 }])
  assert.equal(f.nativeMirrors.iosDiagnosticSession(phone.key, 8), undefined)
  assert.equal(f.nativeMirrors.iosDiagnosticSession(phone.key, 9).videoMode, 'screenshot')
  await f.nativeMirrors.dispose()
})
test('USB iPhone opens video by default through the shared queue and does not start it twice',async()=>{
 const f=fixture();let queued=0
 f.nativeMirrors.setAutomationHooks(()=>({state(){},closed(){},automaticVideo:async run=>{queued++;return run()}}))
 await f.nativeMirrors.start(usbIphone('01234567'));const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win);await f.invoke('nativeMirrorOpen',win)
 assert.equal(f.backends[0].videoEnabled,true);assert.equal(queued,1)
 assert.equal(f.nativeMirrors.list()[0].videoMode,'video')
 await f.nativeMirrors.dispose()
})
test('a successful screenshot fallback keeps the iPhone connected when default video fails',async()=>{
 const f=fixture()
 f.Android.prototype.setVideo=async function(){this.state('video-error');throw Error('broadcast timeout')}
 await f.nativeMirrors.start(usbIphone('01234567'));await f.invoke('nativeMirrorOpen',f.windows[0])
 assert.equal(f.nativeMirrors.list()[0].state,'running');assert.equal(f.nativeMirrors.list()[0].videoMode,'video-error')
 assert.equal(f.backends[0].closed,false);await f.nativeMirrors.dispose()
})
test('failed default video cleanup remains a connection failure instead of claiming a screenshot fallback',async()=>{
 const f=fixture()
 f.Android.prototype.setVideo=async function(){this.state('video-starting');throw Error('cleanup failed')}
 await f.nativeMirrors.start(usbIphone('01234567'))
 await assert.rejects(f.invoke('nativeMirrorOpen',f.windows[0]),/connection failed/)
 assert.equal(f.nativeMirrors.list()[0].state,'error');await f.nativeMirrors.dispose()
})
test('manual screenshot choice survives USB and explicit reconnect; a new window defaults to video',async()=>{
 const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win);await f.invoke('nativeMirrorVideo',win,false)
 await f.nativeMirrors.reconcileIos([]);await f.nativeMirrors.reconcileIos([phone])
 assert.equal(f.nativeMirrors.list()[0].videoMode,'screenshot');assert.notEqual(f.backends[1].videoEnabled,true)
 await f.invoke('nativeMirrorOpen',win,true)
 assert.equal(f.nativeMirrors.list()[0].videoMode,'screenshot')
 await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id)
 await f.nativeMirrors.start(phone);await f.invoke('nativeMirrorOpen',f.windows[1])
 assert.equal(f.nativeMirrors.list()[0].videoMode,'video');await f.nativeMirrors.dispose()
})

test('WDA recovery reconnects a previously running iPhone without a USB removal event',async()=>{
 const f=fixture(),phone=usbIphone('01234567');await f.nativeMirrors.start(phone);const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win);f.backends[0].state('disconnected')
 let offline=true;f.backends[0].close=async()=>{if(offline)throw Error('write EPIPE')}
 await f.nativeMirrors.reconcileIos([phone]);assert.equal(f.backends.length,1)
 offline=false;await Promise.all([f.nativeMirrors.reconcileIos([phone]),f.nativeMirrors.reconcileIos([phone])])
 assert.equal(f.backends.length,2);assert.equal(f.nativeMirrors.list()[0].state,'running');assert.equal(f.nativeMirrors.list()[0].videoMode,'video')
 await f.nativeMirrors.dispose()
})
test('an initial WDA failure does not repeatedly allocate sessions on device discovery',async()=>{
 const f=fixture(),phone=usbIphone('01234567');f.Android.prototype.start=async()=>{throw Error('WDA busy')}
 await f.nativeMirrors.start(phone);await assert.rejects(f.invoke('nativeMirrorOpen',f.windows[0]))
 await f.nativeMirrors.reconcileIos([phone]);assert.equal(f.backends.length,1);await f.nativeMirrors.dispose()
})

test('unknown allocation cleanup retains the backend and exposes recovery instructions',async()=>{
 const f=fixture();let released=false
 f.Android.prototype.start=async()=>{throw Error('allocation response lost')}
 f.Android.prototype.close=async()=>{if(!released)throw Object.assign(Error('unknown'),{code:'IOS_WDA_ALLOCATION_UNKNOWN'})}
 await f.nativeMirrors.start(usbIphone('01234567'));await assert.rejects(f.invoke('nativeMirrorOpen',f.windows[0]))
 assert.equal(f.nativeMirrors.list()[0].connectionIssue,'ios-cleanup-unknown')
 await assert.rejects(f.invoke('nativeMirrorOpen',f.windows[0]));assert.equal(f.backends.length,1)
 released=true;await f.nativeMirrors.dispose()
})
test('manual video unknown allocation becomes an explicit error instead of screenshot fallback',async()=>{
 const f=fixture();await f.nativeMirrors.start(usbIphone('01234567'));const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win);await f.invoke('nativeMirrorVideo',win,false)
 f.backends[0].setVideo=async()=>{throw Object.assign(Error('unknown'),{code:'IOS_WDA_ALLOCATION_UNKNOWN'})}
 await assert.rejects(f.invoke('nativeMirrorVideo',win,true))
 assert.equal(f.nativeMirrors.list()[0].state,'error');assert.equal(f.nativeMirrors.list()[0].connectionIssue,'ios-cleanup-unknown')
 await f.nativeMirrors.dispose()
})

 test('iOS setup IPC is bound to the owning USB window and rejects other frames',async()=>{
 const f=fixture();await f.nativeMirrors.start({key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',name:'Phone'})
 const w=f.windows[0];assert.equal((await f.invoke('iosSetup',w,{action:'status'})).phase,'idle')
 await assert.rejects(Promise.resolve().then(()=>f.handlers.get('iosSetup')({sender:w.mirrorView.webContents,senderFrame:{}},{action:'login',email:'test@example.com',password:'test'})))
 await f.nativeMirrors.start(target());await assert.rejects(f.invoke('iosSetup',f.windows[1],{action:'status'}))
 await f.nativeMirrors.dispose()
})

test('native video windows enable web security for Chromium WebCodecs', async () => {
  const f = fixture()
  await f.nativeMirrors.start(target())
  assert.equal(f.windows[0].options.webSecurity, true)
})

test('a wedged managed iPhone runner is recovered in the same window before retrying cleanup', async () => {
  let recovered = false, calls = 0
  const f = fixture({ recoverManagedIos: async (udid, signal) => {
    assert.equal(udid, '01234567')
    assert.equal(signal.aborted, false)
    recovered = true
    calls++
  } })
  const phone = { key: 'ios:01234567', connectionId: '01234567', platform: 'ios', transport: 'usb', state: 'ready' }
  await f.nativeMirrors.start(phone)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  f.backends[0].close = async () => { if (!recovered) throw Error('status timed out') }
  f.backends[0].state('disconnected')
  await Promise.all([f.nativeMirrors.reconcileIos([phone]), f.nativeMirrors.reconcileIos([phone])])
  assert.equal(calls, 1)
  assert.equal(f.windows.length, 1)
  assert.equal(f.backends.length, 2)
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  assert.equal(f.backends[1].videoEnabled, true)
})

test('ReplayKit retries a confirmed preview fallback after reconnect, and honors the user choosing screenshots', async () => {
  let now = 1000, starts = 0
  const f = fixture({}, {now: () => now}), phone = usbIphone('01234567')
  f.Android.prototype.setVideo = async function(enabled) {
    if (enabled && ++starts === 2) { this.state('video-error'); throw Error('extension not ready') }
    this.state(enabled ? 'video' : 'screenshot')
  }
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  f.backends[0].state('disconnected')
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.nativeMirrors.list()[0].videoMode, 'video-error')
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(starts, 2)
  now += 6000
  await Promise.all([f.nativeMirrors.reconcileIos([phone]), f.nativeMirrors.reconcileIos([phone])])
  assert.equal(starts, 3)
  assert.equal(f.nativeMirrors.list()[0].videoMode, 'video')
  await f.invoke('nativeMirrorVideo', win, false, 'decode-error')
  now += 6000
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(starts, 4)
  await f.invoke('nativeMirrorVideo', win, false)
  now += 6000
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(starts, 4)
  await f.nativeMirrors.dispose()
})

test('unplugging during a ReplayKit retry closes that backend before reconnecting the same iPhone', async () => {
  let now = 1000
  const f = fixture({}, { now: () => now }), phone = usbIphone('01234567')
  await f.nativeMirrors.start(phone)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  f.backends[0].state('disconnected')
  await f.nativeMirrors.reconcileIos([phone])
  const backend = f.backends[1]
  backend.state('video-error')
  now += 6000
  let finishVideo, finishClose
  backend.setVideo = () => new Promise(resolve => { finishVideo = resolve })
  backend.close = () => new Promise(resolve => { finishClose = resolve })
  const retry = f.nativeMirrors.reconcileIos([phone])
  const unplugged = f.nativeMirrors.reconcileIos([])
  assert.equal(typeof finishClose, 'function')
  assert.equal(f.nativeMirrors.list()[0].state, 'disconnected')
  finishVideo()
  await retry
  const reappeared = f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.backends.length, 2)
  backend.close = async () => {}
  finishClose()
  await Promise.all([unplugged, reappeared])
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.backends.length, 3)
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  await f.nativeMirrors.dispose()
})

for (const change of ['reconnect', 'quality']) {
  test('a dropped APK batch cannot follow the Android mirror after ' + change, async t => {
    const f = fixture(), calls = []
    t.after(() => f.nativeMirrors.dispose())
    f.Android.prototype.getInstallUser = async () => '12'
    f.Android.prototype.installApk = async function (file, user, beforeDispatch) {
      beforeDispatch?.()
      calls.push([f.backends.indexOf(this), file, user])
    }
    await f.nativeMirrors.start(target())
    const win = f.windows[0]
    await f.invoke('nativeMirrorOpen', win)
    const batch = await f.invoke('beginMirrorApkBatch', win)
    await f.invoke('installMirrorApk', win, batch, '/one.apk')
    if (change === 'reconnect') await f.invoke('nativeMirrorOpen', win, true)
    else await f.invoke('androidQuality', win, 'smooth')
    assert.equal(f.backends.length, 2)
    const result = await f.invoke('installMirrorApk', win, batch, '/two.apk')
    assert.deepEqual(calls, [[0, '/one.apk', '12']])
    assert.equal(result, 'connection-changed')
  })
}

test('APK installation uses only the running Android mirror owned by the sending document', async () => {
  const f = fixture(), calls = []
  f.Android.prototype.getInstallUser = async () => '12'
  f.Android.prototype.installApk = async function (file, user) { calls.push([this.target.key, file, user]) }
  const phones = [target('a'), target('b'), usbIphone('01234567')]
  for (const phone of phones) await f.nativeMirrors.start(phone)
  await assert.rejects(f.invoke('beginMirrorApkBatch', f.windows[1]), /unavailable/)
  for (const win of f.windows) await f.invoke('nativeMirrorOpen', win)
  const batch = await f.invoke('beginMirrorApkBatch', f.windows[1])
  assert.match(batch, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/)
  await assert.rejects(f.invoke('beginMirrorApkBatch', f.windows[2]), /unavailable/)
  await assert.rejects(f.invoke('installMirrorApk', f.windows[1], undefined, '/good.apk'), /scope/)
  assert.equal(await f.invoke('installMirrorApk', f.windows[0], batch, '/foreign.apk'), 'connection-changed')
  await f.invoke('endMirrorApkBatch', f.windows[0], batch)
  await f.invoke('installMirrorApk', f.windows[1], batch, '/good.apk')
  await assert.rejects(f.invoke('installMirrorApk', f.windows[2], batch, '/good.apk'), /unavailable/)
  const sender = f.windows[0].mirrorView.webContents
  await assert.rejects(async () => f.handlers.get('installMirrorApk')({ sender, senderFrame: {} }, batch, '/good.apk'), /unavailable/)
  await f.invoke('endMirrorApkBatch', f.windows[1], batch)
  assert.equal(await f.invoke('installMirrorApk', f.windows[1], batch, '/expired.apk'), 'connection-changed')
  const next = await f.invoke('beginMirrorApkBatch', f.windows[1])
  f.backends[1].state('disconnected')
  assert.equal(await f.invoke('installMirrorApk', f.windows[1], next, '/offline.apk'), 'connection-changed')
  assert.deepEqual(calls, [['android:b', '/good.apk', '12']])
  assert.deepEqual(f.notifications, [['main', 'applicationListChanged', 'android:b']])
  await f.nativeMirrors.dispose()
})

test('an Android mirror replaced while selecting its APK user cannot issue a batch for its successor', async t => {
  const f = fixture(), selecting = Promise.withResolvers(), user = Promise.withResolvers()
  t.after(() => f.nativeMirrors.dispose())
  f.Android.prototype.getInstallUser = () => { selecting.resolve(); return user.promise }
  await f.nativeMirrors.start(target())
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const batch = f.invoke('beginMirrorApkBatch', win)
  await selecting.promise
  await f.invoke('nativeMirrorOpen', win, true)
  user.resolve('12')
  assert.equal(await batch, 'connection-changed')
})

test('Android mirror APK batches keep distinct users and reject a replaced document', async t => {
  const f = fixture(), users = ['12', '24']
  t.after(() => f.nativeMirrors.dispose())
  f.Android.prototype.getInstallUser = async () => users.shift()
  const calls = []
  f.Android.prototype.installApk = async (path, user, beforeDispatch) => {
    if (user !== '24') throw new f.AndroidUserChanged()
    beforeDispatch()
    calls.push([path, user])
  }
  await f.nativeMirrors.start(target())
  const win = f.windows[0]
  await f.invoke('nativeMirrorOpen', win)
  const first = await f.invoke('beginMirrorApkBatch', win)
  const second = await f.invoke('beginMirrorApkBatch', win)
  assert.notEqual(first, second)
  assert.equal(await f.invoke('installMirrorApk', win, first, '/wrong.apk'), 'user-changed')
  await f.invoke('endMirrorApkBatch', win, first)
  await f.invoke('installMirrorApk', win, second, '/right.apk')
  win.mirrorView.webContents.mainFrame = {}
  assert.equal(await f.invoke('installMirrorApk', win, second, '/stale.apk'), 'connection-changed')
  assert.deepEqual(calls, [['/right.apk', '24']])
})

test('Android mirror APK dispatch distinguishes a stale batch, an unknown result and a confirmed install', async t => {
  const f = fixture(), sent = []
  t.after(() => f.nativeMirrors.dispose())
  f.Android.prototype.getInstallUser = async () => '12'
  f.Android.prototype.installApk = async function (file, user, beforeDispatch) {
    if (file === 'invalid') throw new Error('Invalid APK')
    if (file === 'before') this.state('disconnected')
    beforeDispatch()
    sent.push(file)
    this.state('disconnected')
    if (file === 'uncertain') throw Error('Interrupted package manager response')
  }
  await f.nativeMirrors.start(target())
  const win = f.windows[0]
  for (const [file, result] of [['before', 'connection-changed'], ['uncertain', 'unconfirmed-after-disconnect'],
    ['confirmed', 'installed-before-disconnect']]) {
    await f.invoke('nativeMirrorOpen', win)
    const batch = await f.invoke('beginMirrorApkBatch', win)
    await assert.rejects(f.invoke('installMirrorApk', win, batch, 'invalid'), /Invalid APK/)
    assert.equal(await f.invoke('installMirrorApk', win, batch, file), result)
  }
  assert.deepEqual(sent, ['uncertain', 'confirmed'])
  assert.deepEqual(f.notifications, [['main', 'applicationListChanged', 'android:a']])
})

test('workspace snapshot releases its temporary session and reuses a running mirror without closing it', async () => {
  const f = fixture()
  f.Android.prototype.workspaceSnapshot = async function (panel) { return { panel } }
  const phone = { ...usbIphone('01234567'), state: 'ready' }
  const signal = new AbortController().signal
  assert.equal((await f.nativeMirrors.iosWorkspaceSnapshot(phone, 'layout', signal)).panel, 'layout')
  assert.equal(f.windows.length, 0)
  assert.equal(f.backends[0].closed, true)
  await f.nativeMirrors.start(phone)
  const startingSnapshot = f.nativeMirrors.iosWorkspaceSnapshot(phone, 'screenshot', signal)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  await startingSnapshot
  assert.equal(f.backends.length, 2)
  assert.equal(f.backends[1].closed, false)
  await f.nativeMirrors.dispose()
})
test('failed headless cleanup keeps the reservation and allows the mirror window to show recovery guidance', async () => {
  const f = fixture()
  let finish
  f.Android.prototype.workspaceSnapshot = () => new Promise(resolve => { finish = resolve })
  const phone = { ...usbIphone('01234567'), state: 'ready' }
  const capture = f.nativeMirrors.iosWorkspaceSnapshot(phone, 'screenshot', new AbortController().signal)
  f.backends[0].close = async () => { throw Error('cleanup pending') }
  await f.nativeMirrors.start(phone)
  const win = f.windows[0]
  const opening = f.invoke('nativeMirrorOpen', win)
  assert.equal(f.backends.length, 1)
  finish({})
  await assert.rejects(capture, /cleanup pending/)
  await assert.rejects(opening, /connection failed/)
  assert.equal(f.nativeMirrors.list()[0].connectionIssue, 'ios-cleanup-unknown')
  assert.equal((await f.invoke('iosSetup', win, { action: 'status' })).phase, 'idle')
  await assert.rejects(f.invoke('iosSetup', win, { action: 'prepare' }), /restart the dedicated Runner/)
  assert.equal(f.backends.length, 1)
  f.backends[0].close = async () => {}
  await f.nativeMirrors.start(phone)
  assert.equal(f.windows.length, 1)
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  await f.nativeMirrors.dispose()
})

test('discoveries leave a busy iPhone waiting for user confirmation after a disconnect', async () => {
  const phone = usbIphone('01234567')
  let checks = 0, occupied = false
  const f = fixture({ prepareManagedIos: async () => {
    checks++
    if (occupied) throw Object.assign(Error('occupied'), { code:'IOS_WDA_SESSION_BUSY' })
  } })
  await f.nativeMirrors.start(phone)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  await f.nativeMirrors.reconcileIos([])
  occupied = true
  await f.nativeMirrors.reconcileIos([phone])
  assert.equal(f.nativeMirrors.list()[0].connectionIssue, 'ios-wda-busy')
  for (let i = 0; i < 3; i++) await f.nativeMirrors.reconcileIos([phone])
  assert.equal(checks, 2)
  occupied = false
  await f.invoke('nativeMirrorOpen', f.windows[0])
  assert.equal(f.nativeMirrors.list()[0].state, 'running')
  await f.nativeMirrors.dispose()
})

test('a busy allocation after successful preparation refreshes the setup dialog before reporting failure', async () => {
  const phone = usbIphone('01234567')
  let state
  const f = fixture({
    prepareManagedIos: async () => { state = {phase:'ready'} },
    inspectContendedIos: async (udid, signal) => {
      assert.equal(udid, phone.connectionId)
      signal.throwIfAborted()
      state = {phase:'occupied', releaseToken:'observed'}
    },
    iosSetup: async () => state,
  })
  f.Android.prototype.start = async () => { throw Object.assign(Error('allocation busy'), {code:'IOS_WDA_SESSION_BUSY'}) }
  await f.nativeMirrors.start(phone)
  await assert.rejects(f.invoke('nativeMirrorOpen', f.windows[0]))
  assert.equal(f.nativeMirrors.list()[0].connectionIssue, 'ios-wda-busy')
  assert.equal((await f.invoke('iosSetup', f.windows[0], {action:'status'})).releaseToken, 'observed')
  await f.nativeMirrors.dispose()
})

test('failed cleanup can be confirmed, rechecked after repair failure, then reconnected in the existing window', async () => {
 const phone = usbIphone('01234567')
 let offers = 0, attempts = 0, repaired = false
 const f = fixture({
   offerStalledIos: async (_udid, owner) => {
     assert.equal(owner.sessionId,'old-session')
     offers++
     return true
   },
   iosSetup: async (_udid, action) => {
     if (action.action === 'status') return {phase:'stalled',releaseToken:String(offers)}
     assert.equal(action.action,'release')
     assert.equal(action.token,String(offers))
     if (++attempts === 1) return {phase:'error',error:'device-locked'}
     repaired = true
     return {phase:'ready',resumeWithScreenshots:true}
   },
 })
 await f.nativeMirrors.start(phone)
 const win = f.windows[0]
 await f.invoke('nativeMirrorOpen', win)
 const old = f.backends[0]
 old.closingSession = () => ({runnerId:'old-runner',sessionId:'old-session'})
 old.close = async () => { if (!repaired) throw Error('Video stop timed out') }
 old.state('disconnected')
 await assert.rejects(f.invoke('nativeMirrorOpen', win))
 assert.equal(f.nativeMirrors.list()[0].connectionIssue,'ios-wda-stalled')
 await f.nativeMirrors.reconcileIos([phone])
 assert.equal(offers,1)
 assert.equal((await f.invoke('iosSetup',win,{action:'release',token:'1'})).error,'device-locked')
 assert.equal((await f.invoke('iosSetup',win,{action:'prepare'})).releaseToken,'2')
 assert.equal((await f.invoke('iosSetup',win,{action:'release',token:'2'})).phase,'ready')
 await f.invoke('nativeMirrorOpen',win)
 assert.equal(f.nativeMirrors.list()[0].state,'running')
 assert.equal(f.nativeMirrors.list()[0].videoMode,'screenshot')
 assert.equal(f.windows.length,1)
 await f.nativeMirrors.dispose()
})

test('late authorization prepares the bound Runner before retrying retained cleanup', async () => {
 const f=fixture({
   offerStalledIos:async()=>!timedOut,
   iosSetup:async(_udid,action,_signal,options)=>{
     if(action.action==='release'){
       timedOut=true
       return {phase:'error',error:'start-timeout',resumeWithScreenshots:true}
     }
     assert.equal(action.action,'prepare')
     assert.equal(options.useDeviceBinding,true)
     replacementOnline=true
     return {phase:'ready'}
   },
 })
 let timedOut=false,replacementOnline=false
 const phone=usbIphone('01234567')
 await f.nativeMirrors.start(phone)
 const win=f.windows[0]
 await f.invoke('nativeMirrorOpen',win)
 const old=f.backends[0]
 old.closingSession=()=>({runnerId:'old-runner',sessionId:'old-session'})
 old.close=async()=>{if(!replacementOnline)throw Error('service unavailable')}
 old.state('disconnected')
 await assert.rejects(f.invoke('nativeMirrorOpen',win))
 assert.equal((await f.invoke('iosSetup',win,{action:'release',token:'offer'})).error,'start-timeout')
 assert.equal((await f.invoke('iosSetup',win,{action:'prepare'})).phase,'ready')
 await f.invoke('nativeMirrorOpen',win)
 assert.equal(f.nativeMirrors.list()[0].state,'running')
 assert.equal(f.nativeMirrors.list()[0].videoMode,'screenshot')
 await f.nativeMirrors.dispose()
})

for (const phone of [target(), usbIphone('01234567')]) test(`${phone.platform} drops late IME commits from an unfocused view`, async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(phone)
  const win = f.windows[0], sender = win.mirrorView.webContents
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0]
  if (phone.platform === 'ios') {
    backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation: 0 })
    await f.invoke('nativeMirrorAck', win, 1, 'png')
  }
  const input = { type: 'text', composition: true, display: androidDisplay }
  sender.isFocused = () => false
  await f.invoke('nativeMirrorInput', win, { ...input, text: 'tou' })
  sender.isFocused = () => true
  await f.invoke('nativeMirrorInput', win, { ...input, text: '投' })
  assert.deepEqual(backend.inputs.map(item => item.text), ['投'])
  await assert.rejects(f.invoke('nativeMirrorInput', win, { ...input, text: 'a', paste: true }), /Invalid composition/)
})

for (const phone of [target(), usbIphone('01234567')]) test(`${phone.platform} paste expires before dispatch and only records a confirmed placeholder`, async t => {
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start(phone)
  const win = f.windows[0], sender = win.mirrorView.webContents
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0]
  const ios = phone.platform === 'ios'
  if (ios) {
    backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation: 0 })
    await f.invoke('nativeMirrorAck', win, 1, 'png')
  }
  let focused = true, interrupt
  sender.isFocused = () => focused
  const text = 'Paste-marker\r\n粘贴标记🚀'
  const paste = () => f.invoke('nativeMirrorInput', win, { type: 'text', text, paste: true, display: androidDisplay })
  const send = backend.input.bind(backend)
  backend.input = async (input, display, accepted, guard) => {
    await interrupt?.()
    if (!ios) return send(input, display, undefined, guard)
    if (!guard()) return
    backend.inputs.push(input)
    accepted()
  }
  f.recorder.start(phone.key)
  f.reportActions.start(sender, () => true)
  focused = false
  await paste()
  focused = true
  interrupt = () => { focused = false; sender.emit('blur'); focused = true }
  await paste()
  interrupt = () => f.invoke('nativeMirrorInput', win, { type: 'cancelPaste' })
  await paste()
  assert.equal(backend.inputs.length, 0)
  assert.equal(f.recorder.status.count, 0)
  assert.deepEqual(f.reportActions.snapshot(sender).steps, [])
  interrupt = undefined
  await paste()
  assert.deepEqual(backend.inputs.map(i => i.text), [text])
  const report = f.reportActions.snapshot(sender), recording = f.recorder.finish()
  assert.deepEqual(report.steps.map(step => step.kind), ['input'])
  assert.deepEqual(recording.script.steps, [{ action: 'type', variable: 'input1' }])
  assert.doesNotMatch(JSON.stringify({ report, recording }), /Paste-marker|粘贴标记|🚀/)
  interrupt = () => { backend.state('disconnected'); backend.state('connected') }
  await paste()
  assert.equal(backend.inputs.length, 1)
})

test('mirror recording only includes confirmed GUI events on the chosen phone and hides typed content', async () => {
  const f = fixture()
  for (const name of ['a','b']) {
    await f.nativeMirrors.start(target(name))
    await f.invoke('nativeMirrorOpen', f.windows.at(-1))
  }
  const display={width:240,height:400,rotation:0,geometryEpoch:1}
  const send=(input, index=0)=>f.invoke('nativeMirrorInput', f.windows[index], {display,...input})
  const touch=(action,x=.2,y=.4)=>send({type:'touch',action,x,y})
  const sender = f.windows[0].mirrorView.webContents
  f.reportActions.start(sender, () => true)
  f.recorder.start(target().key)
  await send({type:'key',keyCode:3},1)
  await touch('down')
  await touch('cancel')
  await touch('down')
  await touch('up')
  await send({type:'text',text:'PRIVATE'})
  await send({type:'text',text:'DATA'})
  await send({type:'key',keyCode:66})
  await touch('down')
  await touch('move',.3,.5)
  await touch('up',.9,.7)
  await send({type:'scroll',x:.4,y:.7,dx:0,dy:-.5})
  await send({type:'key',keyCode:4})
  await send({type:'key',keyCode:26})
  f.backends[0].input=async()=>{throw Error('Rejected')}
  await assert.rejects(send({type:'key',keyCode:3}),/Rejected/)
  const report = f.reportActions.snapshot(sender)
  assert.deepEqual(report.steps.map(s => s.kind), ['tap', 'input', 'keys', 'swipe', 'scroll', 'back', 'power'])
  assert.deepEqual(report.steps[3].geometry, [20, 40, 30, 50])
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|DATA|android:/)
  f.backends[0].state('disconnected')
  assert.equal(f.reportActions.snapshot(sender), undefined)
  const { script, skipped }=f.recorder.finish()
  assert.equal(skipped,2)
  assert.deepEqual(script.steps.map(s=>s.action),['tap','type','key','swipe','scroll','back'])
  assert.equal(script.steps[0].orientation,'portrait')
  assert.equal(script.steps[1].variable,'input1')
  assert.equal(script.steps[2].key,'enter')
  assert.equal(script.steps[3].toX,.3)
  assert.equal(script.steps[3].toY,.5)
  assert.doesNotMatch(JSON.stringify(script),/PRIVATE|DATA|android:/)
  await f.nativeMirrors.dispose()
})
