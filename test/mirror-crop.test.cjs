// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const { validRegion, selection, zoomIn, displayCrop } = load('src/renderer/screencast/lib/crop.ts')

test('a reverse drag uses frame pixels and keeps odd or single-pixel selections inside the source', () => {
  const frame = { width: 240, height: 400 }
  const box = selection({ left: 240, top: 400 }, { left: 35, top: 9 })
  assert.deepEqual({ ...box }, { left: 35, top: 9, width: 205, height: 391 })
  assert.deepEqual({ ...zoomIn(box) }, { left: 86, top: 107, width: 102, height: 195 })
  assert.ok(validRegion(frame, box))
  for (const invalid of [{ left: -1 }, { top: 9.3 }, { height: 0 }, { width: NaN }, { top: 10 }])
    assert.ok(!validRegion(frame, { ...box, ...invalid }))
  const pixel = { left: 239, top: 399, width: 1, height: 1 }
  assert.deepEqual({ ...zoomIn(pixel) }, pixel)
  const writes = []
  const canvas = { ...frame, dataset: {}, style: {
    setProperty: (...args) => writes.push(args), removeProperty: key => writes.push([key]),
  } }
  displayCrop(canvas, { left: 60, top: 40, width: 60, height: 200 })
  assert.equal(canvas.dataset.crop, '240,400,60,40,60,200')
  assert.deepEqual(writes[0], ['object-view-box', 'inset(10% 50% 40% 25%)'])
  displayCrop(canvas)
  assert.deepEqual(canvas.dataset, {})
  assert.deepEqual(writes[1], ['object-view-box'])
  assert.equal(canvas.width, 240)
  assert.equal(canvas.height, 400)
})

test('editor keeps the original frame, rejects drops, cancels, and retires stale views and drafts', async t => {
  document.body.innerHTML = '<div id="app"><canvas width="240" height="400"></canvas><div id="tools"></div></div>'
  const canvas = document.querySelector('canvas')
  const seen = []
  t.mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({
    drawImage: source => seen.push(source),
  }))
  const Component = load('src/renderer/screencast/components/MirrorCrop.tsx', {
    'common/util': { t: key => key },
  }, { CSS: { supports: () => true }, MutationObserver: window.MutationObserver,
    ResizeObserver: class { observe() {} disconnect() {} } }).default
  const root = createRoot(document.getElementById('tools'))
  await act(async () => root.render(React.createElement(Component)))
  t.after(async () => { await act(async () => root.unmount()) })
  const get = name => document.querySelector('[data-crop-' + name + ']')
  const click = name => act(async () => get(name).click())
  canvas.dataset.unavailable = 'false'
  await click('edit')
  assert.equal(get('stage'), null)
  assert.equal(canvas.dataset.cropEditing, undefined)
  canvas.dataset.cropRotation = '0'
  await click('edit')
  assert.deepEqual(seen, [canvas])
  assert.equal(canvas.dataset.cropEditing, '')
  assert.equal(get('privacy').textContent, 'mirrorCropPrivacy')
  assert.equal(get('stage').dispatchEvent(new window.Event('drop', { cancelable: true, bubbles: true })), false)
  const copy = get('preview')
  await click('zoom')
  await click('apply')
  assert.equal(copy.width, 0)
  assert.equal(canvas.dataset.crop, '240,400,60,100,120,200')
  assert.equal(canvas.dataset.cropEditing, undefined)
  assert.equal(get('status').textContent, 'mirrorCropActive')
  assert.equal(document.activeElement, get('status'))
  await click('status')
  await click('zoom')
  await click('cancel')
  assert.equal(canvas.dataset.crop, '240,400,60,100,120,200')
  await act(async () => { canvas.width = 240 })
  assert.equal(get('status').textContent, 'mirrorCropActive')
  for (const change of [() => { canvas.dataset.cropRotation = '180' }, () => { canvas.width = 300 },
    () => { canvas.dataset.cropDisplay = '1080x1920' }]) {
    await click('status')
    await act(async () => { change() })
    assert.equal(get('stage'), null)
    assert.equal(canvas.dataset.crop, undefined)
    assert.equal(canvas.dataset.cropEditing, undefined)
    assert.equal(get('status').textContent, 'mirrorCropChanged')
  }
  await click('status')
  await click('reset')
  assert.equal(get('status'), null)
  await click('edit')
  await act(async () => { canvas.dataset.cropDisplay = '' })
  assert.equal(get('status').textContent, 'mirrorCropChanged')
  await click('edit')
  assert.equal(get('stage'), null)
  await act(async () => { canvas.dataset.cropDisplay = '1920x1080' })
  await click('edit')
  assert.ok(get('stage'))
  await act(async () => canvas.remove())
  assert.equal(get('stage'), null)
  assert.equal(canvas.dataset.cropEditing, undefined)
})
