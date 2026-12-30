const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const load=require('./helpers/load-automation.cjs')
const target={key:'android:a',platform:'android',name:'Test device'}
const ctx=(clientId='a')=>({clientId,deadline:Date.now()+1000,signal:new AbortController().signal})
function fixture(device = target, inputRevision, paintedEpoch = device.platform === 'android' ? () => 1 : undefined, mocks){
 const {AutomationController}=load('src/main/automation/controller.ts', mocks);const handlers=new Map(),windows=[],calls=[];let controller
 controller=new AutomationController({instanceId:'instance',ipc:{handle:(n,f)=>handlers.set(n,f)},discover:async()=>({targets:[device],errors:[]}),open:async(t,gui)=>{
   const win=new EventEmitter();win.webContents=Object.assign(new EventEmitter(),{mainFrame:{},isDestroyed:()=>!!win.destroyed,send:(_n,r)=>{if(win.meta)queueMicrotask(()=>handlers.get('automationFrameResult')({sender:win.webContents,senderFrame:win.webContents.mainFrame},r.requestId,{ok:true,metadata:win.meta,...(r.method==='capture'?{png:png(win.meta)}:{})}))}})
   win.hide=()=>{win.hidden=true};win.show=()=>{win.hidden=false};win.focus=()=>{};win.isDestroyed=()=>!!win.destroyed
   const hasPaintedDisplay = display => !!display.geometryEpoch && display.geometryEpoch === paintedEpoch?.()
   win.hook=controller.attach({target:t,window:win,mirrorId:"test",gui,inputRevision,hasPaintedDisplay,close:async()=>{win.destroyed=true;win.hook.closed()}});windows.push(win)
 },input:()=>({touch:async phase=>{calls.push(phase)},text:async()=>{},key:async()=>{},scroll:async()=>{}})})
 function present(win,sequence=1,rotation=0){win.meta={sequence,width:2,height:3,capturedAt:Date.now(),rotation,generation:1,geometryEpoch:paintedEpoch?.()};handlers.get('automationFrameState')({sender:win.webContents,senderFrame:win.webContents.mainFrame},{state:'presented',metadata:win.meta})}
 function report(win,state){handlers.get('automationFrameState')({sender:win.webContents,senderFrame:win.webContents.mainFrame},{state})}
 return {controller,windows,present,calls,report,handlers}
}
for (const method of ['video', 'camera']) test(method + ' follows rotation but cannot follow a new connection, document or GUI owner', async () => {
  for (const change of ['generation', 'reconnect', 'document', 'closed']) {
    const device = { ...target, connectionGeneration: 5 }
    const f = fixture(device)
    await f.controller.start(device.key, ctx())
    const win = f.windows[0], sender = win.webContents
    const pin = () => f.controller.videoColumn(device.key, 'test', method)
    f.present(win)
    assert.equal(pin(), undefined)
    win.hook.guiOpened()
    assert.equal(f.controller.videoColumn(device.key, 'other'), undefined)
    const column = pin()
    const signal = new AbortController().signal
    let size = 360 * 640 * 4
    sender.send = (name, request) => {
      assert.equal(name, 'automationFrameRequest')
      assert.equal(request.method, method)
      f.handlers.get('automationFrameResult')({ sender, senderFrame: sender.mainFrame }, request.requestId,
        { ok: true, metadata: win.meta, rgba: new Uint8Array(size) })
    }
    assert.equal((await column.read(signal)).length, size)
    f.report(win, 'starting')
    assert.equal(await column.read(signal), null)
    f.present(win, 2, 90)
    assert.equal((await column.read(signal)).length, size)
    size++
    await assert.rejects(column.read(signal), { code: 'INTERNAL' })
    size--
    const pending = column.read(signal)
    if (change === 'generation') device.connectionGeneration++
    if (change === 'closed') win.hook.closeRequested()
    if (change === 'document') sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    if (change === 'reconnect') { win.hook.state('disconnected'); win.hook.state('connected') }
    f.present(win, 3)
    assert.equal(await pending, null, change)
    assert.equal(column.current(), false)
    assert.equal(await column.read(signal), null)
  }
})
function png(meta){const b=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.write('IHDR',12);b.writeUInt32BE(meta.width,16);b.writeUInt32BE(meta.height,20);return b}
test('controller shares GUI and automation ownership and only a presentation makes a session running',async()=>{
 const f=fixture();const a=await f.controller.start(target.key,ctx());const b=await f.controller.start(target.key,ctx('b'))
 assert.equal(a.state,'starting');assert.equal(a.sessionId,b.sessionId);assert.equal(f.windows.length,1)
 const win=f.windows[0];win.hook.state('connected');assert.equal(f.controller.sessions.get(a.sessionId).state,'starting')
 f.present(win);assert.equal(f.controller.sessions.get(a.sessionId).state,'running')
 win.hook.guiOpened();assert.equal(win.hook.closeRequested(),true);assert.equal(win.hidden,true)
 await f.controller.sessions.release(a.sessionId,a.leaseId,ctx());assert.equal(win.destroyed,undefined)
 await f.controller.sessions.release(b.sessionId,b.leaseId,ctx('b'));assert.equal(win.destroyed,true)
})
test('a GUI release retires its dialogs even when a lease keeps the same view alive', async () => {
  const f = fixture()
  const lease = await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  win.hook.guiOpened()
  const first = win.hook.guiSignal
  win.hide()
  win.hook.guiOpened(false)
  assert.equal(win.hook.guiSignal, first)
  assert.equal(first.aborted, false)
  assert.equal(win.hook.closeRequested(), true)
  assert.equal(first.aborted, true)
  assert.equal(win.destroyed, undefined)
  win.hook.guiOpened()
  assert.equal(win.hook.guiSignal.aborted, false)
  assert.notEqual(win.hook.guiSignal, first)
  win.hook.closeRequested()
  await f.controller.sessions.release(lease.sessionId, lease.leaseId, ctx())
  assert.equal(win.destroyed, true)
})

