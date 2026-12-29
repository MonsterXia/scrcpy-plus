// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { renderDifference } = load('src/renderer/main/components/devices/visualDiff.ts')
const { visualSummary } = load('src/common/automation/visualLabels.ts')

const width = 10, height = 8
const origin = { x: 1, y: 1, width: 3, height: 2 }
const moved = { ...origin, x: 6, y: 5 }
const fixed = { ...origin, name: 'Fixed', threshold: '0' }
const anchored = { ...fixed, control: 'confirm', name: 'Action' }
const critical = [anchored, fixed]

// Small opaque synthetic tiles. Read exactly the source crop requested by
// the real comparison loop and make attempts to stretch it fail the test.
function fixture(t) {
  const previous = { createImageBitmap: global.createImageBitmap, OffscreenCanvas: global.OffscreenCanvas }
  t.after(() => Object.assign(global, previous))
  const closed = []
  global.createImageBitmap = async blob => ({
    width, height, bytes: new Uint8Array(await blob.arrayBuffer()), close: () => closed.push(true),
  })
  global.OffscreenCanvas = class {
    getContext() { return this }
    isContextLost() { return false }
    drawImage(image, x, y, w, h, dx, dy, dw, dh) {
      assert.deepEqual([dx, dy, dw, dh], [0, 0, w, h])
      this.tile = { image, x, y, w, h }
    }
    getImageData(dx, dy, w, h) {
      const { image, x, y } = this.tile
      const data = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < w * h; i++) {
        data[i * 4] = image.bytes[(y + Math.floor(i / w)) * width + x + i % w]
        data[i * 4 + 3] = 255
      }
      return { width: w, height: h, data }
    }
  }
  function image(box) {
    const pixels = new Uint8Array(width * height)
    if (typeof box === 'object') {
      for (let i = 0; i < 6; i++) pixels[(box.y + Math.floor(i / 3)) * width + box.x + i % 3] = 10 + i
    }
    return pixels
  }
  const controller = new AbortController()
  const canvas = { getContext() { return this }, isContextLost: () => false, putImageData() {} }
  async function render(box, edit, settings) {
    const currentAnchors = { confirm: box }
    const current = image(box)
    edit?.(current)
    const counts = await renderDifference(canvas, image(origin), current, width, height, controller.signal,
      { critical, currentAnchors, ...settings })
    const summary = visualSummary(counts, '100', critical, true, true, currentAnchors)
    return { ...summary, counts }
  }
  return { render, controller, canvas, closed }
}

test('a moved button passes after alignment, its original fixed region fails, and changed text still fails', async t => {
  const { render } = fixture(t)
  const result = await render(moved)
  assert.equal(result.counts.changed, 12)
  assert.deepEqual(result.counts.local, [{ changed: 0, total: 6, position: moved }, { changed: 6, total: 6 }])
  assert.deepEqual(result.local.map(area => area.status), ['pass', 'fail'])
  assert.match(result.local[0].text, /confirm.*5.*4.*0.*0/)
  const text = await render(origin, data => { data[12]++ })
  assert.equal(text.counts.local[0].changed, 1)
  assert.equal(text.local[0].status, 'fail')
  assert.equal(text.complete, true)
  const hidden = visualSummary(result.counts, '100', critical, false, false)
  assert.doesNotMatch(hidden.local[0].text, /confirm|Action|Movement|位移/)
})

test('masks on either side follow the pixel pair and color tolerance only filters the remaining pixels', async t => {
  const { render } = fixture(t)
  const regions = [[1, 1], [6, 5], [7, 5]].map(([x, y]) => ({ x, y, width: 1, height: 1 }))
  const { counts } = await render(moved, data => {
    data[56] += 20
    data[57] += 20
    data[58]++
    data[66] += 2
  }, { regions, tolerance: { red: 1, green: 0, blue: 0 } })
  assert.deepEqual(counts.local[0], { changed: 1, total: 4, rawChanged: 2, position: moved })
  const ignored = await render(moved, undefined, { regions: [moved] })
  assert.equal(ignored.local[0].status, 'unavailable')
  assert.equal(ignored.complete, false)
})

test('missing, changed, or unverified controls never yield counts from the old position', async t => {
  const { render } = fixture(t)
  for (const failure of ['missing', 'ambiguous', 'truncated', 'generation', 'orientation', 'unavailable', 'unstable', 'unmapped', 'size']) {
    const result = await render(failure === 'size' ? { ...moved, width: 4 } : failure)
    assert.equal(result.counts.local[0].total, 0)
    assert.equal(result.local[0].issue, failure)
    assert.equal(result.local[0].status, 'unavailable')
    assert.equal(result.complete, false)
    assert.equal(result.counts.local[1].changed, 6)
  }
})

test('cancelling before the aligned crop releases both frame buffers', async t => {
  const { render, canvas, controller, closed } = fixture(t)
  canvas.putImageData = () => controller.abort()
  await assert.rejects(render(moved), { name: 'AbortError' })
  assert.equal(closed.length, 2)
})
