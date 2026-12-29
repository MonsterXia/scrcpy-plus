// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mach } = require('./helpers/package-mach.cjs')
const { architectures } = require('./helpers/load-automation.cjs')('src/main/lib/packageAnalysis/mach.ts')

function universal({ wide = false, little = false, names = ['arm64', 'x86_64'] } = {}) {
  const bytes = Buffer.alloc(4096 * names.length + 32)
  const write = (value, offset) => little ? bytes.writeUInt32LE(value, offset) : bytes.writeUInt32BE(value, offset)
  const field = (value, offset) => {
    if (!wide) write(value, offset)
    else if (little) bytes.writeBigUInt64LE(BigInt(value), offset)
    else bytes.writeBigUInt64BE(BigInt(value), offset)
  }
  write(wide ? 0xcafebabf : 0xcafebabe, 0)
  write(names.length, 4)
  names.forEach((name, i) => {
    const slice = mach(name)
    const pos = 8 + i * (wide ? 32 : 20)
    const offset = (i + 1) * 4096
    write(slice.readUInt32LE(4), pos)
    write(slice.readUInt32LE(8), pos + 4)
    field(offset, pos + 8)
    field(slice.length, pos + (wide ? 16 : 12))
    write(12, pos + (wide ? 24 : 16))
    slice.copy(bytes, offset)
  })
  return bytes
}

test('Mach-O thin headers recognize device, watch and simulator CPUs in either byte order', () => {
  for (const name of ['arm', 'armv6', 'armv7', 'armv7s', 'armv7k', 'arm64', 'arm64e', 'arm64_32',
    'i386', 'x86_64', 'x86_64h']) {
    const data = mach(name)
    assert.deepEqual(architectures(data, data.length), [name])
    assert.deepEqual(architectures(data.swap32(), data.length), [name])
  }
  const header = mach()
  header.writeUInt32LE(6, 12)
  header.writeUInt32LE(1, 16)
  header.writeUInt32LE(8192, 20)
  assert.deepEqual(architectures(header, 8224), ['arm64'])
  assert.equal(architectures(header, 8223), undefined)
})

test('truncated, unknown or internally inconsistent Mach-O headers do not establish an architecture', () => {
  assert.equal(architectures(undefined, 42), undefined)
  const data = mach()
  for (let length = 0; length < data.length; length++)
    assert.equal(architectures(data.subarray(0, length), 4096), undefined)
  for (const size of [31, NaN, Infinity, -1, 32.5]) assert.equal(architectures(data, size), undefined)
  for (const [offset, value] of [[0, 0], [0, 0xfeedface], [4, 1234], [8, 999], [12, 0], [16, 1], [20, 16]]) {
    const corrupt = Buffer.from(data)
    corrupt.writeUInt32LE(value, offset)
    assert.equal(architectures(corrupt, 4096), undefined)
  }
})

test('32-bit and 64-bit universal Mach-O tables resolve from the retained prefix alone', () => {
  const names = ['armv7', 'arm64', 'arm64e', 'x86_64']
  for (const wide of [false, true]) for (const little of [false, true]) {
    const data = universal({ wide, little, names })
    assert.deepEqual(architectures(data.subarray(0, 4096), data.length), names)
    assert.deepEqual(architectures(data, data.length), names)
    const end = 8 + names.length * (wide ? 32 : 20)
    assert.equal(architectures(data.subarray(0, end - 1), data.length), undefined)
  }
})

test('Mach-O tables reject overlapping, repeated, misaligned, conflicting and out-of-range slices', () => {
  const data = universal()
  const duplicate = universal({ names: ['arm64', 'arm64'] })
  assert.equal(architectures(duplicate, duplicate.length), undefined)
  assert.equal(architectures(data.subarray(0, 4096), data.length - 1), undefined)
  for (const [offset, value] of [[4, 0], [4, 17], [16, 0], [16, 4097], [20, 31], [20, 5000],
    [24, 32], [28, 999], [36, 4096], [36, 0xffffffff]]) {
    const corrupt = Buffer.from(data)
    corrupt.writeUInt32BE(value, offset)
    assert.equal(architectures(corrupt.subarray(0, 4096), corrupt.length), undefined)
  }
  mach('arm64e').copy(data, 4096)
  assert.equal(architectures(data, data.length), undefined)
  const wide = universal({ wide: true })
  wide.writeBigUInt64BE(0x1000000000001000n, 16)
  assert.equal(architectures(wide, wide.length), undefined)
})
