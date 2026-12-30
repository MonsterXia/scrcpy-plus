// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/native-mirror-window.cjs')
const { bindingProblem, sameMappedDisplay } = load('src/common/mappedKeys.ts')
const display = { width: 600, height: 800, rotation: 0, geometryEpoch: 1 }
const mainApp = { name: 'org.example.game', id: '0/8a/4d' }
const bindings = [{ code: 'KeyA', x: .2, y: .5 }, { code: 'Digit5', x: 1, y: 0 }]
const enable = { action: 'enable', app: mainApp.name, display, bindings }
const inspect = { action: 'inspect', display }
function focus() {
  return Object.assign(new EventEmitter(), { isDestroyed: () => false, isFocused: () => true,
    isVisible: () => true, isMinimized: () => false })
}

function setup(t, patch = {}) {
  const owner = focus(), sender = focus(), host = focus()
  owner.mirrorHost = host
  sender.mainFrame = {}
  const event = { sender, senderFrame: sender.mainFrame }
  const notices = [], touches = []
  sender.send = (...args) => notices.push(args)
  let pinned = true
  const api = load('src/main/window/mappedKeys.ts', {
    'share/main/lib/window': { mirrorOwner: c => c === sender ? owner : undefined },
    './mergedMirrors': { mergedDeviceKey: () => 'android:origin', pinMergedTile: (key, purpose) =>
      key === 'android:origin' && purpose === 'selection' ? () => pinned : undefined },
  })
  const target = {
    current: () => true, foreground: async () => mainApp,
    async down(point, signal, check) { check(); signal.throwIfAborted(); touches.push(['down', point.x, point.y]) },
    async release(cancel, _check, ms) { touches.push([cancel ? 'cancel' : 'up', ms]) },
    ...patch,
  }
  const call = (value, e = event) => api.handleMappedKeys(e, value, () => target)
  t.after(() => api.stopMappedKeys(sender))
  const start = async () => {
    assert.deepEqual(await call(inspect), { status: 'app', app: mainApp.name })
    const grant = await call(enable)
    assert.equal(grant.status, 'enabled')
    return (action, code = 'KeyA') => call({ action, code, id: grant.id })
  }
  return { target, api, start, call, event, owner, sender, host, touches, notices, unpin: () => { pinned = false } }
}

test('invalid bindings, missing epochs and forged origins fail before any foreground read', async t => {
  let reads = 0
  const { call, sender, host } = setup(t, { foreground: async () => { reads++; return mainApp } })
  for (const [rows, reason] of [
    [[], 'count'], [Array(17).fill(bindings[0]), 'count'], [[...bindings, bindings[0]], 'duplicate'],
    [[{ ...bindings[0], code: 'Ctrl+A' }], 'key'], [[{ ...bindings[0], code: 'F1' }], 'key'],
    [[{ ...bindings[0], x: NaN }], 'point'], [[{ ...bindings[0], y: 1.1 }], 'point'],
  ]) {
    assert.equal(bindingProblem(rows), reason)
    assert.equal((await call({ ...enable, bindings: rows })).status, 'invalid')
  }
  for (const bad of [{ geometryEpoch: 0 }, { rotation: 1 }, { width: 0 }, { height: Infinity }]) {
    const changed = { ...display, ...bad }
    assert.equal(sameMappedDisplay(display, changed), false)
    assert.equal((await call({ ...inspect, display: changed })).status, 'invalid')
  }
  assert.equal((await call(inspect, { sender, senderFrame: {} })).status, 'unavailable')
  host.isMinimized = () => true
  assert.equal((await call(inspect)).status, 'unavailable')
  assert.equal(reads, 0)
})

