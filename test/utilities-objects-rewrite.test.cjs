// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const prefix = process.env.UTILITIES_TEST_PACKAGE
const load = name => require(prefix ? join(prefix, `${name}.js`) : `@scrcpy-plus/utilities/${name}`)

test('array keys visit holes and map duplicate and absent values in index order', () => {
  const arr = ['first', , 'again', 'first']
  const call = []
  assert.deepEqual(load('arrToMap')(arr, key => (call.push(key), call.length)), {
    first: 4, undefined: 2, again: 3,
  })
  assert.deepEqual(call, ['first', undefined, 'again', 'first'])
  assert.deepEqual(load('combine')(arr, ['old', 'hole', 3, 'new']), {
    first: 'new', undefined: 'hole', again: 3,
  })
  assert.deepEqual(load('combine')(['noValue'], []), { noValue: undefined })
})

test('defined selects the first non-undefined value without testing truthiness', () => {
  const defined = load('defined')
  for (const value of [false, null, 0, '', NaN]) assert.equal(defined(undefined, value, 'later'), value)
  assert.equal(defined(), undefined)
})

test('legacy fill leaves explicit non-index properties and beyond-length writes alone', () => {
  const fill = load('fill')
  const target = [1, 2]
  assert.equal(fill(target, 'a', -1, 4), target)
  assert.deepEqual([...target], ['a', 'a', 'a', 'a'])
  assert.equal(target[-1], 'a')
  const empty = []
  assert.notEqual(fill(empty, 'x', 0, 3), empty)
  assert.deepEqual(empty, [])
  const frozen = Object.freeze([1])
  assert.equal(fill(frozen, 2), frozen)
  assert.deepEqual([...frozen], [1])
})

test('methods includes inherited names but pairs snapshots own keys in order', () => {
  const value = Object.assign(Object.create({ z() {} }), { x: 1, b() {}, a() {} })
  Object.defineProperty(value, 'x', { enumerable: true, get() { delete value.b; return 7 } })
  assert.deepEqual(load('pairs')(value), [['x', 7], ['b', undefined], ['a', value.a]])
  assert.deepEqual(load('methods')(value), ['a', 'z'])
})

test('pick and omit match strict keys and call predicates with only value and key', () => {
  const pick = load('pick'), omit = load('omit')
  const input = Object.assign(Object.create({ inherited: 1 }), { present: 2, nullish: null })
  const calls = []
  assert.deepEqual(pick(input, (...args) => (calls.push(args), args[1] === 'present')), { present: 2 })
  assert.deepEqual(calls, [[2, 'present'], [null, 'nullish']])
  assert.deepEqual(omit(input, 'present'), { nullish: null })
  assert.deepEqual(pick({ length: 2, 0: 1 }, [0, 1]), { 0: 1, 1: undefined })
  assert.deepEqual(pick({ length: 1, 0: 1 }, ['0']), {})
})

test('remove keeps original callback ordinals while mutating the same input', () => {
  const source = [10, 20, 30, 40]
  const calls = []
  const context = { divisor: 20 }
  assert.deepEqual(load('remove')(source, function (value, index, list) {
    assert.equal(this, context)
    assert.equal(list, source)
    calls.push([value, index, list.slice()])
    return value % this.divisor === 0
  }, context), [20, 40])
  assert.deepEqual(source, [10, 30])
  assert.deepEqual(calls, [[10, 0, [10, 20, 30, 40]], [20, 1, [10, 20, 30, 40]],
    [30, 2, [10, 30, 40]], [40, 3, [10, 30, 40]]])
})

test('intersectRange distinguishes adjacent, disjoint and NaN endpoints', () => {
  const f = load('intersectRange')
  assert.deepEqual(f({ start: 5, end: 6 }, { start: 6, end: 10 }), { start: 6, end: 6 })
  assert.equal(f({ start: 2, end: 5 }, { start: 6, end: 10 }), undefined)
  assert.deepEqual(f({ start: NaN, end: 5 }, { start: 6, end: 10 }), { start: NaN, end: 5 })
})

test('JSON probing preserves parser coercions and catches user conversion exceptions', () => {
  const isJson = load('isJson')
  assert.equal(isJson(null), true)
  assert.equal(isJson({ toString() { return 'true' } }), true)
  assert.equal(isJson({ toString() { throw new TypeError('conversion') } }), false)
  assert.equal(isJson('{test:1}'), false)
})

test('host predicates preserve observable short-circuiting and historical tag limits', () => {
  const isPromise = load('isPromise'), isTypedArr = load('isTypedArr'), isStream = load('isStream')
  assert.equal(isPromise({ then: true, get catch() { throw new Error('not read') } }), false)
  assert.equal(isPromise({ then() {}, catch() {} }), true)
  assert.equal(isStream({ pipe() {} }), true)
  assert.equal(isStream(null), false)
  assert.equal(isTypedArr(runInNewContext('new Int16Array(1)')), true)
  assert.equal(isTypedArr(new BigInt64Array(1)), false)
  assert.equal(isTypedArr(new DataView(new ArrayBuffer(1))), false)
  const isPlainObj = load('isPlainObj')
  assert.equal(isPlainObj(runInNewContext('({})')), true)
  assert.equal(isPlainObj(Object.create(null)), false)
  assert.equal(isPlainObj(new class Custom {}()), false)
})

test('object assemblers ignore inherited read-only result slots', () => {
  const arrToMap = load('arrToMap'), combine = load('combine')
  const name = 'owned-by-fixture'
  let a, b
  Object.defineProperty(Object.prototype, name, { value: 'inherited', configurable: true })
  try {
    a = arrToMap([name], 'new')
    b = combine([name], ['new'])
  } finally {
    delete Object.prototype[name]
  }
  assert.deepEqual(a, {})
  assert.deepEqual(b, {})
})

test('pairs preserves a hole when an inherited index prevents output assignment', () => {
  const pairs = load('pairs')
  const fallback = process.env.UTILITIES_TEST_FALLBACK === '1'
  let result, error
  Object.defineProperty(Array.prototype, '0', { value: 'inherited', configurable: true })
  try { result = pairs({ property: 1 }) } catch (e) { error = e }
  finally { delete Array.prototype[0] }
  if (fallback) assert.equal(error?.name, 'TypeError')
  else {
    assert.equal(error, undefined)
    assert.equal(result.length, 1)
    assert.equal(Object.hasOwn(result, 0), false)
  }
})