test('activity links only desktop-validated input to the matching capture across session changes', async () => {
  const { trackAutomation } = load('src/main/automation/phoneClients.ts')
  const { registerSessionOperations } = load('src/main/automation/sessionOperations.ts')
  const { controller, windows, present, calls } = fixture()
  const handlers = new Map()
  registerSessionOperations({ register: (name, handler) => handlers.set(name, handler) }, controller)
  const tracked = trackAutomation(async ({ operation, params }, context) => {
    try { return { ok: true, data: await handlers.get(operation)(params, context) } }
    catch (error) { return { ok: false, error } }
  }, controller.sessions)
  const run = async (operation, params, client) => {
    const result = await tracked.dispatch({ operation, params }, ctx(client))
    return { ...result, row: tracked.activity[0] }
  }
  const first = await run('sessions.start', { device: target.key })
  assert.equal(first.row.basis, 'session')
  present(windows[0])
  const capture = await run('screen.capture', { session: first.data.sessionId })
  assert.equal(capture.row.basis, 'frame')
  assert.equal(capture.row.receipt, 'read')
  assert.match(capture.row.frame, /^[0-9a-f]{12}$/)
  const tap = { session: first.data.sessionId, x: 1, y: 1, frame: capture.data.frame.frameId }
  const denied = await run('input.tap', tap, 'other')
  assert.equal(denied.row.receipt, 'denied')
  assert.equal(denied.row.basis, undefined)
  assert.equal(denied.row.frame, undefined)
  const sent = await run('input.tap', tap)
  assert.equal(sent.row.receipt, 'delivered')
  assert.equal(sent.row.basis, 'validated-frame')
  assert.equal(sent.row.frame, capture.row.frame)
  assert.equal(sent.row.device, first.row.device)
  const release = await run('sessions.release', { lease: first.data.leaseId })
  assert.equal(release.row.session, first.row.session)
  assert.equal(release.row.device, first.row.device)
  const next = await run('sessions.start', { device: target.key })
  present(windows[1])
  const expired = await run('input.tap', { ...tap, session: next.data.sessionId })
  assert.equal(expired.row.code, 'INVALID_ARGUMENT')
  assert.equal(expired.row.basis, undefined)
  assert.equal(expired.row.frame, undefined)
  assert.equal(expired.row.session, next.row.session)
  assert.notEqual(next.row.session, first.row.session)
  assert.equal(next.row.device, first.row.device)
  assert.deepEqual(calls, ['down', 'up'])
  const history = JSON.stringify(tracked.activity)
  for (const value of [target.name, target.key, tap.frame, tap.session, first.data.leaseId, next.data.sessionId])
    assert.ok(!history.includes(value))
})
test('capture uses rendered bytes and input needs a lease and a current frame reference',async()=>{
 const f=fixture();const a=await f.controller.start(target.key,ctx());f.present(f.windows[0])
 const capture=await f.controller.capture(a.sessionId,{},ctx());assert.equal(capture.bytes.length,24)
 await assert.rejects(f.controller.input(a.sessionId,{type:'tap',x:1,y:1},capture.frame.frameId,ctx('other')),{code:'UNAUTHORIZED'})
 const action=await f.controller.input(a.sessionId,{type:'tap',x:1,y:1},capture.frame.frameId,ctx());assert.deepEqual(f.calls,['down','up'])
 await assert.rejects(f.controller.capture(a.sessionId,{afterAction:action.observationToken},{...ctx(),deadline:Date.now()+30}),{code:'TIMEOUT'})
 f.present(f.windows[0],2);const next=await f.controller.capture(a.sessionId,{afterAction:action.observationToken},ctx());assert.equal(next.frame.sequence,2)
})
test('a queued Android action cannot inherit a replacement canvas at the same size', async () => {
  let epoch = 1
  const f = fixture(target, undefined, () => epoch)
  const { sessionId } = await f.controller.start(target.key, ctx())
  const win = f.windows[0], blocked = Promise.withResolvers()
  f.present(win)
  const { frame } = await f.controller.capture(sessionId, {}, ctx())
  const ahead = f.controller.queue.automatic(target.key, ctx(), () => blocked.promise)
  const press = f.controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, frame.frameId, ctx())
  epoch++
  const capture = f.controller.capture(sessionId, { allowStale: true }, ctx())
  f.present(win, 2)
  blocked.resolve()
  await ahead
  await assert.rejects(press, { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.deepEqual(f.calls, [])
  const { frame: current } = await capture
  assert.equal(current.geometryEpoch, epoch)
  await f.controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, current.frameId, ctx())
  assert.deepEqual(f.calls, ['down', 'up'])
})
test('comparison waits for a newer presentation on the selected GUI document without acquiring input', async () => {
  const f = fixture()
  const { sessionId } = await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  f.present(win)
  const read = (id = 'test', context = ctx()) => f.controller.compare(target.key, id, context)
  await assert.rejects(read(), { code: 'NOT_FOUND' })
  win.hook.guiOpened()
  await assert.rejects(read('another'), { code: 'NOT_FOUND' })
  await assert.rejects(read('test', { ...ctx(), deadline: Date.now() + 35 }), { code: 'TIMEOUT' })
  const pending = read()
  setImmediate(() => f.present(win, 2, 90))
  const { metadata, png } = await pending
  assert.equal(metadata.sequence, 2)
  assert.equal(metadata.rotation, 90)
  assert.equal(png.length, 24)
  assert.deepEqual(f.calls, [])
  assert.equal(f.controller.sessions.get(sessionId).state, 'running')
  assert.deepEqual(f.controller.sessions.leases('desktop-comparison'), [])
  const reset = read()
  setImmediate(() => { f.report(win, 'starting'); f.present(win, 3) })
  await assert.rejects(reset, { code: 'NOT_FOUND' })
  const gone = read()
  setImmediate(() => win.hook.closeRequested())
  await assert.rejects(gone, { code: 'NOT_FOUND' })
})

test('comparison cancels individual and outstanding reads and never reuses a late image', async () => {
  const { MirrorComparison } = load('src/main/automation/comparison.ts')
  const signals = []
  const comparison = new MirrorComparison({
    async compare(_key, _id, { signal }) {
      signals.push(signal)
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
      return { png: Buffer.alloc(24) }
    },
  })
  const capture = requestId => comparison.handle({ command: 'capture', deviceKey: 'a', mirrorId: 'test', requestId })
  const first = capture('1'), second = capture('2'), third = capture('3')
  assert.equal((await capture('1')).status, 'unavailable')
  assert.equal((await capture('4')).status, 'unavailable')
  await comparison.handle({ command: 'cancel', requestId: '2' })
  assert.deepEqual(await second, { status: 'cancelled' })
  assert.deepEqual(signals.map(s => s.aborted), [false, true, false])
  comparison.reset()
  assert.deepEqual(await Promise.all([first, third]), [{ status: 'cancelled' }, { status: 'cancelled' }])
})

test('sync taps claim only an existing GUI and stop on manual input or a new display epoch', async () => {
  let epoch = 1
  const f = fixture(target, undefined, () => epoch)
  const owner = await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  const client = 'phone.workflow.' + require('node:crypto').randomUUID()
  const claim = () => f.controller.claimTap({ key: target.key, id: 'test' }, { clientId: client }, () => ({
    current: () => true, read: async () => ({}),
  }))
  f.present(win)
  assert.equal(claim(), 'disconnected')
  win.hook.guiOpened()
  assert.equal(claim(), 'busy')
  await f.controller.sessions.release(owner.sessionId, owner.leaseId, ctx())
  const link = claim()
  assert.equal(link.invalid(), undefined)
  await assert.rejects(f.controller.start(target.key, ctx()), { code: 'BUSY' })
  const shot = link.capture(ctx(client))
  setImmediate(() => f.present(win, 2))
  const { frame } = await shot
  const gate = Promise.withResolvers()
  const ahead = f.controller.queue.automatic(target.key, ctx(client), () => gate.promise)
  const queued = link.tap({ x: 1, y: 1 }, frame, ctx(client), {
    check() {}, dispatch: assert.fail, touchSize: { width: 2, height: 3 },
  })
  await assert.rejects(win.hook.input('down', async () => {}), { code: 'BUSY' })
  gate.resolve()
  await ahead
  await assert.rejects(queued, { code: 'CANCELLED' })
  assert.equal(link.invalid(), 'taken')
  link.release()
  const next = claim()
  epoch++
  assert.equal(next.invalid(), 'geometry')
  next.release()
  assert.deepEqual(f.calls, [])
  assert.equal(f.controller.sessions.hasLeases(owner.sessionId), false)
  assert.equal(f.windows.length, 1)
  assert.equal(win.destroyed, undefined)
})

test('checkpoint anchors require continuous ownership and the same painted geometry across both layout reads', async () => {
  const device = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 6 }
  let epoch = 1
  const f = fixture(device, undefined, () => epoch)
  let current = { ...device }
  f.controller.options.current = () => current
  const client = 'phone.workflow.' + require('node:crypto').randomUUID()
  const { sessionId, leaseId } = await f.controller.start(target.key, ctx(client))
  const win = f.windows[0]
  const pin = () => f.controller.checkpointPin(sessionId, ctx(client))
  assert.equal(pin(), undefined)
  f.present(win)
  assert.throws(() => f.controller.checkpointPin(sessionId, ctx('another')), { code: 'UNAUTHORIZED' })
  const first = pin()
  assert.equal(first(win.meta), false)
  f.present(win, 2)
  assert.equal(first(win.meta), true)
  current = { ...device, androidAttachment: 7 }
  assert.equal(first(win.meta), false)
  assert.equal(pin(), undefined)
  current = { ...device }
  device.androidAttachment++
  assert.equal(first(win.meta), false)
  assert.equal(pin(), undefined)
  device.androidAttachment--
  for (const patch of [{ generation: 2 }, { rotation: 180 }, { geometryEpoch: 2 }, { width: 3 }])
    assert.equal(first({ ...win.meta, ...patch }), false)
  const shot = win.meta
  f.present(win, 3, 180)
  f.present(win, 4, 0)
  assert.equal(first(shot), false)
  const second = pin()
  f.present(win, 5)
  epoch++
  assert.equal(second(win.meta), false)
  f.present(win, 6)
  const third = pin()
  f.present(win, 7)
  f.report(win, 'starting')
  f.present(win, 8)
  assert.equal(third(win.meta), false)
  const last = pin()
  f.present(win, 9)
  f.controller.sessions.manualInput(target.key)
  assert.equal(last(win.meta), false)
  await f.controller.sessions.release(sessionId, leaseId, ctx(client))
})

