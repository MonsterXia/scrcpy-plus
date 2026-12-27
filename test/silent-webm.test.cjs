// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { SilentWebm, webmDuration } = require('./helpers/load-automation.cjs')('src/common/silentWebm.ts')

// Parse the EBML boundaries independently, including SimpleBlock sizes that
// would collide with the one-byte unknown-length marker.
function elements(data) {
  const result = []
  let offset = 0
  while (offset < data.length) {
    const idLength = Math.clz32(data[offset]) - 23
    const id = data.readUIntBE(offset, idLength)
    offset += idLength
    const sizeLength = Math.clz32(data[offset]) - 23
    if (id === 0x18538067) {
      assert.equal(data.subarray(offset, offset + sizeLength).toString('hex'), '01ffffffffffffff')
      result.push([id, data.subarray(offset + sizeLength)])
      break
    }
    const size = data.readUIntBE(offset, sizeLength) - 2 ** (7 * sizeLength)
    assert.ok(size < 2 ** (7 * sizeLength) - 1)
    offset += sizeLength
    assert.ok(offset + size <= data.length)
    result.push([id, data.subarray(offset, offset + size)])
    offset += size
  }
  return result
}

const fields = data => new Map(elements(data))
const number = data => data.readUIntBE(0, data.length)

test('WebM has one silent VP8 track and can finalize its duration in place', () => {
  const writer = new SilentWebm(1440, 960)
  const bytes = Buffer.from(writer.frame(Uint8Array.of(0, 1, 2), 0, true))
  const root = fields(bytes)
  assert.equal(fields(root.get(0x1a45dfa3)).get(0x4282).toString(), 'webm')
  const segment = fields(root.get(0x18538067))
  const info = segment.get(0x1549a966)
  assert.equal(number(fields(info).get(0x2ad7b1)), 1_000_000)
  assert.ok(fields(info).has(0xec))
  const patch = webmDuration(100)
  bytes.set(patch.bytes, patch.offset)
  assert.equal(fields(info).get(0x4489).readDoubleBE(), 100)
  assert.ok(!fields(info).has(0xec))
  const tracks = elements(segment.get(0x1654ae6b))
  assert.deepEqual(tracks.map(([id]) => id), [0xae])
  const track = fields(tracks[0][1])
  assert.equal(number(track.get(0x83)), 1)
  assert.equal(track.get(0x86).toString(), 'V_VP8')
  assert.equal(number(track.get(0x23e383)), 100_000_000)
  const video = fields(track.get(0xe0))
  assert.equal(number(video.get(0xb0)), 1440)
  assert.equal(number(video.get(0xba)), 960)
})

test('WebM clusters preserve frame boundaries, gaps, key flags and times beyond 32 bits', () => {
  const writer = new SilentWebm(480, 960)
  const packets = [[0, 122, true], [100, 123, false], [780, 512, false], [2 ** 32 + 500, 4096, true]]
  const frames = packets.map(([ms, length, key]) => {
    const data = new Uint8Array(length).fill(42)
    const chunk = writer.frame(data, ms, key)
    data.fill(0)
    return chunk
  })
  const segment = fields(Buffer.concat(frames)).get(0x18538067)
  const clusters = elements(segment).slice(2)
  assert.equal(clusters.length, packets.length)
  clusters.forEach(([id, payload], index) => {
    assert.equal(id, 0x1f43b675)
    const [ms, length, key] = packets[index]
    const cluster = fields(payload)
    assert.equal(number(cluster.get(0xe7)), ms)
    const block = cluster.get(0xa3)
    assert.deepEqual([...block.subarray(0, 4)], [0x81, 0, 0, key ? 128 : 0])
    assert.deepEqual(block.subarray(4), Buffer.alloc(length, 42))
    if (index) assert.equal(elements(Buffer.from(frames[index])).length, 1)
  })
})

test('invalid frames cannot advance the clock or exceed the total chunk budget', () => {
  for (const invalid of [0, -1, NaN, Infinity, 1.5, 16384]) assert.throws(() => new SilentWebm(invalid, 360))
  for (const invalid of [0, -1, NaN, Infinity]) assert.throws(() => webmDuration(invalid))
  const writer = new SilentWebm(640, 360)
  const packet = Uint8Array.of(1)
  assert.throws(() => writer.frame(packet, 0, false))
  assert.throws(() => writer.frame(packet, 1, true))
  assert.throws(() => writer.frame(new Uint8Array(), 0, true))
  assert.throws(() => writer.frame(new Uint8Array(8 * 1024 * 1024), 0, true))
  writer.frame(packet, 0, true)
  writer.frame(packet, 100, false)
  for (const invalid of [99, 100, 100.5, NaN, Infinity, 2 ** 53])
    assert.throws(() => writer.frame(packet, invalid, false))
  writer.frame(packet, 101, false)
})
