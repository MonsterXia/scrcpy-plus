// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { TapGroup } = require('./helpers/load-automation.cjs')('src/main/automation/tapGroup.ts')
const selected = { x: 41, y: 528 }
const statuses = reply => reply.rows.map(r => r.status)
const expected = [['android:fixture', 180, 552], ['harmony:fixture', 320, 228], ['ios:fixture', 195, 676]]

async function fixture() {
  const f = require('./helpers/tap-fixture.cjs')(TapGroup)
  Object.assign(f.screens[1], { width: 640, height: 360, y: 196 })
  Object.assign(f.screens[2], { width: 390, height: 844, y: 644, scaledWidth: 780, scaledHeight: 1688 })
  await f.start()
  const controls = async (point = selected) => {
    const { observation } = await f.send('refresh', { mode: 'control' })
    if (!observation) return f.send('status')
    return f.send('preview', { observation, point })
  }
  return { ...f, controls }
}

test('control mode previews and writes the three distinct centers once, preserving the same group', async () => {
  const f = await fixture()
  const r = await f.controls()
  assert.equal(r.mode, 'control')
  assert.ok(r.token)
  assert.deepEqual(r.rows.map(row => row.candidate), Array(3).fill({ label: 'Continue', role: 'Button' }))
  assert.deepEqual(r.rows.map(row => [row.key, row.point.x, row.point.y]), expected)
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.released, [])
  await Promise.all([f.confirm(r.token), f.confirm(r.token)])
  assert.deepEqual(f.writes, expected)
})

const button = { text: 'Continue', y: 196 }
for (const [reason, patch] of [
  ['missing', { text: 'Back' }], ['missing', { nodes: [] }],
  ['truncated', { truncated: true }], ['truncated', { text: 'x'.repeat(121) }],
  ['ambiguous', { nodes: [button, { ...button, y: 108 }] }],
  ['ambiguous', { nodes: [button, { ...button, y: 98, role: 'Link' }] }],
  ['ambiguous', { nodes: [button, { ...button, enabled: false }] }],
  ['ambiguous', { nodes: [button, button] }],
  ['ambiguous', { nodes: [button, { text: 'Other', y: 223 }] }],
  ['ineligible', { nodes: [{ ...button, enabled: false }] }],
  ['ineligible', { nodes: [{ ...button, role: 'TextInput' }] }],
  ['ineligible', { nodes: [{ ...button, role: 'Link' }] }],
  ['ineligible', { nodes: [{ ...button, role: 'Text' }] }],
]) test('unreliable Harmony follow target is skipped without coordinate fallback: ' + reason + ' ' + JSON.stringify(patch), async () => {
  const f = await fixture()
  Object.assign(f.screens[1], patch)
  const r = await f.controls()
  assert.deepEqual(statuses(r), ['ready', reason, 'ready'])
  assert.equal(r.rows[1].point, undefined)
  await f.confirm(r.token)
  assert.deepEqual(f.writes, [expected[0], expected[2]])
})

const validButton = '<Button text="Continue" bounds="[24,196][616,260]"/>'
for (const [reason, xml] of [
  ['disabled flag', validButton.replace('Button ', 'Button enabled="0" ')],
  ['visibility flag', validButton.replace('Button ', 'Button visible="0" ')],
  ['clickable flag', validButton.replace('Button ', 'Button clickable="0" ')],
  ['ancestor flag', '<Row visible-to-user="unknown">' + validButton + '</Row>'],
  ['unknown bounds', validButton + '<Button text="Delete" clickable="true"/>'],
  ['clipped bounds', validButton + '<Button text="Delete" bounds="[0,221][690,250]"/>'],
]) test('invalid XML cannot authorize a target at preview or confirmation: ' + reason, async () => {
  for (const stage of ['preview', 'confirm']) {
    const f = await fixture()
    const change = () => { f.screens[1].layoutBody = '<Root>' + xml + '</Root>' }
    if (stage === 'preview') change()
    const r = await f.controls()
    if (stage === 'preview') assert.equal(r.rows[1].status, 'unavailable')
    else change()
    const after = await f.confirm(r.token)
    assert.deepEqual(statuses(after), ['sent', 'unavailable', 'sent'])
    assert.deepEqual(f.writes, [expected[0], expected[2]])
  }
})

test('USB iPhone skips an invalid enabled value, and a second visible control with unknown bounds', async () => {
  for (const invalid of [{ enabled: '0' }, { visible: 0 }, { rect: null }]) {
    const f = await fixture()
    const base = { type: 'Button', label: 'Continue', rect: { x: 24, y: 644, width: 342, height: 64 } }
    f.screens[2].layoutBody = JSON.stringify({
      screenWidth: 390, screenHeight: 844, elements: [base, { type: 'Button', label: 'Other',
        rect: { x: 24, y: 140, width: 100, height: 40 }, ...invalid }],
    })
    const r = await f.controls()
    assert.equal(r.rows[2].status, 'unavailable')
    await f.confirm(r.token)
    assert.deepEqual(f.writes, expected.slice(0, 2))
  }
})

