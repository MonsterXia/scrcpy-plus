// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/native-mirror-window.cjs')
const load = require('./helpers/load-automation.cjs')
const { EventEmitter } = require('node:events')

const phone = { platform: 'android', name: 'Phone', model: 'Twins', brand: 'Fixture',
  transport: 'usb', state: 'ready', key: 'android:alpha', connectionId: 'alpha',
  androidUsbSource: 'direct', androidAttachment: 3 }
const fresh = { ...phone, androidAttachment: 4 }
const sibling = { ...phone, key: 'android:beta', connectionId: 'beta', androidAttachment: 5 }
const key = { type: 'key', keyCode: 4, display: { width: 720, height: 1280, rotation: 0, geometryEpoch: 1 } }
const flush = () => new Promise(setImmediate)
const present = () => ({ state: 'presented', metadata: { ...key.display, generation: 1, sequence: 1, capturedAt: Date.now() } })

async function workspace(t, initial = phone, gui = true) {
  const loads = []
  const f = fixture({ androidMappingApp: async () => ({ name: 'org.example.game', id: 'main' }) }, Date, contents => {
    loads.push(contents)
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'file:///native' })
    contents.mainFrame = {}
    contents.emit('did-navigate')
  })
  const api = f.nativeMirrors
  const { AutomationController } = load('src/main/automation/controller.ts')
  const controller = new AutomationController({ instanceId: 'temporary',
    ipc: { handle: (name, fn) => f.handlers.set(name, fn) },
    discover: async () => ({ targets: [fresh], errors: [] }), open: (target, gui) => api.start(target, gui) })
  api.setAutomationHooks(controller.attach)
  const context = () => ({ clientId: 'test-client', deadline: Date.now() + 2000, signal: new AbortController().signal })
  if (gui) await api.start(initial)
  else await controller.start(initial.key, context())
  const win = f.windows[0]
  const call = (method, ...args) => f.invoke(method, win, ...args)
  await call('nativeMirrorOpen')
  const id = api.list()[0].id
  t.after(() => api.dispose())
  const read = (target, complete = true, confirmed = true) =>
    api.reconcileAndroid(id, { target, complete, confirmed })
  return { ...f, api, context, win, controller, id, call, read, loads }
}

for (const reconnect of ['USB', 'stop']) test('a late mapped press cannot claim input on a new ' + reconnect + ' session', async t => {
  const { api, id, invoke, read, backends, windows } = await workspace(t)
  const down = Promise.withResolvers(), reply = Promise.withResolvers()
  t.after(() => reply.resolve())
  const events = []
  const enable = async win => {
    win.isFocused = win.isVisible = win.mirrorView.webContents.isFocused = () => true
    win.isMinimized = () => false
    const backend = backends.at(-1)
    backend.mappedAdb = async () => ({})
    backend.input = async (input, _display, _signal, accept, verify) => {
      await verify?.()
      events.push([backend === backends[0] ? 'old' : 'new', input.action ?? input.type])
      if (backend.closed) throw Error('Transport closed')
      accept?.()
      if (backend === backends[0] && input.action === 'down') { down.resolve(); await reply.promise }
    }
    await invoke('automationFrameState', win, present())
    const send = value => invoke('nativeMirrorMappedKeys', win, value)
    const binding = await send({ action: 'enable', app: 'org.example.game', display: key.display,
      bindings: [{ code: 'KeyA', x: .5, y: .4 }] })
    return { status: binding.status, press: action => send({ action, id: binding.id, code: 'KeyA' }) }
  }
  const original = await enable(windows[0])
  assert.equal(original.status, 'enabled')
  const pending = original.press('down')
  await down.promise
  if (reconnect === 'USB') {
    await read()
    await read(fresh)
    await read(fresh)
  } else {
    // The lost receipt must not prevent bounded shutdown or a later reopen.
    await api.stop(id)
    await api.start(fresh)
  }
  const win = windows.at(-1)
  assert.equal(backends[0].closed, true)
  await invoke('nativeMirrorOpen', win)
  const next = await enable(win)
  const ordinary = invoke('nativeMirrorInput', win, key)
  await flush()
  reply.resolve()
  assert.notEqual((await pending).status, 'pressed')
  await ordinary
  await invoke('nativeMirrorInput', win, key)
  assert.equal(next.status, 'enabled')
  assert.equal((await next.press('down')).status, 'pressed')
  assert.equal((await next.press('up')).status, 'released')
  assert.deepEqual(events, [['old', 'down'], ['new', 'key'], ['new', 'key'], ['new', 'down'], ['new', 'up']])
  assert.equal(win.frames.some(([name]) => name === 'mappedKeysBusy'), false)
})

