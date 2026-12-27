// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const once = require('@scrcpy-plus/utilities/once')
const memoize = require('@scrcpy-plus/utilities/memoize')

test('window initialization closes the gate before entering the callback', () => {
  const receiver = {}
  const init = once(function (value) {
    assert.equal(this, receiver)
    assert.equal(init(), undefined)
    return { value }
  })
  const first = init.call(receiver, 42)
  assert.deepEqual(first, { value: 42 })
  assert.equal(init(), first)

  const failure = new Error('initialization failed')
  const fail = once(() => { throw failure })
  assert.throws(fail, error => error === failure)
  assert.equal(fail(), undefined)
})

test('each store accessor owns a replaceable cache and remembers an undefined result', () => {
  let calls = 0
  const store = memoize(() => { calls++ })
  const other = memoize(() => 'other')
  assert.notEqual(store.cache, other.cache)
  assert.equal(store(), undefined)
  assert.equal(store(undefined, 2), undefined)
  assert.equal(calls, 1)
  store.cache = { undefined: 'replacement' }
  assert.equal(store(), 'replacement')
  assert.equal(other(), 'other')
  delete store.cache.undefined
  store()
  assert.equal(calls, 2)
})

test('memoized calls share string keys and only store successful returns', () => {
  let calls = 0
  const get = memoize((key, value) => {
    if (++calls === 1) throw new Error('retry')
    return value
  })
  assert.throws(() => get(3), /retry/)
  assert.equal(get(3, false), false)
  assert.equal(get('3', true), false)
  assert.equal(get('toString', null), null)
  assert.throws(() => get(Symbol('key')), TypeError)
  assert.equal(calls, 3)
})

test('memoization keeps the cache selected at call entry even if the hash replaces it', () => {
  const receiver = {}
  const get = memoize(function (a, b) {
    assert.equal(this, receiver)
    return a + b
  }, function (a, b) {
    assert.equal(this, receiver)
    get.cache = { total: 99 }
    return a < b ? 'total' : 'unused'
  })
  const original = get.cache
  assert.equal(get.call(receiver, 1, 2), 3)
  assert.deepEqual(original, { total: 3 })
  assert.deepEqual(get.cache, { total: 99 })
})

test('bare and primitive receivers retain legacy call semantics', () => {
  for (const wrap of [once, memoize]) {
    const receiver = function () { 'use strict'; return this }
    assert.equal(wrap(receiver)(), globalThis)
    assert.ok(wrap(receiver).call(42) instanceof Number)
  }
})

test('invalid once callbacks fail on first invocation and still consume the call', () => {
  assert.equal(once.length, 0)
  const invalid = once(null)
  assert.throws(invalid, TypeError)
  assert.equal(invalid(), undefined)
})

test('reentrant memo writes publish on return and a later call reads the outer result', () => {
  const get = memoize((key, inner) => {
    if (inner) return 'inner'
    assert.equal(get(key, true), 'inner')
    assert.equal(get(key, true), 'inner')
    return 'outer'
  })
  assert.equal(get('shared'), 'outer')
  assert.equal(get('shared', true), 'outer')
})