test('page reads pin the existing workflow lease and painted target without opening or discovering a device', async () => {
  const { pageConnection } = load('src/common/automation/pageMap.ts')
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 6 }
  const f = fixture(phone)
  const { controller } = f
  let current = { ...phone }
  controller.options.current = () => current
  const owner = { ...ctx('local-runner'), clientRole: 'workflow' }
  const { sessionId, leaseId } = await controller.start(phone.key, owner)
  controller.options.discover = controller.options.open = assert.fail
  let pending, bound
  const calls = []
  const reader = (context = owner) => controller.pageReader(sessionId, context, selected => {
    bound = selected
    return {
      current: () => true,
      async read(op, c) {
        assert.equal(c.deadline, owner.deadline)
        assert.equal(c.clientId, owner.clientId)
        c.checkWorkflowTarget()
        calls.push([op, selected.androidAttachment])
        return pending?.promise ?? op
      },
    }
  })
  assert.equal(reader(), undefined)
  const win = f.windows[0]
  f.present(win)
  assert.equal(controller.sessions.hasGui(sessionId), false)
  assert.equal(reader(ctx()), undefined)
  assert.throws(() => reader({ ...owner, clientId: 'other' }), { code: 'UNAUTHORIZED' })
  const first = reader()
  assert.notEqual(bound, phone)
  assert.equal(first.connection, pageConnection([phone], phone.key))
  assert.equal(await first.top(owner.signal), 'apps.top')
  current = { ...phone, androidAttachment: 7 }
  await assert.rejects(first.read(owner.signal), { code: 'NOT_FOUND' })
  assert.equal(reader(), undefined)
  current = { ...phone }
  assert.equal(first.current(), false)
  pending = Promise.withResolvers()
  const second = reader()
  const read = second.read(owner.signal)
  phone.androidAttachment++
  assert.equal(bound.androidAttachment, 6)
  pending.resolve('obsolete hierarchy')
  await assert.rejects(read, { code: 'NOT_FOUND' })
  phone.androidAttachment--
  const third = reader()
  f.report(win, 'starting')
  f.present(win, 2)
  await assert.rejects(third.top(owner.signal), { code: 'NOT_FOUND' })
  assert.deepEqual(calls, [['apps.top', 6], ['layout.dump', 6]])
  await controller.sessions.release(sessionId, leaseId, owner)
})

test('lease release, manual takeover and cancellation retire an in-flight page read', async () => {
  for (const cause of ['release', 'manual', 'stop', 'sample']) {
    const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 6 }
    const f = fixture(phone)
    const { controller } = f
    const stop = new AbortController(), sample = new AbortController()
    const owner = { ...ctx('local-runner'), signal: stop.signal, clientRole: 'workflow' }
    const { sessionId, leaseId } = await controller.start(phone.key, owner)
    f.present(f.windows[0])
    f.windows[0].hook.guiOpened()
    const gate = Promise.withResolvers()
    let signal
    const reader = controller.pageReader(sessionId, owner, () => ({
      current: () => true,
      read(_op, c) { signal = c.signal; return gate.promise },
    }))
    const result = reader.read(sample.signal)
    if (cause === 'release') {
      await controller.sessions.release(sessionId, leaseId, owner)
      assert.notEqual((await controller.start(phone.key, owner)).leaseId, leaseId)
    } else if (cause === 'manual') controller.sessions.manualInput(phone.key)
    else if (cause === 'stop') stop.abort()
    else sample.abort()
    assert.equal(signal.aborted, true)
    gate.resolve('obsolete layout')
    await assert.rejects(result, { code: cause === 'release' ? 'UNAUTHORIZED' : 'CANCELLED' })
    assert.equal(reader.current(), false)
    await controller.sessions.terminate(sessionId)
  }
})

function pageRuntime(f, getCurrentDevice, adapters) {
  f.controller.options.current = getCurrentDevice
  const { createAutomationRuntime } = load('src/main/automation/runtime.ts', {
    electron: { ipcMain: { handle() {} } },
    './controller': { AutomationController: class { constructor() { return f.controller } } },
    '../window/mergedMirrors': {}, '../window/main': {},
    '../window/nativeMirror': { nativeMirrors: { setAutomationHooks() {} } },
    '../window/screencast': { setAutomationHooks() {} },
    '../lib/devices': { getDevices: assert.fail, getCurrentDevice },
    './adapters/iosTools': { createIosTools: () => ({ tools: {} }) },
    './adapters/webTools': { harmonyWebTools: {} },
    './adapters/usbPorts': { createUsbPorts: () => ({ tools: {} }) },
    './adapters/androidTools': { androidTools: {} },
    '../lib/hdc': {}, '../lib/hdc/port': {}, '../lib/hdc/hilog': {}, '../lib/hdc/uitest': {},
    '../lib/hdc/base': {}, '../lib/hdc/bundle': {}, '../lib/hdc/screencastInput': {},
    '../lib/hdc/captureSessions': { setCaptureInputGate() {} },
    ...adapters,
  })
  return createAutomationRuntime('fixture', 'test')
}

test('runtime page handlers borrow the original Android attachment and invalidate a cached page before a GUI tap', async () => {
  const { RecordingLayouts } = load('src/main/automation/recordingLayout.ts')
  const { pageConnection } = load('src/common/automation/pageMap.ts')
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 6 }
  const f = fixture(phone)
  let current = { ...phone }
  const reads = []
  const runtime = pageRuntime(f, () => current, {
    './adapters/androidTools': { androidTools: {
      async 'apps.top'(_params, _c, selected) {
        reads.push(['top', selected.androidAttachment])
        return { name: 'org.example' }
      },
      async 'layout.dump'(params, _c, selected) {
        assert.deepEqual(params, { device: phone.key, withDisplay: true })
        reads.push(['layout', selected.androidAttachment])
        return {
          artifact: { mimeType: 'application/xml', width: 2, height: 3 },
          bytes: Buffer.from('<hierarchy rotation="0"><node package="org.example" class="Button" text="Next" bounds="[0,0][2,3]"/></hierarchy>'),
        }
      },
    } },
  })
  const owner = { ...ctx('local-runner'), clientRole: 'workflow' }
  const { sessionId, leaseId } = await f.controller.start(phone.key, owner)
  f.present(f.windows[0])
  const reader = runtime.pageReader(sessionId, owner)
  await reader.top(owner.signal)
  await reader.read(owner.signal)
  assert.deepEqual(reads.splice(0), [['top', 6], ['layout', 6]])
  f.windows[0].hook.guiOpened()
  await f.controller.sessions.release(sessionId, leaseId, owner)
  const grant = { app: 'org.example', platform: 'android', device: phone.key, connection: pageConnection([phone], phone.key) }
  const layouts = new RecordingLayouts(phone.key, runtime.recordingSource, false, grant)
  await layouts.refresh()
  assert.deepEqual(reads, [['top', 6], ['layout', 6], ['top', 6]])
  current = { ...phone, androidAttachment: 7 }
  const layout = layouts.take()
  assert.ok(layout.page.sample.key)
  assert.equal(layout.target(0.5, 0.5, f.windows[0].meta), undefined)
  layouts.afterAction(0, layout.page)
  assert.deepEqual(layouts.releasePageMap().pairs.get(0), { before: { missing: 'changed' } })
  assert.equal(runtime.recordingSource(phone.key).current(), true)
  await f.controller.sessions.terminate(sessionId)
})