test('one down, repeated keys and overlapping releases cannot make a second touch', async t => {
  const f = setup(t)
  const key = await f.start()
  assert.equal((await f.call(enable)).status, 'busy')
  assert.equal((await key('down')).status, 'pressed')
  assert.equal(f.api.isMappedTouch(f.sender), true)
  for (const code of ['KeyA', 'Digit5']) assert.equal((await key('down', code)).status, 'busy')
  assert.equal((await key('up', 'Digit5')).status, 'invalid')
  await delay(25)
  const replies = await Promise.all([key('up'), key('up')])
  assert.deepEqual(replies.map(r => r.status), ['released', 'released'])
  assert.equal(f.touches.length, 2)
  assert.deepEqual(f.touches[0], ['down', .2, .5])
  assert.equal(f.touches[1][0], 'up')
  assert.ok(f.touches[1][1] >= 20)
  assert.equal(f.api.isMappedTouch(f.sender), false)
  assert.equal((await key('down', 'KeyB')).status, 'invalid')
  assert.equal((await key('down')).status, 'stopped')
  assert.equal(f.touches.length, 2)
})

for (const [reason, change] of Object.entries({
  'host blur': f => f.host.emit('blur'),
  'focus change': f => f.sender.emit('blur'),
  'navigation': f => f.sender.emit('did-start-navigation'),
  'renderer loss': f => f.sender.emit('render-process-gone'),
  'disconnect': f => f.api.stopMappedKeys(f.sender),
  'rotation': f => { f.target.current = () => false },
  'new merged layout': f => f.unpin(),
  'different window': f => { f.owner.mirrorHost = focus() },
  'same app with new PID': f => { f.target.foreground = async () => ({ ...mainApp, id: 'another' }) },
})) test('buffered gesture cancelled once on ' + reason + ' and cannot replay', async t => {
  const f = setup(t)
  const key = await f.start()
  await key('down')
  await change(f)
  await key('up')
  assert.deepEqual(f.touches.map(touch => touch[0]), ['down', 'cancel'])
  assert.equal(f.notices.length, 1)
  assert.equal(f.notices[0][0], 'mappedKeysStopped')
  assert.equal((await key('down')).status, 'stopped')
  assert.equal(f.sender.listenerCount('blur'), 0)
  assert.equal(f.host.listenerCount('blur'), 0)
})

test('a live touch is released on foreground polling failure without waiting for keyup', async t => {
  const f = setup(t, { liveTouch: true })
  const key = await f.start()
  await key('down')
  f.target.foreground = async () => { throw Error('foreground lost') }
  for (let i = 0; f.touches.length < 2 && i < 60; i++) await delay(25)
  assert.deepEqual(f.touches.map(touch => touch[0]), ['down', 'cancel'])
  assert.equal((await key('up')).status, 'stopped')
  f.target.foreground = async () => mainApp
  const reconnected = await f.start()
  assert.equal((await key('down')).status, 'stopped')
  assert.equal((await reconnected('stop')).status, 'stopped')
  assert.equal(f.touches.length, 2)
})

test('blur while a press is being checked prevents late dispatch and removes its grant', async t => {
  const pending = Promise.withResolvers()
  const f = setup(t)
  const key = await f.start()
  f.target.foreground = () => pending.promise
  const down = key('down')
  const up = key('up')
  f.host.emit('blur')
  pending.resolve(mainApp)
  await Promise.all([down, up])
  assert.deepEqual(f.touches.map(touch => touch[0]), ['cancel'])
  assert.equal(f.api.isMappedTouch(f.sender), false)
  assert.equal((await key('down')).status, 'stopped')
})

