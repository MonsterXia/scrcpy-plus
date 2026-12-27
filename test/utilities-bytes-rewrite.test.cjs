// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const resolveUtilities = name => require.resolve(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
const utilities = name => require(resolveUtilities(name))

function loadBrowser(window, globals = {}) {
  const context = vm.createContext({ window, document: { nodeType: 9 }, ...globals })
  const cache = new Map()
  return function load(name) {
    const filename = resolveUtilities(name.replace(/^\.\//, ''))
    if (cache.has(filename)) return cache.get(filename).exports
    const module = { exports: {} }
    cache.set(filename, module)
    const source = fs.readFileSync(filename, 'utf8')
    const execute = vm.runInContext('(function (require, module, exports) {\n' + source + '\n})', context, { filename })
    execute(load, module, module.exports)
    return module.exports
  }
}

test('Node base64 wrappers use Buffer tolerances and binary code units, not Web API validation', () => {
  const atob = utilities('atob'), btoa = utilities('btoa')
  assert.equal(atob('Y Q'), 'a')
  assert.equal(atob('-_=='), '\xfb')
  assert.equal(btoa('\u0100\xff'), 'AP8=')
  assert.equal(atob(btoa('\0\x80\xff')), '\0\x80\xff')
  assert.equal(atob.length, 1)
  assert.equal(btoa.length, 1)
})

test('browser wrappers retain native identity unless the build selects fallback', () => {
  const host = { atob: () => 'host decode', btoa: () => 'host encode' }
  const load = loadBrowser(host)
  if (process.env.UTILITIES_TEST_FALLBACK === '1') {
    assert.notEqual(load('atob'), host.atob)
    assert.notEqual(load('btoa'), host.btoa)
    assert.equal(load('atob')('YQ=='), 'a')
    assert.equal(load('btoa')('a'), 'YQ==')
  } else {
    assert.equal(load('atob'), host.atob)
    assert.equal(load('btoa'), host.btoa)
  }
})

test('browser software base64 keeps its own length, invalid digit and non-byte behavior', () => {
  const load = loadBrowser({})
  assert.throws(() => load('atob')('YQ'), { name: 'RangeError' })
  assert.equal(load('atob')('????'), '\0\0\0')
  assert.equal(load('atob')('/w=='), '\xff')
  assert.equal(load('btoa')('\u0100'), 'A==')
  assert.equal(load('btoa')('\0\x80\xff'), 'AID/')
})

test('string/byte conversion preserves legacy Unicode, raw encoding labels and typed views', () => {
  const strToBytes = utilities('strToBytes'), bytesToStr = utilities('bytesToStr')
  const text = 'A海🐟\ud800'
  const encoded = [65, 230, 181, 183, 240, 159, 144, 159, 237, 160, 128]
  assert.deepEqual(strToBytes(text), encoded)
  assert.equal(bytesToStr(Uint8Array.from(encoded.slice(0, -3)), undefined), text.slice(0, -1))
  assert.throws(() => bytesToStr(encoded), /Invalid continuation byte/)
  assert.equal(bytesToStr([0xc0, 0x80]), '\0')
  assert.throws(() => bytesToStr([255]), /Invalid UTF-8/)
  assert.deepEqual(strToBytes('\u0100\xff🐟', 'UTF8'), [0, 255, 61, 31])
  assert.equal(bytesToStr([256, -1, 0x10001], null), '\u0100\uffff\x01')
  assert.equal(bytesToStr(new DataView(new ArrayBuffer(2)), 'hex'), '')
  assert.equal(bytesToStr(Uint8Array.of(0, 128, 255), 'base64'), 'AID/')
  assert.deepEqual(strToBytes('-_==', 'base64'), [0])
  assert.throws(() => strToBytes('YQ', 'base64'), RangeError)
})

test('hex uses unsigned shift for the upper part and parseInt on complete pairs', () => {
  const hex = utilities('hex'), strToBytes = utilities('strToBytes')
  assert.equal(hex.encode(new Uint8Array([0, 10, 255])), '000aff')
  assert.equal(hex.encode([256, -1, NaN, 1.9]), '100ffffffff0001')
  assert.deepEqual(hex.decode('0g0xfff'), [0, NaN, 255])
  assert.deepEqual(strToBytes('fF0', 'hex'), [255])
})

test('word packing is big-endian and signed, with sparse and partial words', () => {
  const bytesToWords = utilities('bytesToWords'), wordsToBytes = utilities('wordsToBytes')
  assert.deepEqual(bytesToWords([255, 2, , 4, 5]), [-16646140, 83886080])
  assert.deepEqual(bytesToWords([0, 256]), [16777216])
  assert.deepEqual(wordsToBytes([-1, 0x89abcdef]), [255, 255, 255, 255, 0x89, 0xab, 0xcd, 0xef])
  assert.deepEqual(wordsToBytes(bytesToWords([1, 2, 3, 4, 5, 6])), [1, 2, 3, 4, 5, 6, 0, 0])
})

test('checksums support UTF-8, seeds, signed entry points and standard check values', t => {
  const strToBytes = utilities('strToBytes')
  for (const [name, check, wideSeed] of [
    ['crc1', 0xdd, 122], ['crc8', 0xf4, 150], ['crc16', 0xbb3d, 45278], ['crc32', 0xcbf43926, 987291900],
  ]) {
    const crc = utilities(name)
    assert.equal(crc('123456789'), check, name)
    assert.equal(crc.signed('123456789'), check | 0, name)
    assert.equal(crc([256, -1, 3, 0x80000000], 0x12345678), wideSeed, name)
    const bytes = strToBytes('海🐟')
    assert.equal(crc('海🐟'), crc(bytes), name)
    assert.equal(crc(bytes.slice(2), crc(bytes.slice(0, 2))), crc(bytes), name)
    const replaced = t.mock.method(crc, 'signed', () => -2)
    assert.equal(crc('ignored', 11), 0xfffffffe)
    assert.equal(replaced.mock.calls[0].this, crc)
    assert.deepEqual(replaced.mock.calls[0].arguments, ['ignored', 11])
  }
})

test('explicit CRC32 zero seed differs from omission, including with no input', () => {
  const crc32 = utilities('crc32')
  assert.equal(crc32([]), 0)
  assert.equal(crc32([], 0), 0xffffffff)
  assert.equal(crc32.signed([], 0), -1)
  assert.equal(crc32('海🐟', 0), 381147061)
})

test('string hashes use UTF-16 code units and retain unsigned outputs', () => {
  const fnv1a = utilities('fnv1a'), strHash = utilities('strHash')
  for (const [text, fnv, reverseHash] of [
    ['', 2166136261, 5381], ['a\0b', 284404690, 193483816],
    ['A🐟海', 3858125433, 3156729241], ['\ud800', 75617567, 232869],
  ]) {
    assert.equal(fnv1a(text), fnv)
    assert.equal(strHash(text), reverseHash)
  }
})

test('VLQ keeps scalar-zero, signed overflow and permissive malformed input semantics', () => {
  const vlq = utilities('vlq')
  assert.equal(vlq.encode(0), '')
  assert.equal(vlq.encode([0]), 'A')
  const numbers = [16384, -32768, 2147483647, -2147483648, NaN]
  assert.equal(vlq.encode(numbers), 'gggBhggC+/////DBA')
  assert.deepEqual(vlq.decode(vlq.encode(numbers)), [16384, -32768, -1, -0, 0])
  assert.deepEqual(vlq.decode('~=B/g'), [0, 0, -0, -15])
  assert.deepEqual(vlq.decode('gggggggA'), [0])
})

test('base conversion keeps parseInt truncation and Number radix/precision', () => {
  const convertBase = utilities('convertBase')
  assert.equal(convertBase('  -ff.tail', 16, 2), '-11111111')
  assert.equal(convertBase('0x10', 0, 10), '16')
  assert.equal(convertBase('9007199254740993', 10, 16), '20000000000000')
  assert.equal(convertBase('junk', 10, 16), 'NaN')
  assert.equal(convertBase(1e21, 10, 16), '1')
  assert.throws(() => convertBase('10', 10, 1), RangeError)
})
