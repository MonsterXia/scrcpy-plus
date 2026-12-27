// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const singleton = require('@scrcpy-plus/utilities/singleton')

test('overlapping device lookups share a promise per key and settlement releases it', async () => {
  const operations = []
  const read = singleton((device, pid) => {
    const op = Promise.withResolvers()
    operations.push(op)
    return op.promise
  }, (device, pid) => JSON.stringify([device, pid]))
  const first = read('A', 2)
  assert.equal(read('A', 2), first)
  assert.notEqual(operations[0].promise, first)
  const second = read('B', 2)
  assert.notEqual(second, first)
  operations[1].resolve('B')
  assert.equal(await second, 'B')
  assert.equal(read('A', 2), first)
  const error = new Error('transport closed')
  operations[0].reject(error)
  await assert.rejects(first, e => e === error)
  const retry = read('A', 2)
  assert.notEqual(retry, first)
  operations[2].resolve('A')
  assert.equal(await retry, 'A')
})

test('a reentrant operation can settle without releasing the pending outer operation', async () => {
  const outer = Promise.withResolvers()
  const inner = Promise.withResolvers()
  let calls = 0
  let nested
  const read = singleton(key => {
    if (++calls === 1) {
      nested = read(key)
      return outer.promise
    }
    return inner.promise
  })
  const pending = read('a')
  assert.notEqual(nested, pending)
  inner.resolve('inner')
  assert.equal(await nested, 'inner')
  assert.equal(read('a'), pending)
  assert.equal(calls, 2)
  outer.resolve('outer')
  assert.equal(await pending, 'outer')
})

test('each wrapper owns its requests and forwards arguments and receiver to hash and operation', async () => {
  const receiver = {}
  const body = function (id, pid) {
    assert.equal(this, receiver)
    return Promise.resolve(id + pid)
  }
  const hash = function (id, pid) {
    assert.equal(this, receiver)
    assert.equal(id + pid, 'A2')
    return '__proto__'
  }
  const read = singleton(body, hash)
  const p = read.call(receiver, 'A', 2)
  assert.equal(read.call(receiver, 'A', 2), p)
  assert.notEqual(singleton(body, hash).call(receiver, 'A', 2), p)
  assert.equal(await p, 'A2')
})

test('default JSON hashing accepts replacer and spacing arguments and reports synchronous failures', async () => {
  let calls = 0
  const read = singleton(() => Promise.resolve(++calls))
  const data = { a: 1, b: 2 }
  const a = read(data, ['a'])
  assert.equal(read({ a: 1 }, ['a']), a)
  assert.notEqual(read(data, ['b']), a)
  assert.notEqual(read(data, ['a'], 2), a)
  assert.throws(() => read(1n), TypeError)
  let attempts = 0
  const flaky = singleton(() => {
    if (++attempts === 1) throw new Error('setup')
    return Promise.resolve(7)
  })
  assert.throws(() => flaky(), /setup/)
  assert.equal(await flaky(), 7)
})

test('public cache can be seeded or replaced while prior operations retain their own cache', async () => {
  const task = Promise.withResolvers()
  let swap = false
  const read = singleton(() => task.promise, () => {
    if (swap) read.cache = { key: 0 }
    return 'key'
  })
  const original = read.cache
  assert.deepEqual(original, {})
  assert.deepEqual(Object.keys(read), ['cache'])
  swap = true
  const pending = read()
  assert.equal(original.key, pending)
  assert.equal(read(), 0)
  task.resolve(42)
  assert.equal(await pending, 42)
  assert.deepEqual(original, {})
  assert.deepEqual(read.cache, { key: 0 })
})
