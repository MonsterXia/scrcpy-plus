// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { MergedVideo } = load('src/main/automation/mergedVideo.ts')
const columns = ['a', 'b', 'c'].map(key => ({ key, id: key + '1' }))

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'merged-video-'))
  const file = path.join(dir, 'test.webm')
  const reads = [], indicate = [], absent = new Set()
  const options = {
    choose: async () => file,
    pin: ({ key, id }) => id === key + '1' ? {
      current: () => !absent.has(key),
      read: async () => { reads.push(key); return key },
      indicate: active => indicate.push([key, active]),
    } : undefined,
  }
  const video = new MergedVideo(options)
  t.after(async () => {
    await video.reset()
    await rm(dir, { recursive: true, force: true })
  })
  const send = (command, extra) => video.handle({ token: 'owner', command, ...extra })
  return { dir, file, video, send, options, reads, indicate, absent }
}

test('reject ambiguous, missing or obsolete columns before choosing or reading', async t => {
  const { send, options, reads, absent, dir } = await fixture(t)
  let dialogs = 0
  const choose = options.choose
  options.choose = () => { dialogs++; absent.add('a'); return choose() }
  const [a, b] = columns
  for (const selection of [[], [a], [...columns, a], [a, a], [a, { ...b, id: a.id }], [a, { ...b, id: 'old' }]]) {
    await assert.rejects(send('start', { columns: selection }))
  }
  assert.equal(dialogs, 0)
  await assert.rejects(send('start', { columns }), /changed/)
  assert.equal(dialogs, 1)
  assert.deepEqual(reads, [])
  assert.deepEqual(await readdir(dir), [])
})

test('read only the confirmed columns, keep a gap across reconnect, and retire the last source', async t => {
  const { send, reads, indicate, absent, file } = await fixture(t)
  await send('start', { columns: [columns[0], columns[2]] })
  await assert.rejects(send('start', { columns }))
  await assert.rejects(send('read', { token: 'stale' }))
  assert.deepEqual((await send('read')).frames, ['a', 'c'])
  await send('write', { timestamp: 0, keyFrame: true, vp8: new Uint8Array([1]) })
  absent.add('a')
  assert.deepEqual((await send('read')).frames, [null, 'c'])
  absent.delete('a')
  assert.deepEqual((await send('read')).frames, [null, 'c'])
  absent.add('c')
  assert.deepEqual(await send('read'), { ended: true })
  assert.deepEqual(reads, ['a', 'c', 'c', 'c'])
  assert.deepEqual(indicate, [['a', true], ['c', true], ['a', false], ['c', false]])
  await send('finish', { elapsed: 750 })
  assert.ok((await readFile(file)).length > 100)
  await assert.rejects(send('read'))
})

test('hide during file open cancels startup, and repeated shutdown waits for the late handle', async () => {
  const open = Promise.withResolvers(), opened = Promise.withResolvers(), cleanup = Promise.withResolvers()
  const { MergedVideo } = load('src/main/automation/mergedVideo.ts', {
    '../lib/mergedVideoFile': { MergedVideoFile: { open() { opened.resolve(); return open.promise } } },
  })
  const events = []
  const video = new MergedVideo({
    choose: async () => 'file.webm',
    pin: () => ({ current: () => true, indicate: active => events.push(active) }),
  })
  const start = video.handle({ command: 'start', token: 'owner', columns })
  await opened.promise
  const hide = video.hide(() => events.push('stop')).then(() => events.push('hidden'))
  const reset = video.reset().then(() => events.push('shutdown'))
  open.resolve({ cancel: () => { events.push('cancel'); return cleanup.promise } })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['cancel'])
  cleanup.resolve()
  await Promise.all([hide, reset])
  assert.deepEqual(await start, { cancelled: true })
  assert.deepEqual(events, ['cancel', 'hidden', 'shutdown'])
})