test('two identically named Android panes cannot share presses or send mouse events over a held key', async t => {
  const f = fixture({ androidMappingApp: async () => mainApp, pinMergedTile: () => () => true,
    mergedDeviceKey: () => 'android:original' })
  t.after(() => f.nativeMirrors.dispose())
  const parent = focus()
  for (const id of ['first', 'second']) {
    await f.nativeMirrors.start({ key: 'android:' + id, connectionId: id, name: 'Twin', state: 'ready',
      platform: 'android', transport: 'usb' })
    const win = f.windows.at(-1)
    win.mirrorHost = parent
    win.mirrorView.webContents.isFocused = () => true
    await f.invoke('nativeMirrorOpen', win)
    const backend = f.backends.at(-1)
    backend.mappedAdb = async () => ({})
    backend.input = async (message, expected, signal, accept, verify) => {
      if (message.action === 'down') {
        assert.deepEqual(expected, display)
        await verify()
        signal.throwIfAborted()
        accept()
      }
      backend.inputs.push(message)
    }
  }
  const [a, b] = f.windows
  const request = (win, value) => f.invoke('nativeMirrorMappedKeys', win, value)
  assert.equal((await request(a, { ...inspect, display: { ...display, geometryEpoch: 9 } })).status, 'unavailable')
  const { id } = await request(a, enable)
  assert.ok(id)
  const down = { action: 'down', code: 'KeyA', id }
  assert.equal((await request(b, down)).status, 'stopped')
  f.backends[0].busyForQuality = true
  assert.equal((await request(a, down)).status, 'busy')
  await f.invoke('nativeMirrorInput', a, { type: 'touch', action: 'up', x: .4, y: .3, display })
  assert.equal(f.backends[0].inputs.shift().action, 'up')
  f.backends[0].busyForQuality = false
  assert.equal((await request(a, down)).status, 'pressed')
  await f.invoke('nativeMirrorInput', a, { type: 'touch', action: 'down', x: .5, y: .4, display })
  await f.invoke('nativeMirrorInput', a, { type: 'touch', action: 'up', x: .5, y: .4, display })
  assert.equal(a.frames.filter(frame => frame[0] === 'mappedKeysBusy').length, 2)
  a.mirrorView.webContents.emit('blur')
  await request(a, { ...down, action: 'up' })
  assert.deepEqual(f.backends[0].inputs.map(m => [m.action, m.x, m.y]), [['down', .2, .5], ['up', .2, .5]])
  assert.deepEqual(f.backends[1].inputs, [])
  assert.equal((await request(a, down)).status, 'stopped')
})

test('a competing key does not quarantine iOS input during hold or buffered WDA release', async t => {
  const { NativeInputFlow } = load('src/renderer/native-mirror/NativeInputFlow.ts')
  const f = fixture()
  t.after(() => f.nativeMirrors.dispose())
  await f.nativeMirrors.start({ key: 'ios:12345678', connectionId: '12345678', connectionGeneration: 1,
    name: 'Phone', platform: 'ios', transport: 'usb', state: 'ready' })
  const win = f.windows[0]
  win.isFocused = win.isVisible = win.mirrorView.webContents.isFocused = () => true
  win.isMinimized = () => false
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0], pending = Promise.withResolvers(), started = Promise.withResolvers()
  backend.mappedForeground = async () => mainApp
  backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation: 0 })
  await f.invoke('nativeMirrorAck', win, 1, 'png')
  const delivered = [], errors = []
  backend.input = async (input, _display, accept, _current, mapped) => {
    if (mapped && input.action === 'up') { started.resolve(); await pending.promise }
    delivered.push(input.action ?? input.text ?? input.keyCode)
    accept?.()
  }
  const ordinary = new NativeInputFlow(input => f.invoke('nativeMirrorInput', win, input), error => errors.push(error))
  const request = value => f.invoke('nativeMirrorMappedKeys', win, value)
  const { id } = await request(enable)
  assert.ok(id)
  const key = action => request({ action, id, code: 'KeyA' })
  assert.equal((await key('down')).status, 'pressed')
  const tick = () => new Promise(setImmediate)
  assert.equal(ordinary.send({ type: 'key', keyCode: 66, display }), true)
  await tick()
  const up = key('up')
  await started.promise
  assert.equal(ordinary.send({ type: 'text', text: 'b', display }), true)
  await tick()
  assert.deepEqual(delivered, ['down'])
  assert.equal(win.frames.filter(([name]) => name === 'mappedKeysBusy').length, 2)
  assert.equal(f.nativeMirrors.list()[0].firstMirror.phase, 'painted')
  pending.resolve()
  assert.equal((await up).status, 'released')
  assert.equal(f.nativeMirrors.list()[0].firstMirror.phase, 'operated')
  await key('stop')
  assert.equal(ordinary.send({ type: 'text', text: 'z', display }), true)
  await tick()
  for (const action of ['down', 'up']) assert.equal(ordinary.send({ type: 'touch', action, x: .4, y: .6, display }), true)
  await tick()
  assert.deepEqual(errors, [])
  assert.deepEqual(delivered, ['down', 'up', 'z', 'down', 'up'])
})