test('a replaced Harmony route or iOS USB connection cannot supply a workflow page', async () => {
  for (const platform of ['harmony', 'ios']) {
    const phone = { platform, key: platform === 'ios' ? 'ios:abcd1234' : 'abcd1234', connectionId: 'abcd1234',
      connectionGeneration: 2, transport: 'usb', state: 'ready' }
    const revision = Symbol()
    const f = fixture(phone, () => revision)
    const hdc = new AbortController()
    let iosCurrent = true
    const calls = []
    const runtime = pageRuntime(f, () => phone, {
      '../lib/hdc/base': { bindHdcRoute(key, generation) {
        assert.deepEqual([key, generation], [phone.key, 2])
        return { signal: hdc.signal, assertCurrent() { hdc.signal.throwIfAborted() } }
      } },
      '../lib/hdc/bundle': { getTopBundle: async () => { calls.push('harmony'); return { name: 'org.example' } } },
      '../lib/devices/ios-usbmux': { async isCurrentIos(key, generation) {
        assert.deepEqual([key, generation], [phone.key, 2])
        return iosCurrent
      } },
      './adapters/iosTools': { createIosTools: () => ({ tools: {
        async 'apps.top'() { calls.push('ios'); return { name: 'org.example' } },
        async 'layout.dump'() { iosCurrent = false; return 'late' },
      } }) },
    })
    const owner = { ...ctx('local-runner'), clientRole: 'workflow' }
    const { sessionId } = await f.controller.start(phone.key, owner)
    f.present(f.windows[0])
    const reader = runtime.pageReader(sessionId, owner)
    assert.deepEqual(await reader.top(owner.signal), { name: 'org.example' })
    hdc.abort()
    await assert.rejects(reader.read(owner.signal), { code: 'NOT_FOUND' })
    assert.equal(reader.current(), false)
    iosCurrent = true
    await assert.rejects(reader.top(owner.signal), { code: 'NOT_FOUND' })
    assert.deepEqual(calls, [platform])
    await f.controller.sessions.terminate(sessionId)
  }
})

test('checkpoint requires the same workflow lease and a post-step frame, including on a hidden mirror', async () => {
  const f = fixture()
  const client = 'phone.workflow.' + require('node:crypto').randomUUID()
  const { sessionId, leaseId } = await f.controller.start(target.key, ctx(client))
  const win = f.windows[0]
  f.present(win)
  assert.throws(() => f.controller.checkpoint(sessionId, ctx('another')), { code: 'UNAUTHORIZED' })
  const pending = f.controller.checkpoint(sessionId, ctx(client))
  setImmediate(() => f.present(win, 2))
  assert.equal((await pending).metadata.sequence, 2)
  const reset = f.controller.checkpoint(sessionId, ctx(client))
  setImmediate(() => { f.report(win, 'starting'); f.present(win, 3) })
  await assert.rejects(reset, { code: 'UNAVAILABLE', message: 'Mirror reset' })
  await assert.rejects(f.controller.checkpoint(sessionId, { ...ctx(client), deadline: Date.now() + 40 }), { code: 'TIMEOUT' })
  const interrupted = f.controller.checkpoint(sessionId, ctx(client))
  await new Promise(setImmediate) // Cancel while waiting for the next presentation.
  f.controller.sessions.manualInput(target.key)
  await assert.rejects(interrupted, { code: 'CANCELLED' })
  assert.deepEqual(f.calls, [])
  await f.controller.sessions.release(sessionId, leaseId, ctx(client))
  assert.equal(win.destroyed, true)
})

test('tap preflight only reports the orientation of a current GUI presentation', async () => {
  let epoch = 1
  const f = fixture(target, undefined, () => epoch)
  const read = () => f.controller.mirrorOrientation(target.key)
  assert.equal(read(), undefined)
  assert.equal(f.windows.length, 0)
  await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  f.present(win)
  assert.equal(read(), undefined)
  win.hook.guiOpened()
  assert.equal(read(), 'portrait')
  epoch++
  assert.equal(read(), undefined)
  f.present(win, 2)
  f.report(win, 'starting')
  assert.equal(read(), undefined)
  f.present(win, 3)
  win.hook.state('disconnected')
  assert.equal(read(), undefined)
  assert.deepEqual(f.calls, [])
})

test('recording layout ownership follows the visible GUI, connection and painted display', async () => {
  let epoch = 1
  const f = fixture(target, undefined, () => epoch)
  const first = await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  const source = () => f.controller.recordingDisplay(target.key)
  assert.equal(source(), undefined)
  f.present(win)
  assert.equal(source(), undefined, 'no GUI owner')
  win.hook.guiOpened()
  const original = source()
  assert.equal(original.current(), true)
  assert.equal(original.geometryEpoch, 1)
  assert.equal(f.controller.recordingDisplay('android:another'), undefined)
  epoch++
  assert.equal(original.current(), false, 'new transport geometry')
  assert.equal(source(), undefined, 'the old canvas must not inherit the new epoch')
  f.present(win, 2)
  const beforeTurn = source()
  f.present(win, 3, 180)
  f.present(win, 4, 0)
  assert.equal(beforeTurn.current(), false, 'a turn and return is still a new display')
  const beforeReset = source()
  f.report(win, 'starting')
  assert.equal(source(), undefined)
  f.present(win, 5)
  assert.equal(beforeReset.current(), false)
  const beforeDisconnect = source()
  win.hook.state('disconnected')
  assert.equal(beforeDisconnect.current(), false)
  await f.controller.sessions.terminate(first.sessionId)
  await f.controller.start(target.key, ctx())
  f.windows[1].hook.guiOpened()
  f.present(f.windows[1])
  assert.equal(source().current(), true)
  assert.equal(beforeDisconnect.current(), false, 'same key, different session')
})

test('other clients cannot leave their typed value in GUI tap recommendations', async () => {
  const { mirrorRecording } = load('src/main/automation/mirrorRecording.ts')
  const { RecordingLayouts } = load('src/main/automation/recordingLayout.ts')
  const f = fixture(target, undefined, () => 1, { './mirrorRecording': { mirrorRecording } })
  const { sessionId } = await f.controller.start(target.key, ctx())
  f.windows[0].hook.guiOpened()
  f.present(f.windows[0])
  const display = { width: 2, height: 3, rotation: 0, geometryEpoch: 1 }
  let reads = 0
  mirrorRecording.start(target.key, 5, new RecordingLayouts(target.key, key => ({
    ...f.controller.recordingDisplay(key),
    platform: 'android',
    read: async () => {
      reads++
      return {
        artifact: { mimeType: 'application/xml', width: 2, height: 3 },
        bytes: Buffer.from('<hierarchy rotation="0"><node class="Button" text="Search for PRIVATE_SAMPLE" bounds="[0,0][2,3]"/></hierarchy>'),
      }
    },
  })))
  await f.controller.input(sessionId, { type: 'text', text: 'private_sample' }, undefined, ctx())
  mirrorRecording.refresh()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 2)
  for (const action of ['down', 'up']) {
    await mirrorRecording.observe(target.key, async () => {}, (r, time, layout) => {
      if (action === 'down') assert.equal(layout.target(0.5, 0.5, display).label, 'Search for PRIVATE_SAMPLE')
      r.native({ type: 'touch', action, display, x: 0.5, y: 0.5 }, time, layout)
    })
  }
  const captured = mirrorRecording.finish()
  assert.deepEqual(captured.suggestions, [])
  assert.deepEqual(captured.script.steps.map(step => step.action), ['tap'])
})

