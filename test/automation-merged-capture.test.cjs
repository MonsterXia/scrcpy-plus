const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

function fixture(getSources) {
  const host = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
    getBounds: () => ({width: 600, height: 400}), getMediaSourceId: () => 'window:42:0' }
  const { captureMergedWindow } = load('src/main/automation/mergedCapture.ts', {
    electron: { desktopCapturer: { getSources }, screen: { getDisplayMatching: () => ({scaleFactor: 2}) },
      systemPreferences: { getMediaAccessStatus: () => 'granted' } },
  })
  const context = { signal: new AbortController().signal, deadline: Date.now() + 5000 }
  return { host, capture: (getWindow = () => host) => captureMergedWindow(getWindow, context) }
}
test('whole-window capture selects the native window by ID and reports encoded pixel dimensions', async () => {
  const bytes = Buffer.alloc(32)
  bytes.writeUInt32BE(1200, 16); bytes.writeUInt32BE(800, 20)
  const f = fixture(async options => {
    assert.deepEqual(options, { types: ['window'], thumbnailSize: {width: 1200, height: 800} })
    return [{name: 'Scrcpy Plus', id: 'window:24:0'}, {name: 'Scrcpy Plus', id: 'window:42:1',
      thumbnail: {isEmpty: () => false, toPNG: () => bytes}}]
  })
  const result = await f.capture()
  assert.equal(result.bytes, bytes)
  assert.equal(result.artifact.width, 1200)
  assert.equal(result.artifact.height, 800)
})
test('missing, minimized, replaced and unavailable windows fail without capturing a substitute', async () => {
  let reads = 0
  const f = fixture(async () => { reads++; return [{id: 'window:24:0', name: 'Scrcpy Plus'}] })
  await assert.rejects(f.capture(() => undefined), {code: 'UNAVAILABLE'})
  f.host.isMinimized = () => true
  await assert.rejects(f.capture(), {code: 'UNAVAILABLE'})
  assert.equal(reads, 0)
  f.host.isMinimized = () => false
  await assert.rejects(f.capture(), /could not capture/)
  let current = f.host
  await assert.rejects(f.capture(() => { const window = current; current = undefined; return window }), /changed during capture/)
})