test('malformed WDA flags cannot disappear when the USB snapshot is flattened', async () => {
  const { parseIosLayout } = require('./helpers/load-automation.cjs')('src/main/lib/devices/ios-layout.ts')
  for (const invalid of [{ enabled: 0 }, { visible: 'false' }]) {
    for (const stage of ['preview', 'confirm']) {
      const f = await fixture()
      const change = () => {
        const elements = parseIosLayout({ type: 'Application', children: [{ type: 'Button',
          label: 'Continue', rect: { x: 24, y: 644, width: 342, height: 64 }, ...invalid }] })
        f.screens[2].layoutBody = JSON.stringify({ screenWidth: 390, screenHeight: 844, elements })
      }
      if (stage === 'preview') change()
      const r = await f.controls()
      if (stage === 'preview') assert.notEqual(r.rows[2].status, 'ready')
      else change()
      await f.confirm(r.token)
      assert.deepEqual(f.writes, expected.slice(0, 2))
    }
  }
})

for (const flags of ['password="false" isPassword="true"', 'editable="false" isEditable="true"']) {
  test('one positive sensitive flag vetoes the other alias: ' + flags, async () => {
    for (const stage of ['primary', 'preview', 'confirm']) {
      const f = await fixture()
      const change = () => {
        if (stage === 'primary') {
          f.screens[0].layoutBody = '<hierarchy rotation="0"><Button ' + flags +
            ' text="Private" bounds="[24,520][336,584]"/></hierarchy>'
        } else f.screens[1].layoutBody = '<Root>' + validButton.replace('Button ', 'Button ' + flags + ' ') + '</Root>'
      }
      if (stage !== 'confirm') change()
      const r = await f.controls()
      if (stage === 'primary') {
        assert.equal(r.token, undefined)
        assert.ok(!JSON.stringify(r).includes('Private'))
        continue
      }
      if (stage === 'confirm') change()
      else assert.notEqual(r.rows[1].status, 'ready')
      await f.confirm(r.token)
      assert.deepEqual(f.writes, [expected[0], expected[2]])
    }
  })
}

test('non-actionable containers and hidden controls need no bounds', async () => {
  const f = await fixture()
  f.screens[1].layoutBody = '<Root><Column>' + validButton + '</Column><Button visible="false"/></Root>'
  const r = await f.controls()
  await f.confirm(r.token)
  assert.deepEqual(f.writes, expected)
})

test('a primary miss, duplicate, center overlap, synthetic label or sensitive field vetoes the entire group', async () => {
  for (const [reason, nodes] of [
    ['missing', [{ text: 'Continue', y: 100 }]],
    ['ambiguous', [{ text: 'Continue', y: 520 }, button]],
    ['ambiguous', [{ text: 'Continue', y: 520 }, { text: 'Other', y: 550 }]],
    ['ineligible', [{ text: '', y: 520 }]],
    ['ineligible', [{ text: 'Private', role: 'EditText', y: 520 }]],
  ]) {
    const f = await fixture()
    f.screens[0].nodes = nodes
    const r = await f.controls()
    assert.equal(r.rows[0].status, reason)
    assert.equal(r.token, undefined)
    assert.ok(!JSON.stringify(r).includes('Private'))
    await f.confirm('old')
    assert.deepEqual(f.writes, [])
  }
})

test('control preview and confirmation reject a projected overlap even when the physical center is clear', async () => {
  for (const stage of ['preview', 'confirm']) {
    const f = await fixture()
    const primary = f.screens[0]
    Object.assign(primary, { scaledWidth: 180, scaledHeight: 360 })
    const button = '<Button text="Continue" bounds="[40,520][44,584]"/>'
    // Keep the page text and numbered controls identical at confirmation.
    const cover = '<Button enabled="false" bounds="[43,520][44,584]"/>'
    const page = extra => '<hierarchy rotation="0">' + button + extra + '</hierarchy>'
    primary.layoutBody = page(stage === 'preview' ? cover : '')
    const r = await f.controls({ x: 20, y: 276 })
    if (stage === 'preview') {
      assert.equal(r.token, undefined)
      assert.equal(r.rows[0].status, 'ambiguous')
    } else {
      assert.ok(r.token)
      primary.layoutBody = page(cover)
      const reply = await f.confirm(r.token)
      assert.equal(reply.rows[0].status, 'ambiguous')
    }
    assert.deepEqual(f.writes, [])
  }
})

