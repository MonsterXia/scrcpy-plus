const assert = require('node:assert/strict')
const { test } = require('node:test')
const { screencastMain } = require('./helpers/screencast-main.cjs')

test('show focuses the existing live screencast window', () => {
  const h = screencastMain()
  h.show()
  h.show()
  assert.equal(h.windows.length, 1)
  assert.equal(h.windows[0].focuses, 1)
})

test('Harmony workspace reports actual renderer status and retries with a fresh document', async () => {
  const h = screencastMain()
  h.show()
  const win = h.current()
  const state = () => h.listSessions()[0].state
  const target = () => h.invoke('getScreencastTarget', [], win)
  const report = (generation, status) => h.invoke('reportScreencastState', [generation, status], win)
  const before = await target()
  assert.equal(state(), 'starting')
  await report(before.documentGeneration, 'running')
  assert.equal(state(), 'running')
  await report(before.documentGeneration, 'error')
  assert.equal(state(), 'error')
  h.show()
  assert.equal(h.windows.length, 1)
  const after = await target()
  assert.notEqual(after.documentGeneration, before.documentGeneration)
  assert.equal(state(), 'starting')
  await assert.rejects(report(before.documentGeneration, 'running'), /capture document/i)
  await report(after.documentGeneration, 'running')
  assert.equal(state(), 'running')
  win.webContents.emit('render-process-gone')
  assert.equal(state(), 'error')
  await assert.rejects(report(after.documentGeneration, 'running'), /capture document/i)
  h.show()
  const recovered = await target()
  await report(recovered.documentGeneration, 'running')
  assert.equal(state(), 'running')
  h.close()
})

test('retrying a same-key Harmony screencast binds the new document to the selected connection', async () => {
  const h = screencastMain()
  const first = { key: 'device', name: 'Original', connectionGeneration: 1, brand: 'Old brand', platform: 'harmony', ohosVersion: '', sdkVersion: '' }
  const replacement = { key: 'device', name: 'Replacement', connectionGeneration: 2, platform: 'harmony', ohosVersion: '', sdkVersion: '' }
  h.show(first)
  const win = h.current()
  const target = () => h.invoke('getScreencastTarget', [], win)
  const before = await target()
  await h.invoke('reportScreencastState', [before.documentGeneration, 'error'], win)
  h.show(replacement)
  const after = await target()
  assert.equal(h.current(), win)
  assert.notEqual(after.documentGeneration, before.documentGeneration)
  assert.equal(after.connectionGeneration, 2)
  assert.equal(after.name, 'Replacement')
  assert.equal(after.brand, undefined)
  assert.equal(after.mirrorTitle, before.mirrorTitle)
  assert.deepEqual(after.mirrorHeading, before.mirrorHeading)
  h.close()
})

test('only a refreshed Harmony document can acquire capture after same-key reconnection', async () => {
  const h = screencastMain()
  const first = { key: 'synthetic-target', connectionGeneration: 1, name: 'Phone', platform: 'harmony', ohosVersion: '', sdkVersion: '' }
  h.show(first)
  const win = h.current()
  const before = await h.invoke('getScreencastTarget', [], win)
  const old = await h.create()
  await h.startSession(old)
  await h.trustedInput(win, first.key, async (_key, signal) => {
    h.trackerEvent('serverChanged', 8711)
    assert.equal(signal.aborted, true)
  })
  await assert.rejects(h.startSession(old, 0.5, 2), /route changed|no longer active/i)
  await assert.rejects(h.create(), /lifetime changed/i)
  await h.invoke('reportScreencastState', [before.documentGeneration, 'error'], win)
  h.show({ ...first, connectionGeneration: 2 })
  const fresh = await h.create()
  assert.equal(typeof fresh, 'string')
  await h.stopSession(fresh)
  h.close()
})

test('Harmony does not reload the renderer while its existing capture is stopping', async () => {
  const stop = Promise.withResolvers()
  let holdStop = false
  const h = screencastMain(async (_, command) => holdStop && command === 'stopCaptureScreen' ? stop.promise : { sessionId: 'session' })
  let closeCapture
  h.setAutomationHooks(attachment => { closeCapture = attachment.close })
  h.show()
  await h.start()
  holdStop = true
  const closing = closeCapture()
  try {
    assert.equal(h.listSessions()[0].state, 'stopping')
    assert.throws(() => h.show(), /stopping/i)
  } finally {
    stop.resolve({})
    await closing
  }
  assert.equal(h.listSessions().length, 0)
  h.show()
  assert.equal(h.windows.length, 2)
  h.close()
})

