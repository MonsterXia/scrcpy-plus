// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const Dispatcher = require('@scrcpy-plus/utilities/Dispatcher')
const uniqId = require('@scrcpy-plus/utilities/uniqId')

test('registration shares the Utilities id sequence and waitFor invokes dependencies once per dispatch', () => {
  const first = Number(uniqId())
  const dispatcher = new Dispatcher()
  const seen = []
  const token = dispatcher.register(function (payload) {
    seen.push(['first', payload, dispatcher.isDispatching()])
    assert.equal(typeof this[next], 'function')
    dispatcher.waitFor([next, token, next])
  })
  const next = dispatcher.register(payload => {
    seen.push(['second', payload])
    dispatcher.waitFor([token])
  })
  assert.equal(token, 'ID_' + (first + 1))
  assert.equal(next, 'ID_' + (first + 2))
  const payload = {}
  dispatcher.dispatch(payload)
  assert.deepEqual(seen, [['first', payload, true], ['second', payload]])
  assert.equal(dispatcher.isDispatching(), false)
})

test('nested dispatch replaces the active frame and unregister skips later callbacks', () => {
  const dispatcher = new Dispatcher()
  const seen = []
  dispatcher.register(payload => {
    seen.push([payload, dispatcher.isDispatching()])
    if (payload === 'outer') {
      dispatcher.dispatch('inner')
      seen.push(['returned', dispatcher.isDispatching()])
    }
  })
  dispatcher.register(payload => {
    seen.push(['next', payload])
    dispatcher.unregister(last)
  })
  const last = dispatcher.register(() => seen.push('removed'))
  dispatcher.dispatch('outer')
  assert.deepEqual(seen, [['outer', true], ['inner', true], ['next', 'inner'], ['returned', false]])
})

test('errors propagate with dispatch active until a subsequent dispatch completes', () => {
  const dispatcher = new Dispatcher()
  const error = new Error('callback failed')
  const id = dispatcher.register(() => { throw error })
  assert.throws(() => dispatcher.dispatch('first'), failure => failure === error)
  assert.equal(dispatcher.isDispatching(), true)
  dispatcher.unregister(id)
  dispatcher.dispatch('again')
  assert.equal(dispatcher.isDispatching(), false)
  assert.throws(() => dispatcher.waitFor(['unknown']), TypeError)
})

test('waitFor outside dispatch uses the current pending flags and undefined payload', () => {
  const dispatcher = new Dispatcher()
  const seen = []
  const id = dispatcher.register(payload => seen.push([dispatcher.isDispatching(), payload]))
  dispatcher.waitFor([id, id])
  dispatcher.dispatch('next')
  dispatcher.waitFor([id])
  assert.deepEqual(seen, [[false, undefined], [true, 'next']])
})

test('registration and removal retain legacy assignment behavior on a frozen callback receiver', () => {
  const dispatcher = new Dispatcher()
  let calls = 0
  const token = dispatcher.register(function () {
    Object.freeze(this)
    calls++
  })
  dispatcher.dispatch()
  assert.equal(dispatcher.unregister(token), undefined)
  const next = dispatcher.register(() => assert.fail('frozen registry accepted a new callback'))
  assert.notEqual(next, token)
  dispatcher.dispatch()
  assert.equal(calls, 2)
})

test('dispatch becomes active only after the receiver accepts the payload', () => {
  const rejected = new Error('payload rejected')
  const dispatcher = new Proxy(new Dispatcher(), {
    set(target, key, value) {
      if (key === '_pendingPayload') throw rejected
      return Reflect.set(target, key, value)
    },
  })
  assert.throws(() => dispatcher.dispatch(1), error => error === rejected)
  assert.equal(dispatcher.isDispatching(), false)
})
