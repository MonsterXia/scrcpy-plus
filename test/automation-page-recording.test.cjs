// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const load = require('./helpers/load-automation.cjs')
const { MirrorRecording } = load('src/main/automation/mirrorRecording.ts')
const { RecordingLayouts } = load('src/main/automation/recordingLayout.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { recordedPages } = load('src/main/automation/workflowPages.ts')
const device = 'android:sample'
const app = 'org.example.shop'
const display = { width: 250, height: 500, rotation: 0, geometryEpoch: 3 }
const physical = { width: 500, height: 1000 }
const grant = { device, app, platform: 'android', connection: 'connection-one' }

function page(id, title = 'Home', owner = app) {
  return {
    artifact: { mimeType: 'application/xml', ...physical },
    bytes: Buffer.from(`<hierarchy rotation="0">
      <node package="${owner}" class="TextView" text="${title}" bounds="[0,0][400,80]"/>
      <node package="${owner}" class="Button" text="Next" resource-id="${owner}:id/${id}"
        clickable="true" enabled="true" bounds="[125,400][375,600]"/>
      </hierarchy>`),
  }
}

async function start(options = {}) {
  const recorder = options.recorder ?? new MirrorRecording()
  const state = { connection: grant.connection, generation: 1, data: page('home'), ...options }
  const calls = []
  const layouts = new RecordingLayouts(device, () => {
    const { generation, connection } = state
    return {
      ...display, platform: options.platform ?? 'android', connection,
      current: () => state.generation === generation,
      async top(signal) {
        calls.push('top')
        return state.top ? state.top(signal) : { name: app, pid: 15 }
      },
      async read(signal) {
        calls.push('read')
        return state.read ? state.read(signal) : state.data
      },
    }
  }, !!options.recommend, options.enabled === false ? undefined : { ...grant, platform: options.platform ?? 'android' })
  recorder.start(device, options.capacity, layouts)
  await tick()
  const send = (input, dispatch = async () => {}) => recorder.observe(device, dispatch,
    (capture, at, layout) => capture.native(input, at, layout, true), input.text)
  const touch = (action, dispatch, frame = display) =>
    send({ type: 'touch', action, x: 0.5, y: 0.5, display: frame }, dispatch)
  const tap = async () => { await touch('down'); await touch('up') }
  return { state, recorder, layouts, calls, send, touch, tap }
}

test('only this grant reads the foreground app and only its current connection can supply a hierarchy', async () => {
  for (const options of [
    { enabled: false }, { platform: 'ios' }, { connection: 'connection-two' },
    { top: () => ({ name: 'org.personal' }) },
  ]) {
    const f = await start(options)
    await f.tap()
    const { pageMap, script } = await f.recorder.finishConfirmed()
    assert.equal(script.steps[0].action, 'tap')
    if (options.enabled === false) {
      assert.equal(pageMap, undefined)
      assert.deepEqual(f.calls, ['read'])
    } else {
      assert.deepEqual(f.calls, options.top ? ['top'] : [])
      assert.equal(pageMap.pairs.get(0)?.before?.key, undefined)
    }
  }
})

test('queued release, merged typing, detail and back preserve the original action numbers without text', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const f = await start({ recommend: true })
  const held = Promise.withResolvers()
  const down = f.touch('down', () => held.promise)
  const up = f.touch('up', () => down)
  held.resolve()
  await up
  async function settle(id, title) {
    f.state.data = page(id, title)
    await f.layouts.refresh()
    now += 175
    await f.layouts.refresh()
  }
  await settle('search', 'Search')
  await f.send({ type: 'text', text: 'PrivateValue' })
  await f.send({ type: 'text', text: 'Example' })
  f.state.data = page('search', 'PrivateValueExample')
  await f.layouts.refresh()
  await f.tap()
  await settle('detail', 'PrivateValue')
  await f.send({ type: 'key', keyCode: 4 })
  await settle('search', 'Other Echo')
  const result = f.recorder.finish()
  assert.deepEqual(result.assertions.map(a => a.text), ['Search'])
  assert.deepEqual(result.script.steps.map(s => s.action), ['tap', 'type', 'tap', 'back'])
  assert.deepEqual([...result.pageMap.pairs.keys()], [0, 2, 3])
  const script = { version: 1, steps: [{ action: 'home' }, ...result.script.steps] }
  const trace = recordedPages(result.pageMap, script, 1)
  const [home, typed, detail, back] = trace.events
  assert.deepEqual(trace.events.map(e => e.index), [2, 3, 4, 5])
  assert.equal(typed.before, undefined)
  assert.equal(typed.after, undefined)
  for (const event of [home, detail, back]) {
    assert.match(event.before.key, /^[0-9a-f]{64}$/)
    assert.notEqual(event.after.key, event.before.key)
  }
  assert.equal(home.after.key, detail.before.key)
  assert.equal(detail.after.key, back.before.key)
  assert.equal(back.after.key, home.after.key)
  assert.doesNotMatch(JSON.stringify({ trace, script }), /PrivateValue|Other Echo|Search|:id|connection-one|android:sample|bytes/)
  assert.ok(f.calls.length > 0)
  for (let i = 0; i < f.calls.length; i += 3) assert.deepEqual(f.calls.slice(i, i + 3), ['top', 'read', 'top'])
})

