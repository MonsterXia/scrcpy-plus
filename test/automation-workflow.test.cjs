// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { MirrorRecording } = load('src/main/automation/mirrorRecording.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { parseWorkflow, parseRun, maxSteps } = load('src/common/automation/workflow.ts')
const device = 'simulated:a'
const other = 'simulated:b'
const display = { width: 240, height: 400, rotation: 0, geometryEpoch: 1 }

function setup() {
  const recorder = new MirrorRecording()
  const disk = new Map()
  let fail = false
  const calls = []
  const controller = new DesktopWorkflow({
    recorder,
    canRecord: (key) => key === device,
    ready: async () => true,
    call: async (op, p, c) => {
      calls.push([op, c.clientId])
      if (op === 'devices.list')
        return { devices: [device, other].map((key) => ({ key, platform: 'android', state: 'ready' })) }
      if (op === 'sessions.start')
        return {
          deviceKey: p.device,
          platform: 'android',
          sessionId: 's' + p.device,
          leaseId: 'l' + p.device,
        }
      if (op === 'sessions.wait' || op === 'sessions.get') return { state: 'running' }
      if (op === 'sessions.release') return {}
      throw Error('unexpected call')
    },
    store: {
      get: (key) => disk.get(key),
      set(key, v) {
        if (fail) throw Error('Write failed')
        disk.set(key, structuredClone(v))
      },
    },
  })
  const handle = (command, args = {}) => controller.handle({ command, ...args })
  return {
    controller,
    recorder,
    disk,
    handle,
    calls,
    blockWrites: () => {
      fail = true
    },
  }
}

test('desktop validates saved scripts, rejects unknown fields and never commits variables or a failed overwrite', async () => {
  const { handle, disk, blockWrites } = setup()
  const script = { version: 1, steps: [{ action: 'type', variable: 'input1' }] }
  const name = 'local'
  assert.equal(
    (await handle('save', { name, script, variables: { input1: 'SENSITIVE' } })).error,
    'INVALID_ARGUMENT',
  )
  assert.equal(
    (await handle('save', { name, script: { ...script, steps: [{ action: 'type', text: 'SENSITIVE' }] } }))
      .error,
    'INVALID_ARGUMENT',
  )
  assert.equal(
    (await handle('save', { name, script: { ...script, variables: {} } })).error,
    'INVALID_ARGUMENT',
  )
  assert.deepEqual(await handle('list'), { saved: [] })
  const result = await handle('save', { name, script })
  assert.deepEqual(result.saved, [{ name, script }])
  assert.equal((await handle('save', { name, script })).error, 'BUSY')
  assert.deepEqual([...disk.keys()], ['scripts'])
  assert.doesNotMatch(JSON.stringify([...disk]), /variables|SENSITIVE/)
  blockWrites()
  assert.equal(
    (await handle('save', { name, script: { version: 1, steps: [{ action: 'home' }] }, replace: true }))
      .error,
    'INTERNAL',
  )
  assert.deepEqual(await handle('list'), result)
})

test('finishing a recording waits for the last dispatch and excludes new input while draining', async () => {
  const { handle, recorder } = setup()
  assert.equal((await handle('record', { device: other })).error, 'UNAVAILABLE')
  assert.equal((await handle('record', { device })).recording.count, 0)
  const sent = Promise.withResolvers()
  const entered = recorder.observe(
    device,
    () => sent.promise,
    (r, time) => r.native({ type: 'text', text: 'do-not-store' }, time),
  )
  const done = handle('finish')
  assert.equal(recorder.status.pending, 1)
  await recorder.observe(
    device,
    async () => {},
    (r, time) => r.native({ type: 'key', keyCode: 3 }, time),
  )
  sent.resolve()
  await entered
  assert.deepEqual((await done).captured, {
    skipped: 0,
    script: { version: 1, steps: [{ action: 'type', variable: 'input1' }] },
  })
  assert.equal(recorder.status, undefined)
})

test('a late dispatch or closed source cannot change another recording on the same key', async () => {
  const { handle, recorder } = setup()
  await handle('record', { device, capacity: 1 })
  const sent = Promise.withResolvers()
  const entered = recorder.observe(
    device,
    () => sent.promise,
    (r, time) => r.native({ type: 'key', keyCode: 3 }, time),
  )
  recorder.interrupt(device)
  assert.equal((await handle('status')).recording.stopped, true)
  const previous = await handle('finish')
  assert.equal(previous.captured.skipped, 1)
  assert.deepEqual(previous.captured.script.steps, [])
  await handle('record', { device, capacity: 1 })
  sent.resolve()
  await entered
  assert.equal(recorder.status.count, 0)
  await recorder.observe(
    device,
    async () => {},
    (r, time) => r.native({ type: 'key', keyCode: 4 }, time),
  )
  assert.equal(recorder.status.stopped, true)
  await recorder.observe(
    device,
    async () => {},
    (r, time) => r.native({ type: 'key', keyCode: 3 }, time),
  )
  assert.deepEqual((await handle('finish')).captured.script.steps, [{ action: 'back' }])
})

