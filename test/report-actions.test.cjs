// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const { reportActions: actions } = require('./helpers/load-automation.cjs')('src/main/automation/reportActions.ts')
function mirror() {
  const sent = []
  return { sent, isDestroyed: () => false, send: (...args) => sent.push(args) }
}
const key = (keyCode = 3) => ({ type: 'key', keyCode })

test('rewind consent belongs to one connection and expires on replacement or device retirement', () => {
  const a = mirror(), b = mirror()
  assert.equal(actions.setRewind(a, () => false), undefined)
  let connected = true
  const first = actions.setRewind(a, () => connected)
  const other = actions.setRewind(b, () => true)
  assert.equal(actions.rewindFor(b, first), undefined)
  const original = actions.rewindFor(a, first)
  assert.ok(original.valid())
  connected = false
  assert.equal(original.valid(), false)
  assert.ok(original.signal.aborted)
  connected = true
  assert.equal(actions.rewindFor(a, first), undefined)
  const next = actions.setRewind(a, () => true)
  const lease = actions.rewindFor(a, next)
  const replacement = actions.setRewind(a, () => true)
  assert.equal(lease.valid(), false)
  assert.ok(actions.rewindFor(a, replacement).valid())
  actions.stop(a)
  actions.stop(a)
  assert.equal(actions.rewindFor(a, replacement), undefined)
  assert.deepEqual(a.sent, [first, next, replacement].map(token => ['reportRewindStopped', token]))
  assert.ok(actions.rewindFor(b, other).valid())
  assert.deepEqual(b.sent, [])
})

test('stopping action recording or rewind leaves the other running', () => {
  const a = mirror()
  actions.start(a, () => true)
  const token = actions.setRewind(a, () => true)
  actions.stopRecording(a)
  assert.ok(actions.rewindFor(a, token).valid())
  actions.start(a, () => true)
  actions.native(a, key())()
  actions.setRewind(a)
  assert.equal(actions.rewindFor(a, token), undefined)
  assert.deepEqual(actions.snapshot(a).steps.map(s => s.kind), ['home'])
  assert.deepEqual(a.sent, [['reportRecordingStopped'], ['reportRewindStopped', token]])
})

test('native disconnect stops only the affected merged view, then close stops its neighbor', async t => {
  const f = require('./helpers/native-mirror-window.cjs')()
  t.after(() => f.nativeMirrors.dispose())
  const host = { webContents: { mainFrame: {} } }
  const leases = []
  for (const id of ['a', 'b']) {
    await f.nativeMirrors.start({ key: 'android:' + id, connectionId: id, name: 'Phone', platform: 'android' })
    const win = f.windows.at(-1)
    await f.invoke('nativeMirrorOpen', win)
    win.mirrorHost = host
    const sender = win.mirrorView.webContents
    const source = f.nativeMirrors.reportSource({ sender, senderFrame: sender.mainFrame })
    const token = f.reportActions.setRewind(sender, source.connected)
    leases.push(f.reportActions.rewindFor(sender, token))
  }
  f.backends[0].state('disconnected')
  assert.ok(leases[0].signal.aborted)
  assert.ok(leases[1].valid())
  f.windows[1].destroy()
  assert.ok(leases[1].signal.aborted)
})

test('Harmony USB replacement retires rewind even when the original window survives', t => {
  const h = require('./helpers/screencast-main.cjs').screencastMain()
  const phone = { key: 'synthetic-target', platform: 'harmony', name: 'Phone', connectionGeneration: 1, state: 'ready' }
  h.show(phone)
  t.after(() => h.close())
  const sender = h.current().webContents
  const token = h.reportActions.setRewind(sender, () => true)
  const lease = h.reportActions.rewindFor(sender, token)
  h.reconcileConnection(phone.key)
  assert.ok(lease.signal.aborted)
  const next = { ...phone, connectionGeneration: 2 }
  h.reconcileConnection(phone.key, next)
  h.reconcileConnection(phone.key, next)
  assert.equal(h.current().webContents, sender)
  assert.equal(h.listSessions()[0].state, 'starting')
  assert.equal(h.reportActions.rewindFor(sender, token), undefined)
})