test('finish waits for an acknowledged action and two stable samples, including a Harmony swipe', async () => {
  const f = await start({ platform: 'harmony' })
  const held = Promise.withResolvers()
  const touch = (channel, x, write = async () => {}) => f.recorder.observe(device, write,
    (capture, at, layout) => capture.harmonyTouch(channel, x, 500, at, physical, layout))
  await touch('touchDown', 250)
  await touch('touchMove', 450)
  const up = touch('touchUp', 450, () => held.promise)
  const end = f.recorder.finishConfirmed()
  f.state.data = page('detail')
  held.resolve()
  await up
  const result = await end
  assert.equal(result.script.steps[0].action, 'swipe')
  assert.ok(result.pageMap.pairs.get(0).after.key)
  assert.equal(f.calls.filter(op => op === 'read').length, 3)
  assert.equal(f.recorder.status, undefined)
})

test('competing input, failed gestures, expired layouts and turns cannot claim another page', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const kind of ['expired', 'external', 'turn', 'cancel', 'failed', 'key']) {
    const f = await start()
    if (kind === 'expired') now += 1201
    const held = Promise.withResolvers()
    const down = f.touch('down', () => held.promise)
    if (kind === 'external') f.recorder.invalidate(device)
    held.resolve()
    await down
    if (kind === 'key') await f.send({ type: 'key', keyCode: 4 })
    if (kind === 'turn') await f.touch('move', undefined, { ...display, geometryEpoch: 4 })
    if (kind === 'failed') await assert.rejects(f.touch('up', async () => { throw Error('lost') }))
    else await f.touch(kind === 'cancel' ? 'cancel' : 'up')
    assert.equal(f.recorder.finish().pageMap.pairs.size, 0, kind)
  }
})

test('changed owners, new attachments, disconnects and transient pages leave gaps instead of a transition', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const kind of ['outside', 'replaced', 'disconnect', 'owner', 'pid', 'unstable', 'partial']) {
    const f = await start()
    await f.tap()
    if (kind === 'outside') f.state.top = () => ({ name: 'org.personal' })
    if (kind === 'replaced') f.state.connection = 'connection-two'
    if (kind === 'disconnect') f.state.generation++
    if (kind === 'owner') f.state.data = page('detail', 'Personal', 'org.personal')
    if (kind === 'pid') {
      let pid = 1
      f.state.top = () => ({ name: app, pid: pid++ })
    }
    if (kind === 'partial') f.state.data.artifact.truncated = true
    await f.layouts.refresh()
    now += 200
    f.state.data = page('different')
    await f.layouts.refresh()
    const pair = f.recorder.finish().pageMap.pairs.get(0)
    assert.ok(pair.before.key, kind)
    assert.equal(pair.after?.key, undefined, kind)
  }
})

test('discard interrupts final sampling and a late hierarchy cannot enter the next recording on the same key', async () => {
  const recorder = new MirrorRecording()
  const late = Promise.withResolvers()
  let pending
  let reads = 0
  const desktop = new DesktopWorkflow({
    recorder, canRecord: key => key === device,
    recordingSource: () => ({
      ...display, platform: 'android', connection: grant.connection, current: () => true,
      top: async () => ({ name: app }),
      async read(signal) {
        if (++reads !== 2) return page('home')
        pending = signal
        return late.promise
      },
    }),
  })
  const handle = (command, args) => desktop.handle({ command, ...args })
  const record = async () => {
    assert.ok((await handle('record', { device, pageMap: grant })).recording)
    await tick()
    await recorder.observe(device, async () => {}, (c, at, layout) =>
      c.native({ type: 'key', keyCode: 4 }, at, layout))
  }
  await record()
  await handle('status')
  await tick()
  const finishing = handle('finish')
  assert.deepEqual(await handle('discard'), {})
  assert.ok(pending.aborted)
  await record()
  late.resolve(page('old', 'Personal'))
  assert.deepEqual(await finishing, {})
  const result = await handle('finish', { prefix: { version: 1, steps: [{ action: 'pause', ms: 1 }] } })
  const [event] = result.pageTrace.events
  assert.equal(event.index, 2)
  assert.equal(event.action, 'back')
  assert.ok(event.before.key)
  assert.equal(event.after.key, event.before.key)
  assert.doesNotMatch(JSON.stringify(result), /Personal|connection-one|android:sample|pairs|pageMap/)
  assert.equal((await handle('record', { device, pageMap: { ...grant, platform: 'ios' } })).error, 'INVALID_ARGUMENT')
  assert.ok((await handle('record', { device })).recording)
  assert.equal((await handle('finish')).pageTrace, undefined)
})