const iphone = { key: 'ios:iphone', platform: 'ios', transport: 'usb', name: 'iPhone' }
test('a mixed iPhone capture invalidates queued input even when the renderer returns to the same orientation', async () => {
  let revision = Symbol()
  const f = fixture(iphone, () => revision)
  const { sessionId } = await f.controller.start(iphone.key, ctx())
  const win = f.windows[0], sent = [], writing = Promise.withResolvers(), reply = Promise.withResolvers()
  f.present(win)
  f.controller.options.perform = async (_source, action, _geometry, _context, checkPresentation) => {
    checkPresentation()
    sent.push(action.text)
    writing.resolve()
    await reply.promise
  }
  const type = text => f.controller.input(sessionId, { type: 'text', text }, undefined, ctx())
  const pending = type('sent')
  await writing.promise
  const rejected = { code: 'UNAVAILABLE', outcome: 'not-started' }
  const earlier = assert.rejects(type('old'), rejected)
  revision = undefined
  const during = assert.rejects(type('during'), rejected)
  revision = Symbol()
  f.present(win, 2)
  reply.resolve()
  assert.ok((await pending).observationToken)
  await Promise.all([earlier, during])
  await type('new')
  assert.deepEqual(sent, ['sent', 'new'])
})

test('iPhone checks the presentation at the WDA write boundary, including keys and gestures', async () => {
  const f = fixture(iphone)
  const { sessionId } = await f.controller.start(iphone.key, ctx())
  const win = f.windows[0]
  const { IosMirror } = require('./helpers/load-ios.cjs')('src/main/lib/devices/ios.ts', { './ios-usbmux': {} })
  const mirror = new IosMirror({ ...iphone, connectionId: 'iphone' })
  mirror.sessionId = 'ours'
  mirror.geometry = { width: 2, height: 3, rotation: 0 }
  f.controller.options.perform = (_source, action, geometry, { signal }, checkPresentation) =>
    mirror.perform(action, geometry, signal, checkPresentation)
  let sequence = 1, writes = 0, rotateBeforeWrite = true, pngOnly = false
  f.present(win, sequence)
  const reset = () => {
    if (!pngOnly) f.report(win, 'starting')
    f.present(win, ++sequence, pngOnly ? 180 : 0)
  }
  mirror.client.request = async (method, path, _body, signal, _timeout, onDispatch) => {
    if (path.endsWith('/wda/screen')) return { value: { screenSize: mirror.geometry } }
    if (path.endsWith('/rotation')) return { value: { z: 0 } }
    assert.equal(method, 'POST')
    // The WDA session queue and the USB connection may both wait after perform().
    await Promise.resolve()
    if (rotateBeforeWrite) reset()
    signal.throwIfAborted()
    onDispatch()
    writes++
    if (!rotateBeforeWrite) reset()
    signal.throwIfAborted()
    return { value: null }
  }
  for (const action of [{ type: 'text', text: 'A' }, { type: 'key', key: 'enter' },
    { type: 'key', key: 'home' }, { type: 'tap', x: 1, y: 1 }]) {
    const { frame } = await f.controller.capture(sessionId, {}, ctx())
    await assert.rejects(f.controller.input(sessionId, action, frame.frameId, ctx()),
      { code: 'UNAVAILABLE', outcome: 'not-started' })
    assert.equal(writes, 0)
  }
  pngOnly = true
  const png = await f.controller.capture(sessionId, {}, ctx())
  await assert.rejects(f.controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, png.frame.frameId, ctx()),
    { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.equal(writes, 0)
  pngOnly = false
  reset()
  rotateBeforeWrite = false
  const { frame } = await f.controller.capture(sessionId, {}, ctx())
  const sent = await f.controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, frame.frameId, ctx())
  assert.ok(sent.observationToken)
  assert.equal(writes, 1)
})

test('a USB iPhone changing video to PNG during a tap keeps the acknowledgement but retires the old frame', async () => {
  const f = fixture(iphone)
  const { sessionId } = await f.controller.start(iphone.key, ctx())
  const win = f.windows[0]
  f.present(win)
  const { frame } = await f.controller.capture(sessionId, {}, ctx())
  const action = { type: 'tap', x: 1, y: 1 }
  let writes = 0
  f.controller.options.perform = async (_source, _action, _geometry, { signal }) => {
    if (++writes > 1) return
    win.meta = undefined
    f.report(win, 'starting')
    setTimeout(() => f.present(win, 2), 20)
    signal.throwIfAborted()
  }
  const sent = f.controller.input(sessionId, action, frame.frameId, ctx())
  const queued = assert.rejects(f.controller.input(sessionId, { type: 'key', key: 'enter' }, undefined, ctx()), { code: 'UNAVAILABLE' })
  const result = await sent
  await queued
  assert.equal(writes, 1)
  await assert.rejects(f.controller.input(sessionId, action, frame.frameId, ctx()), { code: 'INVALID_ARGUMENT' })
  f.present(win, 3)
  const fresh = await f.controller.capture(sessionId, { afterAction: result.observationToken }, ctx())
  await f.controller.input(sessionId, action, fresh.frame.frameId, ctx())
  assert.equal(writes, 2)
})

for (const when of ['before', 'after']) test('a USB iPhone rotates ' + when + ' dispatch while reading metadata', async () => {
  const f = fixture(iphone)
  const { sessionId } = await f.controller.start(iphone.key, ctx())
  const win = f.windows[0]
  f.present(win)
  let writes = 0, reads = 0
  f.controller.options.perform = async () => { writes++ }
  const read = f.controller.bridge.request.bind(f.controller.bridge)
  f.controller.bridge.request = async (...args) => {
    const result = await read(...args)
    if (++reads === (when === 'before' ? 1 : 2)) {
      f.report(win, 'starting')
      setTimeout(() => f.present(win, 2), 15)
    }
    return result
  }
  const input = f.controller.input(sessionId, { type: 'key', key: 'enter' }, undefined, ctx())
  if (when === 'before') {
    await assert.rejects(input, { code: 'UNAVAILABLE' })
    assert.equal(writes, 0)
  } else {
    assert.ok((await input).observationToken)
    assert.equal(writes, 1)
    assert.equal(reads, 3)
  }
})

for (const reset of ['disconnect', 'navigation', 'backend']) test('iPhone still cancels input on ' + reset, async () => {
  const f = fixture(iphone)
  const { sessionId } = await f.controller.start(iphone.key, ctx())
  const win = f.windows[0]
  f.present(win)
  let aborted
  f.controller.options.perform = async (_source, _action, _geometry, { signal }) => {
    if (reset === 'navigation') win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    else if (reset === 'backend') win.hook.state('starting')
    else f.report(win, 'disconnected')
    aborted = signal.aborted
    signal.throwIfAborted()
  }
  await assert.rejects(f.controller.input(sessionId, { type: 'text', text: 'test' }, undefined, ctx()))
  assert.equal(aborted, true)
})

test('disconnect invalidates observations and quarantines pending input',async()=>{
 const f=fixture();const a=await f.controller.start(target.key,ctx());f.present(f.windows[0]);const capture=await f.controller.capture(a.sessionId,{},ctx())
 f.windows[0].hook.state('disconnected')
 await assert.rejects(f.controller.input(a.sessionId,{type:'tap',x:1,y:1},capture.frame.frameId,ctx()),{code:'UNAVAILABLE'})
 assert.equal(f.controller.sessions.get(a.sessionId).state,'disconnected')
})
test('renderer crash invalidates observations immediately and closes its owned backend',async()=>{
 const f=fixture();const a=await f.controller.start(target.key,ctx());f.present(f.windows[0]);f.windows[0].webContents.emit('render-process-gone')
 assert.equal(f.controller.sessions.get(a.sessionId).state,'error')
 await assert.rejects(f.controller.capture(a.sessionId,{},ctx()),{code:'UNAVAILABLE'})
 await new Promise(setImmediate);assert.equal(f.windows[0].destroyed,true)
 assert.equal(f.controller.sessions.get(a.sessionId).state,'stopped')
})
test('window destruction uses captured webContents without reading the destroyed native window',async()=>{
 const f=fixture();const a=await f.controller.start(target.key,ctx());const win=f.windows[0],contents=win.webContents
 Object.defineProperty(win,'webContents',{get(){if(win.destroyed)throw Error('Object has been destroyed');return contents}})
 await f.controller.sessions.release(a.sessionId,a.leaseId,ctx())
 assert.equal(f.controller.sessions.get(a.sessionId).state,'stopped')
})

