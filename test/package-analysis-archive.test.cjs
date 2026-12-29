// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { zip } = require('./helpers/package-archive.cjs')
const { scanArchive } = require('./helpers/load-automation.cjs')('src/main/lib/packageAnalysis/archive.ts')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'package-scan-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'fixture.apk')
  return async (data, capture = () => 0, signal = new AbortController().signal) => {
    fs.writeFileSync(file, data)
    try {
      return await scanArchive(file, signal, capture)
    } finally {
      assert.deepEqual(fs.readdirSync(dir), ['fixture.apk'])
      assert.ok(fs.readFileSync(file).equals(data))
      fs.unlinkSync(file)
    }
  }
}

test('ZIP scan hashes the expanded content, captures requested prefixes and never extracts files', async t => {
  const scan = fixture(t)
  const data = Buffer.alloc(190000, 65)
  const bytes = zip([
    ['assets/', ''],
    ['assets/样例.bin', data],
    ['lib/x86/demo.so', data, { deflate: true, descriptor: true }],
    ['empty', '', { deflate: true, descriptor: 'unsigned' }],
  ])
  const { size, entries } = await scan(bytes, name => name.endsWith('.so') ? 65540 : 0)
  assert.equal(size, bytes.length)
  assert.deepEqual(entries.map(entry => entry.path), ['assets/样例.bin', 'lib/x86/demo.so', 'empty'])
  assert.equal(entries[0].digest, createHash('sha256').update(data).digest('hex'))
  assert.equal(entries[0].digest, entries[1].digest)
  assert.equal(entries[0].compressed, data.length)
  assert.equal(entries[1].size, data.length)
  assert.ok(entries[1].compressed < data.length)
  assert.deepEqual(entries[1].bytes, data.subarray(0, 65540))
  assert.ok(!('bytes' in entries[0]))
  assert.equal(entries[2].size, 0)
  assert.equal(entries[2].digest, createHash('sha256').digest('hex'))
})

test('ZIP scan rejects duplicate names and offsets, traversal, encryption, bad names and truncated records', async t => {
  const scan = fixture(t)
  const duplicate = zip([['a', 'first'], ['a', 'other']])
  await assert.rejects(scan(duplicate))
  for (const name of ['../name', 'dir/../item', '/root', 'C:/file', 'a\\b', 'a//b', 'a\0b', 'name\u202efile']) {
    await assert.rejects(scan(zip([[name, '']])))
  }
  const overlap = zip([['a', 'data'], ['b', 'other']])
  const second = overlap.readUInt32LE(overlap.length - 6) + 47
  overlap.writeUInt32LE(0, second + 42)
  await assert.rejects(scan(overlap))
  const original = zip([['x', 'test']])
  const start = original.readUInt32LE(original.length - 6)
  for (const pos of [0, 6, 8, 14, 18, 22, 26, 30, 31, start, start + 8, start + 46]) {
    const changed = Buffer.from(original)
    changed[pos] ^= 1
    await assert.rejects(scan(changed))
  }
  await assert.rejects(scan(original.subarray(0, -1)))
  await assert.rejects(scan(zip([])))
})

test('ZIP scan validates descriptors, actual output, CRC and complete consumption of deflate streams', async t => {
  const scan = fixture(t)
  const descriptor = zip([['x', 'test', { descriptor: true }]])
  descriptor[descriptor.readUInt32LE(descriptor.length - 6) - 1] ^= 1
  await assert.rejects(scan(descriptor))
  const data = zip([['x', Buffer.alloc(220000), { deflate: true }]])
  const start = data.readUInt32LE(data.length - 6)
  for (const [offset, value] of [[14, 1], [22, 1], [22, 220001], [18, start - 32]]) {
    const changed = Buffer.from(data)
    changed.writeUInt32LE(value, offset)
    changed.writeUInt32LE(value, start + offset + 2)
    await assert.rejects(scan(changed))
  }
  const extra = Buffer.concat([data.subarray(0, start), Buffer.from([0]), data.subarray(start)])
  extra.writeUInt32LE(start + 1, extra.length - 6)
  extra.writeUInt32LE(start - 30, 18)
  extra.writeUInt32LE(start - 30, start + 1 + 20)
  await assert.rejects(scan(extra))
})

test('ZIP scan applies declared size, count, name and metadata limits before expanding an entry', async t => {
  const scan = fixture(t)
  await assert.rejects(scan(zip([['x'.repeat(1025), 'data']])), /limit/)
  const data = zip([['x', 'small', { deflate: true }]])
  const start = data.readUInt32LE(data.length - 6)
  const crowded = Buffer.from(data)
  crowded.writeUInt16LE(30001, crowded.length - 12)
  await assert.rejects(scan(crowded), /limit/)
  for (const size of [64 * 1024 ** 2 + 1, 1024 ** 3 + 1]) {
    const changed = Buffer.from(data)
    changed.writeUInt32LE(size, 22)
    changed.writeUInt32LE(size, start + 24)
    await assert.rejects(scan(changed, (_, length) => length), /limit/)
  }
})

test('ZIP scan honors cancellation before opening and during expansion, then releases the input', async t => {
  const scan = fixture(t)
  const before = new AbortController()
  before.abort()
  const data = zip([['large', Buffer.alloc(2 ** 20), { deflate: true }]])
  await assert.rejects(scan(data, undefined, before.signal), { name: 'AbortError' })
  const controller = new AbortController()
  await assert.rejects(scan(data, () => {
    setImmediate(() => controller.abort())
    return 0
  }, controller.signal), { name: 'AbortError' })
  assert.equal((await scan(data)).entries[0].size, 2 ** 20)
})
