// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { suiteComparison } = load('src/renderer/main/components/devices/suiteComparison.ts')

const item = { folder: '', name: 'Smoke', version: 'a'.repeat(64) }
const device = 'android:one'
const platform = 'android'
const runId = 19
const entry = { item, index: 2, device, platform }
const dev = { ...entry, id: randomUUID(), revision: 'b'.repeat(64) }
const staging = { ...entry, id: randomUUID(), revision: 'c'.repeat(64) }
const metadata = { width: 2, height: 1, rotation: 0, generation: 1, sequence: 1, capturedAt: 100 }
const shot = { status: 'captured', metadata, png: Uint8Array.of(10, 20) }
const row = { device, platform, shot }
const group = { runId, index: 2, identity: 'd'.repeat(64), frames: [row] }
const info = { ...metadata, platform, identity: group.identity, index: group.index, note: 'Private' }
const saved = { id: dev.id, revision: dev.revision, info, png: shot.png }

// Fake only the browser boundary. Each byte stands for a red channel on one scanline.
function browser(t, onDecode = () => {}) {
  let opened = 0
  let closed = 0
  const canvases = []
  const globals = {
    document: { createElement() {
      const canvas = { getContext: () => ({ putImageData() {}, isContextLost: () => false }) }
      canvases.push(canvas)
      return canvas
    } },
    createImageBitmap: async blob => {
      const red = new Uint8Array(await blob.arrayBuffer())
      onDecode(++opened)
      return { red, width: red.length, height: 1, close() { closed++ } }
    },
    OffscreenCanvas: class {
      getContext() { return this }
      isContextLost() { return false }
      drawImage(image, x, y, width) { this.red = image.red.slice(x, x + width) }
      getImageData(x, y, width, height) {
        return { width, height, data: new Uint8ClampedArray([...this.red].flatMap(r => [r, 0, 0, 255])) }
      }
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
    globalThis[key] = value
  }
  t.after(() => {
    assert.equal(closed, opened)
    assert.ok(canvases.every(canvas => canvas.width === 0 && canvas.height === 0))
  })
}

function compare(selection, request, { devices = [device], groups = [group], signal = new AbortController().signal } = {}) {
  return suiteComparison(selection, devices, runId, groups, request, signal)
}

test('the same frame passes in development and differs in staging using only their pinned images', async t => {
  browser(t)
  const calls = []
  const request = async command => {
    calls.push(command)
    return { baseline: command.id === dev.id ? saved :
      { ...saved, id: staging.id, revision: staging.revision, png: Uint8Array.of(10, 21) } }
  }
  assert.deepEqual(await compare([dev], request), [{ ...dev, status: 'passed', changed: 0, total: 2 }])
  assert.deepEqual(await compare([staging], request), [{ ...staging, status: 'different', changed: 1, total: 2 }])
  assert.deepEqual(calls, [dev, staging].map(({ id }) => ({ command: 'baseline-read', id })))
})

test('uses the original step and device ordinal independently of selection and checkpoint order', async t => {
  browser(t)
  const second = { ...staging, index: 4, device: 'android:two' }
  const frames = [row, { ...row, device: second.device, shot: { ...shot, png: Uint8Array.of(10, 30) } }]
  const groups = [{ ...group, index: 4, frames }, { ...group, frames }]
  const result = await compare([dev, second], async ({ id }) => ({ baseline: id === dev.id ? saved :
    { ...saved, id, revision: second.revision, info: { ...info, index: 4 } } }),
  { groups, devices: [device, second.device] })
  assert.deepEqual(result, [{ ...dev, status: 'passed', changed: 0, total: 2 },
    { ...second, status: 'different', changed: 1, total: 2 }])
})

test('missing or incomplete bindings never read a baseline and broken bindings never fall back', async t => {
  browser(t)
  const calls = []
  const request = async command => { calls.push(command); return { baseline: saved } }
  const result = await compare([entry, { ...entry, id: dev.id }, { ...entry, revision: dev.revision }], request)
  assert.deepEqual(result.map(r => r.status), ['missing', 'unavailable', 'unavailable'])
  assert.deepEqual(calls, [])
  for (const response of [{}, { error: 'NOT_FOUND', baseline: saved },
    { baseline: { ...saved, id: staging.id } }, { baseline: { ...saved, revision: staging.revision } },
    { baseline: { ...saved, png: Uint8Array.of(10) } }]) {
    assert.deepEqual(await compare([dev], async () => response), [{ ...dev, status: 'unavailable' }])
  }
  const isolated = await compare([staging, dev], async ({ id }) => {
    if (id === staging.id) throw Error('unreadable')
    return { baseline: saved }
  })
  assert.deepEqual(isolated.map(r => r.status), ['unavailable', 'passed'])
})

test('rejects stale, ambiguous, misplaced, missing and wrong-platform frames before reading a baseline', async () => {
  const calls = []
  for (const options of [
    { groups: [{ ...group, runId: 18 }] }, { groups: [{ ...group, index: 1 }] }, { groups: [group, group] },
    { devices: ['android:two'] }, { devices: [device, device] }, { groups: [{ ...group, frames: [] }] },
    ...[{ device: 'android:two' }, { platform: 'ios' }, { shot: { status: 'missed' } }].map(change =>
      ({ groups: [{ ...group, frames: [{ ...row, ...change }] }] })),
  ]) {
    const result = await compare([dev], async command => { calls.push(command); return { baseline: saved } }, options)
    assert.deepEqual(result, [{ ...dev, status: 'unavailable' }])
  }
  assert.deepEqual(calls, [])
})

test('a mismatched checkpoint, platform, rotation or size never reaches the decoder', async t => {
  let decodes = 0
  browser(t, () => decodes++)
  for (const change of [{ identity: 'e'.repeat(64) }, { index: 3 }, { platform: 'ios' }, { rotation: 180 }, { width: 3 }]) {
    const result = await compare([dev], async () => ({ baseline: { ...saved, info: { ...info, ...change } } }))
    assert.deepEqual(result, [{ ...dev, status: 'unavailable' }])
  }
  assert.equal(decodes, 0)
})

test('honors ignored pixels and aligned critical thresholds without passing missing controls or empty areas', async t => {
  browser(t)
  const left = { x: 0, y: 0, width: 1, height: 1 }
  const critical = { ...left, control: 'icon', name: 'Icon', threshold: '0' }
  const run = async (rules, anchors, png = shot.png) => (await compare([dev], async () => ({
    baseline: { ...saved, png, info: { ...info, anchors: { icon: left }, ...rules } },
  }), { groups: [{ ...group, frames: [{ ...row, anchors }] }] }))[0]
  assert.deepEqual(await run({ regions: [left] }, undefined, Uint8Array.of(11, 20)),
    { ...dev, status: 'passed', changed: 0, total: 1 })
  assert.equal((await run({ regions: [{ ...left, width: 2 }] })).status, 'unavailable')
  assert.equal((await run({ critical: [critical] })).status, 'unavailable')
  assert.equal((await run({ critical: [critical] }, undefined, Uint8Array.of(11, 20))).status, 'unavailable')
  const moved = { icon: { ...left, x: 1 } }
  assert.equal((await run({ critical: [critical] }, moved)).status, 'different')
  assert.equal((await run({ critical: [{ ...critical, threshold: '100' }] }, moved)).status, 'passed')
})

test('cancellation before reading, during a read or during decode never proceeds to the next pair', async t => {
  const controller = new AbortController()
  browser(t, () => controller.abort())
  for (const stage of ['before', 'read', 'decode']) {
    const abort = stage === 'decode' ? controller : new AbortController()
    if (stage === 'before') abort.abort()
    const calls = []
    await assert.rejects(compare([dev, staging], async command => {
      calls.push(command)
      if (stage === 'read') abort.abort()
      return { baseline: saved }
    }, { signal: abort.signal }), { name: 'AbortError' })
    assert.deepEqual(calls, stage === 'before' ? [] : [{ command: 'baseline-read', id: dev.id }])
  }
})