test('opening an automation mirror claims GUI ownership without revealing a merged source', async () => {
 const f=fixture(), lease=await f.controller.start(target.key,ctx()), win=f.windows[0]
 win.hidden=true;win.isMinimized=()=>false
 let mergedFocus=0
 const merged={isMinimized:()=>false,show:()=>{},focus:()=>{mergedFocus++}}
 const {focusMirror}=load('src/main/window/mirrorLayout.ts',{
  './mergedMirrors':{getMergedMirrorWindow:()=>merged},'./arrangeMirrors':{arrangeMirrors:()=>{}}
 })
 focusMirror(target.key,()=>[{deviceKey:target.key,window:win,claimGui:()=>win.hook.guiOpened(false)}])
 assert.equal(mergedFocus,1);assert.equal(win.hidden,true,'ownership claim must not reveal merged source')
 await f.controller.sessions.release(lease.sessionId,lease.leaseId,ctx())
 assert.equal(win.destroyed,undefined,'GUI retains the backend after the last automation lease')
 assert.equal(win.hook.closeRequested(),false)
 await f.controller.sessions.terminate(lease.sessionId)
 assert.equal(win.destroyed,true)
})

test('transport recovery waits for a fresh presentation and never revives a stopped session',async()=>{
 const f=fixture(),a=await f.controller.start(target.key,ctx()),win=f.windows[0]
 f.present(win);win.hook.state('disconnected');win.hook.state('connected')
 assert.equal(f.controller.sessions.get(a.sessionId).state,'starting')
 f.present(win,2);assert.equal(f.controller.sessions.get(a.sessionId).state,'running')
 win.hook.state('stopping');win.hook.state('connected');f.present(win,3)
 assert.equal(f.controller.sessions.get(a.sessionId).state,'stopping')
 await f.controller.sessions.release(a.sessionId,a.leaseId,ctx())
})

for (const terminal of ['error', 'disconnected', 'stopping']) test(`late renderer restarts cannot override backend ${terminal}`, async () => {
  const f = fixture(), { sessionId } = await f.controller.start(target.key, ctx()), win = f.windows[0]
  f.present(win)
  win.hook.state(terminal)
  f.report(win, 'starting')
  f.present(win, 2)
  assert.equal(f.controller.sessions.get(sessionId).state, terminal)
  f.report(win, 'error')
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  f.report(win, 'starting')
  f.present(win, 3)
  assert.equal(f.controller.sessions.get(sessionId).state, terminal)
  await assert.rejects(f.controller.capture(sessionId, {}, ctx()), { code: 'UNAVAILABLE' })
  if (terminal !== 'stopping') {
    win.hook.state(terminal === 'error' ? 'starting' : 'connected')
    assert.equal(f.controller.sessions.get(sessionId).state, 'starting')
    f.present(win, 4)
    assert.equal((await f.controller.capture(sessionId, {}, ctx())).frame.sequence, 4)
  }
})

test('renderer-only recovery needs a reset, and cannot outlive an identical backend error', async () => {
  const f = fixture(), { sessionId } = await f.controller.start(target.key, ctx()), win = f.windows[0]
  f.present(win)
  f.report(win, 'error')
  f.present(win, 2)
  assert.equal(f.controller.sessions.get(sessionId).state, 'error')
  f.report(win, 'starting')
  f.present(win, 3)
  assert.equal((await f.controller.capture(sessionId, {}, ctx())).frame.sequence, 3)
  f.report(win, 'error')
  win.hook.state('error')
  f.report(win, 'starting')
  f.present(win, 4)
  assert.equal(f.controller.sessions.get(sessionId).state, 'error')
})

for (const state of ['unauthorized', 'offline', 'unavailable']) test(`Android ${state} automation start is rejected before opening a session`, async () => {
 const {AutomationController}=load('src/main/automation/controller.ts')
 let opened=false
 const controller=new AutomationController({instanceId:'test',ipc:{handle(){}},discover:async()=>({targets:[{...target,state}],errors:[]}),open:async()=>{opened=true}})
 await assert.rejects(controller.start(target.key,ctx()),{code:'UNAVAILABLE'})
 assert.equal(opened,false)
})

test('a capture acknowledgement cannot cross a main-frame navigation', async () => {
  const f = fixture()
  const session = await f.controller.start(target.key, ctx())
  const win = f.windows[0]
  f.present(win)
  const send = win.webContents.send
  win.webContents.send = (channel, request) => {
    send(channel, request)
    // Run navigation after the result is delivered but before the awaiting
    // controller resumes and records it in the presentation ledger.
    queueMicrotask(() => win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }))
  }
  await assert.rejects(f.controller.capture(session.sessionId, {}, { ...ctx(), deadline: Date.now() + 50 }), { code: 'TIMEOUT' })
  win.webContents.send = send
  f.present(win, 2)
  assert.equal((await f.controller.capture(session.sessionId, {}, ctx())).frame.sequence, 2)
})

for (const retained of ['other client', 'reacquired lease', 'GUI', 'none']) {
  test(`releasing a lease cancels waiting and queued input with owner: ${retained}`, async () => {
    const f = fixture()
    const a = await f.controller.start(target.key, ctx())
    const win = f.windows[0]
    if (retained === 'GUI') win.hook.guiOpened()
    if (retained === 'other client' || retained === 'reacquired lease') await f.controller.start(target.key, ctx('b'))
    f.present(win)
    const sent = []
    const original = win.webContents.send
    const dispatched = []
    f.controller.options.perform = async (_, action) => { dispatched.push(action.key) }
    win.webContents.send = (_, request) => sent.push(request)
    const press = (key, client) => f.controller.input(a.sessionId, { type: 'key', key }, undefined, ctx(client))
    const pending = Promise.all(['home', 'back'].map(key => assert.rejects(press(key), error =>
      error.code === 'UNAUTHORIZED' || (retained === 'none' && error.code === 'UNAVAILABLE'))))
    await new Promise(setImmediate)
    assert.equal(sent.length, 1)
    await f.controller.sessions.releaseLease(a.leaseId, ctx())
    if (retained === 'reacquired lease') assert.notEqual((await f.controller.start(target.key, ctx())).leaseId, a.leaseId)
    await pending
    assert.deepEqual(dispatched, [])
    assert.equal(sent.length, 1)
    win.webContents.send = original
    if (retained === 'other client' || retained === 'reacquired lease') {
      await press('enter', retained === 'other client' ? 'b' : 'a')
      assert.deepEqual(dispatched, ['enter'])
    } else if (retained === 'GUI') await win.hook.input(undefined, async () => {})
    else assert.equal(win.destroyed, true)
  })
}

