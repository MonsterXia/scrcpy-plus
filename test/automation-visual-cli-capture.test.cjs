// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { visualCapture } = load('src/cli/visualCapture.ts')
const { captureCheckpoint } = load('src/automation/checkpointControls.ts')
const { bindWorkflowTarget } = load('src/common/automation/workflowRetry.ts')
const { PhoneSession } = load('src/automation/phoneSession.ts')

const device = 'android:sample'
const platform = 'android'
const session = 'private-session'
const target = { key: device, connectionId: 'sample', state: 'ready', platform, transport: 'usb', androidAttachment: 7 }
const lease = { device, platform, session, lease: 'private-lease', checkAttachment: bindWorkflowTarget([target], device).check }
const controls = { confirm: { android: { resourceId: 'org.demo:id/confirm' } } }
const tree = Buffer.from('<hierarchy rotation="0"><node package="org.demo" resource-id="org.demo:id/confirm" ' +
  'class="android.widget.Button" enabled="true" clickable="true" bounds="[10,20][50,40]"/></hierarchy>')

function setup(change = () => {}, createReader = visualCapture) {
  const calls = []
  const abort = new AbortController()
  const context = { clientId: 'workflow:private', deadline: Date.now() + 5000, signal: abort.signal }
  const call = async (op, params, c) => {
    assert.equal(c.clientId, context.clientId)
    assert.ok(c.deadline <= context.deadline)
    calls.push(op)
    const n = calls.filter(item => item === op).length
    let result
    switch (op) {
      case 'sessions.get':
        assert.deepEqual(params, { session })
        result = { deviceKey: device, platform, sessionId: session, revision: 2, state: 'running' }
        break
      case 'screen.capture':
        assert.deepEqual(params, { session, maxAgeMs: 2000, allowStale: false })
        result = {
          frame: { sessionId: session, frameId: 'private-frame-' + n, clock: 'host', stale: false,
            mimeType: 'image/png', sequence: n, generation: 3, displayRevision: 2, geometryEpoch: 4,
            capturedAt: Date.now(), width: 100, height: 200, rotation: 0 },
          // Pixel decoding is tested separately. Mark each export with its ordinal.
          bytes: Buffer.from([n]),
        }
        break
      case 'devices.list':
        assert.deepEqual(params, {})
        result = { devices: [{ ...target }] }
        break
      case 'apps.top':
        assert.deepEqual(params, { device })
        result = { name: 'org.demo', pid: 32 }
        break
      case 'layout.dump':
        assert.deepEqual(params, { device, withDisplay: true })
        result = { artifact: { width: 200, height: 400, mimeType: 'application/xml' }, bytes: tree }
        break
      default: assert.fail('Unexpected operation ' + op)
    }
    change(op, n, result, abort)
    return result
  }
  const read = createReader(call)
  return { calls, context, cancel: () => abort.abort(), fixed: () => read(session, context),
    capture: (mappings, original = lease) => captureCheckpoint(call, original, context, read, mappings) }
}

function clocked(t, change, elapsed = ms => ms) {
  const waits = []
  const clock = { now: 10000 }
  const reader = load('src/cli/visualCapture.ts', {
    'node:timers/promises': {
      async setTimeout(ms, _value, { signal }) {
        assert.equal(signal, fixture.context.signal)
        waits.push(ms)
        clock.now += elapsed(ms)
      },
    },
  })
  t.mock.method(Date, 'now', () => clock.now)
  const fixture = setup(change, reader.visualCapture)
  return { ...fixture, clock, waits }
}

function aheadBy(ms) {
  return (op, _n, result) => {
    if (op === 'screen.capture') result.frame.capturedAt += ms
  }
}

for (const lead of [1, 2]) {
  test(`a ${lead} ms host clock lead waits locally and keeps the original frame time`, async t => {
    const fixture = clocked(t, aheadBy(lead), ms => ms === lead ? ms + 1 : ms)
    const { metadata, png } = await fixture.fixed()
    assert.deepEqual(fixture.waits, [lead, 75, lead])
    assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture', 'screen.capture', 'sessions.get'])
    assert.equal(metadata.capturedAt, fixture.clock.now - 1)
    assert.deepEqual([...png], [2])
  })
}