test('the control marker and reported touch use the dispatched pixel, with no fallback for an unreachable follower', async () => {
  const f = await fixture()
  Object.assign(f.screens[0], {
    scaledWidth: 180, scaledHeight: 360,
    layoutBody: '<hierarchy rotation="0"><Button text="Continue" bounds="[40,520][54,584]"/></hierarchy>',
  })
  Object.assign(f.screens[1], {
    scaledWidth: 320, scaledHeight: 180,
    layoutBody: '<Root><Button text="Continue" bounds="[41,196][42,260]"/></Root>',
  })
  const r = await f.controls({ x: 20, y: 276 })
  assert.deepEqual(statuses(r), ['ready', 'ineligible', 'ready'])
  assert.deepEqual(r.marker, { x: 23, y: 276 })
  assert.deepEqual(r.rows[0].point, { x: 46, y: 552 })
  await f.confirm(r.token)
  assert.deepEqual(f.writes, [[expected[0][0], 46, 552], expected[2]])
})

test('a synchronized Android center must still be reachable at its nearest video pixel', async () => {
  const f = await fixture()
  Object.assign(f.screens[0], {
    scaledWidth: 180, scaledHeight: 360,
    layoutBody: '<hierarchy rotation="0"><Button text="Continue" bounds="[40,520][42,584]"/></hierarchy>',
  })
  const r = await f.controls({ x: 20, y: 276 })
  // The layout center 41 rounds to video pixel 21 and back to 42, exactly outside.
  assert.equal(r.token, undefined)
  assert.deepEqual(f.writes, [])
})

test('confirm rechecks the chosen control and skips changed followers, even without new pixels', async () => {
  for (const patch of [{ y: 72 }, { truncated: true }, { nodes: [button, { ...button, enabled: false }] }]) {
    const f = await fixture()
    const { token } = await f.controls()
    Object.assign(f.screens[1], patch)
    const r = await f.confirm(token)
    assert.notEqual(r.rows[1].status, 'sent')
    assert.deepEqual(f.writes, [expected[0], expected[2]])
  }
})

test('expired tickets, switching modes and a changed primary never reuse a target', async t => {
  const f = await fixture()
  const r = await f.controls()
  await assert.rejects(f.send('refresh', { mode: 'guess' }))
  await assert.rejects(f.send('confirm', { token: r.token, mode: 'display' }))
  const { observation } = await f.send('refresh', { mode: 'display' })
  await f.confirm(r.token)
  const display = await f.send('preview', { observation, point: selected })
  assert.deepEqual(statuses(display), ['cancelled', 'geometry', 'geometry'])
  const next = await f.controls()
  f.screens[0].text = 'Other'
  await f.confirm(next.token)
  f.screens[0].text = 'Continue'
  const last = await f.controls()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  t.mock.timers.tick(16000)
  await f.confirm(last.token)
  assert.deepEqual(f.writes, [])
})

test('a partial takeover after preview never retargets a removed device', async () => {
  const f = await fixture()
  const { token } = await f.controls()
  f.screens[2].onRead = () => { f.screens[2].invalid = 'taken' }
  const r = await f.confirm(token)
  assert.deepEqual(statuses(r), ['sent', 'sent', 'taken'])
  await f.confirm(token)
  assert.deepEqual(f.writes, expected.slice(0, 2))
})

test('a primary lost during the confirmation reads cannot release followers', async () => {
  const f = await fixture()
  const { token } = await f.controls()
  f.screens[0].onRead = () => { f.screens[0].invalid = 'taken' }
  const r = await f.confirm(token)
  assert.deepEqual(statuses(r), ['taken', 'cancelled', 'cancelled'])
  assert.deepEqual(f.writes, [])
})

test('USB iPhone can lead using WDA points even when its image is scaled', async () => {
  const f = await fixture()
  await f.send('stop')
  const { members } = f
  await f.send('start', { members: members.toReversed() })
  const r = await f.controls({ x: 100, y: 1320 })
  assert.deepEqual(r.marker, { x: 390, y: 1352 })
  const reply = await f.confirm(r.token)
  assert.deepEqual(statuses(reply), ['sent', 'sent', 'sent'])
  assert.deepEqual(f.writes, expected.toReversed())
})

test('after the primary dispatches, stopping the group prevents any queued follower writes', async () => {
  const f = await fixture()
  const { token } = await f.controls()
  f.screens[1].before = () => f.send('stop')
  await f.confirm(token)
  await f.confirm(token)
  assert.deepEqual(f.writes, [expected[0]])
})

for (const command of ['pause', 'stop', 'takeover']) test('control dispatch is cancelled on ' + command, async () => {
  const f = await fixture()
  const { token } = await f.controls()
  f.screens[0].before = async () => {
    if (command === 'takeover') f.screens[0].invalid = 'taken'
    else await f.send(command)
  }
  await f.confirm(token)
  await f.confirm(token)
  assert.deepEqual(f.writes, [])
})
