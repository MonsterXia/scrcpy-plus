// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const chunk = require('@scrcpy-plus/utilities/chunk')
const idxOf = require('@scrcpy-plus/utilities/idxOf')
const isArrLike = require('@scrcpy-plus/utilities/isArrLike')
const last = require('@scrcpy-plus/utilities/last')
const reverse = require('@scrcpy-plus/utilities/reverse')
const slice = require('@scrcpy-plus/utilities/slice')

test('array-like lengths may be fractional or boxed, with nonempty strings and functions handled separately', () => {
  for (const length of [0, 0.5, Object(3), 2 ** 53 - 1]) assert.equal(isArrLike({ length }), true)
  for (const length of [-1, 2 ** 53, NaN, '3', Infinity]) assert.equal(isArrLike({ length }), false)
  assert.equal(isArrLike('ab'), true)
  assert.equal(isArrLike(''), false)
  assert.equal(isArrLike(function withLength(x) { return x }), false)
})

test('index and last-element lookup respect holes, inherited entries and negative search offsets', () => {
  const rows = Object.assign(Object.create({ 1: 'inherited' }), { 2: undefined, length: 3 })
  assert.equal(idxOf(rows, undefined), 2)
  assert.equal(idxOf(rows, 'inherited', -2), 1)
  assert.equal(idxOf(rows, 'inherited', -1), -1)
  assert.equal(last({ length: 2, 1: 'last' }), 'last')
  assert.equal(last(null), undefined)
  assert.equal(last([]), undefined)
})

test('slicing and reversing copy holes as values and read source indexes in order', () => {
  const sparse = Array(3)
  sparse[1] = 4
  assert.deepEqual(slice(sparse), [undefined, 4, undefined])
  assert.deepEqual(reverse(sparse), [undefined, 4, undefined])
  assert.equal(0 in sparse, false)
  const seen = []
  const rows = new Proxy({ length: 3, 0.5: 'fraction' }, {
    get(target, key) { seen.push(key); return target[key] },
  })
  assert.deepEqual(slice(rows, 0.5, 2), ['fraction', undefined])
  assert.deepEqual(seen, ['length', '0.5', '1.5'])
  seen.length = 0
  reverse(rows)
  assert.deepEqual(seen, ['length', '0', '1', '2'])
  let conversions = 0
  const length = { valueOf() { return ++conversions === 1 ? 3 : 1 } }
  assert.deepEqual(reverse({ 0: 7, 1: 8, 2: 9, length }), [9, 8, 7])
  assert.equal(conversions, 1)
})

test('chunk uses the input slice method and preserves sparse groups', () => {
  const sparse = Array(3)
  sparse[2] = 'end'
  const parts = chunk(sparse, 2)
  assert.deepEqual(parts, [Array(2), ['end']])
  assert.deepEqual(chunk([1, 2], 0), [[1], [2]])
  assert.deepEqual(chunk([1, 2], -1), [])
  const ranges = chunk({ length: 3, slice(start, end) { return [start, end] } }, 1.5)
  assert.deepEqual(ranges, [[0, 1.5], [1.5, 3]])
})

test('slice and chunk preserve observable conversion and slice getter order', () => {
  let lengthRead = false
  const length = { valueOf() { lengthRead = true; return 3 } }
  const start = { valueOf() { return lengthRead ? 2 : 1 } }
  assert.deepEqual(slice({ 0: 'a', 1: 'b', 2: 'c', length }, start, 3), ['b', 'c'])

  let sliceRead = false
  const width = { valueOf() { return sliceRead ? 2 : 1 } }
  const rows = Object.defineProperty([1, 2, 3], 'slice', {
    get() { sliceRead = true; return Array.prototype.slice },
  })
  assert.deepEqual(chunk(rows, width), [[1], [3], []])
})

test('reverse preserves ignored writes, setter exceptions and nonpositive bigint lengths', () => {
  const fs = require('node:fs')
  const vm = require('node:vm')
  // Keep changes to Array.prototype private to the realm that creates the copy.
  const context = vm.createContext({ module: { exports: {} } })
  vm.runInContext(fs.readFileSync(require.resolve('@scrcpy-plus/utilities/reverse'), 'utf8'), context)
  vm.runInContext("Object.defineProperty(Array.prototype, 1, { value: 'inherited', configurable: true })", context)
  const copy = vm.runInContext("module.exports(['a', 'b'])", context)
  assert.equal(copy[0], 'b')
  assert.equal(copy[1], 'inherited')
  assert.equal(Object.hasOwn(copy, 1), false)
  vm.runInContext("Object.defineProperty(Array.prototype, 1, { set() { throw Error('setter failed') } })", context)
  assert.throws(() => vm.runInContext("module.exports(['a', 'b'])", context), /setter failed/)
  assert.deepEqual(reverse({ length: 0n }), [0n])
  assert.deepEqual(reverse({ length: -1n }), [-1n])
})