test('normal close restores main and permits reopening', () => {
  const h = screencastMain()
  h.show()
  h.close()
  assert.equal(h.mainShows(), 1)
  h.show()
  assert.equal(h.windows.length, 2)
})

test('direct destruction restores main without requiring a close event', () => {
  const h = screencastMain()
  h.show()
  h.windows[0].destroy()
  assert.equal(h.mainShows(), 1)
})

test('direct destruction releases the singleton so show creates a fresh window', () => {
  const h = screencastMain()
  h.show()
  h.windows[0].destroy()
  h.show()
  assert.equal(h.windows.length, 2)
})

test('repeated close after destruction is harmless and does not restore main twice', () => {
  const h = screencastMain()
  h.show()
  h.windows[0].destroy()
  h.close()
  h.close()
  assert.equal(h.mainShows(), 1)
})

test('different Harmony devices keep independent windows and sender-bound targets', async () => {
  const h = screencastMain()
  const a = { key: 'phone-a', name: 'Same name', platform: 'harmony', ohosVersion: '', sdkVersion: '' }
  const b = { ...a, key: 'phone-b' }
  h.show(a)
  h.show(b)
  assert.equal(h.windows.length, 2)
  assert.equal(h.windows[0].options.mirrorTarget, a)
  assert.equal(h.windows[1].options.mirrorTarget, b)
  await assert.rejects(h.create('phone-b', h.windows[0]), /capture target/i)
  const first = await h.invoke('getScreencastTarget', [], h.windows[0])
  const second = await h.invoke('getScreencastTarget', [], h.windows[1])
  assert.equal(first.key, 'phone-a')
  assert.equal(second.key, 'phone-b')
  assert.equal(first.platform, 'harmony')
  assert.equal(second.platform, 'harmony')
  assert.equal(first.mirrorTitle, 'Same name · HarmonyOS')
  assert.equal(second.mirrorTitle, '#2 · Same name · HarmonyOS')
  assert.equal(second.mirrorHeading.name, '#2 · Same name')
  assert.equal(second.mirrorHeading.detail, 'HarmonyOS')
  h.show(a)
  assert.equal(h.windows[0].focuses, 1)
  await h.invoke('closeScreencast', [], h.windows[0])
  assert.equal(h.listSessions().length, 1)
  assert.equal(h.listSessions()[0].deviceKey, 'phone-b')
  h.close()
})

test('a second device does not invalidate the first capture owner', async () => {
  const h = screencastMain()
  h.addDriver('second-device')
  h.show()
  const first = h.windows[0]
  const firstSession = await h.create('synthetic-target', first)
  await h.startSession(firstSession, 0.5, 1, first)
  h.show({ key: 'second-device', name: 'Second', platform: 'harmony', ohosVersion: '', sdkVersion: '' })
  const second = h.windows[1]
  const secondSession = await h.create('second-device', second)
  await h.startSession(secondSession, 0.5, 1, second)
  h.driver.emit('message', 'session', Buffer.from([1]))
  assert.equal(h.deliveries.at(-1).win, first)
  await h.stopSession(firstSession, first)
  assert.equal(h.listSessions().length, 2)
  await h.stopSession(secondSession, second)
  h.close()
})

