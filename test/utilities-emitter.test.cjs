// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const Emitter = require('@scrcpy-plus/utilities/Emitter')

test('dispatch snapshots each emission and passes its receiver and arguments', () => {
  const bus = new Emitter()
  const calls = []
  const tail = value => calls.push('tail ' + value)
  bus.once('tick', function (value, marker) {
    assert.equal(this, bus)
    assert.equal(marker, tail)
    calls.push('once ' + value)
    bus.off('tick', tail).on('tick', item => calls.push('new ' + item))
    bus.emit('tick', 2, marker)
  }).on('tick', tail)
  assert.equal(bus.emit('tick', 1, tail), bus)
  assert.deepEqual(calls, ['once 1', 'new 2', 'tail 1'])
})

test('duplicate listeners, missing keys and cleanup keep the CommonJS return values', () => {
  const bus = new Emitter()
  let count = 0
  const add = () => count++
  assert.equal(bus.emit('absent'), undefined)
  assert.equal(bus.off('absent', add), undefined)
  bus.on('count', add).on('count', add).off('count', add)
  bus.emit('count')
  assert.equal(count, 1)
  bus.off('count', add)
  assert.equal(bus.emit('count'), bus)
  assert.equal(bus.removeAllListeners('count'), bus)
  assert.equal(bus.emit('count'), undefined)
  bus.once('throw', () => { throw new Error('listener failed') })
  assert.throws(() => bus.emit('throw'), /listener failed/)
  assert.equal(bus.emit('throw'), bus)
  bus.once('count', add).off('count', add).emit('count')
  assert.equal(count, 2)
  bus.removeAllListeners('')
  assert.equal(bus.emit('throw'), undefined)
})

test('legacy constructors, extend and mixin preserve existing subscriptions', () => {
  function Legacy() { Emitter.call(this) }
  Legacy.prototype = Object.create(Emitter.prototype)
  const derived = Emitter.extend({
    initialize() { this.callSuper(Emitter, 'initialize') },
  })
  for (const bus of [new Legacy(), new derived(), new (class extends Emitter {})()]) {
    let count = 0
    bus.on('value', () => count++)
    assert.equal(Emitter.call(bus), bus)
    assert.equal(Emitter.mixin(bus), undefined)
    bus.emit('value')
    assert.equal(count, 1)
    assert.ok(bus instanceof Emitter)
  }
  const host = {}
  Emitter.mixin(host)
  assert.equal(host.emit, Emitter.prototype.emit)
  assert.equal(host.on('value', () => {}).emit('value'), host)
})