test('a pending read cannot supply a scroll and the capacity stop never claims an unconfirmed destination', async () => {
  const late = Promise.withResolvers()
  const f = await start({ read: () => late.promise, capacity: 2 })
  const scroll = () => f.send({ type: 'scroll', x: 0.3, y: 0.5, dx: 0, dy: 1, display })
  await scroll()
  late.resolve(page('old'))
  await tick()
  f.state.read = undefined
  await f.layouts.refresh()
  await scroll()
  assert.equal(f.recorder.status.stopped, true)
  const result = await f.recorder.finishConfirmed()
  assert.deepEqual(result.script.steps.map(s => s.action), ['scroll', 'scroll'])
  assert.deepEqual([...result.pageMap.pairs.keys()], [1])
  assert.ok(result.pageMap.pairs.get(1).before.key)
  assert.equal(result.pageMap.pairs.get(1).after, undefined)
})

test('a newer foreground check retires the previous app cache even before the check replies', async () => {
  const f = await start({ recommend: true })
  await f.layouts.refresh() // First idle poll can keep the fresh, verified layout.
  const late = Promise.withResolvers()
  f.state.top = () => late.promise
  const check = f.layouts.refresh()
  await f.tap()
  late.resolve({ name: 'org.personal' })
  await check
  const result = await f.recorder.finishConfirmed()
  assert.equal(result.script.steps.length, 1)
  assert.deepEqual(result.suggestions, [])
  assert.equal(result.pageMap.pairs.size, 0)
  assert.equal(f.calls.filter(op => op === 'read').length, 1)
})

test('a slow verified read survives one idle poll and two 1.8 s reads can confirm a page but not a late title', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const f = await start({ recommend: true, read() { now += 1200; return page('home') } })
  now += 50
  await f.layouts.refresh()
  assert.equal(now, 1250)
  assert.deepEqual(f.calls, ['top', 'read', 'top'])
  now += 400
  await f.tap()
  f.state.read = () => { now += 1800; return page('search', 'Search') }
  await f.layouts.refresh()
  now += 200
  await f.layouts.refresh()
  const result = f.recorder.finish()
  const pair = result.pageMap.pairs.get(0)
  assert.ok(pair.before.key && pair.after.key)
  assert.notEqual(pair.before.key, pair.after.key)
  assert.deepEqual(result.assertions, [])
  assert.equal(f.calls.filter(op => op === 'read').length, 3)
})

test('keeping a layout never extends its expiry, follows a different connection or changes ordinary polling', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const kind of ['expired', 'replaced', 'plain', 'late']) {
    const f = await start({ enabled: kind !== 'plain' })
    if (kind === 'replaced') f.state.connection = 'connection-two'
    now += 50
    await f.layouts.refresh()
    if (kind === 'expired') now += 1150
    await f.tap()
    if (kind === 'late') {
      now += 3600
      await f.layouts.refresh()
      now += 3901
      await f.layouts.refresh()
    }
    const result = f.recorder.finish()
    if (kind === 'plain') assert.deepEqual(f.calls, ['read', 'read'])
    else if (kind === 'late') assert.deepEqual(result.pageMap.pairs.get(0).after, { missing: 'unavailable' })
    else assert.equal(result.pageMap.pairs.get(0)?.before?.key, undefined, kind)
  }
})

test('Android foreground, hierarchy and display reads use the same attachment and cancellation signal', async () => {
  const calls = []
  const { androidTools } = load('src/main/automation/adapters/androidTools.ts', {
    '../../lib/devices/android': {
      async withAndroidAdb(target, fn, signal) {
        calls.push([target, signal])
        return fn({})
      },
    },
    '../../lib/devices/androidApps': {},
    '../../lib/devices/androidInspection': {
      async androidGetTopBundle(target, signal) {
        calls.push([target, signal])
        return { name: app }
      },
      async androidDumpLayout(target, _limit, signal) {
        calls.push([target, signal])
        return '<hierarchy rotation="0"/>'
      },
    },
    '../../lib/devices/androidShell': { readAndroidShellOutput: async () => Buffer.from('Physical size: 500x1000') },
    '../../lib/devices/androidWebviews': {}, '../../lib/hdc/webviewInspection': {},
  })
  for (const androidAttachment of [8, undefined]) {
    const target = { key: device, androidAttachment }
    const context = { clientId: 'desktop-recording', deadline: Date.now() + 2000, signal: new AbortController().signal }
    await androidTools['apps.top']({ device }, context, target)
    await androidTools['layout.dump']({ device, withDisplay: true }, context, target)
    assert.equal(calls.length, 3)
    for (const [selected, signal] of calls.splice(0)) {
      assert.deepEqual(selected, androidAttachment ? target : device)
      assert.equal(signal, context.signal)
    }
  }
})