test('automation may retain its window and focus a merged tile without showing the old host', async () => {
  const h = screencastMain()
  const claims = []
  let attachment
  h.setAutomationHooks(source => {
    attachment = source
    return { guiOpened: (show = true) => claims.push(show), closeRequested: () => true, closed: () => false }
  })
  h.show(undefined, false)
  assert.equal(attachment.gui, false)
  h.show(undefined, false)
  assert.deepEqual(claims, [])
  h.close()
  assert.equal(h.listSessions().length, 1)
  h.show()
  const win = h.current()
  win.focusMirrorTile = async () => { claims.push('tile') }
  await h.show()
  assert.deepEqual(claims, [true, false, 'tile'])
  const sender = attachment.contents
  h.reportActions.start(sender, () => true)
  h.reportActions.harmonyKey(sender, 2)()
  const previous = h.reportActions.snapshot(sender)
  assert.equal(previous.steps.length, 1)
  h.close()
  await h.show()
  assert.equal(h.reportActions.valid(sender, previous.token), false)
  assert.equal(h.reportActions.snapshot(sender), undefined)
  await attachment.close()
  assert.equal(h.listSessions().length, 0)
  assert.equal(h.isCaptureDocument(attachment.contents), false)
  assert.equal(h.mainShows(), 0)
})

test('failed automation setup retires the new window and allows the same device to reopen', () => {
  const h = screencastMain()
  h.setAutomationHooks(() => { throw Error('observer unavailable') })
  assert.throws(() => h.show(), /observer unavailable/)
  assert.equal(h.windows[0].isDestroyed(), true)
  assert.equal(h.isCaptureDocument(h.windows[0].webContents), false)
  assert.deepEqual(Array.from(h.listSessions()), [])
  h.setAutomationHooks(() => undefined)
  h.show()
  assert.equal(h.listSessions().length, 1)
  assert.notEqual(h.current(), h.windows[0])
})

const phone = { key: 'synthetic-target', platform: 'harmony', name: 'Phone', model: 'Test', connectionGeneration: 1, state: 'ready' }

for (const route of ['session', 'title-bar', 'document']) {
  test('the last Harmony GUI keeps failed cleanup available via ' + route, async () => {
    const { AutomationController } = require('./helpers/load-automation.cjs')('src/main/automation/controller.ts')
    const h = screencastMain()
    const controller = new AutomationController({
      instanceId: 'harmony-gui', ipc: { handle() {} },
      discover: async () => ({ targets: [phone], errors: [] }), open: h.show,
    })
    h.setAutomationHooks(controller.attach)
    h.show(phone)
    const win = h.current()
    const id = h.listSessions()[0].id
    const original = controller.sessions.forDevice(phone.key)
    await h.start()
    let stops = 0
    h.driver.stopCaptureScreen = async () => { if (++stops === 1) throw Error('lost stop response') }
    if (route === 'title-bar') {
      win.close()
      await new Promise(setImmediate)
    } else {
      const closing = route === 'session' ? h.closeSession(id) : h.invoke('closeScreencast', [])
      await assert.rejects(closing, { code: 'OUTCOME_UNKNOWN' })
    }
    assert.equal(stops, 1)
    assert.equal(win.isDestroyed(), false)
    assert.equal(controller.sessions.forDevice(phone.key), original)
    assert.equal(controller.sessions.get(original).state, 'error')
    assert.equal(h.listSessions()[0].cleanupOnly, true)
    assert.throws(() => h.show(phone))
    const context = { clientId: 'next', deadline: Date.now() + 5000, signal: new AbortController().signal }
    await assert.rejects(controller.start(phone.key, context), { code: 'BUSY' })
    assert.equal(await h.closeSession(id), true)
    assert.equal(stops, 2)
    assert.equal(win.isDestroyed(), true)
    assert.equal(h.mainShows(), 1)
    assert.equal(controller.sessions.get(original).state, 'stopped')
  })
}

test('an unconfirmed Harmony close blocks reload and keeps the original cleanup available for release', async () => {
  const { AutomationController } = require('./helpers/load-automation.cjs')('src/main/automation/controller.ts')
  const h = screencastMain()
  const controller = new AutomationController({
    instanceId: 'harmony-cleanup', ipc: { handle() {} },
    discover: async () => ({ targets: [phone], errors: [] }), open: h.show,
  })
  h.setAutomationHooks(controller.attach)
  const context = { clientId: 'client', deadline: Date.now() + 5000, signal: new AbortController().signal }
  const { sessionId, leaseId } = await controller.start(phone.key, context)
  await h.start()
  let stops = 0
  h.driver.stopCaptureScreen = async () => { if (++stops < 3) throw Error('lost stop response') }
  await assert.rejects(controller.sessions.releaseLease(leaseId, context), { code: 'OUTCOME_UNKNOWN' })
  assert.throws(() => h.show(phone))
  assert.equal(h.listSessions()[0].state, 'error')
  await assert.rejects(h.create())
  await assert.rejects(controller.start(phone.key, context), { code: 'BUSY' })
  const retained = h.listSessions()[0]
  assert.equal(retained.cleanupOnly, true)
  await assert.rejects(h.closeSession(retained.id), { code: 'OUTCOME_UNKNOWN' })
  assert.equal(h.listSessions().length, 1)
  assert.equal(await h.closeSession(retained.id), true)
  await controller.sessions.releaseLease(leaseId, context)
  assert.equal(stops, 3)
  assert.equal(controller.sessions.get(sessionId).state, 'stopped')
  assert.equal(h.listSessions().length, 0)
})