test('lease cancellation during a swipe still sends touch up and allows the next client', async () => {
  const f = fixture()
  const a = await f.controller.start(target.key, ctx())
  await f.controller.start(target.key, ctx('b'))
  f.present(f.windows[0])
  const capture = await f.controller.capture(a.sessionId, {}, ctx())
  const pressed = Promise.withResolvers()
  f.controller.options.input = () => ({
    touch: async (phase, _x, _y, signal) => {
      f.calls.push([phase, signal.aborted])
      if (phase === 'down') setImmediate(pressed.resolve)
    },
  })
  const action = f.controller.input(a.sessionId, { type: 'swipe', x: 0, y: 1, toX: 1, toY: 2, durationMs: 500 }, capture.frame.frameId, ctx())
  await pressed.promise
  await f.controller.sessions.releaseLease(a.leaseId, ctx())
  await assert.rejects(action, { code: 'UNAUTHORIZED', outcome: 'unknown' })
  assert.deepEqual(f.calls, [['down', false], ['up', false]])
  await f.controller.input(a.sessionId, { type: 'tap', x: 1, y: 1 }, capture.frame.frameId, ctx('b'))
})

for (const dispatched of [false, true]) {
  test(`Harmony tap lease revoked ${dispatched ? 'after' : 'before'} driver dispatch`, { timeout: 3000 }, async () => {
    const { harmonyInput } = load('src/main/automation/adapters/harmony.ts')
    const device = { key: 'harmony:a', platform: 'harmony', state: 'ready', name: 'Harmony' }
    const f = fixture(device)
    const a = await f.controller.start(device.key, ctx())
    const b = await f.controller.start(device.key, ctx('b'))
    assert.equal(a.sessionId, b.sessionId)
    const win = f.windows[0]
    win.hook.guiOpened()
    f.present(win)
    const { frame } = await f.controller.capture(a.sessionId, {}, ctx())
    const paused = Promise.withResolvers(), resume = Promise.withResolvers()
    const lease = { driver: {
      async touchDown(x, y, onDispatch) {
        if (!dispatched) { paused.resolve(); await resume.promise }
        onDispatch()
        f.calls.push(['down', x, y])
        if (dispatched) { paused.resolve(); await resume.promise }
      },
      async touchUp(x, y, onDispatch) { onDispatch(); f.calls.push(['up', x, y]) },
    } }
    f.controller.options.input = () => harmonyInput(lease, { width: 200, height: 300 }, {
      async key(name) { f.calls.push(name) },
    }, frame)
    const tap = f.controller.input(a.sessionId, { type: 'tap', x: 1, y: 1 }, frame.frameId, ctx())
    await Promise.race([paused.promise, tap])
    const home = () => f.controller.input(b.sessionId, { type: 'key', key: 'home' }, undefined, ctx('b'))
    const gui = () => win.hook.input(undefined, async () => { f.calls.push('gui') })
    try {
      await f.controller.sessions.releaseLease(a.leaseId, ctx())
      if (!dispatched) {
        resume.resolve()
        await assert.rejects(tap, { code: 'UNAUTHORIZED', outcome: 'not-started' })
        assert.deepEqual(f.calls, [])
        await home()
        await gui()
        assert.deepEqual(f.calls, ['home', 'gui'])
      } else {
        await assert.rejects(tap, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown' })
        await assert.rejects(home(), { code: 'UNAVAILABLE' })
        await assert.rejects(gui(), { code: 'UNAVAILABLE' })
        assert.deepEqual(f.calls, [['down', 100, 100], ['up', 100, 100]])
      }
      assert.equal(lease.touch, undefined)
    } finally {
      resume.resolve()
    }
  })
}

test('one workflow at a time owns input, other clients can still read and manual input interrupts further writes',async()=>{
  const owner=ctx('phone.workflow.00000000-0000-4000-8000-000000000001')
  const other=ctx('phone.workflow.00000000-0000-4000-8000-000000000002')
  const f=fixture()
  const interactive=await f.controller.start(target.key,ctx())
  const win=f.windows[0]
  win.hook.guiOpened()
  f.present(win)
  assert.equal(f.controller.sessions.canRecord(target.key),true)
  const script=await f.controller.start(target.key,owner)
  assert.equal(f.controller.sessions.canRecord(target.key),false)
  assert.equal(script.sessionId,interactive.sessionId)
  assert.notEqual(script.leaseId,interactive.leaseId)
  const id=script.sessionId
  await assert.rejects(f.controller.start(target.key,other),{code:'BUSY'})
  const frame=await f.controller.capture(id,{},ctx())
  assert.ok(frame.frame.frameId)
  await assert.rejects(f.controller.input(id,{type:'key',key:'home'},undefined,ctx()),{code:'BUSY'})
  let manual=0
  await win.hook.input(undefined,async()=>manual++)
  assert.equal(manual,1)
  await assert.rejects(f.controller.input(id,{type:'tap',x:1,y:1},frame.frame.frameId,owner),{code:'CANCELLED'})
  assert.deepEqual(f.calls,[])
  await f.controller.sessions.releaseLease(script.leaseId,owner)
  assert.equal(f.controller.sessions.canRecord(target.key),true)
  const next=await f.controller.start(target.key,other)
  await f.controller.sessions.releaseLease(next.leaseId,other)
  await f.controller.input(id,{type:'tap',x:1,y:1},frame.frame.frameId,ctx())
  assert.deepEqual(f.calls,['down','up'])
  assert.equal(win.destroyed,undefined)
})
test('starting a workflow never interrupts a gesture already held by the user',async()=>{
  const f=fixture()
  await f.controller.start(target.key,ctx())
  const win=f.windows[0]
  win.hook.guiOpened()
  f.present(win)
  await win.hook.input('down',async()=>{})
  const script=ctx('phone.workflow.00000000-0000-4000-8000-000000000003')
  await assert.rejects(f.controller.start(target.key,script),{code:'BUSY'})
  await win.hook.input('up',async()=>{})
  const leased=await f.controller.start(target.key,script)
  assert.ok(leased.leaseId)
})

test('a manual takeover cancels a queued script input even if the GUI gesture cannot overlap it',async()=>{
  const f=fixture()
  const script=ctx('phone.workflow.00000000-0000-4000-8000-000000000004')
  const {sessionId,leaseId}=await f.controller.start(target.key,script)
  const win=f.windows[0]
  win.hook.guiOpened()
  f.present(win)
  const frame=await f.controller.capture(sessionId,{},script)
  let manual=0
  const queued=f.controller.input(sessionId,{type:'tap',x:1,y:1},frame.frame.frameId,script)
  await Promise.all([
    assert.rejects(win.hook.input('down',async()=>manual++),{code:'BUSY'}),
    assert.rejects(queued,{code:'CANCELLED'}),
  ])
  assert.equal(manual,0)
  assert.deepEqual(f.calls,[])
  await assert.rejects(f.controller.input(sessionId,{type:'key',key:'home'},undefined,script),{code:'CANCELLED'})
  await f.controller.sessions.releaseLease(leaseId,script)
  await win.hook.input(undefined,async()=>manual++)
  assert.equal(manual,1)
})

test('the workflow lease guards the internal app discovery after a queued launch', async () => {
  const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 73 }
  const f = fixture(phone)
  const script = ctx('phone.workflow.00000000-0000-4000-8000-000000000015')
  const { leaseId } = await f.controller.start(phone.key, script)
  f.present(f.windows[0])
  let discovered = phone
  const writes = []
  const handlers = createDeviceToolHandlers({
    discover: async () => ({ targets: [discovered], errors: [] }),
  }, { 'apps.start': async (_p, _c, selected) => { writes.push(selected) } })
  const launch = () => f.controller.launchApp(phone.key, script, c => handlers['apps.start']({ device: phone.key }, c))
  await launch()
  assert.deepEqual(writes, [phone])
  for (const change of [{ ambiguousIdentity: true }, { androidAttachment: 89 }, { transientIdentity: true }]) {
    const gate = Promise.withResolvers()
    const ahead = f.controller.queue.automatic(phone.key, script, () => gate.promise)
    const pending = launch()
    discovered = { ...phone, ...change }
    gate.resolve()
    await ahead
    await assert.rejects(pending, { code: 'NOT_FOUND', outcome: 'not-started' })
    assert.deepEqual(writes, [phone])
  }
  await f.controller.sessions.releaseLease(leaseId, script)
})

