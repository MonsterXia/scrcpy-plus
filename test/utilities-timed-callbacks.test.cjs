// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const debounce = require('@scrcpy-plus/utilities/debounce')
const throttle = require('@scrcpy-plus/utilities/throttle')
const delay = require('@scrcpy-plus/utilities/delay')
const sleep = require('@scrcpy-plus/utilities/sleep')

test('debounce saves the latest receiver and arguments after a full quiet interval', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen = []
  const save = debounce(function (...data) { seen.push([this, ...data]) }, 50)
  const left = {}, right = {}
  assert.equal(save.call(left, 1), undefined)
  t.mock.timers.tick(40)
  save.call(right, 2, 3)
  t.mock.timers.tick(49)
  assert.deepEqual(seen, [])
  t.mock.timers.tick(1)
  assert.deepEqual(seen, [[right, 2, 3]])
})

test('throttle queues the first call after the wait, and nested calls start a new interval', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const left = {}, right = {}
  const seen = []
  const update = throttle(function (id) {
    seen.push([this, id])
    if (id === 1) update.call(right, 3)
  }, 20)
  assert.equal(update.call(left, 1), undefined)
  update.call(right, 2)
  assert.deepEqual(seen, [])
  t.mock.timers.tick(20)
  assert.deepEqual(seen, [[left, 1]])
  update(4)
  t.mock.timers.tick(20)
  assert.deepEqual(seen, [[left, 1], [right, 3]])
})

test('an exception in a delayed callback leaves either wrapper available on the next call', t => {
  const pending = new Map()
  let id = 0
  t.mock.method(globalThis, 'setTimeout', cb => {
    pending.set(++id, cb)
    return id
  })
  t.mock.method(globalThis, 'clearTimeout', handle => pending.delete(handle))
  function fire() {
    const [key, cb] = pending.entries().next().value
    pending.delete(key)
    cb()
  }
  for (const wrap of [debounce, throttle]) {
    let calls = 0
    const run = wrap(() => { if (++calls === 1) throw new Error('callback') }, 1)
    run()
    assert.throws(fire, /callback/)
    run()
    fire()
    assert.equal(calls, 2)
  }
})

test('delay returns the cancelable host handle and sleep settles independently', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const cancelled = delay(() => calls.push('cancelled'), 2)
  clearTimeout(cancelled)
  delay.call({}, function (a, b) {
    'use strict'
    calls.push([this, a, b])
  }, 3, 'x', 42)
  let awake = false
  const sleeping = sleep(4).then(value => { awake = true; return value })
  t.mock.timers.tick(3)
  assert.deepEqual(calls, [[null, 'x', 42]])
  assert.equal(awake, false)
  t.mock.timers.tick(1)
  assert.equal(await sleeping, undefined)
})

test('the third debounce runtime argument keeps the first call with opaque timer handles', t => {
  let fire
  const waits = []
  t.mock.method(globalThis, 'setTimeout', (cb, wait) => {
    fire = cb
    waits.push(wait)
    return {}
  })
  const calls = []
  const run = debounce(value => calls.push(value), 12, true)
  run('first')
  run('second')
  fire()
  run('third')
  fire()
  assert.deepEqual(waits, [12, 12])
  assert.deepEqual(calls, ['first', 'third'])
})
