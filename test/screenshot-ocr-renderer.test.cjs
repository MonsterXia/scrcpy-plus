// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

// Keep the real screenshot panel, dialog, selection mapping and copy helper.
// Replace device capture, native image codecs, OCR and the system clipboard.
async function fixture(t, { platform = 'android', width = 1200, height = 2400, deferred = false } = {}) {
  const captures = [], calls = [], cancelled = [], writes = [], draws = [], blobs = []
  const encoded = platform === 'harmony' ? '/9j/4AAQ' : 'iVBORw0KGgo='
  const main = {
    async screencap(key) { captures.push(key); return encoded },
    async iosWdaSnapshot(key) { captures.push(key); return { png: encoded, width, height, screenWidth: 400, screenHeight: 800 } },
    async cancelIosWdaSnapshot() {},
    recognizeScreenshot: (png, id) => new Promise((resolve, reject) => calls.push({ png, id, resolve, reject })),
    cancelScreenshotRecognition: async id => cancelled.push(id),
  }
  Object.defineProperties(window.navigator, {
    clipboard: { configurable: true, value: { writeText: async text => writes.push(text) } },
    platform: { configurable: true, value: 'Win32' },
  })
  class Image {
    naturalWidth = width
    naturalHeight = height
    async decode() {}
  }
  t.mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({
    drawImage: (...args) => draws.push(args),
  }))
  t.mock.method(window.HTMLCanvasElement.prototype, 'toBlob', function (complete, type) {
    assert.equal(type, 'image/png')
    blobs.push({ complete, width: this.width, height: this.height })
    if (!deferred) complete({ size: 4 })
  })
  t.mock.method(window.FileReader.prototype, 'readAsDataURL', function () {
    Object.defineProperty(this, 'result', { value: 'data:image/png;base64,Y3JvcA==' })
    this.onload()
  })
  const ios = platform === 'ios'
  const file = ios ? 'ios/IosWdaTools.tsx' : 'screenshot/Screenshot.tsx'
  const View = load('src/renderer/main/components/' + file, {
    '../../store': { toolDevice: { key: platform } },
    'common/util': { t: key => key },
    'share/renderer/lib/util': {}, '../../lib/util': {}, '../common/loading': { PanelLoading: () => null },
    '@scrcpy-plus/utilities/loadImg': (_, callback) => callback(null, { width, height }),
    '@scrcpy-plus/ui-image-viewer/react': ({ image }) => React.createElement('img', { src: image }),
  }, { main, crypto: { randomUUID }, Image }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const render = key => act(async () => root.render(React.createElement(View, { deviceKey: key, panel: 'screenshot' })))
  t.after(async () => { await act(() => root.unmount()); host.remove() })
  await render(platform)
  const find = name => host.querySelector('[data-ocr-' + name + ']')
  const click = name => act(async () => find(name).click())
  const status = () => find('status').dataset.ocrStatus
  const open = () => act(async () => host.querySelector('[data-action="ocr"]').click())
  await open()
  return { find, click, status, render, open, host, captures, calls, cancelled, writes, draws, blobs, encoded }
}

function enter(field, value) {
  return act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

test('zoomed reverse selection includes edge pixels, edits and copies only on request', async t => {
  const f = await fixture(t, { platform: 'harmony' })
  await f.click('zoom-in')
  const canvas = f.find('source')
  canvas.getBoundingClientRect = () => ({ left: -25, top: 12, width: 600, height: 1200 })
  canvas.setPointerCapture = () => {}
  const pointer = (type, clientX, clientY) => act(() => {
    const event = new window.MouseEvent(type, { clientX, clientY, bubbles: true })
    Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: 1 } })
    canvas.dispatchEvent(event)
  })
  await pointer('pointerdown', 205.25, 401.25)
  await pointer('pointermove', 33, 55)
  await pointer('pointerup', 0.25, 25.25)
  await f.click('start')
  assert.deepEqual(f.captures, ['harmony'])
  assert.equal(f.draws[1][0].src, 'data:image/jpeg;base64,' + f.encoded)
  assert.deepEqual(f.draws[1].slice(1), [50, 26, 411, 753, 0, 0, 411, 753])
  assert.equal(f.calls[0].png, 'Y3JvcA==')
  const text = '简体中文 / English\n<send input="tap"> & shell'
  await act(() => f.calls[0].resolve({ status: 'ok', text }))
  assert.equal(f.find('text').value, text)
  assert.equal(f.host.querySelector('send'), null)
  await enter(f.find('text'), text + ' 编辑')
  assert.deepEqual(f.writes, [])
  await f.click('copy')
  assert.deepEqual(f.writes, [text + ' 编辑'])
  await f.click('reset')
  assert.equal(f.find('text'), null)
  assert.equal(f.find('copy'), null)
  assert.equal(f.find('field="height"').value, '2400')
})

