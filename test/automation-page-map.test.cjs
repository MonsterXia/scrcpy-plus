// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')
const a = 'android:alpha', b = 'android:beta'
const app = 'org.example.shop'
const pause = { action: 'pause', ms: 1 }
const choice = f => ({ device: a, platform: 'android', app, connection: variableTarget(f.devices, a) })
function page(id, label = 'Rae@example.invalid', owner = app) {
  return {
    artifact: { mimeType: 'application/xml', width: 1080, height: 2400 },
    bytes: Buffer.from('<hierarchy rotation="0">' +
      '<node package="' + owner + '" class="android.widget.Button" resource-id="' + owner +
      ':id/' + id + '" text="' + label + '" enabled="true" clickable="true" bounds="[20,110][660,300]"/>' +
      '<node package="' + owner + '" class="EditText" text="secret-text" editable="true" bounds="[40,500][820,600]"/>' +
      '</hierarchy>'),
  }
}

test('page recording is opt-in for a single app and target, never part of the portable report or the next run', async () => {
  let label = 'first'
  const f = fixture([a, b], async op => {
    if (op === 'apps.top') return { name: app }
    if (op === 'layout.dump') return page('home', label)
  })
  const plain = await f.run([pause])
  assert.ok(plain.report.passed)
  assert.equal(plain.pageTrace, undefined)
  assert.ok(!f.calls.some(([op]) => op === 'apps.top' || op === 'layout.dump'))
  const grant = choice(f)
  for (const bad of [true, {}, { ...grant, device: 'android:elsewhere' }, { ...grant, app: '*' },
    { ...grant, persist: true }, { ...grant, connection: '' }])
    assert.equal((await f.run([pause], { pageMap: bad })).error, 'INVALID_ARGUMENT')
  const result = await f.run([pause], { pageMap: grant })
  assert.ok(result.report.passed)
  assert.equal(result.pageTrace.runId, result.runInfo.id)
  assert.match(result.pageTrace.version, /^[0-9a-f]{64}$/)
  assert.doesNotMatch(JSON.stringify(result.report), /pageTrace|pageMap|secret-text|first|org.example.shop/)
  assert.doesNotMatch(JSON.stringify(result.pageTrace), /alpha|first|secret-text|:id|home|bytes|text=|png|bounds/)
  const first = result.pageTrace.events[0]
  assert.ok(first.before.key)
  assert.equal(first.before.key, first.after.key)
  assert.ok(f.calls.filter(([op]) => op === 'layout.dump').every(([, key]) => key === a))
  assert.ok(!f.calls.some(([op]) => op === 'screen.capture'))
  label = 'different-person@example.invalid'
  const changed = await f.run([pause], { pageMap: grant })
  assert.equal(changed.pageTrace.events[0].before.key, first.before.key)
  const n = f.calls.length
  assert.equal((await f.run([pause])).pageTrace, undefined)
  assert.ok(!f.calls.slice(n).some(([op]) => op === 'layout.dump'))
})

test('foreground, owner, attachment and truncation failures never invent a page visit', async () => {
  for (const mode of ['outside', 'transition', 'wrongOwner', 'truncated', 'replace', 'read-failed']) {
    let other = mode === 'outside'
    const f = fixture([a], async op => {
      if (op === 'apps.top') return { name: other ? 'org.personal' : app }
      if (op === 'layout.dump') {
        if (mode === 'transition') other = true
        if (mode === 'replace') f.devices[0].androidAttachment++
        if (mode === 'read-failed') throw Error('raw personal content')
        const result = page('home', 'private', mode === 'wrongOwner' ? 'org.personal' : app)
        if (mode === 'truncated') result.artifact.truncated = true
        return result
      }
    })
    const result = await f.run([pause], { pageMap: choice(f) })
    if (mode !== 'replace') assert.ok(result.report.passed)
    if (mode === 'outside') assert.ok(!f.calls.some(([op]) => op === 'layout.dump'))
    assert.doesNotMatch(JSON.stringify(result), /org.personal|raw personal content|private/)
    for (const event of result.pageTrace.events) {
      assert.equal(event.before?.key, undefined, mode)
      assert.equal(event.after?.key, undefined, mode)
    }
  }
})