test('recorder maps long presses, preserves bounded timing and refuses gestures across rotations', async () => {
  const { handle, recorder } = setup()
  await handle('record', { device })
  const touch = async (action, time, geometry = display) =>
    recorder.observe(
      device,
      async () => {},
      (r) => {
        r.native({ type: 'touch', x: 0.2, y: 0.6, action, display: geometry }, time)
      },
    )
  await touch('down', 1000)
  await touch('up', 1750)
  await touch('down', 1900)
  await touch('up', 2000, { ...display, width: 400, height: 240 })
  await touch('down', 21000)
  await touch('up', 21100)
  const { captured } = await handle('finish')
  assert.equal(captured.skipped, 1)
  const [press, tap] = captured.script.steps
  assert.equal(press.action, 'swipe')
  assert.equal(press.durationMs, 750)
  assert.equal(press.x, press.toX)
  assert.equal(tap.delayMs, 5000)
  assert.deepEqual(parseWorkflow(captured.script), captured.script)
})

test('one desktop run owns its devices, reports progress, cancels queued work and releases the active lease', async () => {
  const { handle, controller, calls } = setup()
  const args = {
    devices: [device, other],
    parallelism: 1,
    script: { version: 1, steps: [{ action: 'pause', ms: 5000 }, { action: 'home' }] },
  }
  const first = handle('run', args)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal((await handle('status')).running.steps, 2)
  assert.equal((await handle('run', args)).error, 'BUSY')
  assert.equal((await handle('record', { device })).error, 'BUSY')
  assert.equal((await handle('cancel')).running.cancelling, true)
  const { report } = await first
  assert.equal(report.passed, false)
  assert.deepEqual(
    report.results.map((r) => r.steps[0].code),
    ['CANCELLED', 'CANCELLED'],
  )
  assert.deepEqual(
    calls.map(([op]) => op),
    ['devices.list', 'sessions.start', 'sessions.wait', 'sessions.release'],
  )
  assert.equal(new Set(calls.map(([, owner]) => owner)).size, 1)
  assert.match(calls[0][1], /^phone\.workflow\./)
  assert.equal((await handle('status')).running, undefined)
  const next = handle('run', args)
  controller.reset()
  assert.equal((await next).report.passed, false)
  assert.equal(calls.length, 4)
})

test('prototype keys, sparse arrays, ambiguous bindings and oversized device batches fail before dispatch', () => {
  const script = { version: 1, steps: [{ action: 'type', variable: 'input1' }] }
  const args = { devices: [device], variables: { input1: 'abc' } }
  for (const bad of [
    Array(1),
    Array(maxSteps + 1).fill({ action: 'observe' }),
    [{ action: 'type', variable: '__proto__' }],
    [JSON.parse('{"action":"observe","__proto__":{"action":"home"}}')],
    [{ action: 'tap', x: NaN, y: 0 }],
    [{ action: 'pause', ms: 1.5 }],
    [{ action: 'key', key: 'volume-up' }],
  ])
    assert.throws(() => parseWorkflow({ ...script, steps: bad }), { code: 'INVALID_ARGUMENT' })
  for (const variables of [
    {},
    Object.create({ input1: 'x' }),
    { input1: 'a\0b' },
    JSON.parse('{"input1":"abc","__proto__":"x"}'),
  ])
    assert.throws(() => parseRun(script, { ...args, variables }), { code: 'INVALID_ARGUMENT' })
  assert.throws(() => parseRun(script, { ...args, devices: Array.from({ length: 9 }, (_, i) => 'd' + i) }), {
    code: 'INVALID_ARGUMENT',
  })
})

test('only idle time after releasing a held gesture is used as the delay before the next tap', async () => {
  const { handle, recorder } = setup()
  await handle('record', { device })
  for (const [action, time] of [
    ['down', 1000],
    ['up', 4500],
    ['down', 4600],
    ['up', 4650],
    ['down', 5210],
    ['up', 5260],
  ]) {
    await recorder.observe(
      device,
      async () => {},
      (r) => r.native({ type: 'touch', x: 0.2, y: 0.6, action, display }, time),
    )
  }
  const { captured } = await handle('finish')
  assert.deepEqual(
    captured.script.steps.map((s) => s.action),
    ['swipe', 'tap', 'tap'],
  )
  assert.equal(captured.script.steps[0].durationMs, 3500)
  assert.equal(captured.script.steps[1].delayMs, undefined)
  assert.equal(captured.script.steps[2].delayMs, 560)
})
