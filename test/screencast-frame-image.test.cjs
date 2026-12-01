// SPDX-License-Identifier: MIT

const assert = require('node:assert/strict')
const { getEventListeners } = require('node:events')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { transformSync } = require('esbuild')

const filename = require.resolve('../src/renderer/screencast/lib/util.ts')
const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' })

function fixture(setSource) {
  const images = []
  class Image {
    naturalWidth = 320
    naturalHeight = 180
    sources = []
    constructor() { images.push(this) }
    set src(url) {
      this.sources.push(url)
      setSource?.(this, url)
    }
  }
  const module = { exports: {} }
  runInNewContext(code, { Image, module }, { filename })
  return { images, loadImage: module.exports.loadImage }
}

function assertDetached(image, signal) {
  assert.equal(image.onload, null)
  assert.equal(image.onerror, null)
  if (signal) assert.deepEqual(getEventListeners(signal, 'abort'), [])
}

test('decode completion returns the same image and releases the abort listener', async () => {
  const { loadImage, images } = fixture()
  const controller = new AbortController()
  const result = loadImage('blob:frame', controller.signal)
  const [frame] = images
  frame.onload()
  const decoded = await result
  assert.equal(decoded, frame)
  assert.deepEqual([decoded.naturalWidth, decoded.naturalHeight], [320, 180])
  assertDetached(frame, controller.signal)
  controller.abort()
  assert.deepEqual(frame.sources, ['blob:frame'])
})

test('native decode failures preserve their event and work without a signal', async () => {
  const { loadImage, images } = fixture()
  const result = loadImage('blob:broken')
  const event = new Event('error')
  images[0].onerror(event)
  await assert.rejects(result, reason => reason === event)
  assertDetached(images[0])
})

test('already aborted loads never start decoding the requested frame', async () => {
  const { loadImage, images } = fixture()
  const signal = AbortSignal.abort('session ended')
  await assert.rejects(loadImage('blob:unused', signal), {
    name: 'Error', message: 'Image loading cancelled',
  })
  assert.ok(images.every(image => !image.sources.includes('blob:unused')))
  assert.deepEqual(getEventListeners(signal, 'abort'), [])
})

test('aborting one pending frame stops that request while another can finish', async () => {
  const { loadImage, images } = fixture()
  const first = new AbortController()
  const second = new AbortController()
  const cancelled = loadImage('blob:same', first.signal)
  const pending = loadImage('blob:same', second.signal)
  const [discarded, current] = images
  const lateLoad = discarded.onload
  first.abort()
  lateLoad()
  await assert.rejects(cancelled, { name: 'Error', message: 'Image loading cancelled' })
  assert.deepEqual(discarded.sources, ['blob:same', ''])
  assertDetached(discarded, first.signal)
  current.onload()
  assert.equal(await pending, current)
  assertDetached(current, second.signal)
})

test('source assignment failure releases handlers and rejects with its cause', async () => {
  const cause = new Error('source assignment failed')
  const { loadImage, images } = fixture(() => { throw cause })
  const controller = new AbortController()
  await assert.rejects(loadImage('blob:frame', controller.signal), reason => reason === cause)
  assertDetached(images[0], controller.signal)
})