test('a replaced or ambiguous selection cannot read a layout or start its workflow', async () => {
  for (const change of [
    { androidAttachment: -1 }, { androidAttachment: undefined }, { androidAttachment: 2 },
    { ambiguousIdentity: true }, { state: 'offline' },
  ]) {
    const f = fixture([a], async () => undefined)
    const grant = choice(f)
    Object.assign(f.devices[0], change)
    const result = await f.run([pause], { pageMap: { ...grant,
      connection: change.androidAttachment === 2 ? grant.connection : choice(f).connection ?? grant.connection } })
    assert.equal(result.report.passed, false)
    assert.ok(!f.calls.some(([op]) => ['apps.top', 'sessions.start', 'layout.dump'].includes(op)))
    assert.ok(!result.pageTrace.events.some(e => e.before || e.after))
  }
})

test('a view change during tap preparation or an expired sample cannot be credited as the origin', async t => {
  const point = { action: 'tap', x: .5, y: .75, orientation: 'portrait' }
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const mode of ['auto-transition', 'stale', 'fresh']) {
    let reads = 0, taps = 0, frame = 0
    const f = fixture([a], async op => {
      if (op === 'apps.top') return { name: app }
      if (op === 'layout.dump') {
        reads++
        return page(taps ? 'detail' : mode === 'auto-transition' && reads > 1 ? 'search' : 'home')
      }
      if (op === 'screen.capture') return {
        frame: { frameId: 'f' + ++frame, sessionId: a, width: 1080, height: 2400, stale: false }, bytes: Buffer.of(1),
      }
      if (op === 'devices.list' && frame && !taps && mode === 'stale') now += 1500
      if (op === 'input.tap') { taps++; return { observationToken: 'done' } }
    })
    const result = await f.run([point], { pageMap: choice(f) })
    const [event] = result.pageTrace.events
    assert.ok(result.report.passed)
    assert.equal(taps, 1)
    assert.equal(!!event.before.key, mode === 'fresh')
    assert.ok(event.after.key)
    assert.notEqual(event.after.key, event.before.key)
  }
})

test('a changing destination, missing Android ownership or cancelled read leaves no false path', async () => {
  for (const mode of ['unstable', 'unknown', 'cancel']) {
    let n = 0
    const f = fixture([a], async op => {
      if (op === 'apps.top') return { name: app }
      if (op === 'layout.dump') {
        if (mode === 'cancel') {
          await f.cancel()
          return new Promise(() => {})
        }
        return page('route_' + ++n, 'safe', mode === 'unknown' ? '' : app)
      }
    })
    const result = await f.run([pause], { pageMap: choice(f) })
    const [event] = result.pageTrace.events
    assert.equal(!!event.before?.key, mode === 'unstable')
    assert.equal(event.after?.key, undefined)
    assert.equal(event.state, mode === 'cancel' ? 'cancelled' : 'ok')
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
  }
})

test('scripted iOS uses only geometry and roles, without reading accessibility values into an ID', async () => {
  const key = 'ios:sample'
  let name = 'example@example.invalid'
  const f = fixture([key], async op => {
    if (op === 'apps.top') return { name: app }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/json' },
      bytes: Buffer.from(JSON.stringify({ screenWidth: 360, screenHeight: 720, elements: [{
        type: 'XCUIElementTypeButton', name, label: name, visible: true, enabled: true,
        rect: { x: 10, y: 20, width: 320, height: 80 },
      }] })),
    }
  })
  f.devices[0].connectionGeneration = 1
  const sample = async () => (await f.run([pause], { pageMap: {
    device: key, platform: 'ios', app, connection: variableTarget(f.devices, key),
  } })).pageTrace.events[0].before
  const before = await sample()
  assert.ok(before.key)
  name = 'another value'
  assert.deepEqual(await sample(), before)
})
