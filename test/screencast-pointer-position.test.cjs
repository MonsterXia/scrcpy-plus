// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const { framePoint, frameRect, pointerPosition } = load('src/renderer/screencast/lib/pointerPosition.ts')

function canvas(width, height, x, y, boxWidth, boxHeight) {
  return {
    width, height,
    getBoundingClientRect: () => ({ x, y, width: boxWidth, height: boxHeight }),
  }
}

test('fits the selected pixels, then maps only their visible area back to the original frame', () => {
  const frame = canvas(100, 200, 10, 20, 200, 200)
  assert.deepEqual(frameRect(frame), { left: 60, top: 20, width: 100, height: 200 })
  frame.dataset = { crop: '100,200,20,60,60,30' }
  assert.deepEqual(frameRect(frame), { left: 10, top: 70, width: 200, height: 100 })
  const at = (clientX, clientY, clamp) => framePoint(frame, { clientX, clientY }, clamp)
  assert.deepEqual(at(110, 120), { x: .5, y: .375 })
  assert.deepEqual(at(10, 70), { x: .2, y: .3 })
  for (const [x, y] of [[9, 70], [10, 69], [110, 170], [210, 70]]) assert.equal(at(x, y), null)
  assert.deepEqual(at(209.99, 169.99), { x: .79, y: .445 })
  assert.deepEqual(at(300, 220, true), { x: .79, y: .445 })
  assert.deepEqual(at(-10, -20, true), { x: .2, y: .3 })
  frame.dataset.crop = '100,200,3,4,1,1'
  assert.deepEqual(at(140, 199), { x: .03, y: .02 })
})

test('cropped Harmony edges use the actual display pixel grid, including fractional scale', () => {
  const frame = canvas(100, 200, 10, 20, 200, 200)
  frame.dataset = { crop: '100,200,20,60,60,30' }
  const at = (clientX, clientY, width, height) => pointerPosition(frame, { width, height }, { clientX, clientY })
  assert.deepEqual(at(110, 120, 300, 600), { pointerX: 150, pointerY: 225 })
  assert.deepEqual(at(240, 177, 300, 600), { pointerX: 239, pointerY: 269 })
  assert.deepEqual(at(-20, 5, 301, 601), { pointerX: 61, pointerY: 181 })
  assert.deepEqual(at(240, 177, 301, 601), { pointerX: 240, pointerY: 270 })
  frame.dataset.crop = '100,200,3,4,1,1'
  assert.equal(at(110, 120, 10, 20), null)
})

test('malformed or stale crops and active editing block even captured input', () => {
  const frame = canvas(100, 200, 10, 20, 200, 200)
  const event = { clientX: 110, clientY: 120 }
  for (const crop of ['', '100,200,20,60,60', '100,200,20,60,60,30,7', '100,200,-1,60,60,30',
    '100,200,20.5,60,60,30', '100,200,20,60,0,30', '100,200,20,60,81,30', '100,200,20,60,60,141',
    '100,201,20,60,60,30', '101,200,20,60,60,30', '100,200,20,60,60,3e1']) {
    frame.dataset = { crop }
    assert.equal(frameRect(frame), null)
    assert.equal(framePoint(frame, event, true), null)
    assert.equal(pointerPosition(frame, frame, event), null)
  }
  for (const crop of [undefined, '100,200,20,60,60,30']) {
    frame.dataset = { crop, cropEditing: '' }
    assert.ok(frameRect(frame))
    assert.equal(framePoint(frame, event, true), null)
    assert.equal(pointerPosition(frame, frame, event), null)
  }
})

test('centers a portrait frame between side bars in a fractional CSS box', () => {
  const frame = canvas(100, 200, 10.25, -9.5, 150.5, 201)
  const display = { width: 800, height: 1600 }
  const at = (clientX, clientY) => pointerPosition(frame, display, { clientX, clientY })
  // Visible width 100.5, left edge 35.25.
  assert.deepEqual(at(60.375, 141.25), { pointerX: 200, pointerY: 1200 })
  assert.deepEqual(at(12, 91), { pointerX: 0, pointerY: 800 })
  assert.deepEqual(at(157, 91), { pointerX: 799, pointerY: 800 })
})

test('centers a landscape frame between top and bottom bars', () => {
  const frame = canvas(60, 20, -22, 12.25, 180, 100.5)
  const display = { width: 900, height: 300 }
  const at = (clientX, clientY) => pointerPosition(frame, display, { clientX, clientY })
  // Visible height 60, top edge 32.5.
  assert.deepEqual(at(23, 47.5), { pointerX: 225, pointerY: 75 })
  assert.deepEqual(at(113, 15), { pointerX: 675, pointerY: 0 })
  assert.deepEqual(at(113, 100), { pointerX: 675, pointerY: 299 })
})