for (const [lead, waits] of [[1, [1]], [2, [2]], [3, []]]) {
  test(`a host frame still ${lead} ms in the future is unavailable without another request`, async t => {
    const fixture = clocked(t, aheadBy(lead), () => 0)
    await assert.rejects(fixture.fixed(), { code: 'UNAVAILABLE' })
    assert.deepEqual(fixture.waits, waits)
    assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture'])
  })
}

test('no clock wait when the frame time would reach the deadline', async t => {
  const fixture = clocked(t, aheadBy(2))
  fixture.context.deadline = fixture.clock.now + 2
  await assert.rejects(fixture.fixed(), { code: 'UNAVAILABLE' })
  assert.deepEqual(fixture.waits, [])
  assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture'])
})

for (const code of ['CANCELLED', 'TIMEOUT']) {
  test(`clock recheck respects ${code} before requesting another frame`, async t => {
    const fixture = clocked(t, aheadBy(1), () => {
      if (code === 'TIMEOUT') return 5000
      fixture.cancel()
      throw new Error('timer aborted')
    })
    await assert.rejects(fixture.fixed(), { code })
    assert.deepEqual(fixture.waits, [1])
    assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture'])
  })
}

test('a backwards clock adjustment during the final ownership check rejects a future frame', async t => {
  const fixture = clocked(t, (op, n) => {
    if (op === 'sessions.get' && n === 2) fixture.clock.now--
  })
  await assert.rejects(fixture.fixed(), { code: 'UNAVAILABLE' })
  assert.deepEqual(fixture.waits, [75])
})

test('a new export is insufficient until sequence and host time advance past the checkpoint', async () => {
  const fixture = setup((op, n, result) => {
    if (op !== 'screen.capture') return
    if (n < 4) result.frame.capturedAt = old
    if (n === 2) result.frame.sequence = 1
  })
  const old = Date.now() - 100
  const { metadata, png, anchors } = await fixture.capture({ onlyIos: { ios: { role: 'Button' } } })
  assert.deepEqual([...png], [4])
  assert.deepEqual(anchors, { onlyIos: 'unmapped' })
  assert.deepEqual(metadata, { width: 100, height: 200, rotation: 0, geometryEpoch: 4, generation: 3,
    sequence: 4, capturedAt: metadata.capturedAt })
  assert.deepEqual(fixture.calls, ['sessions.get', ...Array(4).fill('screen.capture'), 'sessions.get'])
})

test('invalid frames and other sessions cannot satisfy a checkpoint', async () => {
  for (const patch of [
    { sessionId: 'other' }, { frameId: '' }, { clock: 'remote' }, { stale: true }, { stale: undefined },
    { mimeType: 'image/jpeg' }, { generation: 0 }, { displayRevision: undefined }, { geometryEpoch: -1 },
    { sequence: 1.5 }, { width: 16385 }, { height: 0 }, { rotation: 45 },
    { capturedAt: NaN }, { capturedAt: Date.now() + 100000 }, { capturedAt: Date.now() - 2001 },
  ]) {
    const fixture = setup((op, _n, result) => {
      if (op === 'screen.capture') Object.assign(result.frame, patch)
    })
    await assert.rejects(fixture.fixed(), { code: 'UNAVAILABLE' })
    assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture'])
  }
  await assert.rejects(setup((op, _n, result) => {
    if (op === 'screen.capture') result.bytes = { path: 'not-a-source' }
  }).fixed(), { code: 'UNAVAILABLE' })
})

