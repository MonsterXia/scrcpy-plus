// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const Readiness = require('@scrcpy-plus/utilities/Readiness')

test('waits for every named signal and queues each callback as a promise reaction', async () => {
  const gate = new Readiness()
  assert.equal(gate.ready.length, 1)
  const tasks = ['frame', 'size', 'frame']
  const order = []
  const first = gate.ready(tasks, values => {
    order.push('first')
    assert.deepEqual(values, [undefined, undefined, undefined])
    gate.signal('drawn')
    return 'done'
  })
  tasks.length = 0
  const drawn = gate.ready('drawn', () => order.push('drawn'))
  gate.signal(['frame', 'frame'])
  await Promise.resolve()
  assert.deepEqual(order, [])
  assert.equal(gate.isReady(['frame', 'size']), false)
  gate.signal('size')
  assert.equal(gate.isReady(['size', 'frame']), true)
  assert.deepEqual(order, [])
  assert.equal(await first, 'done')
  await drawn
  assert.deepEqual(order, ['first', 'drawn'])
  assert.equal(await gate.ready('frame'), undefined)
  assert.equal(new Readiness().isReady('frame'), false)
})

test('callback failures reject only their own wait and late subscribers still run', async () => {
  const gate = new Readiness()
  gate.signal('frame')
  const failure = new Error('render failed')
  const failed = gate.ready('frame', () => { throw failure })
  const recovered = gate.ready('frame', async () => 42)
  await assert.rejects(failed, error => error === failure)
  assert.equal(await recovered, 42)
})

test('empty selections and inherited task names keep their published runtime behavior', async () => {
  const gate = new Readiness()
  assert.equal(gate.isReady(''), true)
  assert.equal(gate.isReady(['']), false)
  assert.deepEqual(await gate.ready([], values => values), [])
  gate.signal([''])
  assert.deepEqual(await gate.ready([''], null), [undefined])
  for (const key of ['constructor', 'toString', '__proto__']) {
    assert.equal(gate.isReady(key), true)
    gate.signal(key)
    const values = await gate.ready(key, values => values)
    assert.equal(values[0], ({})[key])
  }
})

test('selects tasks by index and observes their state at the time each index is read', () => {
  const gate = new Readiness()
  class Tasks extends Array {
    slice() { return ['other'] }
  }
  gate.signal(Tasks.of('frame'))
  assert.equal(gate.isReady('frame'), true)
  assert.equal(gate.isReady('other'), false)
  const names = ['size', 'size']
  Object.defineProperty(names, 1, { get() { gate.signal('size'); return 'size' } })
  assert.equal(gate.isReady(names), false)
  assert.equal(gate.isReady('size'), true)
})
