// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

// Keep the real editor and mask validator. Stub the bitmap decoder and canvas backend.
async function fixture(t, masks = []) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(() => root.unmount()); host.remove() })
  const changes = [], decodes = [], fills = []
  let ready = false
  const onReady = value => { ready = value }
  const context = {
    isContextLost: () => false,
    drawImage(image) { assert.equal(image.closed, false); fills.length = 0 },
    fillRect(...args) { fills.push([this.fillStyle, ...args]) },
  }
  t.mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => context)
  const { ReviewMask } = load('src/renderer/main/components/devices/ReviewMask.tsx', {
    'common/util': { t: key => key },
  }, {
    Blob,
    createImageBitmap: () => new Promise(resolve => decodes.push(resolve)),
  })
  function Host({ png }) {
    const [boxes, update] = React.useState(masks)
    return React.createElement(ReviewMask, { png, label: 'Fixture', masks: boxes, onReady,
      onChange: next => { changes.push(structuredClone(next)); update(next) } })
  }
  const render = (width = 800, height = 400) => act(async () => {
    const png = Buffer.alloc(31).subarray(7)
    png.writeUInt32BE(width, 16)
    png.writeUInt32BE(height, 20)
    root.render(React.createElement(Host, { png }))
  })
  async function decode(index, width = 800, height = 400) {
    const image = { width, height, closed: false, close() { this.closed = true } }
    await act(async () => decodes[index](image))
    return image
  }
  await render()
  const first = await decode(0)
  const canvas = host.querySelector('canvas')
  const bounds = { left: 25, top: 15, width: 200, height: 100 }
  canvas.getBoundingClientRect = () => ({ ...bounds })
  canvas.setPointerCapture = () => {}
  const pointer = (type, clientX, clientY, id = 1) => act(() => {
    const event = new window.MouseEvent(type, { clientX, clientY, bubbles: true })
    Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: id } })
    canvas.dispatchEvent(event)
  })
  const enter = (key, value) => act(() => {
    const field = host.querySelector('[data-mask-field="' + key + '"]')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const action = key => host.querySelector('[data-action="review-mask-' + key + '"]')
  return { host, first, render, decode, bounds, pointer, enter, action, changes, fills, ready: () => ready }
}

test('reverse drag covers fractional edge pixels in the original frame and never submits a draft', async t => {
  const f = await fixture(t)
  assert.equal(f.ready(), true)
  await f.pointer('pointerdown', 225, 115)
  assert.equal(f.ready(), false)
  await f.pointer('pointermove', 37.125, 23.125)
  assert.deepEqual(f.fills, [['#000', 48, 32, 752, 368]])
  await f.pointer('pointerup', 75, 95, 2)
  assert.deepEqual(f.changes, [])
  await f.pointer('pointerup', 37.125, 23.125)
  assert.equal(f.ready(), true)
  await f.pointer('pointerdown', 25, 15)
  await f.pointer('pointerup', 26.125, 17.125)
  assert.deepEqual(f.changes.at(-1), [
    { x: 48, y: 32, width: 752, height: 368 },
    { x: 0, y: 0, width: 5, height: 9 },
  ])
  await act(() => f.action('undo').click())
  assert.deepEqual(f.changes.at(-1), f.changes[0])
  await act(() => f.action('undo').click())
  assert.deepEqual(f.changes.at(-1), [])
  assert.deepEqual(f.fills, [])
})

test('out-of-bounds, empty, cancelled or resized drags leave no masks', async t => {
  const f = await fixture(t)
  for (const [x, y] of [[24.9, 20], [225.1, 20], [30, 115.1], [50, 25]]) {
    await f.pointer('pointerdown', 50, 50)
    await f.pointer('pointerup', x, y)
  }
  await f.pointer('pointerdown', 50, 50)
  await f.pointer('pointermove', 80, 80)
  await f.pointer('pointercancel', 80, 80)
  await f.pointer('pointerup', 80, 80)
  await f.pointer('pointerdown', 50, 50)
  f.bounds.width += 1
  await f.pointer('pointerup', 80, 80)
  assert.deepEqual(f.changes, [])
  assert.deepEqual(f.fills, [])
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'ocrInvalid')
  assert.equal(f.ready(), false)
  await act(() => f.action('reset').click())
  assert.equal(f.ready(), true)
})

test('keyboard fields require integer source pixels, and the twelfth mask disables both add paths', async t => {
  const f = await fixture(t, Array.from({ length: 11 }, (_, x) => ({ x, y: 0, width: 1, height: 1 })))
  await f.enter('x', 799)
  assert.equal(f.ready(), false)
  await f.enter('y', 399)
  await f.enter('height', 1)
  for (const value of ['', -1, 0, 0.5, 2, '1e0']) {
    await f.enter('width', value)
    assert.equal(f.action('add').disabled, true)
  }
  await f.enter('width', 1)
  assert.equal(f.ready(), false)
  await act(() => f.action('add').click())
  assert.equal(f.ready(), true)
  assert.equal(document.activeElement, f.action('undo'))
  assert.deepEqual(f.changes[0].at(-1), { x: 799, y: 399, width: 1, height: 1 })
  assert.equal(f.action('add').disabled, true)
  await f.pointer('pointerdown', 25, 15)
  await f.pointer('pointerup', 125, 75)
  assert.equal(f.changes.length, 1)
  await act(() => f.action('undo').click())
  assert.equal(f.host.querySelector('input').disabled, false)
})

test('a changed frame closes the bitmap, drops drafts and rejects stale or resized decodes', async t => {
  const f = await fixture(t)
  await f.pointer('pointerdown', 25, 15)
  await f.pointer('pointermove', 125, 75)
  await f.render()
  assert.equal(f.first.closed, true)
  assert.equal(f.ready(), false)
  assert.equal(f.host.querySelector('canvas'), null)
  await f.render()
  const stale = await f.decode(1)
  assert.equal(stale.closed, true)
  assert.equal(f.host.querySelector('canvas'), null)
  const rotated = await f.decode(2, 400, 800)
  assert.equal(rotated.closed, true)
  assert.equal(f.ready(), false)
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'markFailed')
  await f.render(4000, 3001)
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'markFailed')
  await f.render()
  await f.decode(3)
  assert.equal(f.ready(), true)
  assert.deepEqual(f.fills, [])
  assert.deepEqual(f.changes, [])
})
