// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { fitImage, whole, pan, imagePoint, zoomAt } = require('./helpers/load-automation.cjs')(
  'src/renderer/main/components/devices/comparisonGeometry.ts')

test('fit preserves aspect and ignores both types of letterbox', () => {
  const area = { width: 200, height: 300 }
  const wide = fitImage({ width: 600, height: 300 }, area)
  const tall = fitImage({ width: 300, height: 900 }, area)
  assert.deepEqual(wide, { width: 200, height: 100 })
  assert.deepEqual(tall, { width: 100, height: 300 })
  assert.equal(imagePoint(whole, area, wide, 100, 99), undefined)
  assert.equal(imagePoint(whole, area, tall, 49, 200), undefined)
  for (const image of [wide, tall]) {
    const point = imagePoint(whole, area, image, 100 + image.width / 4, 150 - image.height / 4)
    assert.deepEqual(zoomAt(whole, 2, point.dx, point.dy), { zoom: 2, x: 0.625, y: 0.375 })
  }
})

test('linked centers stay on the bitmap, zoom is bounded and fitting recenters', () => {
  const max = zoomAt(whole, 20)
  assert.deepEqual(pan(max, -2, 2), { zoom: 8, x: 1 / 16, y: 15 / 16 })
  assert.deepEqual(zoomAt(pan(max, 1, 1), 0.01), whole)
})
