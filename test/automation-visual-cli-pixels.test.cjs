// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const { crc32, deflateSync } = require('node:zlib')
const load = require('./helpers/load-automation.cjs')
const { compareVisual } = load('src/cli/visualPixels.ts')
const { compareStrips } = load('src/common/automation/visualPixels.ts')
const { visualVerdict } = load('src/common/automation/visualHistory.ts')
const exact = { red: 0, green: 0, blue: 0 }

function fixture(width, height, rules = {}) {
  const image = new PNG({ width, height })
  image.data.fill(255)
  const before = new PNG({ width, height })
  before.data.fill(255)
  const info = { width, height, ...rules }
  const saved = { info }
  const row = { shot: { status: 'captured', metadata: { width, height } } }
  return { saved, row, before: before.data, after: image.data, compare(tolerance = exact) {
    saved.png = PNG.sync.write(before)
    row.shot.png = PNG.sync.write(image)
    return compareVisual(saved, row, tolerance, new AbortController().signal)
  } }
}

test('CLI counts the final partial strip, overlapping masks and inclusive tolerances in local and global results', async () => {
  const width = 1024
  const edge = { x: 0, y: 511, width: 2, height: 2 }
  const critical = [
    { ...edge, name: 'Hidden', threshold: '100' },
    { ...edge, name: 'Icon', threshold: '25', width: 5 },
  ]
  const { after, compare } = fixture(width, 513, { regions: [edge, { ...edge, x: 1 }], critical })
  for (const x of [1, 2, 3, 4]) after[4 * (512 * width + x)] -= x === 3 ? 1 : 2
  const tolerance = { ...exact, red: 1 }
  const counts = await compare(tolerance)
  assert.deepEqual(counts, {
    total: width * 513 - 6, rawChanged: 2, changed: 1, tolerance,
    local: [{ total: 0, rawChanged: 0, changed: 0 }, { total: 4, rawChanged: 2, changed: 1 }],
  })
  assert.equal(visualVerdict(counts.local[0], '100'), undefined)
  assert.equal(visualVerdict(counts.local[1], '25').passed, true)
  assert.equal(visualVerdict((await compare()).local[1], '25').passed, false)
})

test('CLI aligns moved controls on the original pixels, masking the union of both locations', async () => {
  const critical = [{ x: 0, y: 0, width: 4, height: 1, name: 'Icon', threshold: '0', control: 'icon' }]
  const position = { x: 2, y: 1, width: 4, height: 1 }
  const regions = [{ x: 0, y: 0, width: 1, height: 1 }, { x: 3, y: 1, width: 1, height: 1 }]
  const { before, after, compare, row } = fixture(6, 2, { critical, regions })
  before[4 * 2] = 12
  after[4 * 8] = 100
  after[4 * 9] = 100
  after[4 * 10] = 12
  after[4 * 11] = 254
  row.anchors = { icon: position }
  const counts = await compare({ ...exact, red: 1 })
  assert.equal(counts.changed, 3)
  assert.deepEqual(counts.local, [{ position, total: 2, rawChanged: 1, changed: 0 }])
  assert.deepEqual((await compare()).local, [{ position, total: 2, rawChanged: 1, changed: 1 }])
})

test('missing, ambiguous and resized controls never fall back to the original coordinates', async () => {
  const box = { x: 0, y: 0, width: 2, height: 1 }
  const critical = [{ ...box, control: 'icon', name: 'Icon', threshold: '100' }]
  const { compare, row } = fixture(2, 1, { critical })
  for (const anchors of [undefined, { icon: 'missing' }, { icon: 'ambiguous' }]) {
    row.anchors = anchors
    assert.deepEqual((await compare()).local, [{ changed: 0, total: 0 }])
  }
  const position = { ...box, width: 1 }
  row.anchors = { icon: position }
  assert.deepEqual((await compare()).local, [{ position, changed: 0, total: 0 }])
  row.anchors = { icon: { ...box, x: 1 } }
  await assert.rejects(compare(), /anchors/)
})

test('CLI removes hidden RGB like a canvas but never filters an alpha change', async () => {
  const { before, after, compare } = fixture(3, 1)
  before.set([10, 20, 30, 0, 1, 0, 0, 1, 255, 255, 255, 254])
  after.set([50, 0, 33, 0, 0, 0, 0, 1, 255, 255, 255, 255])
  for (const tolerance of [exact, { red: 255, green: 255, blue: 255 }])
    assert.deepEqual(await compare(tolerance), { changed: 1, rawChanged: 1, total: 3, tolerance })
})

test('CLI rejects size mismatches, excess pixels, duplicate headers and bad CRC before returning results', async () => {
  const { saved, row, compare } = fixture(3, 2)
  await compare()
  const png = row.shot.png
  const run = () => compareVisual(saved, row, exact, new AbortController().signal)
  for (const [width, height] of [[0, 0], [16385, 1], [4096, 4097], [2, 3]]) {
    const size = { width, height }
    const frame = { shot: { ...row.shot, metadata: size } }
    await assert.rejects(compareVisual({ ...saved, info: size }, frame, exact, new AbortController().signal),
      width === 2 ? /header/ : /size/)
  }
  row.shot.png = Buffer.concat([png.subarray(0, 33), png.subarray(8)])
  await assert.rejects(run(), /chunk/)
  row.shot.png = png.subarray(0, -1)
  await assert.rejects(run(), /PNG/)
  row.shot.png = png
  saved.png[29] ^= 1
  await assert.rejects(run(), /decode/)
})

test('cancellation stops before decoding and between strips without producing partial counts', async () => {
  const controller = new AbortController()
  const width = 1024
  let reads = 0
  await assert.rejects(compareStrips(width, 513, controller.signal, {}, (_side, _x, y, w, h) => {
    ++reads
    assert.equal(y, 0)
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  }, () => controller.abort()), { name: 'AbortError' })
  assert.equal(reads, 2)
  await assert.rejects(compareVisual({}, {}, exact, controller.signal), { name: 'AbortError' })
  const { saved, row, compare } = fixture(1, 1)
  await compare()
  const pending = new AbortController()
  const result = compareVisual(saved, row, exact, pending.signal)
  pending.abort()
  await assert.rejects(result, { name: 'AbortError' })
})

function withData(png, raw) {
  const chunk = Buffer.alloc(raw.length + 12)
  chunk.writeUInt32BE(raw.length, 0)
  chunk.write('IDAT', 4)
  raw.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(-12)])
}

test('invalid compressed scan lines are a comparison error even with valid chunk checksums', async () => {
  const { saved, row, compare } = fixture(1, 1)
  await compare()
  for (const data of [
    deflateSync(Buffer.from([5, 0, 0, 0, 0])), Buffer.from([1, 2, 3]),
    deflateSync(Buffer.alloc(4)), deflateSync(Buffer.alloc(6)), deflateSync(Buffer.alloc(5)).subarray(0, -1),
  ]) {
    row.shot.png = withData(saved.png, data)
    await assert.rejects(compareVisual(saved, row, exact, new AbortController().signal), /decode/)
  }
})

test('interlaced images can be compared within the declared pixel budget', async () => {
  const { saved, row, compare } = fixture(1, 1)
  await compare()
  row.shot.png[28] = 1
  row.shot.png.writeUInt32BE(crc32(row.shot.png.subarray(12, 29)), 29)
  const counts = await compareVisual(saved, row, exact, new AbortController().signal)
  assert.equal(counts.changed, 0)
  row.shot.png = withData(row.shot.png, deflateSync(Buffer.alloc(1000)))
  await assert.rejects(compareVisual(saved, row, exact, new AbortController().signal), /decode/)
})