test('a cancelled read invalidates its reply, releases indicators and removes partial data', async t => {
  const { send, options, indicate, dir } = await fixture(t)
  const pin = options.pin
  options.pin = c => ({ ...pin(c), read: signal => new Promise(resolve =>
    signal.addEventListener('abort', () => resolve('late'), { once: true })) })
  await send('start', { columns })
  await send('write', { timestamp: 0, keyFrame: true, vp8: new Uint8Array([1]) })
  const reading = send('read')
  await assert.rejects(send('read'), /busy/)
  await send('cancel')
  assert.deepEqual(await reading, { ended: true })
  assert.equal(indicate.filter(([, active]) => !active).length, 3)
  assert.deepEqual(await readdir(dir), [])
})

test('malformed packet and empty finish fail closed without leaving files', async t => {
  const { send, dir } = await fixture(t)
  await send('start', { columns })
  await assert.rejects(send('write', { vp8: new Uint8Array([1]), timestamp: 0, keyFrame: false }))
  await send('start', { columns })
  await assert.rejects(send('finish'))
  assert.deepEqual(await readdir(dir), [])
})

function webp(width, height) {
  const bytes = Buffer.alloc(40)
  bytes.write('RIFF')
  bytes.writeUInt32LE(32, 4)
  bytes.write('WEBPJUNK', 8)
  bytes.writeUInt32LE(1, 16)
  bytes.write('VP8 ', 22)
  bytes.writeUInt32LE(10, 26)
  bytes.set([0x9d, 0x01, 0x2a], 33)
  bytes.writeUInt16LE(width, 36)
  bytes.writeUInt16LE(height, 38)
  return new Blob([bytes], { type: 'image/webp' })
}

test('accept only a complete key frame at the requested dimensions, skipping WebP metadata and padding', async () => {
  const { encodeKeyFrame } = load('src/renderer/lib/encodeKeyFrame.ts')
  const read = blob => encodeKeyFrame({ width: 2, height: 4, convertToBlob: async () => blob })
  const bytes = await read(webp(2, 4))
  assert.equal(bytes.buffer.byteLength, 10)
  await assert.rejects(read(webp(2, 3)))
  await assert.rejects(read(new Blob(['png'], { type: 'image/png' })))
  await assert.rejects(read(webp(2, 4).slice(0, 39, 'image/webp')))
})

test('one slow disk acknowledgement gates sampling and encoding, then a disk failure releases all resources', async t => {
  const { recordColumns } = load('src/renderer/lib/mergedVideo.ts')
  const write = Promise.withResolvers(), pending = Promise.withResolvers()
  let canvas, encoded = 0
  const original = global.OffscreenCanvas
  t.after(() => { if (!original) delete global.OffscreenCanvas; else global.OffscreenCanvas = original })
  global.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height; canvas = this }
    getContext() { return { fillRect() {}, fillText() {} } }
    async convertToBlob() { encoded++; return webp(this.width, this.height) }
  }
  const calls = [], times = []
  const send = async request => {
    calls.push(request.command)
    if (request.command === 'read') return { frames: [null, null, null] }
    if (request.command === 'write') {
      times.push(request.timestamp)
      if (times.length > 1) throw Error('disk full')
      pending.resolve()
      return write.promise
    }
    return {}
  }
  const recording = recordColumns(send, columns, 'owner', new AbortController().signal, () => {}, () => 'missing')
  await pending.promise
  await new Promise(resolve => setTimeout(resolve, 240))
  assert.equal(encoded, 1)
  assert.deepEqual(calls, ['start', 'read', 'write'])
  write.resolve()
  await assert.rejects(recording, /disk full/)
  assert.equal(times[0], 0)
  assert.ok(times[1] >= 200)
  assert.deepEqual(calls.slice(3), ['read', 'write', 'cancel'])
  assert.equal(canvas.width, 0)
  assert.equal(canvas.height, 0)
})