test('a failed UITest handshake stays isolated from the other active mirror', async () => {
  const h = screencastMain(undefined, { initialize: async () => { throw Error('failed handshake') } })
  h.show(phone)
  await h.start()
  h.driver.emit('message', 'session', Buffer.from([1]))
  await h.invoke('reportScreencastState', [1, 'running'])
  h.show({ ...phone, key: 'bad' })
  await assert.rejects(h.startSession(await h.create('bad')))
  assert.equal(h.diagnose('bad', 1)[0].result, 'controlFailed')
  assert.equal(h.diagnose(phone.key, 1)[2].result, 'confirmed')
  h.close()
})

test('diagnosis observes only the current capture and paint without changing either device', async () => {
  const h = screencastMain()
  const second = h.addDriver('second')
  h.show(phone)
  const first = h.current()
  h.driver.nativeVideo = { start: async () => false, stop: async () => {}, recoverOrphans: async () => {} }
  await h.start()
  h.show({ ...phone, key: 'second' })
  await h.startSession(await h.create('second'))
  const results = key => Array.from(h.diagnose(key, 1), s => s.result)
  h.driver.emit('message', 'session', Buffer.from([1]))
  second.emit('message', 'session', Buffer.from([2]))
  await h.invoke('reportScreencastState', [1, 'running'])
  await h.invoke('reportScreencastState', [1, 'error'], first)
  const before = h.calls.length
  assert.deepEqual(results(phone.key), ['confirmed', 'jpegFallback', 'noPaint'])
  assert.deepEqual(results('second'), ['confirmed', 'confirmed', 'confirmed'])
  assert.ok(h.diagnose(phone.key, 2).every(step => step.result === 'unchecked'))
  assert.equal(h.calls.length, before)
  await h.invoke('startCaptureScreen', [h.session(), 0.5, 2, false, true])
  second.emit('message', 'session', Buffer.from([3]))
  assert.equal(results('second')[1], 'jpegFallback')
  await h.invoke('startCaptureScreen', [h.session(), 0.5, 3, false, false])
  second.emit('message', 'session', Buffer.from([4]))
  assert.equal(results('second')[1], 'confirmed')
  h.trackerEvent('remove', phone.key)
  h.reconcileConnection(phone.key)
  assert.deepEqual(results(phone.key), ['reconnecting'])
  assert.deepEqual(results('second'), ['confirmed', 'confirmed', 'confirmed'])
  h.close()
})

