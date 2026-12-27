// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const hex = require('@scrcpy-plus/utilities/hex')
const char = require('@scrcpy-plus/utilities/char')
const bytesToStr = require('@scrcpy-plus/utilities/bytesToStr')
const strToBytes = require('@scrcpy-plus/utilities/strToBytes')
const bytesToWords = require('@scrcpy-plus/utilities/bytesToWords')
const wordsToBytes = require('@scrcpy-plus/utilities/wordsToBytes')

test('UTF-8 byte conversion uses the shared Unicode codecs across long inputs', () => {
  const sample = 'x😀中'.repeat(8193)
  assert.equal(bytesToStr(strToBytes(sample)), sample)
  assert.equal(char(0x1f600), '😀')
  assert.throws(() => char(0x110000), RangeError)
  assert.deepEqual(strToBytes('\ud800'), [0xed, 0xa0, 0x80])
})

test('a partial big-endian word reads only the source bytes', () => {
  const input = new Proxy([1], { get(array, key) {
    assert.notEqual(key, '1')
    return array[key]
  } })
  assert.deepEqual(bytesToWords(input), [0x01000000])
})

test('byte helpers preserve source units, partial hexadecimal pairs and big-endian words', () => {
  assert.deepEqual(strToBytes('😀', 'binary'), [0x3d, 0])
  assert.equal(bytesToStr(new Uint16Array([256, 257]), 'binary'), 'Āā')
  assert.equal(hex.encode(new Uint16Array([1, 257])), '01101')
  assert.deepEqual(hex.decode('0f1gggx'), [15, 1, NaN])
  assert.deepEqual(bytesToWords([255, 0, 0, 1, 42]), [-16777215, 42 << 24])
  assert.deepEqual(wordsToBytes([-16777215, 42 << 24]), [255, 0, 0, 1, 42, 0, 0, 0])
  const sample = 'é😀'
  assert.equal(bytesToStr(strToBytes(sample)), sample)
})
