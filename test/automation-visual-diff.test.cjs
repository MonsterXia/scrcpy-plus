// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { highlightChanges, visualVerdict, renderDifference, maxVisualPixels } =
  load('src/renderer/main/components/devices/visualDiff.ts')
const { visualSummary } = load('src/common/automation/visualLabels.ts')

function pixels(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

test('identical pixels keep grayscale context and leave the baseline intact', () => {
  const before = pixels(1, 1)
  before.data.set([80, 40, 0, 170])
  const after = structuredClone(before)
  assert.deepEqual(highlightChanges(before, after), { changed: 0, total: 1 })
  assert.deepEqual([...after.data], [40, 40, 40, 170])
  assert.deepEqual([...before.data], [80, 40, 0, 170])
})

test('a 3 by 2 rectangle and an alpha-only change mark exactly seven pixels', () => {
  const before = pixels(5, 4)
  const after = pixels(5, 4)
  for (let y = 1; y <= 2; y++) {
    for (let x = 2; x <= 4; x++) after.data.set([10, 20, 30, 255], 4 * (y * 5 + x))
  }
  after.data[3] = 1
  assert.deepEqual(highlightChanges(before, after), { changed: 7, total: 20 })
  for (let i = 0; i < 20; i++) {
    const marked = [0, 7, 8, 9, 12, 13, 14].includes(i)
    assert.deepEqual([...after.data.slice(i * 4, i * 4 + 4)], marked ? [235, 40, 90, 255] : [0, 0, 0, 0])
  }
})

test('overlapping clock masks exclude each pixel once, leaving the changed button outside visible', () => {
  const before = pixels(6, 3)
  const after = structuredClone(before)
  const regions = [
    { x: 0, y: 0, width: 3, height: 2 },
    { x: 2, y: 0, width: 2, height: 2 },
  ]
  after.data[0] = 255
  after.data[4 * 16] = 255
  const counts = highlightChanges(before, after, { regions })
  assert.deepEqual(counts, { changed: 1, total: 10 })
  assert.deepEqual(visualVerdict(counts, '9.99'), { percent: 10, passed: false })
  assert.deepEqual([...after.data.slice(0, 4)], [48, 122, 214, 255])
  assert.deepEqual([...after.data.slice(64, 68)], [235, 40, 90, 255])
  assert.ok(before.data.every(value => value === 0))
})

test('a missing 48 px icon fails the required region while the full 1080 × 2400 image passes', () => {
  const before = pixels(1080, 2400)
  const after = structuredClone(before)
  const icon = { x: 432, y: 960, width: 48, height: 48, name: 'Icon', threshold: '0.1' }
  for (let y = icon.y; y < icon.y + icon.height; y++) {
    const start = 4 * (y * before.width + icon.x)
    before.data.fill(255, start, start + icon.width * 4)
  }
  const critical = [icon, { ...icon, x: 456, name: 'Right', threshold: '50' }]
  const counts = highlightChanges(before, after, { critical })
  assert.deepEqual(counts, { changed: 2304, total: 2592000,
    local: [{ changed: 2304, total: 2304 }, { changed: 1152, total: 2304 }] })
  const summary = visualSummary(counts, '0.1', critical)
  assert.equal(summary.global.status, 'pass')
  assert.deepEqual(summary.local.map(r => r.status), ['fail', 'pass'])
  assert.match(summary.local[0].text, /Icon.*432.*960.*100%/)
  assert.equal(summary.status, 'fail')
  assert.equal(summary.complete, true)
})

test('overlapping masks remove pixels once from every denominator and a hidden region prevents passing', () => {
  const regions = [{ x: 0, y: 0, width: 2, height: 2 }, { x: 1, y: 0, width: 2, height: 2 }]
  const critical = [{ ...regions[0], name: 'Hidden', threshold: '100' },
    { ...regions[1], width: 3, name: 'Right', threshold: '50' }]
  const after = pixels(4, 2)
  after.data.fill(255, 0, 16)
  const counts = highlightChanges(pixels(4, 2), after, { regions, critical })
  assert.deepEqual(counts, { changed: 1, total: 2, local: [{ changed: 0, total: 0 }, { changed: 1, total: 2 }] })
  const summary = visualSummary(counts, '50', critical)
  assert.deepEqual(summary.local.map(r => r.status), ['unavailable', 'pass'])
  assert.equal(summary.status, 'unavailable')
  assert.equal(summary.complete, false)
  assert.equal(visualSummary(counts, '49', critical).status, 'fail')
})

test('a red delta of one is filtered but the block outside the mask remains visible in counts and the map', () => {
  const before = pixels(6, 4)
  before.data.fill(255)
  const after = structuredClone(before)
  for (const i of [0, 5, 18, 23]) after.data[4 * i]--
  for (const i of [7, 8, 9, 13, 14, 15]) after.data[4 * i] -= 2
  const regions = [{ x: 0, y: 0, width: 2, height: 3 }]
  const critical = [{ x: 1, y: 1, width: 3, height: 3, name: 'Button', threshold: '50' }]
  const exact = highlightChanges(before, structuredClone(after), { regions, critical })
  assert.deepEqual(exact, { changed: 7, total: 18, local: [{ changed: 4, total: 7 }] })
  const tolerance = { red: 1, green: 0, blue: 0 }
  const cells = Array(24).fill(0)
  const changes = new Uint8Array(24)
  const counts = highlightChanges(before, after, { regions, critical, tolerance }, 0, cells, 4, changes)
  assert.deepEqual([...changes], cells)
  assert.deepEqual(counts, { changed: 4, rawChanged: 7, total: 18, tolerance,
    local: [{ changed: 4, rawChanged: 4, total: 7 }] })
  assert.deepEqual(cells.flatMap((n, i) => n ? [i] : []), [8, 9, 14, 15])
  const color = i => [...after.data.slice(4 * i, 4 * i + 4)]
  assert.deepEqual(color(7), [48, 122, 214, 255])
  assert.deepEqual(color(8), [235, 40, 90, 255])
  assert.equal(color(5)[0], color(5)[1])
  const summary = visualSummary(counts, '25', critical)
  assert.equal(summary.global.status, 'pass')
  assert.equal(summary.status, 'fail')
  assert.match(summary.global.raw, /38\.888888889%/)
  assert.match(summary.global.text, /22\.222222222%/)
})

test('each RGB limit is inclusive in either direction, alpha always counts, zero restores exact comparison', () => {
  const before = pixels(6, 1)
  const after = pixels(6, 1)
  before.data.fill(100)
  after.data.set([99, 102, 97, 100, 102, 100, 100, 100, 100, 97, 100, 100,
    100, 100, 104, 100, 100, 100, 100, 99, 100, 100, 100, 100])
  for (const [red, green, blue, changed] of [[0, 0, 0, 5], [1, 2, 3, 4], [255, 255, 255, 1]]) {
    const tolerance = { red, green, blue }
    const cells = Array(6).fill(0)
    assert.deepEqual(highlightChanges(before, structuredClone(after), { tolerance }, 0, cells),
      { total: 6, rawChanged: 5, changed, tolerance })
    assert.equal(cells[4], 1)
    assert.equal(cells[5], 0)
  }
  for (const red of [NaN, 1.5, -1, 256, '1'])
    assert.throws(() => highlightChanges(before, after, { tolerance: { red, green: 0, blue: 0 } }))
})

test('visual history maps changed pixels across partial strips and omits ignored changes', () => {
  const cells = Array(64 * 64).fill(0)
  const after = pixels(65, 2)
  after.data[0] = 1
  after.data[4 * 65] = 1
  after.data[4 * 129] = 1
  const counts = highlightChanges(pixels(65, 2), after, { regions: [{ x: 0, y: 64, width: 1, height: 1 }] }, 63, cells, 65)
  assert.deepEqual(counts, { changed: 2, total: 129 })
  assert.equal(cells[62 * 64], 1)
  assert.equal(cells[4095], 1)
  assert.equal(cells.reduce((sum, count) => sum + count, 0), 2)
})

test('ignoring every pixel has no visual verdict even at the maximum threshold', () => {
  const counts = highlightChanges(pixels(3, 2), pixels(3, 2), { regions: [
    { x: 0, y: 0, width: 3, height: 1 }, { x: 0, y: 1, width: 3, height: 1 },
  ] })
  assert.deepEqual(counts, { changed: 0, total: 0 })
  assert.equal(visualVerdict(counts, '100'), undefined)
})

test('empty, truncated and equal-area but differently shaped buffers cannot be compared', () => {
  const truncated = { ...pixels(2, 3), data: new Uint8ClampedArray(20) }
  for (const [before, after] of [
    [pixels(0, 1), pixels(0, 1)], [pixels(2, 3), pixels(3, 2)],
    [truncated, pixels(2, 3)], [pixels(2, 3), truncated], [truncated, truncated],
  ]) assert.throws(() => highlightChanges(before, after), /Invalid comparison buffers/)
})

test('threshold is inclusive and the displayed percentage stays above the limit for a narrow miss', () => {
  const verdict = changed => visualVerdict({ changed, total: 10000 }, '0.29')
  assert.deepEqual(verdict(28), { percent: 0.28, passed: true })
  assert.deepEqual(verdict(29), { percent: 0.29, passed: true })
  assert.deepEqual(verdict(30), { percent: 0.3, passed: false })
  assert.deepEqual(visualVerdict({ changed: 100000, total: 9999999 }, '1'), { percent: 1.0000001, passed: false })
  assert.deepEqual(visualVerdict({ changed: 1677, total: 16769999 }, '0.01'), { percent: 0.010000001, passed: false })
  assert.deepEqual(visualVerdict({ changed: 0, total: 1 }, '0'), { percent: 0, passed: true })
  assert.deepEqual(visualVerdict({ changed: 1, total: 1 }, '100.00'), { percent: 100, passed: true })
})

test('invalid percentages and counts yield no verdict', () => {
  for (const limit of ['', ' ', 'NaN', 'Infinity', '-1', '1e1', '10%', '0.001', '100.01']) {
    assert.equal(visualVerdict({ changed: 0, total: 1 }, limit), undefined)
  }
  for (const [changed, total] of [[0, 0], [-1, 2], [2, 1], [0.5, 1], [NaN, 1], [1, Infinity]]) {
    assert.equal(visualVerdict({ changed, total }, '1'), undefined)
  }
})

function mockGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
  globalThis[key] = value
}