test('keyboard selection uses original iOS PNG pixels and cancels on device change', async t => {
  const f = await fixture(t, { platform: 'ios' })
  for (const [name, value] of Object.entries({ x: 100, y: 500, width: 1024, height: 1600 }))
    await enter(f.find('field="' + name + '"'), value)
  await f.click('start')
  assert.deepEqual(f.captures, ['ios'])
  assert.equal(f.draws[1][0].src, 'data:image/png;base64,' + f.encoded)
  assert.deepEqual(f.draws[1].slice(1), [100, 500, 1024, 1600, 0, 0, 1024, 1600])
  await f.render('ios:B')
  assert.deepEqual(f.cancelled, [f.calls[0].id])
  await act(() => f.calls[0].resolve({ status: 'ok', text: 'late' }))
  assert.equal(f.host.querySelector('[data-ocr]'), null)
  assert.deepEqual(f.writes, [])
})

test('empty, missing, failed and cancelled jobs keep the same screenshot and never copy', async t => {
  const f = await fixture(t)
  const image = f.host.querySelector('img')
  for (const status of ['empty', 'unavailable', 'failed', 'cancelled']) {
    await f.click('start')
    assert.equal(f.status(), 'running')
    await act(() => f.calls.at(-1).resolve({ status }))
    assert.equal(f.status(), status)
    if (status === 'unavailable') assert.equal(f.find('status').textContent, 'ocrUnavailableWindows')
    assert.equal(f.find('text'), null)
    assert.equal(f.find('copy'), null)
    assert.equal(f.host.querySelector('img'), image)
  }
  await f.click('start')
  await act(() => f.calls.at(-1).resolve({ status: 'ok', text: '   \n' }))
  assert.equal(f.status(), 'empty')
  await f.click('start')
  await act(() => f.calls.at(-1).reject(Error('offline')))
  assert.equal(f.status(), 'failed')
  assert.deepEqual(f.captures, ['android'])
  assert.deepEqual(f.writes, [])
})

test('cancellation, retry and close disregard late responses without replacing the current result', async t => {
  const f = await fixture(t)
  await f.click('start')
  await f.click('cancel')
  assert.equal(f.status(), 'cancelled')
  await f.click('start')
  assert.notEqual(f.calls[0].id, f.calls[1].id)
  await act(() => f.calls[1].resolve({ status: 'ok', text: 'new' }))
  await act(() => f.calls[0].resolve({ status: 'ok', text: 'old' }))
  assert.equal(f.find('text').value, 'new')
  await f.click('start')
  assert.equal(f.find('copy'), null)
  await f.click('close')
  assert.deepEqual(f.cancelled, [f.calls[0].id, f.calls[2].id])
  await f.open()
  await act(() => f.calls[2].resolve({ status: 'ok', text: 'old' }))
  assert.equal(f.find('text'), null)
  assert.deepEqual(f.captures, ['android'])
  assert.deepEqual(f.writes, [])
})

test('oversized or invalid selections and PNGs are rejected before IPC, even across encoding races', async t => {
  const f = await fixture(t, { width: 17000, height: 3000, deferred: true })
  const set = (name, value) => enter(f.find('field="' + name + '"'), value)
  assert.equal(f.find('start').disabled, true)
  await set('height', 20)
  assert.equal(f.find('start').disabled, true)
  await set('width', 4000)
  for (const value of [-1, 0.5, 13001]) {
    await set('x', value)
    assert.equal(f.find('start').disabled, true)
  }
  await set('x', 0)
  await set('height', 3000)
  await set('width', 4001)
  assert.equal(f.find('start').disabled, true)
  await set('width', 4000)
  await f.click('start')
  await f.click('cancel')
  await f.click('start')
  await act(async () => f.blobs[0].complete({ size: 5 }))
  assert.equal(f.status(), 'running')
  await act(async () => f.blobs[1].complete({ size: 16 * 1024 * 1024 + 1 }))
  assert.equal(f.status(), 'limit')
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.writes, [])
})