test('a workflow checks the original mirror and latest discovery before queued input or dispatch', async () => {
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 73 }
  const f = fixture(phone)
  const script = ctx('phone.workflow.00000000-0000-4000-8000-000000000016')
  const { sessionId, leaseId } = await f.controller.start(phone.key, script)
  f.present(f.windows[0])
  let latest = phone
  f.controller.options.current = () => latest
  const gate = Promise.withResolvers()
  const ahead = f.controller.queue.automatic(phone.key, script, () => gate.promise)
  const pending = f.controller.input(sessionId, { type: 'text', text: 'test' }, undefined, script)
  latest = { ...phone, ambiguousIdentity: true }
  gate.resolve()
  await ahead
  await assert.rejects(pending, { code: 'NOT_FOUND', outcome: 'not-started' })
  latest = phone
  let sent = false
  f.controller.options.perform = async (_source, _action, _geometry, _context, dispatch) => {
    latest = { ...phone, androidAttachment: 89 }
    dispatch()
    sent = true
  }
  await assert.rejects(f.controller.input(sessionId, { type: 'text', text: 'test' }, undefined, script),
    { code: 'NOT_FOUND' })
  assert.equal(sent, false)
  latest = { ...phone }
  phone.androidAttachment = 89
  await assert.rejects(f.controller.input(sessionId, { type: 'text', text: 'test' }, undefined, script),
    { code: 'NOT_FOUND' })
  assert.equal(sent, false)
  await f.controller.sessions.releaseLease(leaseId, script)
})

test('a local workflow role pins its attachment until release while an interactive lease stays open', async () => {
  const { createPhoneIdentity } = load('src/automation/clientIdentity.ts')
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 73 }
  const f = fixture(phone)
  const manual = { ...ctx(), ...createPhoneIdentity('interactive') }
  // The main process already resolved this role. A consumer must not guess it from the ID.
  const script = { ...ctx('local-runner'), clientRole: 'workflow' }
  const { sessions } = f.controller
  const { sessionId, leaseId: interactive } = await f.controller.start(phone.key, manual)
  f.present(f.windows[0])
  assert.equal(sessions.workflowTarget(phone.key), undefined)
  const { leaseId } = await f.controller.start(phone.key, script)
  const launch = client => f.controller.launchApp(phone.key, client, async c => {
    c.checkWorkflowTarget?.([phone])
    f.calls.push(c.clientRole)
  })
  await assert.rejects(launch(manual), { code: 'BUSY' })
  phone.androidAttachment++
  assert.equal((await f.controller.start(phone.key, script)).leaseId, leaseId)
  await assert.rejects(launch(script), { code: 'NOT_FOUND', outcome: 'not-started' })
  await assert.rejects(f.controller.input(sessionId, { type: 'key', key: 'home' }, undefined, script),
    { code: 'NOT_FOUND', outcome: 'not-started' })
  await sessions.releaseLease(leaseId, script)
  assert.equal(sessions.workflowTarget(phone.key), undefined)
  await assert.rejects(launch(script), { code: 'CANCELLED' })
  await launch(manual)
  const next = await f.controller.start(phone.key, script)
  assert.notEqual(next.leaseId, leaseId)
  await launch(script)
  await sessions.releaseLease(next.leaseId, script)
  assert.deepEqual(f.calls, ['interactive', 'workflow'])
  assert.equal(f.windows[0].isDestroyed(), false)
  await sessions.releaseLease(interactive, manual)
  assert.equal(f.windows[0].isDestroyed(), true)
})

test('a guard rejecting a key before dispatch does not quarantine the shared GUI', async () => {
  const phone = { ...target, connectionId: 'a', state: 'ready', transport: 'usb', androidAttachment: 73 }
  const f = fixture(phone)
  const script = ctx('phone.workflow.00000000-0000-4000-8000-000000000017')
  const { sessionId, leaseId } = await f.controller.start(phone.key, script)
  const win = f.windows[0]
  win.hook.guiOpened()
  f.present(win)
  let latest = phone
  f.controller.options.current = () => latest
  f.controller.options.input = () => ({
    reportsDispatch: true,
    async key(name, _signal, dispatch) {
      latest = { ...phone, ambiguousIdentity: true }
      dispatch()
      f.calls.push(name)
    },
  })
  await assert.rejects(f.controller.input(sessionId, { type: 'key', key: 'home' }, undefined, script),
    { code: 'NOT_FOUND', outcome: 'not-started' })
  await f.controller.sessions.releaseLease(leaseId, script)
  await win.hook.input(undefined, async () => f.calls.push('manual'))
  assert.deepEqual(f.calls, ['manual'])
})

test('queued app launches obey the same owner and takeover rules as gestures',async()=>{
  const f=fixture()
  const script=ctx('phone.workflow.00000000-0000-4000-8000-000000000005')
  const {leaseId}=await f.controller.start(target.key,script)
  const win=f.windows[0]
  win.hook.guiOpened()
  f.present(win)
  let launches=0
  const launch=async()=>++launches
  const start=(owner)=>f.controller.launchApp(target.key,owner,launch)
  await assert.rejects(start(ctx()),{code:'BUSY'})
  const queued=start(script)
  await Promise.all([
    assert.rejects(win.hook.input(undefined,async()=>{}),{code:'BUSY'}),
    assert.rejects(queued,{code:'CANCELLED'}),
  ])
  await assert.rejects(start(script),{code:'CANCELLED'})
  assert.equal(launches,0)
  await f.controller.sessions.releaseLease(leaseId,script)
  assert.equal(await start(ctx()),1)
})

test('an emulator workflow owns its frames and queued input only on the selected attachment', async () => {
  const raw = 'android:emulator:emulator-5554'
  const key = raw + '@' + require('node:crypto').randomUUID()
  const selected = { ...target, key, workflowKey: key, connectionId: 'emulator-5554',
    state: 'ready', transport: 'emulator', transientIdentity: true, androidAttachment: 7 }
  const f = fixture()
  const script = { ...ctx('workflow-1'), clientRole: 'workflow', deadline: Date.now() + 10000 }
  let row = selected
  f.controller.options.current = value => value === row.key ? row : undefined
  f.controller.options.discover = async () => ({ targets: [target], workflowEmulators: [row], errors: [] })
  await assert.rejects(f.controller.start(raw, script), { code: 'NOT_FOUND' })
  await assert.rejects(f.controller.start(key, ctx()), { code: 'NOT_FOUND' })
  const { sessionId, leaseId } = await f.controller.start(key, script)
  f.present(f.windows[0])
  const { sessions } = f.controller
  assert.equal(sessions.workflowTarget(key).status, 'transient')
  assert.equal(sessions.workflowTarget(key).logTarget, undefined)
  await assert.rejects(f.controller.capture(sessionId, {}, ctx()), { code: 'UNAUTHORIZED' })
  assert.ok((await f.controller.capture(sessionId, {}, script)).bytes)
  const gate = Promise.withResolvers()
  const ahead = f.controller.queue.automatic(key, script, () => gate.promise)
  const pending = f.controller.input(sessionId, { type: 'key', key: 'home' }, undefined, script)
  const replacement = raw + '@' + require('node:crypto').randomUUID()
  row = { ...selected, key: replacement, workflowKey: replacement, androidAttachment: 8 }
  gate.resolve()
  await ahead
  await assert.rejects(pending, { code: 'NOT_FOUND', outcome: 'not-started' })
  await assert.rejects(f.controller.capture(sessionId, {}, script), { code: 'NOT_FOUND' })
  await assert.rejects(f.controller.start(key, script), { code: 'NOT_FOUND' })
  await sessions.releaseLease(leaseId, script)
  const next = await f.controller.start(replacement, script)
  assert.notEqual(next.leaseId, leaseId)
  assert.notEqual(next.sessionId, sessionId)
  await sessions.releaseLease(next.leaseId, script)
})