test('invalid canvas size is rejected before decoding either PNG', async t => {
  mockGlobal(t, 'createImageBitmap', () => assert.fail('unexpected decode'))
  for (const [width, height] of [[0, 1], [1, 0], [4096, 4097]]) {
    await assert.rejects(renderDifference({}, [], [], width, height, new AbortController().signal), /Invalid comparison size/)
  }
  assert.equal(maxVisualPixels, 16 * 1024 * 1024)
})

test('decode errors and unexpected shapes release every successfully decoded bitmap', async t => {
  const closed = []
  let index = 0
  mockGlobal(t, 'createImageBitmap', async () => {
    const id = ++index
    if (id === 2) throw Error('decode failed')
    const [width, height] = id === 4 ? [3, 2] : [2, 3]
    return { width, height, close: () => closed.push(id) }
  })
  const render = () => renderDifference({}, [], [], 2, 3, new AbortController().signal)
  await assert.rejects(render(), /decode failed/)
  assert.deepEqual(closed, [1])
  await assert.rejects(render(), /Unexpected decoded size/)
  assert.deepEqual(closed.sort(), [1, 3, 4])
})

test('strips include the last partial row and cancellation stops subsequent writes and releases both images', async t => {
  const width = 1024
  const height = 513
  const closed = []
  mockGlobal(t, 'createImageBitmap', async blob => {
    const [id] = new Uint8Array(await blob.arrayBuffer())
    return { width, height, id, close: () => closed.push(id) }
  })
  mockGlobal(t, 'OffscreenCanvas', class {
    getContext() { return this }
    isContextLost() { return false }
    drawImage(image, x, y) { this.row = y; this.id = image.id }
    getImageData(x, y, w, h) {
      const strip = pixels(w, h)
      if (this.id === 2 && this.row === 512) strip.data[0] = 255
      return strip
    }
  })
  const controller = new AbortController()
  const writes = []
  const canvas = {
    getContext() { return this },
    isContextLost() { return false },
    putImageData(strip, x, y) { writes.push([y, strip.height, strip.data[0]]) },
  }
  const changes = new Uint8Array(width * height)
  const render = () => renderDifference(canvas, [1], [2], width, height, controller.signal, {}, undefined, changes)
  assert.deepEqual(await render(), { changed: 1, total: width * height })
  assert.equal(changes.indexOf(1), 512 * width)
  assert.equal(changes.lastIndexOf(1), 512 * width)
  assert.deepEqual(writes, [[0, 512, 0], [512, 1, 235]])
  assert.deepEqual(closed.sort(), [1, 2])
  const masked = await renderDifference(canvas, [1], [2], width, height, controller.signal,
    { regions: [{ x: 0, y: 511, width: 2, height: 2 }],
      critical: [{ name: 'Edge', threshold: '0', x: 1, y: 510, width: 3, height: 3 }] })
  assert.deepEqual(masked, { changed: 0, total: width * height - 4, local: [{ changed: 0, total: 7 }] })
  assert.deepEqual(writes.at(-1), [512, 1, 48])
  const tolerance = { red: 255, green: 0, blue: 0 }
  const filtered = await renderDifference(canvas, [1], [2], width, height, controller.signal, {
    tolerance, critical: [{ name: 'Edge', threshold: '0', x: 0, y: 511, width: 2, height: 2 }],
  })
  assert.deepEqual(filtered, { changed: 0, rawChanged: 1, total: width * height, tolerance,
    local: [{ changed: 0, rawChanged: 1, total: 4 }] })
  closed.length = 0
  canvas.putImageData = () => {
    assert.equal(controller.signal.aborted, false)
    controller.abort()
  }
  await assert.rejects(render(), { name: 'AbortError' })
  assert.deepEqual(closed.sort(), [1, 2])
})
