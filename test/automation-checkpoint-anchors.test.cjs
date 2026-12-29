// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')

const app = 'org.private.demo'
const id = app + ':id/confirm'
const step = { action: 'assert_app', name: app }
const controls = {
  confirm: { android: { resourceId: id }, harmony: { role: 'Button' }, ios: { role: 'Button' } },
  labeled: { android: { label: 'private', role: 'Button' } },
}
const script = { version: 1, steps: [step, step], project: { apps: {}, controls } }
const display = { width: 100, height: 200, rotation: 0, sequence: 5, generation: 7 }
const projected = { x: 5, y: 10, width: 20, height: 10 }
const xml = (nodes, rotation = 0) => ({
  artifact: { mimeType: 'application/xml', width: 200, height: 400 },
  bytes: Buffer.from(`<hierarchy rotation="${rotation}">${nodes}</hierarchy>`),
})
const button = (x = 10, label = 'private', extra = '') =>
  `<node package="${app}" resource-id="${id}" class="android.widget.Button" enabled="true" clickable="true" ` +
  `bounds="[${x},20][${x + 40},40]" text="${label}" ${extra}/>`
const ios = (rotation, extra) => ({
  artifact: { mimeType: 'application/json' },
  bytes: Buffer.from(JSON.stringify({
    screenWidth: 200, screenHeight: 400, rotation,
    elements: [{ type: 'XCUIElementTypeButton', label: 'private', visible: true, enabled: true,
      rect: { x: 10, y: 20, width: 40, height: 20 }, ...extra }],
  })),
})

function setup({ devices = ['android:one'], layout = () => xml(button()), top, pin, frame } = {}) {
  const events = []
  const count = new Map()
  const read = async () => {
    events.push('frame')
    return { metadata: { ...display, capturedAt: Date.now(), ...frame }, png: new Uint8Array([1]) }
  }
  if (pin !== false) read.pin = key => {
    events.push('pin')
    return metadata => {
      events.push('verify')
      return pin ? pin(key, metadata) : metadata.generation === display.generation
    }
  }
  const desk = fixture(devices, async (op, key, params) => {
    if (op === 'apps.top') {
      events.push('top')
      return top ? top(events) : { name: app, pid: 101 }
    }
    if (op === 'layout.dump') {
      events.push('layout')
      assert.equal(params.withDisplay, true)
      const n = count.get(key) ?? 0
      count.set(key, n + 1)
      return layout(n, key)
    }
  }, read)
  return { ...desk, events, capture: () => desk.run([], { script, checkpoint: 1 }) }
}

test('each device and step brackets a new frame with the current mapped control, never the previous position', async () => {
  const desk = setup({
    devices: ['android:one', 'harmony:two', 'ios:three'],
    layout: (i, key) => key.startsWith('ios:') ? ios(0) : key.startsWith('harmony:') ? xml(button()) :
      i < 2 ? xml(button()) : xml(button(50, 'new caption')),
  })
  const { report, checkpoints } = await desk.run([], { script, checkpoints: [1, 2] })
  assert.equal(report.passed, true)
  assert.equal(checkpoints.length, 2)
  const [a, b] = checkpoints
  assert.deepEqual(a.frames[0].anchors, { confirm: projected, labeled: projected })
  assert.deepEqual(b.frames[0].anchors, { confirm: { ...projected, x: 25 }, labeled: 'missing' })
  for (const group of checkpoints) {
    for (const row of group.frames.slice(1)) {
      assert.deepEqual(row.anchors, { confirm: projected, labeled: 'unmapped' })
    }
  }
  assert.doesNotMatch(JSON.stringify(checkpoints), /private|new caption|resource-id/)
  assert.doesNotMatch(JSON.stringify(report), /private|confirm|anchors/)
  assert.equal(desk.calls.filter(([op]) => op === 'sessions.release').length, 3)
})

test('one strict sample pair covers all aliases and never enters an ordinary fixed-region run', async () => {
  const desk = setup()
  await desk.capture()
  assert.deepEqual(desk.events, ['top', 'pin', 'top', 'layout', 'frame', 'layout', 'top', 'verify', 'top'])
  desk.events.length = 0
  const { checkpoint } = await desk.run([step], { checkpoint: 1 })
  assert.deepEqual(desk.events, ['top', 'frame'])
  assert.equal(Object.hasOwn(checkpoint.frames[0], 'anchors'), false)
  desk.events.length = 0
  const result = await desk.run([], { script: { ...script, project: { apps: {}, controls: {
    onlyIos: { ios: { role: 'Button' } },
  } } }, checkpoint: 1 })
  assert.deepEqual(result.checkpoint.frames[0].anchors, { onlyIos: 'unmapped' })
  assert.deepEqual(desk.events, ['top', 'frame', 'top'])
})

test('missing, duplicate, truncated, changed, unobservable or expired controls do not degrade to old coordinates', async () => {
  for (const [expected, options] of [
    ['missing', { layout: () => xml('') }],
    ['ambiguous', { layout: () => xml(button() + button(60, 'private', 'visible="false"')) }],
    ['truncated', { layout: () => ({ ...xml(button()), truncated: true }) }],
    ['truncated', { layout: i => {
      const tree = xml(button())
      if (i) tree.artifact.truncated = true
      return tree
    } }],
    ['truncated', { layout: () => xml(button(10, 'private', 'incomplete="true"')) }],
    ['truncated', { layout: () => xml(button(10, 'private', 'truncated="true"')) }],
    ['truncated', { layout: () => xml(button(10, 'x'.repeat(121))) }],
    ['orientation', { layout: () => xml(button(), 2) }],
    ['orientation', { frame: { width: 200, height: 100 } }],
    ['generation', { frame: { generation: 8 } }],
    ['generation', { frame: { capturedAt: 1 } }],
    ['generation', { pin: false }],
    ['generation', { pin: () => { throw Error('do not expose') } }],
    ['unstable', { layout: i => xml(button(10, i ? 'after' : 'before')) }],
    ['unstable', { layout: i => xml(button(i ? 30 : 10)) }],
    ['unstable', { top: events => ({ name: app, pid: events.includes('frame') ? 99 : 101 }) }],
    ['unavailable', { layout: () => { throw Error('do not expose') } }],
    ['unavailable', { layout: i => {
      if (i) throw Error('do not expose')
      return xml(button())
    } }],
    ['unavailable', { layout: () => xml(button(10, 'private', 'password="true"')) }],
    ['truncated', { devices: ['ios:one'], layout: () => ios(0, { incomplete: true }) }],
    ['orientation', { devices: ['ios:one'], layout: () => ios(180) }],
  ]) {
    const { checkpoint, report } = await setup(options).capture()
    const [row] = checkpoint.frames
    assert.equal(report.passed, true)
    assert.equal(row.shot.status, 'captured')
    assert.equal(row.anchors.confirm, expected)
    assert.doesNotMatch(JSON.stringify(row), /private|do not expose|resource-id/)
  }
})

test('cancellation cuts off an unresponsive post-frame hierarchy read and releases the lease', { timeout: 2000 }, async () => {
  const desk = setup({ layout: async i => {
    if (i === 1) {
      await desk.cancel()
      return new Promise(() => {})
    }
    return xml(button())
  } })
  const { checkpoint } = await desk.capture()
  assert.equal(checkpoint.frames[0].shot.status, 'cancelled')
  assert.equal(checkpoint.frames[0].anchors, undefined)
  assert.equal(desk.calls.filter(([op]) => op === 'sessions.release').length, 1)
})