test('Harmony USB re-enumeration resumes once on the second ready observation of the same replacement', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const h = screencastMain()
  const events = []
  h.setAutomationHooks(({ target, close }) => {
    events.push('open ' + target.connectionGeneration)
    return { hasGui: () => true, closed() { events.push('closed'); return true }, closeRequested: () => false, closeBackend: close }
  })
  h.show(phone)
  const win = h.current()
  const old = await h.invoke('getScreencastTarget', [])
  await h.start()
  await h.invoke('reportScreencastState', [old.documentGeneration, 'running'])
  function remove() {
    h.trackerEvent('remove', phone.key)
    h.reconcileConnection(phone.key)
  }
  remove()
  assert.equal(h.listSessions()[0].state, 'waiting')
  assert.equal((await h.invoke('getScreencastTarget', [])).state, 'offline')
  await assert.rejects(h.create(), /capture target|active screencast/i)
  await assert.rejects(h.invoke('reportScreencastState', [old.documentGeneration, 'running']))
  h.reconcileConnection(phone.key, phone)
  const transient = { ...phone, connectionGeneration: 2 }
  h.discoverRoute(phone.key)
  h.reconcileConnection(phone.key, transient)
  t.mock.timers.tick(2100)
  remove()
  const next = { ...phone, connectionGeneration: 3 }
  h.reconcileConnection(phone.key, next)
  assert.deepEqual(events, ['open 1', 'closed'])
  t.mock.timers.tick(1000)
  h.reconcileConnection(phone.key, next)
  assert.deepEqual(events, ['open 1', 'closed', 'open 3'])
  h.reconcileConnection(phone.key, next)
  assert.equal(h.current(), win)
  const fresh = await h.invoke('getScreencastTarget', [])
  assert.equal(fresh.connectionGeneration, 3)
  assert.notEqual(old.documentGeneration, fresh.documentGeneration)
  assert.deepEqual(events, ['open 1', 'closed', 'open 3'])
  assert.equal(h.listSessions()[0].state, 'starting')
  await h.startSession(await h.create())
  await h.invoke('reportScreencastState', [fresh.documentGeneration, 'running'])
  h.reconcileConnection(phone.key, transient)
  assert.equal(h.listSessions()[0].state, 'running')
  t.mock.timers.tick(70000)
  assert.equal(h.current(), win)
  h.close()
})

test('a resumed window has a new automation session and rejects the old lease, reports and queued close', async t => {
  const { AutomationController } = require('./helpers/load-automation.cjs')('src/main/automation/controller.ts')
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const h = screencastMain()
  const handlers = new Map()
  const controller = new AutomationController({
    instanceId: 'harmony-reconnect',
    ipc: { handle: (key, handler) => handlers.set(key, handler) },
    discover: async () => ({ targets: [phone], errors: [] }),
    open: h.show,
  })
  const sources = []
  h.setAutomationHooks(source => {
    sources.push(source)
    return controller.attach(source)
  })
  h.show(phone)
  const win = h.current()
  const context = { clientId: 'client', deadline: Date.now() + 30000, signal: new AbortController().signal }
  const old = await controller.start(phone.key, context)
  assert.equal(controller.sessions.leases(context.clientId).length, 1)
  const sender = win.webContents
  const report = () => handlers.get('automationFrameState')({ sender, senderFrame: sender.mainFrame }, { state: 'starting' })
  report()
  h.trackerEvent('remove', phone.key)
  h.reconcileConnection(phone.key)
  assert.equal(controller.sessions.leases(context.clientId).length, 0)
  assert.equal(controller.sessions.get(old.sessionId).state, 'stopped')
  assert.throws(report, { code: 'UNAUTHORIZED' })
  const next = { ...phone, connectionGeneration: 2 }
  h.reconcileConnection(phone.key, next)
  h.reconcileConnection(phone.key, next)
  const fresh = controller.sessions.list().find(item => item.state === 'starting')
  assert.ok(fresh)
  assert.notEqual(fresh.sessionId, old.sessionId)
  assert.throws(() => controller.sessions.requireLease(fresh.sessionId, context.clientId), { code: 'UNAUTHORIZED' })
  await sources[0].close()
  assert.equal(h.current(), win)
  assert.equal((await h.invoke('getScreencastTarget', [])).connectionGeneration, 2)
  report()
  h.close()
})

test('a hidden automation-only session never resumes, and a stale relay cannot replace a GUI device', () => {
  for (const situation of ['automation', 'released', 'network', 'other model', 'closed', 'service']) {
    const h = screencastMain()
    const device = situation === 'network' ? { ...phone, key: 'localhost:5555' } : phone
    if (situation === 'released') h.setAutomationHooks(() => ({ hasGui: () => false, closed: () => false }))
    h.show(device, situation !== 'automation')
    h.reconcileConnection(device.key)
    if (situation === 'other model') h.reconcileConnection(device.key, { ...device, model: 'different', connectionGeneration: 2 })
    if (situation === 'closed') h.close()
    if (situation === 'service') h.changeServer(8111)
    assert.equal(h.listSessions().length, 0, situation)
    h.reconcileConnection(device.key, { ...device, connectionGeneration: 3 })
    assert.equal(h.listSessions().length, 0)
  }
})
