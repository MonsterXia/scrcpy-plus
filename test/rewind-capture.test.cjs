// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

function setup(t) {
  let now = 0, n = 0
  const timers = new Map()
  const encodes = []
  const failures = []
  const draws = []
  t.mock.method(performance, 'now', () => now)
  t.mock.method(global, 'setInterval', (sample, interval) => {
    assert.equal(interval, 100)
    timers.set(++n, sample)
    return n
  })
  t.mock.method(global, 'clearInterval', id => timers.delete(id))
  const original = global.OffscreenCanvas
  global.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height }
    getContext(_type, opts) {
      assert.deepEqual(opts, { alpha: false })
      return { clearRect() {}, drawImage: (...args) => draws.push(args) }
    }
  }
  t.after(() => {
    if (original) global.OffscreenCanvas = original
    else delete global.OffscreenCanvas
  })
  const { startRewind } = load('src/renderer/lib/rewindCapture.ts', {
    './encodeKeyFrame': { encodeKeyFrame: surface => new Promise((resolve, reject) => {
      assert.deepEqual([surface.width, surface.height], [360, 640])
      encodes.push({ resolve: n => resolve(Uint8Array.of(n)), reject, surface })
    }) },
  })
  return {
    timers, encodes, draws, failures,
    start: source => startRewind(source, () => failures.push(now)),
    advance(ms) { now += ms; for (const fn of timers.values()) void fn() },
  }
}

test('a slow encode skips ticks, expires old samples and cannot append after freeze', async t => {
  const { advance, start, draws, encodes, failures, timers } = setup(t)
  const source = { width: 640, height: 360 }
  const capture = start(() => source)
  assert.deepEqual(draws[0], [source, 0, 218.75, 360, 202.5])
  encodes[0].resolve(1)
  await Promise.resolve()
  advance(100)
  for (let i = 0; i < 301; i++) advance(100)
  assert.equal(draws.length, 2)
  encodes[1].resolve(2)
  await Promise.resolve()
  advance(100)
  encodes[2].resolve(3)
  await Promise.resolve()
  advance(100)
  const clip = capture.freeze()
  assert.equal(timers.size, 0)
  assert.equal(encodes[3].surface.width, 0)
  encodes[3].resolve(4)
  await Promise.resolve()
  assert.deepEqual(clip, { duration: 100, frames: [{ ms: 0, vp8: Uint8Array.of(3) }] })
  assert.equal(capture.freeze(), undefined)
  assert.deepEqual(failures, [])
})

test('stopping a pane drops its pending work without touching a second pane or a new opt-in', async t => {
  const { start, advance, timers, encodes, failures } = setup(t)
  const source = () => ({ width: 120, height: 200 })
  const first = start(source)
  const second = start(source)
  encodes[0].resolve(1)
  encodes[1].resolve(2)
  await Promise.resolve()
  advance(100)
  first.stop()
  const next = start(source)
  assert.equal(first.freeze(), undefined)
  encodes[2].reject(Error('old'))
  encodes[3].resolve(3)
  encodes[4].resolve(4)
  await Promise.resolve()
  assert.deepEqual(second.freeze().frames.map(f => f.vp8[0]), [2, 3])
  assert.deepEqual(next.freeze().frames.map(f => f.vp8[0]), [4])
  assert.equal(timers.size, 0)
  assert.deepEqual(failures, [])
})

test('encoder errors and a retired frame source invalidate all previously captured data', async t => {
  const { start, advance, timers, encodes, failures } = setup(t)
  let image = { width: 120, height: 200 }
  const capture = start(() => image)
  encodes[0].resolve(1)
  await Promise.resolve()
  advance(100)
  encodes[1].reject(Error('encoder failed'))
  await Promise.resolve()
  assert.equal(capture.freeze(), undefined)
  const next = start(() => image)
  encodes[2].resolve(2)
  await Promise.resolve()
  image = undefined
  advance(100)
  assert.equal(next.freeze(), undefined)
  assert.equal(timers.size, 0)
  assert.deepEqual(failures, [100, 200])
})
