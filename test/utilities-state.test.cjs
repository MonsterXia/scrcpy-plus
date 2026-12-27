// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const State = require('@scrcpy-plus/utilities/State')
const Emitter = require('@scrcpy-plus/utilities/Emitter')

test('transitions commit before events, allow reentry and report invalid sources through error', () => {
  const machine = new State('idle', {
    start: { from: 'idle', to: 'running' },
    finish: { from: ['running', 'paused'], to: 'done' },
  })
  const calls = []
  machine.on('start', function (...args) {
    calls.push([this === machine, machine.current, args])
    machine.finish(42)
  })
  machine.on('finish', value => calls.push([machine.current, value]))
  machine.on('error', (error, name) => calls.push([machine.current, error.message, name]))
  assert.ok(machine instanceof Emitter)
  assert.equal(machine.start('key', null), undefined)
  machine.start()
  assert.deepEqual(calls, [[true, 'running', ['key', null]], ['done', 42], ['done', 'done => running error', 'start']])
  assert.equal(machine.is('done'), true)
})

test('transition functions use their receiver and retain the original source list reference and destination', () => {
  const sources = ['idle']
  const step = { from: sources, to: 'done' }
  const original = new State('idle', { step })
  const other = new State('waiting', {})
  sources.push('waiting')
  step.from = []
  step.to = 'replaced'
  original.step.call(other)
  assert.equal(other.current, 'done')
  assert.equal(original.current, 'idle')
  original.on('step', () => { throw new Error('observer') })
  assert.throws(() => original.step(), /observer/)
  assert.equal(original.current, 'done')
})

test('the Utilities Promise consumer settles once and adopts another result', async () => {
  const CompatiblePromise = require('@scrcpy-plus/utilities/Promise')
  const source = new CompatiblePromise((resolve, reject) => { resolve(3); reject(new Error('late')) })
  assert.equal(await source.then(value => CompatiblePromise.resolve(value + 1)), 4)
  const error = new Error('failed')
  assert.equal(await CompatiblePromise.reject(error).catch(reason => reason), error)
})

test('a source getter can change the current state before comparison', () => {
  let machine
  const sources = ['ready']
  Object.defineProperty(sources, 0, {
    get() {
      machine.current = 'ready'
      return 'ready'
    },
  })
  machine = new State('idle', { finish: { from: sources, to: 'done' } })
  machine.finish()
  assert.ok(machine.is('done'))
})

test('the Tween consumer can pause immediately after starting', () => {
  const Tween = require('@scrcpy-plus/utilities/Tween')
  const target = { value: 0 }
  const tween = new Tween(target).to({ value: 1 }, 100)
  assert.equal(tween.paused(), true)
  assert.equal(tween.play(), tween)
  assert.equal(tween.paused(), false)
  assert.equal(tween.pause(), tween)
  assert.equal(tween.paused(), true)
  assert.equal(target.value, 0)
})

test('transition source arrays use the Utilities collection traversal contract', () => {
  let lengthReads = 0
  const sources = new Proxy(['idle'], {
    get(target, key, receiver) {
      if (key === 'length' && ++lengthReads === 1) return 0
      return Reflect.get(target, key, receiver)
    },
  })
  const machine = new State('idle', { finish: { from: sources, to: 'done' } })
  machine.finish()
  assert.ok(machine.is('done'))
})
