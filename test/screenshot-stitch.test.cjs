// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { estimateOverlap, planStitch } = require('./helpers/load-automation.cjs')(
  'src/renderer/main/components/screenshot/stitch.ts')

const width = 137, height = 102, top = 7, bottom = 5
const content = height - top - bottom

// Most of each row repeats. Only the left margin identifies the item.
function list(x, y) {
  const item = Math.floor(y / 10)
  if (x < 16 && y % 10 >= 2 && y % 10 < 8) return [(item * 73) % 256, (item * 47) % 256, 70]
  return y % 10 === 9 ? [10, 10, 10] : [245, 245, 245]
}

function frame(scroll, draw = list) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = y < top ? [x, y, scroll] : y >= height - bottom
        ? [scroll, x, y] : draw(x, y - top + scroll)
      data.set([...rgb, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

test('three captures keep one header and footer and every content pixel, including partial rows', () => {
  const images = [frame(0), frame(43), frame(102)]
  const overlaps = images.slice(1).map((image, i) => estimateOverlap(images[i], image, top, bottom))
  assert.deepEqual(overlaps, [47, 31])
  const plan = planStitch(height, top, bottom, overlaps)
  const stride = width * 4
  const result = Buffer.concat(plan.map(({ y, height }, i) =>
    Buffer.from(images[i].data.subarray(y * stride, (y + height) * stride))))
  const expected = Buffer.alloc((height + 102) * stride)
  expected.set(images[0].data.slice(0, top * stride))
  for (let y = 0; y < content + 102; y++)
    for (let x = 0; x < width; x++)
      expected.set([...list(x, y), 255], (top + y) * stride + x * 4)
  expected.set(images[2].data.slice(-bottom * stride), expected.length - bottom * stride)
  assert.deepEqual(result, expected)
})

test('small compression differences do not move the join', () => {
  const next = frame(29)
  for (let i = 0; i < next.data.length; i++) {
    if (i % 4 !== 3) next.data[i] += (i % 11) - 5
  }
  assert.equal(estimateOverlap(frame(0), next, top, bottom), 61)
})

test('no movement, reverse scrolling, insufficient overlap and changed dimensions stop auto stitching', () => {
  const original = frame(0)
  const next = frame(42)
  for (const [a, b] of [
    [original, frame(0)], [next, original], [original, frame(content - 4)],
    [original, frame(100)], [original, { ...next, width: height, height: width }],
  ]) assert.equal(estimateOverlap(a, b, top, bottom), null)
})

test('featureless and periodic regions require manual alignment even with fixed bars', () => {
  for (const draw of [
    () => [255, 255, 255],
    (x, y) => list(x, y % 10),
    x => [x, 10, 230],
  ]) assert.equal(estimateOverlap(frame(0, draw), frame(22, draw), top, bottom), null)
})

test('a repeated item shorter than the minimum overlap can invalidate a longer candidate', () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 99, 99, 99, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]
  function items(start) {
    const width = 160, height = 120
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      const id = ids[start + Math.floor(y / 10)]
      for (let x = 0; x < width; x++) {
        const color = y % 10 === 9 ? [0, 0, 0] : x < 50 && y % 10 >= 2 && y % 10 < 8
          ? [id * 67 % 256, id * 121 % 256, id * 113 % 256] : [255, 255, 255]
        data.set([...color, 255], (y * width + x) * 4)
      }
    }
    return { width, height, data }
  }
  // The actual overlap is 10px. Silently choosing 20px would drop one of the three identical rows.
  assert.equal(estimateOverlap(items(0), items(11), 0, 0), null)
})

test('equal strip averages cannot hide different pixel arrangements', () => {
  const first = frame(0)
  const second = frame(32)
  // Change the right half of each frame to stripes of opposite polarity,
  // leaving the other half as uniquely aligned rows.
  for (let y = top; y < height - bottom; y++) {
    for (let i = 32; i < 64; i++) {
      const index = (y * width + Math.floor(i * width / 64)) * 4
      for (let x = 0; x < 2; x++) {
        first.data[index + x * 4] = 255 * x
        second.data[index + x * 4] = 255 * (1 - x)
      }
    }
  }
  assert.equal(estimateOverlap(first, second, top, bottom), null)
})

test('manual adjustments support adjacent frames and all but the last content row', () => {
  assert.deepEqual(planStitch(100, 10, 10, [0, 79]), [
    { y: 0, height: 90 }, { y: 10, height: 80 }, { y: 89, height: 11 },
  ])
  assert.deepEqual(planStitch(80, 5, 10, []), [{ y: 0, height: 80 }])
  assert.deepEqual(planStitch(90, 0, 0, [55]), [{ y: 0, height: 90 }, { y: 55, height: 35 }])
})

test('invalid crops and non-integral or out-of-range adjustments never produce slices', () => {
  for (const [start, end] of [[-1, 2], [10, -1], [0.5, 4], [90, 12], [NaN, 4]]) {
    assert.throws(() => planStitch(100, start, end, [0]), RangeError)
    assert.equal(estimateOverlap(frame(0), frame(39), start, end), null)
  }
  for (const overlap of [-1, 1.5, NaN, Infinity, 80, 100])
    assert.throws(() => planStitch(100, 10, 10, [overlap]), RangeError)
})
