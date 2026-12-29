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

function setup(recordingSource, respond) {
  const recorder = new MirrorRecording()
  const disk = new Map()
  let fail = false
  const calls = []
  const controller = new DesktopWorkflow({
    recorder,
    recordingSource,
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
      if (respond) return respond(op, p)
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

test('orientation preflight accepts device keys alone and never calls the device service', async () => {
  const reads = []
  const desktop = new DesktopWorkflow({
    recorder: {},
    orientation(key) {
      reads.push(key)
      if (key === device) return 'landscape'
    },
  })
  const request = { command: 'tap-orientations', devices: [other, device] }
  for (const fields of [{ devices: [] }, { devices: [device, device] }, { script: {} }, { variables: {} }])
    assert.equal((await desktop.handle({ ...request, ...fields })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await desktop.handle(request), { orientations: [null, 'landscape'] })
  assert.deepEqual(reads, [other, device])
})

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
  assert.deepEqual(await handle('list'), { saved: [], folders: [] })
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

const canvas = { width: 864, height: 1920, rotation: 0, geometryEpoch: 17 }
function hierarchy(nodes, extra = {}) {
  return {
    artifact: { mimeType: 'application/xml', width: 1080, height: 2400, ...extra },
    bytes: Buffer.from('<hierarchy rotation="0">' + nodes + '</hierarchy>'),
  }
}
const button = (label, y = 1500) =>
  `<node class="android.widget.Button" text="${label}" bounds="[240,${y - 50}][840,${y + 50}]"/>`
const source = (read, overrides) => ({
  ...canvas,
  platform: 'android',
  current: () => true,
  read,
  ...overrides,
})
const touch = (recorder, action, geometry = canvas, send = async () => {}, key = device) =>
  recorder.observe(key, send, (r, time, layout) =>
    r.native({ type: 'touch', action, display: geometry, x: 0.5, y: 0.625 }, time, layout),
  )

const title = (text, attrs = '') =>
  `<node class="TextView" text="${text}" bounds="[20,80][800,180]" ${attrs}/>`
async function recordingPage(options = {}) {
  let page = options.before ?? hierarchy(button('Continue'))
  let current = true
  let reads = 0
  const fixture = setup(() => source(async () => {
    reads++
    return page
  }, { current: () => current, ...options.source }))
  await fixture.handle('record', { device, suggestAssertions: options.enabled ?? true })
  return {
    ...fixture,
    reads: () => reads,
    disconnect: () => { current = false },
    page: next => { page = next },
    tap: async () => {
      await touch(fixture.recorder, 'down')
      await touch(fixture.recorder, 'up')
    },
  }
}

test('only explicit opt-in yields a stable new page title outside the original recording', async () => {
  assert.equal((await setup().handle('record', { device, suggestAssertions: 'true' })).error, 'INVALID_ARGUMENT')
  for (const enabled of [false, true]) {
    const f = await recordingPage({ enabled })
    await f.tap()
    f.page(hierarchy(title('Ready Android') + title('Other private page text')))
    const { captured } = await f.handle('finish')
    if (enabled) {
      const delayMs = captured.assertions[0].delayMs
      assert.ok(Number.isInteger(delayMs) && delayMs >= 150 && delayMs <= 3500)
      assert.deepEqual(captured.assertions, [{ index: 0, text: 'Ready Android', delayMs }])
    } else assert.equal(captured.assertions, undefined)
    assert.deepEqual(captured.script.steps, [{ action: 'tap', x: 0.5, y: 0.625, orientation: 'portrait' }])
    assert.doesNotMatch(JSON.stringify(captured), /private|hierarchy|bounds|TextView|simulated:/i)
    if (!enabled) assert.equal(f.reads(), 1)
    assert.deepEqual(f.calls, [])
    await f.handle('save', { name: 'unchanged', script: captured.script })
    assert.doesNotMatch(JSON.stringify([...f.disk]), /Ready|assertions|Continue|hierarchy|bounds/)
  }
})

test('unverifiable or sensitive pages cannot supply text assertions', async () => {
  const cases = [
    undefined, hierarchy(''), hierarchy(title('Hidden', 'visible="false"')), hierarchy(title('Private', 'sensitive="true"')),
    hierarchy(title('Private', 'password="true"')), hierarchy(title('Private', 'editable="true"')),
    hierarchy(title('Private', 'isEditable="unknown"')), hierarchy(title('Private', 'resource-id="demo:id/secret"')),
    ...['api_key', 'apiKeyValue', 'access-key', 'privateKey', 'PINValue', 'pin_value', 'otp-code'].map(id =>
      hierarchy(title('ExampleOnly', `resource-id="demo:id/${id}"`))),
    hierarchy(title('ExampleOnly', 'content-desc="API key"')),
    hierarchy(title('Private', 'truncated="true"')), hierarchy(title('Private'), { truncated: true }),
    hierarchy(title('Private', 'incomplete="true"')), hierarchy(title('Private'), { incomplete: true }),
    { ...hierarchy(title('Private')), incomplete: true },
    hierarchy(title('Private'), { byteLength: 1 }), hierarchy(title('Private'), { width: 900 }),
    hierarchy('<node class="EditText" text="Private" bounds="[0,0][10,10]"/>' + title('Private')),
    hierarchy('<node class="TextInput">' + title('Private') + '</node>'),
    hierarchy(title('Private', 'enabled="false"')),
  ]
  for (const page of cases) {
    const f = await recordingPage()
    await f.tap()
    f.page(page)
    await f.handle('status')
    const { captured } = await f.handle('finish')
    assert.equal(captured.assertions, undefined)
    assert.doesNotMatch(JSON.stringify(captured), /ExampleOnly|Private|Hidden|TextInput|hierarchy|bounds/i)
  }
})

test('unchanged pages, existing substrings, transients and untrusted titles are excluded', async () => {
  for (const page of [
    hierarchy(button('Continue')), hierarchy(button('Continue') + title('Notification')),
    hierarchy(title('TINUE')), hierarchy(title('Password') + title('Code 123456') + title('user@example.test')),
  ]) {
    const f = await recordingPage()
    await f.tap()
    f.page(page)
    await f.handle('status')
    await new Promise(resolve => setTimeout(resolve, 175))
    await f.handle('status')
    f.page(hierarchy(title('Transient')))
    await f.handle('status')
    f.disconnect()
    assert.equal((await f.handle('finish')).captured.assertions, undefined)
  }
})

test('new input retires an in-flight page comparison and later typing also filters earlier echoes', async () => {
  for (const earlier of [false, true]) {
    const f = await recordingPage()
    await f.tap()
    f.page(hierarchy(title('Search PrivateValue')))
    await f.handle('status')
    if (earlier) {
      await new Promise(resolve => setTimeout(resolve, 175))
      await f.handle('status')
    }
    f.recorder.invalidate(device, 'privatevalue')
    await f.handle('status')
    await f.recorder.observe(device, async () => {}, (capture, now, layout) =>
      capture.native({ type: 'key', keyCode: 4 }, now, layout))
    f.page(hierarchy(title('Private')))
    const { captured } = await f.handle('finish')
    assert.deepEqual(captured.script.steps.map(step => step.action), ['tap', 'back'])
    assert.equal(captured.assertions, undefined)
    assert.doesNotMatch(JSON.stringify(captured), /Private/i)
  }
})

test('a delayed key acknowledgement cannot claim a later page after a competing action', async () => {
  const f = await recordingPage()
  const sent = Promise.withResolvers()
  const pending = f.recorder.observe(device, () => sent.promise, (capture, now, layout) =>
    capture.native({ type: 'key', keyCode: 4 }, now, layout))
  f.recorder.invalidate(device)
  f.page(hierarchy(title('Different Page')))
  sent.resolve()
  await pending
  const { captured } = await f.handle('finish')
  assert.deepEqual(captured.script.steps, [{ action: 'back' }])
  assert.equal(captured.assertions, undefined)
})

test('invalidate during a pending down retires both suggestions, while a queued up preserves them', async () => {
  for (const invalidate of [true, false]) {
    const f = await recordingPage()
    const sent = Promise.withResolvers()
    const down = touch(f.recorder, 'down', canvas, () => sent.promise)
    if (invalidate) f.recorder.invalidate(device)
    const up = invalidate ? undefined : touch(f.recorder, 'up', canvas, () => down)
    sent.resolve()
    await down
    await (up ?? touch(f.recorder, 'up'))
    f.page(hierarchy(title('Final Page')))
    const { captured } = await f.handle('finish')
    assert.equal(captured.script.steps.length, 1)
    assert.equal(captured.suggestions?.[0].label, invalidate ? undefined : 'Continue')
    assert.equal(captured.assertions?.[0].text, invalidate ? undefined : 'Final Page')
  }
})

test('a key or scroll between down and up prevents the tap from claiming that navigation', async () => {
  for (const input of [{ type: 'key', keyCode: 4 }, { type: 'scroll', dx: 0, dy: 1, x: 0.5, y: 0.5, display: canvas }]) {
    const f = await recordingPage()
    await touch(f.recorder, 'down')
    await f.recorder.observe(device, async () => {}, (capture, now, layout) => capture.native(input, now, layout))
    await touch(f.recorder, 'up')
    f.page(hierarchy(title('Unrelated Page')))
    const { captured } = await f.handle('finish')
    assert.equal(captured.script.steps.length, 2)
    assert.equal(captured.suggestions, undefined)
    assert.equal(captured.assertions, undefined)
  }
})

test('successive navigations keep independent insertion points, including coordinate-only taps', async () => {
  const f = await recordingPage({ before: hierarchy(title('Start')) })
  await f.tap()
  f.page(hierarchy(title('Review')))
  await f.handle('status')
  await new Promise(resolve => setTimeout(resolve, 175))
  await f.handle('status')
  await f.tap()
  f.page(hierarchy(title('Completed')))
  const { captured } = await f.handle('finish')
  assert.deepEqual(captured.assertions.map(({ index, text }) => ({ index, text })),
    [{ index: 0, text: 'Review' }, { index: 1, text: 'Completed' }])
  assert.equal(captured.suggestions, undefined)
  assert.deepEqual(captured.script.steps.map(s => s.action), ['tap', 'tap'])
})

test('Harmony navigation receives a local assertion and iOS never polls the WDA input queue', async () => {
  for (const platform of ['harmony', 'ios']) {
    const f = await recordingPage({ source: { platform } })
    await f.recorder.observe(device, async () => {}, (capture, now, layout) => capture.harmonyInput(2, now, layout))
    f.page(hierarchy(title('操作完成')))
    const { captured } = await f.handle('finish')
    assert.deepEqual(captured.assertions?.map(item => item.text), platform === 'harmony' ? ['操作完成'] : undefined)
    if (platform === 'ios') assert.equal(f.reads(), 0)
  }
})

test('a suggested tap survives confirmation and reload, then follows the button moved up by 200 pixels', async () => {
  let page = hierarchy(button('Save') + button('Cancel', 1700))
  let reads = 0
  const taps = []
  const { handle, recorder, disk } = setup(
    (key) => {
      assert.equal(key, device)
      return source(async () => {
        reads++
        return page
      })
    },
    (op, params) => {
      if (op === 'layout.dump') return page
      if (op === 'screen.capture') {
        const frame = { frameId: 'f', sessionId: params.session, width: 1080, height: 2400, stale: false }
        return { frame, bytes: new Uint8Array() }
      }
      if (op === 'input.tap') {
        taps.push([params.x, params.y])
        return { observationToken: 'done' }
      }
      throw Error('unexpected operation')
    },
  )
  await handle('record', { device })
  await touch(recorder, 'down', canvas, async () => {}, other)
  await touch(recorder, 'down', canvas, async () => {
    // The app changes *before* down is acknowledged. No post-click sample
    // can be used to explain this tap.
    page = hierarchy(button('Save', 1300) + button('Cancel'))
  })
  await handle('status')
  await touch(recorder, 'up')
  const { captured } = await handle('finish')
  assert.equal(reads, 1)
  assert.deepEqual(captured.suggestions, [{ index: 0, label: 'Save', role: 'Button' }])
  assert.deepEqual(captured.script.steps, [{ action: 'tap', x: 0.5, y: 0.625, orientation: 'portrait' }])
  const { index, label, role } = captured.suggestions[0]
  captured.script.steps[index] = { action: 'tap', label, role }
  await handle('save', { name: 'demo', script: captured.script })
  const { script } = (await handle('list')).saved[0]
  assert.deepEqual(script.steps, [{ action: 'tap', label: 'Save', role: 'Button' }])
  assert.doesNotMatch(JSON.stringify([...disk]), /suggestions|hierarchy|simulated:|Cancel|bounds/)
  assert.equal((await handle('run', { script, devices: [other] })).report.passed, true)
  assert.deepEqual(taps, [[540, 1300]])
  page = hierarchy(button('Save', 1300) + button('Cancel', 1320))
  const result = (await handle('run', { script, devices: [other] })).report.results[0]
  assert.equal(result.steps[0].code, 'AMBIGUOUS_TARGET')
  assert.deepEqual(taps, [[540, 1300]])
})

test('a unique edge hit cannot recommend a target whose center would tap its child', async () => {
  const { handle, recorder } = setup(() => source(async () => hierarchy(
    '<node class="LinearLayout" clickable="true" text="Confirm" bounds="[100,1500][980,1700]">' +
      '<node class="Button" clickable="true" text="Cancel" bounds="[450,1530][630,1670]"/></node>',
  )))
  await handle('record', { device })
  for (const action of ['down', 'up']) {
    await recorder.observe(device, async () => {}, (r, time, layout) =>
      r.native({ type: 'touch', action, display: canvas, x: 0.2, y: 2 / 3 }, time, layout),
    )
  }
  const { captured } = await handle('finish')
  assert.equal(captured.suggestions, undefined)
  assert.deepEqual(captured.script.steps, [{ action: 'tap', x: 0.2, y: 2 / 3, orientation: 'portrait' }])
})

test('recording withholds a unique edge hit when replay would land outside or behind another control', async () => {
  for (const [platform, nodes, x] of [
    ['harmony', '<Button text="Private" bounds="[41,260][42,340]"/>', 41],
    ['android', '<Button text="Private" bounds="[40,260][44,340]"/><Button text="Other" bounds="[43,260][44,340]"/>', 40],
    ['android', '<Button text="Private" bounds="[40,260][440,340]"/><Button enabled="false" bounds="[100,260][360,340]"/>', 40],
  ]) {
    const { handle, recorder } = setup(() => source(
      async () => hierarchy(nodes, { width: 480, height: 800 }), { ...display, platform },
    ))
    await handle('record', { device })
    for (const action of ['down', 'up']) {
      await recorder.observe(device, async () => {}, (r, time, layout) => {
        if (platform === 'harmony')
          r.harmonyTouch(action === 'down' ? 'touchDown' : 'touchUp', x, 300, time, { width: 480, height: 800 }, layout)
        else r.native({ type: 'touch', action, display, x: x / 480, y: 300 / 800 }, time, layout)
      })
    }
    const { captured } = await handle('finish')
    assert.equal(captured.suggestions, undefined, nodes)
    assert.deepEqual(captured.script.steps.map(step => step.action), ['tap'])
    assert.doesNotMatch(JSON.stringify(captured), /Private|Other|bounds/)
  }
})

test('only a complete, unique and non-sensitive hit on the same display may leave the recorder', async () => {
  for (const [name, read, input = canvas] of [
    ['absent', async () => undefined],
    [
      'failed',
      async () => {
        throw Error('private read failure')
      },
    ],
    ['clipped', async () => hierarchy(button('Private'), { truncated: true })],
    ['shortened', async () => hierarchy(button('Private') + button('X'.repeat(121), 1700))],
    ['duplicate', async () => hierarchy(button('Private') + button('Private', 1700))],
    ['identifier', async () => hierarchy(button(device))],
    ['same rectangle', async () => hierarchy(button('Private') + button('Overlay'))],
    ['overlap', async () => hierarchy(button('Private') + button('Overlay', 1520))],
    ['off target', async () => hierarchy(button('Private', 1700))],
    ['input', async () => hierarchy(button('Private').replace('Button', 'EditText'))],
    ['password', async () => hierarchy(button('Private').replace('<node', '<node password="true"'))],
    ['rotated layout', async () => hierarchy(button('Private'), { width: 2400, height: 1080 })],
    ...['', ' rotation="2"'].map((rotation) => ['missing or inverted rotation', async () => ({
      ...hierarchy(''), bytes: Buffer.from('<hierarchy' + rotation + '>' + button('Private') + '</hierarchy>'),
    })]),
    ['wrong size', async () => hierarchy(button('Private'), { width: 1440 })],
    ['another canvas', async () => hierarchy(button('Private')), { ...canvas, width: 850 }],
    ['same-size turn', async () => hierarchy(button('Private')), { ...canvas, rotation: 180 }],
    ['obsolete epoch', async () => hierarchy(button('Private')), { ...canvas, geometryEpoch: 18 }],
  ]) {
    const { handle, recorder } = setup(() => source(read))
    await handle('record', { device })
    let sent = 0
    for (const action of ['down', 'up']) await touch(recorder, action, input, async () => sent++)
    const { captured } = await handle('finish')
    assert.equal(sent, 2, name)
    assert.equal(captured.suggestions, undefined, name)
    assert.deepEqual(
      captured.script.steps,
      [{ action: 'tap', x: 0.5, y: 0.625, orientation: 'portrait' }],
      name,
    )
    assert.doesNotMatch(JSON.stringify(captured), /private|hierarchy|simulated:/i, name)
  }
})

test('a stalled layout cannot delay the gesture, be reused on the next page or leak across recordings', async () => {
  const late = Promise.withResolvers()
  const signals = []
  const { handle, recorder } = setup(() =>
    source((signal) => {
      signals.push(signal)
      return late.promise
    }),
  )
  await handle('record', { device })
  await handle('status')
  assert.equal(signals.length, 1)
  const sent = []
  for (const phase of ['down', 'up']) {
    const write = touch(recorder, phase, canvas, async () => sent.push(phase))
    assert.equal(sent.at(-1), phase)
    await write
  }
  assert.equal(signals[0].aborted, true)
  assert.equal((await handle('finish')).captured.suggestions, undefined)
  await handle('record', { device })
  recorder.interrupt(device)
  assert.equal(signals[1].aborted, true)
  await handle('finish')
  await handle('record', { device })
  await touch(recorder, 'down')
  late.resolve(hierarchy(button('Wrong page')))
  await touch(recorder, 'up')
  assert.equal((await handle('finish')).captured.suggestions, undefined)
  assert.deepEqual(sent, ['down', 'up'])
})

test('unconfirmed typing cannot leak through a later suggestion or add a type step', async () => {
  const { handle, recorder } = setup(() => source(async () => hierarchy(button('Search for TEST-INPUT'))))
  await handle('record', { device })
  await assert.rejects(recorder.observe(device, async () => { throw Error('lost ack') }, () => {}, 'Test-Input'))
  await handle('status')
  await touch(recorder, 'down')
  await touch(recorder, 'up')
  const { captured } = await handle('finish')
  assert.equal(captured.suggestions, undefined)
  assert.deepEqual(captured.script.steps.map(({ action }) => action), ['tap'])
})

test('multiline paste filters individual rows in earlier and later label suggestions, with a bounded fallback', () => {
  const { Recording } = load('src/common/automation/recording.ts')
  for (const lines of [32, 33]) {
    const recording = new Recording()
    const tap = label => recording.add(
      { action: 'tap', x: .5, y: .5, orientation: 'portrait' },
      { start: 1, target: { label, role: 'Button' } },
    )
    tap('Earlier')
    tap('Search 粘贴标记🚀')
    recording.excludeInput(['First-line', '粘贴标记🚀', 'Last-line', ...Array(lines - 3).fill('row')].join('\r\n'))
    tap('Search LAST-LINE')
    tap('Later')
    assert.deepEqual(recording.suggestions.map(s => s.label), lines === 32 ? ['Earlier', 'Later'] : [])
    assert.doesNotMatch(JSON.stringify(recording.snapshot(true)), /粘贴标记|🚀|last-line/i)
    assert.equal(recording.snapshot().steps.length, 4)
  }
})

test('typing echoed into a button cannot become a recorded suggestion', async () => {
  for (const platform of ['android', 'harmony']) {
    const { handle, recorder } = setup(() =>
      source(async () => hierarchy(button('Search for TEST-INPUT')), { platform }),
    )
    await handle('record', { device })
    await recorder.observe(
      device,
      async () => {},
      (r, time) => {
        const action = { type: 'text', text: 'Test-Input' }
        if (platform === 'android') r.native(action, time)
        else r.harmonyInput(action, time)
      },
    )
    await handle('status')
    if (platform === 'android') {
      await touch(recorder, 'down')
      await touch(recorder, 'up')
    } else {
      for (const channel of ['touchDown', 'touchUp']) {
        await recorder.observe(
          device,
          async () => {},
          (r, time, layout) =>
            r.harmonyTouch(channel, 540, 1500, time, { width: 1080, height: 2400 }, layout),
        )
      }
    }
    const { captured } = await handle('finish')
    assert.equal(captured.suggestions, undefined)
    assert.equal(captured.script.steps[1].action, 'tap')
    assert.doesNotMatch(JSON.stringify(captured), /test-input/i)
  }
})

test('a turn or connection change between press and release invalidates the candidate', async () => {
  let active = true
  const { handle, recorder } = setup(() =>
    source(async () => hierarchy(button('Save')), { current: () => active }),
  )
  await handle('record', { device })
  await touch(recorder, 'down')
  active = false
  await touch(recorder, 'up')
  const { captured } = await handle('finish')
  assert.equal(captured.suggestions, undefined)
  assert.equal(captured.script.steps.length, 1)
})

test('Harmony uses physical dimensions and iOS skips speculative reads on the WDA input queue', async () => {
  for (const platform of ['harmony', 'ios']) {
    let reads = 0
    const { handle, recorder } = setup(() => source(async () => {
      reads++
      return hierarchy(button('Save'))
    }, { platform }))
    await handle('record', { device })
    await recorder.observe(
      device,
      async () => {},
      (r, time) => r.native({ type: 'text', text: 'PRIVATE' }, time),
    )
    await handle('status')
    if (platform === 'harmony') {
      for (const phase of ['touchDown', 'touchUp'])
        await recorder.observe(
          device,
          async () => {},
          (r, time, layout) => r.harmonyTouch(phase, 540, 1500, time, { width: 1080, height: 2400 }, layout),
        )
    } else {
      await touch(recorder, 'down')
      await touch(recorder, 'up')
    }
    const { captured } = await handle('finish')
    if (platform === 'harmony') {
      assert.deepEqual(captured.suggestions, [{ index: 1, label: 'Save', role: 'Button' }])
    } else {
      assert.equal(reads, 0)
      assert.equal(captured.suggestions, undefined)
      assert.equal(captured.script.steps[1].action, 'tap')
    }
    assert.doesNotMatch(JSON.stringify(captured), /PRIVATE|simulated:|hierarchy/)
  }
})
