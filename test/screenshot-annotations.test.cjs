// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { sourcePoint, rotatedSize, paint } = require('./helpers/load-automation.cjs')('src/renderer/components/annotations.ts')

test('screen pixels map to source corners after rotation, zoom and high DPI changes', () => {
  const natural = { width: 1080, height: 1920 }
  const corners = [{ x: 0, y: 0 }, { x: 0, y: 1920 }, { x: 1080, y: 1920 }, { x: 1080, y: 0 }]
  for (let turn = 0; turn < 4; turn++) {
    const view = rotatedSize(natural, turn)
    for (const scale of [.125, .5, 1, 2]) {
      const rect = { left: -47.25, top: 80.5, width: view.width * scale, height: view.height * scale }
      const point = (u, v) => sourcePoint({ x: rect.left + u * rect.width, y: rect.top + v * rect.height }, rect, natural, turn)
      assert.deepEqual(point(-1, -1), corners[turn])
      assert.deepEqual(point(1, 1), corners[(turn + 2) % 4])
      assert.deepEqual(point(.5, .5), { x: 540, y: 960 })
      assert.deepEqual(point(.25, .75), [
        { x: 270, y: 1440 }, { x: 810, y: 1440 }, { x: 810, y: 480 }, { x: 270, y: 480 },
      ][turn])
    }
  }
})

test('a reverse drag covers fractional edge pixels with an opaque fill after the raw image', () => {
  const calls = []
  const context = {
    resetTransform() {}, clearRect() {}, setTransform(...args) { calls.push(args) },
    drawImage() { calls.push('source') },
    fillRect(...args) { calls.push([this.fillStyle, ...args]) },
  }
  const canvas = { getContext: () => context }
  paint(canvas, { naturalWidth: 300, naturalHeight: 500 }, [
    { tool: 'mask', from: { x: 29.2, y: 49.8 }, to: { x: 10.6, y: 20.2 } },
  ], 1)
  assert.deepEqual([canvas.width, canvas.height], [500, 300])
  assert.deepEqual(calls, [[0, 1, -1, 0, 500, 0], 'source', ['#000', 10, 20, 20, 30]])
})
