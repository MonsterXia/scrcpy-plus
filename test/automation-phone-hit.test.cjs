// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { phoneLayout, elementsFor, recordableTarget } = load('src/mcp/phoneLayout.ts')
const { projectedTap } = load('src/mcp/phoneHit.ts')
const { pointerParams } = load('src/mcp/phoneSteps.ts')

const step = { action: 'tap', label: 'Next', role: 'Button' }
const half = { width: 240, height: 400 }
function xml(platform, bounds, extra = '', rotation = 0) {
  const body = '<Button text="Next" bounds="' + bounds + '"/>' + extra
  return phoneLayout(platform, {
    artifact: { width: 480, height: 800, mimeType: 'application/xml' },
    bytes: Buffer.from('<hierarchy rotation="' + rotation + '">' + body + '</hierarchy>'),
  })
}
function ios(rect) {
  return phoneLayout('ios', {
    artifact: { mimeType: 'application/json' },
    bytes: Buffer.from(JSON.stringify({
      screenWidth: 480, screenHeight: 800, elements: [{ type: 'Button', label: 'Next', rect }],
    })),
  })
}

function check(layout, frame, expected) {
  const elements = elementsFor(layout, frame, 10)
  const select = () => pointerParams(step, { ...frame, elements, layout })
  assert.deepEqual(projectedTap(layout, frame, 0), expected)
  if (typeof expected === 'string') {
    assert.throws(select, { code: expected === 'ambiguous' ? 'AMBIGUOUS_TARGET' : 'UNAVAILABLE' })
    assert.equal(recordableTarget(layout, frame, 0), undefined)
  } else {
    assert.deepEqual(select(), { id: 10 })
    assert.deepEqual(recordableTarget(layout, frame, 0), { label: step.label, role: step.role })
  }
}

test('a single reachable pixel remains usable at the edges, including rotated Android video', () => {
  check(xml('android', '[0,0][1,1]'), half, { position: { x: 0, y: 0 }, point: { x: 0, y: 0 } })
  check(xml('android', '[478,798][479,799]'), half, { position: { x: 239, y: 399 }, point: { x: 478, y: 798 } })
  check(xml('android', '[479,799][480,800]'), half, 'unreachable')
  check(xml('android', '[798,478][799,479]', '', 1), { width: 400, height: 240 },
    { position: { x: 399, y: 239 }, point: { x: 798, y: 478 } })
})

test('device rounding can move an otherwise valid inverse projection outside the target', () => {
  // The center maps to 2.67 in layout units. Harmony rounds to 3, Android truncates to 2.
  const frame = { width: 360, height: 600 }
  check(xml('harmony', '[2,260][3,340]'), frame, 'unreachable')
  check(xml('android', '[2,260][3,340]'), frame, { position: { x: 2, y: 225 }, point: { x: 2, y: 300 } })
  // scrcpy multiplies by the reciprocal before truncating (480 * (1 / 144) * 9 < 30).
  check(xml('android', '[30,260][31,340]'), { width: 144, height: 240 }, 'unreachable')
})

test('iOS keeps fractional points but rejects a clamped digitizer point outside an oriented edge control', () => {
  const scaled = { width: 960, height: 1600 }
  check(ios({ x: 41.75, y: 260, width: 0.5, height: 80 }), scaled,
    { position: { x: 84, y: 600 }, point: { x: 42, y: 300 } })
  const left = ios({ x: 0, y: 260, width: 1, height: 80 })
  check(left, scaled, { position: { x: 1, y: 600 }, point: { x: 0.5, y: 300 } })
  for (const rotation of [90, 180]) check(left, { ...scaled, rotation }, 'unreachable')
  const top = ios({ x: 10, y: 0, width: 80, height: 1 })
  for (const rotation of [180, 270]) check(top, { ...scaled, rotation }, 'unreachable')
})

test('an uncertain or covered center vetoes a selector without invalidating ordinary observations', () => {
  const layout = extra => xml('harmony', '[40,260][44,340]', extra)
  for (const extra of [
    '<Button text="Other"/>',
    '<Button enabled="unknown" bounds="[20,40][30,80]"/>',
    '<Button bounds="[-1,260][45,340]"/>',
  ]) check(layout(extra), half, 'unreachable')
  for (const extra of [
    '<Button text="Other" bounds="[43,260][44,340]"/>',
    '<Button enabled="false" bounds="[43,260][44,340]"/>',
    '<Button clickable="false" bounds="[42,260][44,340]"/>',
  ]) check(layout(extra), half, 'ambiguous')
  check(layout('<Button visible="false"/><Button bounds="[44,260][50,340]"/>'), half,
    { position: { x: 21, y: 150 }, point: { x: 42, y: 300 } })
})
