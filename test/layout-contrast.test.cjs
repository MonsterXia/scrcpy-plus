// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { sampleColor, contrastRatio, isHexColor } = load('src/renderer/main/lib/layoutContrast.ts')

function patch(pixel, width = 5, height = 5) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4)
  return { data, width, height }
}

test('flat opaque samples preserve sRGB bytes and manual corrections leave both original samples intact', () => {
  const ink = sampleColor(patch(() => [238, 238, 238, 255]))
  const background = sampleColor(patch(() => [8, 17, 42, 255]))
  assert.deepEqual(ink, { hex: '#EEEEEE', uncertain: false })
  assert.deepEqual(background, { hex: '#08112A', uncertain: false })
  const original = contrastRatio(ink.hex, background.hex)
  assert.ok(contrastRatio('#ffffff', background.hex) > original)
  assert.equal(contrastRatio(ink.hex, background.hex), original)
})

test('the contrast ratio is symmetric, unrounded and uses the sRGB transfer function for dark channels', () => {
  for (const [a, b, expected] of [
    ['#000000', '#FFFFFF', 21], ['#AbCdEf', '#abcdef', 1],
    ['#000000', '#ff0000', 5.252], ['#000000', '#00FF00', 15.304], ['#000000', '#0000FF', 2.444],
    ['#FFFFFF', '#EEEEEE', 1.1602304710270739], ['#FFFFFF', '#777777', 4.478089453577214],
    ['#000000', '#0A0A0A', 1.0607053967097675], ['#000000', '#0B0B0B', 1.0669307152779832],
  ]) {
    assert.ok(Math.abs(contrastRatio(a, b) - expected) < 1e-12)
    assert.equal(contrastRatio(b, a), contrastRatio(a, b))
  }
})

test('gradients, shadows, patterns and even one translucent neighbor cannot establish a reliable sample', () => {
  for (const pixel of [
    x => [20 + x, 30, 40, 255],
    (x, y) => [10, 20, 30, x || y ? 255 : 254],
    () => [255, 255, 255, 0],
    (x, y) => [0, 0, (x + y) % 2 ? 20 : 220, 255],
    (x, y) => [16, 20, x === 4 && y === 4 ? 39 : 40, 255],
  ]) assert.equal(sampleColor(patch(pixel)).uncertain, true)
})

test('a thin antialiased glyph retains the selected pixel, including in a clipped sample at the screen edge', () => {
  const area = patch(x => {
    const value = [16, 128, 250, 128, 16][x]
    return [value, value, value, 255]
  })
  assert.deepEqual(sampleColor(area), { hex: '#FAFAFA', uncertain: true })
  assert.deepEqual(sampleColor(area, { x: 1, y: 2 }), { hex: '#808080', uncertain: true })
  const edge = patch(() => [1, 2, 3, 255], 3, 4)
  assert.deepEqual(sampleColor(edge, { x: 0, y: 1 }), { hex: '#010203', uncertain: true })
  assert.equal(sampleColor(patch(() => [0, 0, 0, 255], 1, 1)).uncertain, true)
})

test('invalid corrections and malformed patches cannot produce a ratio or a plausible zero-filled color', () => {
  assert.equal(isHexColor('#Aa003f'), true)
  for (const text of ['', '#abc', '#12345678', '123456', ' #abcdef', '#fffffg', 'red', null]) {
    assert.equal(isHexColor(text), false)
    assert.throws(() => contrastRatio(text, '#000000'), RangeError)
    assert.throws(() => contrastRatio('#ffffff', text), RangeError)
  }
  const area = patch(() => [0, 0, 0, 255])
  for (const invalid of [
    { width: 0 }, { height: 2.5 }, { data: area.data.subarray(1) },
    { width: 1, height: 1, data: [255, 256, 255, 255] },
  ]) assert.throws(() => sampleColor({ ...area, ...invalid }), RangeError)
  for (const x of [-1, 0.5, 5, NaN]) assert.throws(() => sampleColor(area, { x, y: 2 }), RangeError)
})