for (const kind of ['stop', 'close', 'queue', 'retained']) test('Android releases before closing a mapped mirror via ' + kind, async t => {
  const f = fixture({ androidMappingApp: async () => mainApp })
  t.after(() => f.nativeMirrors.dispose())
  const events = []
  let retired = false
  if (kind === 'queue' || kind === 'retained') f.nativeMirrors.setAutomationHooks(() => ({
    hasGui: () => true, inUse: () => true, closeRequested: () => kind === 'retained', closed: () => true,
    input: (phase, run) => {
      if (retired) throw Error('Already discarded')
      return run()
    },
    state(value) { if (value === 'stopping') { retired = true; events.push('discard') } },
  }))
  await f.nativeMirrors.start({ key: 'android:original', connectionId: 'original', name: 'Phone', state: 'ready',
    platform: 'android', transport: 'usb' })
  const win = f.windows[0]
  win.isFocused = win.isVisible = win.mirrorView.webContents.isFocused = () => true
  win.isMinimized = () => false
  await f.invoke('nativeMirrorOpen', win)
  const backend = f.backends[0], lifted = Promise.withResolvers(), ack = Promise.withResolvers()
  backend.mappedAdb = async () => ({})
  backend.input = async (input, _display, _signal, accept, before) => {
    assert.equal(backend.closed, false)
    await before?.()
    accept?.()
    events.push(input.action)
    if (input.action === 'up') { lifted.resolve(); await ack.promise }
  }
  backend.close = async () => { if (!backend.closed) events.push('close'); backend.closed = true }
  const request = value => f.invoke('nativeMirrorMappedKeys', win, value)
  const { id } = await request(enable)
  assert.ok(id)
  assert.equal((await request({ action: 'down', code: 'KeyA', id })).status, 'pressed')
  const session = f.nativeMirrors.list()[0].id
  if (kind === 'close') {
    let cancelled = false
    win.emit('close', { preventDefault() { cancelled = true } })
    assert.ok(cancelled)
  }
  const closing = f.nativeMirrors.stop(session, kind === 'retained' ? 'gui' : 'force')
  await lifted.promise
  assert.deepEqual(events, ['down', 'up'])
  ack.resolve()
  await closing
  assert.deepEqual(events, ['down', 'up', ...kind === 'queue' ? ['discard'] : [], ...kind === 'retained' ? [] : ['close']])
})

test('Android reads only focus metadata and rejects editors, secondary displays, overlays and ambiguous replies', async () => {
  const lines = ['inputType=0x0', 'mInputShown=false', 'mTopFocusedDisplayId=0', 'Display: mDisplayId=1',
    'mCurrentFocus=null', 'Display: mDisplayId=0', 'mCurrentFocus=Window{4d u0 org.example.game/.Game}',
    'mFocusedApp=ActivityRecord{8a u0 org.example.game/.Game t7}', 'SP_FOCUS_DONE', '']
  const sample = lines.join('\n')
  const { androidMappingApp } = load('src/main/lib/devices/androidMappedKeys.ts', {
    './androidShell': { readAndroidShellOutput: async (reply, query, size, limit) => {
      assert.ok(!query.includes('org.example.game') && !query.includes('uiautomator'))
      assert.equal(size, 8192)
      assert.equal(limit, 2000)
      return Buffer.from(reply)
    } },
  })
  const read = reply => androidMappingApp(reply, new AbortController().signal)
  assert.deepEqual(await read(sample), mainApp)
  for (const changed of [
    sample.replace('0x0', '0x81'), sample.replace('false', 'true'), sample.replace('inputType=0x0', ''),
    sample.replace('DisplayId=0', 'DisplayId=1'), sample.replace('4d u0', '4d u10'),
    sample.replace('org.example.game', 'overlay'), sample.replace('SP_FOCUS_DONE', 'mInputShown=false\nSP_FOCUS_DONE'),
    sample.replace('Display: mDisplayId=1', 'Display: mDisplayId=0'), sample.slice(0, -1),
  ]) await assert.rejects(read(changed))
})