test('recording requires consent on each live mirror and late acknowledgements cannot cross generations', () => {
  const a = mirror(), b = mirror()
  assert.equal(actions.native(a, key()), undefined)
  assert.equal(actions.snapshot(a), undefined)
  assert.equal(actions.start(a, () => false), false)
  let connected = true
  assert.ok(actions.start(a, () => connected))
  assert.ok(actions.start(b, () => true))
  actions.native(a, key())()
  actions.harmonyKey(b, 2)()
  const late = actions.native(a, key(24))
  actions.native(a, key(4)) // queued without confirmation
  const before = actions.snapshot(a)
  assert.deepEqual(before.steps.map(s => s.kind), ['home'])
  assert.ok(actions.valid(a, before.token))
  assert.equal(actions.valid(b, before.token), false)
  connected = false
  assert.equal(actions.valid(a, before.token), false)
  assert.equal(actions.snapshot(a), undefined)
  assert.deepEqual(a.sent, [['reportRecordingStopped']])
  assert.ok(actions.start(a, () => true))
  late()
  assert.equal(actions.valid(a, before.token), false)
  assert.deepEqual(actions.snapshot(a).steps, [])
  assert.deepEqual(actions.snapshot(b).steps.map(s => s.kind), ['back'])
  const prior = actions.snapshot(b)
  actions.stop(b)
  assert.equal(actions.snapshot(b), undefined)
  assert.equal(actions.valid(b, prior.token), false)
  assert.deepEqual(b.sent, [['reportRecordingStopped']])
})

test('stationary holds and paths ending at the start are never confirmed as ordinary taps', t => {
  const sender = mirror()
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  actions.start(sender, () => true)
  actions.touch(sender, 'down', .1, .2)()
  now += 500
  actions.touch(sender, 'up', .1, .2)()
  actions.touch(sender, 'down', .1, .2)()
  actions.touch(sender, 'move', .7, .4)()
  actions.touch(sender, 'up', .1, .2)()
  assert.deepEqual(actions.snapshot(sender).steps, [
    { kind: 'gesture', ms: 500, geometry: [10, 20] },
    { kind: 'gesture', ms: 500, geometry: [10, 20] },
  ])
})

test('bounded history contains relative time, coarse geometry and redacted placeholders only', () => {
  const sender = mirror()
  actions.start(sender, () => true)
  const secret = 'fixture-password'
  actions.harmonyInput(sender, { type: 'text', text: secret, clipboard: secret })()
  actions.native(sender, { type: 'text', text: secret, variable: secret })()
  actions.harmonyInput(sender, { type: 'keys', keys: [2054] })()
  actions.native(sender, key(66))()
  actions.touch(sender, 'down', .5, .5)()
  actions.touch(sender, 'cancel', .5, .5)()
  actions.touch(sender, 'up', .5, .5)()
  actions.touch(sender, 'down', .20142, .765)()
  actions.touch(sender, 'up', .8, 1)()
  const preview = actions.snapshot(sender)
  assert.deepEqual(preview.steps.map(s => s.kind), ['input', 'keys', 'swipe'])
  assert.deepEqual(Object.keys(preview.steps[0]).sort(), ['kind', 'ms'])
  assert.deepEqual(Object.keys(preview.steps[1]).sort(), ['kind', 'ms'])
  assert.doesNotMatch(JSON.stringify(preview.steps), /fixture-password|clipboard|variable|2054/)
  assert.deepEqual(preview.steps[2].geometry, [20.1, 76.5, 80, 100])
  assert.ok(preview.steps.every(s => s.ms >= 0 && s.ms < Date.now()))
  for (let i = 0; i < 52; i++) actions.native(sender, key())()
  assert.equal(preview.steps.length, 3, 'frozen preview')
  assert.ok(!preview.truncated)
  const latest = actions.snapshot(sender)
  assert.equal(latest.truncated, true)
  assert.equal(latest.steps.length, 50)
  assert.ok(latest.steps.every(s => s.kind === 'home'))
})
