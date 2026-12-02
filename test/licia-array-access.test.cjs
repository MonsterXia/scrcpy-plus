// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const chunk = require('licia/chunk')
const idxOf = require('licia/idxOf')
const isArrLike = require('licia/isArrLike')
const last = require('licia/last')
const reverse = require('licia/reverse')
const slice = require('licia/slice')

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
