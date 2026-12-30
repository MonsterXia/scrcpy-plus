// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { screencastMain } = require('./helpers/screencast-main.cjs')

const phone = { key: 'synthetic-target', name: 'Phone', platform: 'harmony', state: 'ready', connectionGeneration: 1 }
const success = '\nSH_INPUT_EXIT:0\n'
const size = { width: 1080, height: 2400 }

async function open(t, { inputShell = async () => success, target = phone, gui = true } = {}) {
  const h = screencastMain(undefined, { inputShell })
  h.show(target, gui)
  t.after(() => h.close())
  await h.start()
  const frame = () => h.driver.emit('message', 'session', Buffer.from([1]))
  const report = (state = 'running', doc = 1) => h.invoke('reportScreencastState', [doc, state])
  const expect = (phase, generation = 1) => {
    const session = h.listSessions()[0]
    if (!phase) assert.equal('firstMirror' in session, false)
    else assert.deepEqual({ ...session.firstMirror }, { phase, generation })
  }
  return { h, frame, report, expect }
}

test('Harmony first mirror pairs a paint report with the active capture, GUI and connection', async t => {
  const { h, frame, report, expect } = await open(t)
  await report()
  expect()
  frame()
  expect()
  await report()
  expect('painted')
  await h.trustedInput(h.current(), phone.key, async () => {})
  await h.systemKey(phone.key, 2)
  await h.invoke('screencastInput', [h.session(), { type: 'text', text: '' }])
  expect('painted')
  await h.invoke('screencastInput', [h.session(), { type: 'text', text: 'PRIVATE' }])
  expect('operated')
  assert.doesNotMatch(JSON.stringify(h.listSessions()), /PRIVATE/)
  await report('error')
  expect()
  h.show(phone)
  await assert.rejects(report(), /document/i)
  expect()
  await h.startSession(await h.create())
  frame()
  const next = await h.invoke('getScreencastTarget', [])
  await report('running', next.documentGeneration)
  expect('painted')
  await h.invoke('screencastInput', [h.session(), { type: 'keys', keys: [2054] }])
  expect('operated')
  await h.stop()
  expect()
})

test('Harmony first mirror excludes hidden and unversioned captures', async t => {
  for (const options of [{ gui: false }, { target: { ...phone, connectionGeneration: undefined } }]) {
    const { h, frame, report, expect } = await open(t, options)
    frame()
    await report()
    await h.invoke('screencastKey', [2])
    expect()
  }
})

test('an automation lease can retain a painted canvas but cannot retain a completed GUI operation', async t => {
  const h = screencastMain(undefined, { inputShell: async () => success })
  let gui = true
  h.setAutomationHooks(() => ({
    hasGui: () => gui,
    guiOpened() { gui = true },
    closeRequested() { gui = false; return true },
    closed: () => false,
  }))
  h.show(phone)
  const session = () => h.listSessions()[0]
  t.after(() => h.closeSession(session().id, true))
  await h.start()
  h.driver.emit('message', 'session', Buffer.from([1]))
  await h.invoke('reportScreencastState', [1, 'running'])
  await h.invoke('screencastKey', [2])
  assert.equal(session().firstMirror.phase, 'operated')
  await h.closeSession(session().id)
  await h.invoke('screencastKey', [2])
  assert.equal(session().firstMirror, undefined)
  h.show(phone)
  assert.equal(session().firstMirror.phase, 'painted')
})

test('Harmony first operation needs a complete acknowledged gesture, excluding failed moves and cancellation', async t => {
  const { h, frame, report, expect } = await open(t)
  const touch = (channel, display = size) => h.invoke(channel, [phone.key, 30, 40, display])
  frame()
  await touch('touchDown')
  await report()
  await touch('touchUp')
  expect('painted')
  await touch('touchDown')
  await touch('touchUp', 'cancel')
  expect('painted')
  h.inputGate((_key, phase, run) => phase === 'move' ? Promise.reject(Error('move rejected')) : run())
  await touch('touchDown')
  await assert.rejects(touch('touchMove'), /move rejected/)
  await touch('touchUp')
  expect('painted')
  h.inputGate((_key, _phase, run) => run())
  await touch('touchDown')
  await touch('touchMove')
  expect('painted')
  await touch('touchUp')
  expect('operated')
})

test('Harmony first operation drops failed and delayed keys across capture restart and USB reconnect', async t => {
  const pending = Promise.withResolvers()
  let attempt = 0
  const { h, frame, report, expect } = await open(t, {
    inputShell: async () => ++attempt === 1 ? 'failed' : attempt === 2 ? pending.promise : success,
  })
  frame()
  await report()
  await assert.rejects(h.invoke('screencastKey', [2]), /input failed/i)
  expect('painted')
  const old = h.invoke('screencastKey', [2])
  await new Promise(setImmediate)
  await h.start()
  frame()
  expect()
  await report()
  pending.resolve(success)
  await old
  expect('painted')
  await h.invoke('screencastKey', [2])
  expect('operated')
  h.trackerEvent('remove', phone.key)
  expect()
  h.reconcileConnection(phone.key)
  expect()
  const next = { ...phone, connectionGeneration: 2 }
  h.reconcileConnection(phone.key, next)
  h.reconcileConnection(phone.key, next)
  const fresh = await h.invoke('getScreencastTarget', [])
  await h.startSession(await h.create())
  frame()
  await report('running', fresh.documentGeneration)
  expect('painted', 2)
})