test('maps edges and outside releases to valid pixel indices on each axis', () => {
  const frame = canvas(2, 2, 10, 30, 100, 100)
  const display = { width: 1, height: 2 }
  const at = (clientX, clientY) => pointerPosition(frame, display, { clientX, clientY })
  assert.deepEqual(at(10, 30), { pointerX: 0, pointerY: 0 })
  assert.deepEqual(at(110, 130), { pointerX: 0, pointerY: 1 })
  assert.deepEqual(at(250, -100), { pointerX: 0, pointerY: 0 })
  assert.deepEqual(at(-100, 250), { pointerX: 0, pointerY: 1 })
})

test('rounds device pixels after normalizing each pointer coordinate', () => {
  const frame = canvas(44, 44, 0, 0, 22, 22)
  const display = { width: 22, height: 22 }
  // 7.5 / 22 * 22 evaluates just below 7.5. The public mapping rounds that product.
  assert.deepEqual(pointerPosition(frame, display, { clientX: 7.5, clientY: 5.5 }),
    { pointerX: 7, pointerY: 6 })
})

test('preserves observed half-pixel tap positions in a width-constrained portrait frame', () => {
  const frame = canvas(1080, 1920, 11.25, 30.5, 250, 600)
  const display = { width: 1080, height: 1920 }
  assert.deepEqual(pointerPosition(frame, display, { clientX: 11.36574074074074, clientY: 108.39351851851852 }),
    { pointerX: 0, pointerY: 0 })
  assert.deepEqual(pointerPosition(frame, display, { clientX: 12.060185185185185, clientY: 110.01388888888889 }),
    { pointerX: 4, pointerY: 7 })
})

test('uses the full box width for a matching frame aspect ratio', () => {
  const frame = canvas(2532, 1170, 0, 0, 1899, 877.5)
  const display = { width: 2532, height: 1170 }
  assert.deepEqual(pointerPosition(frame, display, { clientX: 1.125, clientY: 1.125 }),
    { pointerX: 2, pointerY: 2 })
  assert.deepEqual(pointerPosition(frame, display, { clientX: 0.375, clientY: 0.375 }),
    { pointerX: 1, pointerY: 1 })
  const scaled = canvas(1216, 2688, 0, 0, 2432, 5376)
  assert.deepEqual(pointerPosition(scaled, { width: 1216, height: 2688 }, { clientX: 51, clientY: 51 }),
    { pointerX: 26, pointerY: 26 })
})

test('uses current frame and physical display independently across scale and rotation changes', () => {
  const frame = canvas(120, 240, 0, 0, 240, 240)
  const event = { clientX: 90, clientY: 90 }
  const portrait = { width: 960, height: 1920 }
  assert.deepEqual(pointerPosition(frame, portrait, event), { pointerX: 240, pointerY: 720 })
  frame.width = 60
  frame.height = 120
  assert.deepEqual(pointerPosition(frame, portrait, event), { pointerX: 240, pointerY: 720 })
  frame.width = 120
  frame.height = 60
  assert.deepEqual(pointerPosition(frame, { width: 1920, height: 960 }, event),
    { pointerX: 720, pointerY: 240 })
})

test('ignores missing or invalid display, canvas, box and event geometry', () => {
  const display = { width: 200, height: 100 }
  const event = { clientX: 50, clientY: 25 }
  const frame = canvas(100, 50, 0, 0, 100, 50)
  for (const missing of [undefined, null]) {
    assert.equal(pointerPosition(frame, missing, event), null)
  }
  for (const axis of ['width', 'height']) {
    for (const invalid of [0, -1, NaN, Infinity]) {
      assert.equal(pointerPosition(frame, { ...display, [axis]: invalid }, event), null)
      assert.equal(pointerPosition({ ...frame, [axis]: invalid }, display, event), null)
      const box = { ...frame.getBoundingClientRect(), [axis]: invalid }
      assert.equal(pointerPosition({ ...frame, getBoundingClientRect: () => box }, display, event), null)
    }
    assert.equal(pointerPosition(frame, { ...display, [axis]: 3.5 }, event), null)
  }
  for (const invalid of [NaN, Infinity, -Infinity]) {
    for (const axis of ['x', 'y']) {
      const box = { ...frame.getBoundingClientRect(), [axis]: invalid }
      assert.equal(pointerPosition({ ...frame, getBoundingClientRect: () => box }, display, event), null)
    }
    for (const axis of ['clientX', 'clientY']) {
      assert.equal(pointerPosition(frame, display, { ...event, [axis]: invalid }), null)
    }
  }
})
