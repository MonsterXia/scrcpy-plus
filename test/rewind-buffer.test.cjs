// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { RewindBuffer, trimRewind } = load('src/renderer/lib/rewindBuffer.ts')
const { SilentWebm, webmDuration } = load('src/common/silentWebm.ts')

test('an hour at 10 fps retains exactly the last 30 seconds and hands off ownership on freeze', () => {
  const buffer = new RewindBuffer()
  const packet = Buffer.alloc(4)
  for (let i = 0; i < 36_000; i++) {
    packet.writeUInt32BE(i)
    buffer.append(i * 100, packet)
  }
  const clip = buffer.freeze(3_600_000)
  assert.equal(clip.frames.length, 300)
  assert.equal(clip.duration, 30_000)
  assert.equal(buffer.freeze(3_600_000), undefined)
  buffer.clear()
  for (const [index, { ms, vp8 }] of clip.frames.entries()) {
    assert.equal(ms, index * 100)
    assert.equal(Buffer.from(vp8).readUInt32BE(), 35_700 + index)
  }
})

test('burst capture caps frame count and uses only the elapsed part of the last sample', () => {
  const buffer = new RewindBuffer()
  for (let i = 0; i < 310; i++) buffer.append(1000.25 + i, Uint8Array.of(i))
  const clip = buffer.freeze(1315.75)
  assert.equal(clip.frames.length, 300)
  assert.equal(clip.frames[0].vp8[0], 10)
  assert.equal(clip.duration, 305)
  assert.equal(trimRewind(clip, 0, 0).duration, 1)
  assert.equal(trimRewind(clip, 299, 299).duration, 6)
})

test('a stalled source expires without new frames and cannot reinsert a late packet', () => {
  const buffer = new RewindBuffer()
  buffer.append(0, Uint8Array.of(1))
  buffer.append(500, Uint8Array.of(2))
  buffer.prune(30_501)
  buffer.append(400, Uint8Array.of(3))
  assert.equal(buffer.freeze(30_501), undefined)
  buffer.append(30_600, Uint8Array.of(4))
  assert.equal(buffer.freeze(50_000).duration, 100)
  buffer.append(51_000, Uint8Array.of(5))
  assert.equal(buffer.freeze(81_001), undefined)
})

test('time eviction is independent of frame count and clear releases the previous connection', () => {
  const buffer = new RewindBuffer()
  buffer.append(0, Uint8Array.of(1))
  buffer.append(5000, Uint8Array.of(2))
  buffer.append(30_000, Uint8Array.of(3))
  const clip = buffer.freeze(30_000)
  assert.deepEqual(clip.frames.map(f => f.ms), [0, 25_000])
  assert.equal(clip.duration, 25_001)
  buffer.append(51_000, Uint8Array.of(4))
  buffer.clear()
  assert.equal(buffer.freeze(0), undefined)
  buffer.append(0, Uint8Array.of(5))
  assert.deepEqual(buffer.freeze(40), { duration: 40, frames: [{ ms: 0, vp8: Uint8Array.of(5) }] })
})

test('16 MiB cap evicts old packets before accepting new data, even for views of larger arrays', () => {
  const buffer = new RewindBuffer()
  const MiB = 1024 * 1024
  const source = new Uint8Array(16 * MiB + 1)
  const packet = source.subarray(1, 4 * MiB + 1)
  for (let i = 0; i < 5; i++) {
    packet[0] = i
    buffer.append(i * 100, packet)
  }
  assert.throws(() => buffer.append(500, source))
  assert.throws(() => buffer.append(500, source.subarray(0, 8 * MiB)))
  const clip = buffer.freeze(500)
  assert.equal(clip.duration, 400)
  assert.deepEqual(clip.frames.map(frame => frame.vp8[0]), [1, 2, 3, 4])
  assert.equal(clip.frames.reduce((size, frame) => size + frame.vp8.buffer.byteLength, 0), 16 * MiB)
})

test('trim packs only the selected keyframes, with no hidden prefix or suffix in the backing buffer', () => {
  const buffer = new RewindBuffer()
  const packets = ['PRIVATE-LEFT', 'SELECTED-A', 'SELECTED-B', 'PRIVATE-RIGHT'].map(text => Buffer.from(text))
  const source = Buffer.concat(packets)
  let offset = 0
  for (const [i, time] of [100, 220, 410, 5000].entries()) {
    buffer.append(time, source.subarray(offset, offset + packets[i].length))
    offset += packets[i].length
  }
  source.fill(0)
  const clip = buffer.freeze(5075)
  const { webm, duration } = trimRewind(clip, 1, 2)
  assert.equal(duration, 290)
  assert.equal(webm.byteOffset, 0)
  assert.equal(webm.buffer.byteLength, webm.byteLength)
  const mux = new SilentWebm(360, 640)
  const expected = Buffer.concat([mux.frame(packets[1], 0, true), mux.frame(packets[2], 190, true)])
  const patch = webmDuration(290)
  expected.set(patch.bytes, patch.offset)
  assert.deepEqual(Buffer.from(webm.buffer), expected)
  const single = trimRewind(clip, 2, 2)
  assert.equal(single.duration, 100)
  const bytes = Buffer.from(single.webm.buffer)
  assert.deepEqual(packets.map(p => bytes.includes(p)), [false, false, true, false])
  assert.equal(trimRewind(clip, 3, 3).duration, 75)
  assert.equal(trimRewind(clip, 0, 3).duration, clip.duration)
})

test('invalid timestamps, empty packets and invalid selections fail without widening the range', () => {
  const buffer = new RewindBuffer()
  const packet = Uint8Array.of(2)
  buffer.append(100, packet)
  for (const ms of [100, 99, -1, Infinity, NaN]) assert.throws(() => buffer.append(ms, packet))
  assert.throws(() => buffer.append(200, new Uint8Array()))
  const clip = buffer.freeze(250)
  for (const [first, last] of [[-1, 0], [0, 1], [1, 0], [0, 0.25], [NaN, 0]])
    assert.throws(() => trimRewind(clip, first, last))
  assert.equal(clip.frames.length, 1)
  assert.equal(trimRewind(clip, 0, 0).duration, 100)
})