test('resets and display changes invalidate the whole fresh frame, even at the same size', async () => {
  for (const patch of [{ generation: 4 }, { displayRevision: 3 }, { geometryEpoch: 5 }, { rotation: 180 },
    { height: 201 }, { width: 99 }, { revision: 3 }]) {
    const fixture = setup((op, n, result) => {
      if (n !== 2) return
      if ('revision' in patch && op === 'sessions.get') Object.assign(result, patch)
      else if (op === 'screen.capture') Object.assign(result.frame, patch)
    })
    await assert.rejects(fixture.fixed(), { code: 'UNAVAILABLE', message: 'Mirror reset' })
  }
})

test('a cancelled or timed out poll sends no more requests', async () => {
  const fixture = setup((op, _n, _result, abort) => {
    if (op === 'screen.capture') setImmediate(() => abort.abort())
  })
  await assert.rejects(fixture.fixed(), { code: 'CANCELLED' })
  assert.deepEqual(fixture.calls, ['sessions.get', 'screen.capture'])
  const stale = setup((op, _n, result) => {
    if (op === 'screen.capture') result.frame.sequence = 1
  })
  stale.context.deadline = Date.now() + 40
  await assert.rejects(stale.fixed(), { code: 'TIMEOUT' })
})

test('one fresh frame is bracketed by aligned hierarchy reads, display, lease and device checks', async () => {
  const fixture = setup()
  const result = await fixture.capture(controls)
  assert.deepEqual(result.anchors, { confirm: { x: 5, y: 10, width: 20, height: 10 } })
  assert.deepEqual([...result.png], [3])
  assert.doesNotMatch(JSON.stringify(result), /private|org\.demo|resource-id/)
  assert.deepEqual(fixture.calls, [
    'sessions.get', 'devices.list', 'screen.capture', 'apps.top', 'layout.dump',
    'sessions.get', 'screen.capture', 'screen.capture', 'sessions.get',
    'layout.dump', 'apps.top', 'screen.capture', 'devices.list', 'sessions.get',
  ])
})

test('control evidence fails closed across reconnections, app switches and rotations without losing fixed pixels', async () => {
  for (const [when, n, update, reason] of [
    ['devices.list', 1, data => { delete data.devices[0].androidAttachment }],
    ['devices.list', 2, data => { data.devices[0].androidAttachment++ }],
    ['devices.list', 2, data => { data.devices.push(data.devices[0]) }],
    ['sessions.get', 4, data => { data.revision++ }],
    ['screen.capture', 4, data => { data.frame.displayRevision++ }],
    ['screen.capture', 4, data => { data.frame.rotation = 180 }],
    ['screen.capture', 4, data => { data.frame.stale = true }],
    ['apps.top', 2, data => { data.pid++ }, 'unstable'],
    ['layout.dump', 2, data => { data.bytes = Buffer.from(tree.toString().replace('10,20', '12,20')) }, 'unstable'],
  ]) {
    const result = await setup((op, count, data) => {
      if (op === when && count === n) update(data)
    }).capture(controls)
    assert.deepEqual(result.anchors, { confirm: reason ?? 'generation' }, when)
    assert.ok(result.png.byteLength)
  }
})

test('same-key replacement between lease acquisition and first sample is not accepted as the original device', async () => {
  const phone = new PhoneSession(async op => {
    if (op === 'devices.list') return { devices: [{ ...target, androidAttachment: 6 }] }
    if (op === 'sessions.start') return { deviceKey: device, platform, sessionId: session, leaseId: 'lease' }
    if (op === 'sessions.wait' || op === 'sessions.release') return {}
    assert.fail('Unexpected operation ' + op)
  }, ['android'], 'workflow')
  const fixture = setup()
  const acquired = await phone.ensure(device, fixture.context)
  try {
    assert.equal(typeof acquired.checkAttachment, 'function')
    assert.throws(() => acquired.checkAttachment([target]), { code: 'NOT_FOUND' })
    assert.doesNotMatch(JSON.stringify(acquired), /androidAttachment|connectionId/)
    assert.deepEqual((await fixture.capture(controls, acquired)).anchors, { confirm: 'generation' })
    assert.ok(!fixture.calls.includes('layout.dump'))
  } finally {
    await phone.release()
  }
})