test('USB unplug retires automation and pending work, reuses the window only after two fresh observations and paint', async t => {
  const { api, call, read, loads, win, id, context, controller, backends, invoke, windows } = await workspace(t)
  const previous = await controller.start(phone.key, context())
  const staleFrame = win.mirrorView.webContents.mainFrame
  const old = backends[0]
  const session = api.sessions.get(id)
  const stops = []
  session.audio.stop = async interrupted => { stops.push(['audio', interrupted]) }
  session.recording.stop = async reason => { stops.push(['recording', reason]) }
  old.getInstallUser = async () => '0'
  const batch = await call('beginMirrorApkBatch')
  assert.ok(batch)
  await api.start(sibling)
  await invoke('nativeMirrorOpen', windows[1])
  await invoke('automationFrameState', windows[1], present())
  await read()
  assert.equal(session.info.state, 'waiting')
  assert.equal(old.closed, true)
  assert.equal(session.apkBatches, undefined)
  assert.ok(stops.some(([where, value]) => where === 'audio' && value === true))
  assert.ok(stops.some(([where, value]) => where === 'recording' && value === 'disconnected'))
  assert.equal(controller.sessions.get(previous.sessionId).state, 'stopped')
  assert.equal(controller.sessions.leases('test-client').length, 0)
  await assert.rejects(controller.start(phone.key, context()))
  await assert.rejects(call('nativeMirrorOpen', true))
  await assert.rejects(call('nativeMirrorInput', key))
  await assert.rejects(call('androidQuality', 'detail'))
  await assert.rejects(call('androidAudio', true))
  await assert.rejects(call('beginMirrorApkBatch'))
  assert.equal(api.getSources()[0].window, win)
  assert.equal(api.getSources().length, 2)
  old.state('error')
  assert.equal(session.info.state, 'waiting')
  await invoke('nativeMirrorInput', windows[1], key)
  assert.equal(backends[1].inputs.length, 1)
  await read(fresh)
  await read(undefined, false, false)
  await read(fresh)
  assert.equal(loads.length, 2)
  await read(fresh)
  assert.equal(loads.length, 3)
  assert.equal(loads[2], loads[0])
  assert.equal(session.info.state, 'starting')
  assert.equal(session.target.androidAttachment, 4)
  assert.equal(session.target.mirrorTitle, (await call('nativeMirrorInfo')).target.mirrorTitle)
  assert.equal(api.getSources()[0].window, win)
  assert.notEqual(win.mirrorView.webContents.mainFrame, staleFrame)
  assert.throws(() => {
    const sender = win.mirrorView.webContents
    api.reportSource({ sender, senderFrame: staleFrame })
  }, /document unavailable/)
  assert.notEqual(controller.sessions.forDevice(phone.key), previous.sessionId)
  assert.equal(controller.sessions.leases('test-client').length, 0)
  assert.throws(() => api.inputBackend(phone.key))
  const open = old.constructor.prototype.start
  old.constructor.prototype.start = async function (frame, state) {
    this.frame = frame
    this.state = state
    state('starting')
  }
  await call('nativeMirrorOpen')
  old.constructor.prototype.start = open
  await assert.rejects(call('nativeMirrorInput', key))
  assert.equal(backends[2].inputs.length, 0)
  backends[2].state('connected')
  assert.equal(session.info.state, 'running')
  assert.equal(backends[2].inputs.length, 0)
  await call('automationFrameState', present())
  await call('nativeMirrorInput', key)
  assert.equal(backends[2].inputs.length, 1)
  assert.equal(backends[1].closed, false)
  assert.equal(old.inputs.length, 0)
})

test('a recording finishing after USB wait starts reports once to the main window', async t => {
  const { api, id, win, read, notifications, loads } = await workspace(t)
  const recording = api.sessions.get(id).recording
  await recording.start(async () => 'no-frames-no-file.mkv')
  const writing = Promise.withResolvers()
  recording.take.tail = writing.promise
  const pending = read()
  await read(fresh)
  await read(fresh)
  assert.equal(loads.length, 1)
  assert.equal(notifications.length, 0)
  writing.resolve()
  await pending
  await read(fresh)
  assert.equal(loads.length, 2)
  const results = notifications.filter(([to, name]) => to === 'main' && name === 'androidRecordingFinished')
  assert.equal(results.length, 1)
  assert.equal(results[0][2].reason, 'disconnected')
  assert.equal(results[0][2].file, undefined)
  assert.ok(!win.frames.some(([name, s]) => name === 'androidRecordingState' && s.phase === 'finished'))
})

