// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const base64 = require('@scrcpy-plus/utilities/base64')
const convertBin = require('@scrcpy-plus/utilities/convertBin')
const dataUrl = require('@scrcpy-plus/utilities/dataUrl')

test('the screenshot preview, download and clipboard preserve the same image bytes', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  const url = dataUrl.stringify(png, 'image/png')
  const data = dataUrl.parse(url).data
  const clipboard = convertBin(data, 'ArrayBuffer')
  const download = convertBin(data, 'Blob')
  assert.equal(base64.decode(data).length, clipboard.byteLength)
  assert.deepEqual(await download.arrayBuffer(), clipboard)
  assert.equal(base64.encode(new Uint8Array(clipboard)), png)
})

test('conversion isolates sliced views, buffers and foreign arrays from subsequent writes', () => {
  const sources = [Buffer.from([0, 17, 34, 51]).subarray(1, 3),
    vm.runInNewContext('new Uint8Array([0, 17, 34, 51]).subarray(1, 3)'),
    vm.runInNewContext('new Uint8Array([17, 34]).buffer'), [17, 34]]
  for (const source of sources) {
    const result = convertBin(source, 'ArrayBuffer')
    if (Object.prototype.toString.call(source) === '[object ArrayBuffer]') new Uint8Array(source)[0] = 0
    else source[0] = 0
    assert.deepEqual([...new Uint8Array(result)], [17, 34])
  }
  assert.equal(convertBin(new DataView(new ArrayBuffer(4)), 'Array'), undefined)
})

test('base64 preserves octets, terminal padding and the published decoder behavior', () => {
  for (const size of [0, 1, 2, 3, 255, 256, 257, 65537]) {
    const bytes = Uint8Array.from({ length: size }, (_, i) => i % 256)
    const encoded = Buffer.from(bytes).toString('base64')
    assert.equal(base64.encode(bytes), encoded)
    assert.deepEqual(base64.decode(encoded), Array.from(bytes))
  }
  assert.deepEqual(base64.decode('/?=/'), [252])
  assert.throws(() => base64.decode('AA'), RangeError)
})

test('polyfilled Buffer sources copy indexed bytes and foreign views retain their species', () => {
  for (const marker of [{ _isBuffer: true }, { constructor: { isBuffer: () => true } }]) {
    const input = { ...marker, 0: 97, 1: 98, length: 2, *[Symbol.iterator]() { yield 42 } }
    assert.deepEqual(convertBin(input, 'Array'), [97, 98])
  }
  const foreign = vm.runInNewContext('new Uint8Array([7, 11])')
  assert.equal(convertBin(foreign, 'Uint8Array').constructor, foreign.constructor)
  assert.equal(convertBin(foreign.buffer, 'ArrayBuffer').constructor, foreign.buffer.constructor)
})

test('base64 tail groups preserve wide indexed elements and sparse arrays', () => {
  assert.equal(base64.encode(new Uint32Array([65536])), 'A==')
  assert.equal(base64.encode(new Uint16Array([65535, 65535])), 'v8=')
  assert.equal(base64.encode([1, ,]), 'AAA=')
})