test('same model, changed source or descriptor, network and duplicate identities cannot restore an Android USB window', async t => {
  for (const replacement of [sibling, { ...fresh, androidUsbSource: 'adb' },
    { ...fresh, model: 'Different' }, { ...fresh, brand: 'Unknown' }, { ...fresh, transport: 'network' },
    { ...fresh, ambiguousIdentity: true }, { ...fresh, transientIdentity: true }]) {
    const { win, read, loads, backends } = await workspace(t)
    await read()
    await read(replacement)
    await read(replacement)
    await flush()
    assert.ok(win.isDestroyed())
    assert.equal(loads.length, 1)
    assert.equal(backends.length, 1)
  }
})

test('a changed USB descriptor between polls permanently invalidates the previous choice', async t => {
  const { read, backends, win, loads } = await workspace(t)
  backends[0].usbDisconnected = true
  backends[0].matchesUsbIdentity = () => false
  await read(fresh)
  assert.equal(win.isDestroyed(), true)
  await read(fresh)
  assert.equal(loads.length, 1)
})

test('an unconfirmed USB absence leaves a live window alone, stale generations and interrupted candidates never resume it', async t => {
  const { api, read, backends, loads } = await workspace(t)
  await read(undefined, false, false)
  await read(fresh)
  assert.equal(backends[0].closed, false)
  backends[0].usbDisconnected = true
  await read(fresh)
  assert.equal(api.list()[0].state, 'waiting')
  for (const device of [phone, { ...fresh, state: 'unauthorized' }, { ...fresh, androidAttachment: 6 }, fresh]) {
    await read(device)
    assert.equal(loads.length, 1)
  }
  await read(fresh)
  assert.equal(loads.length, 2)
})

test('closing or timing out Android USB wait prevents late automatic reopen and permits explicit selection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const cancel of [true, false]) {
    const { api, id, win, read, loads, windows } = await workspace(t)
    await read()
    await read(fresh)
    t.mock.timers.tick(59999)
    assert.equal(win.isDestroyed(), false)
    if (cancel) await api.stop(id, 'gui')
    else t.mock.timers.tick(1)
    await flush()
    assert.equal(win.isDestroyed(), true)
    await read(fresh)
    assert.equal(loads.length, 1)
    await api.start(fresh)
    assert.equal(windows.length, 2)
    assert.equal(windows[1].isDestroyed(), false)
    await api.dispose()
  }
})

test('closing while the old backend drains wins over a ready replacement and any later cleanup', async t => {
  const { api, id, read, loads, win, backends } = await workspace(t)
  const drain = Promise.withResolvers()
  backends[0].close = () => drain.promise
  const removal = read()
  await read(fresh)
  await read(fresh)
  assert.equal(api.list()[0].state, 'waiting')
  const closing = api.stop(id, 'gui')
  drain.resolve()
  await Promise.all([closing, removal])
  await read(fresh)
  assert.equal(win.isDestroyed(), true)
  assert.equal(loads.length, 1)
  assert.equal(backends.length, 1)
})

test('automation-only sessions and transient identities are closed instead of automatically reclaimed', async t => {
  for (const [initial, gui] of [[phone, false], [{ ...phone, transientIdentity: true }, true],
    [{ ...phone, ambiguousIdentity: true }, true], [{ ...phone, key: 'android:unknown', connectionId: 'unknown' }, true]]) {
    const { win, read } = await workspace(t, initial, gui)
    await read()
    await flush()
    assert.ok(win.isDestroyed())
  }
})

test('Android discovery separates missing, failed and conflicting snapshots from wireless cleanup', async () => {
  let response = { targets: [phone] }
  const notices = []
  const { getDevices } = load('src/main/lib/devices/index.ts', {
    electron: { app: {} }, 'share/main/lib/util': {}, '../ios-provisioning': {},
    '../hdc': { deviceEvents: new EventEmitter(), getHarmonyTargetSnapshot: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    './android': { discoverAndroid: async () => {
      if (response instanceof Error) throw response
      return response
    } },
    '../../window/nativeMirror': { nativeMirrors: {
      list: () => [{ id: 'one', platform: 'android', deviceKey: phone.key }],
      async reconcileAndroid(id, observation) { notices.push({ id, ...observation }) }, reconcileIos() {},
    } },
    '../../window/screencast': { listSessions: () => [] },
  })
  for (response of [{ targets: [] }, new Error('interrupted'),
    { targets: [], partial: true, canConfirmAbsence: () => false },
    { targets: [{ ...phone }, { ...phone }] }, { targets: [{ ...fresh }] }]) await getDevices()
  assert.deepEqual(notices.map(n => [n.confirmed, n.complete, !!n.target?.ambiguousIdentity]),
    [[true, true, false], [false, false, false], [false, false, false], [true, true, true], [true, true, true]])
})
