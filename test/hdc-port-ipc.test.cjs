// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

test('desktop handlers route all six channels to the requested HDC client target', async () => {
  const handlers = new Map()
  const service = load('src/main/lib/hdc/port.ts', {
    'share/main/lib/util': { handleEvent: (channel, listener) => handlers.set(channel, listener) },
  })
  const calls = []
  const local = 'tcp:42101'
  const remote = 'tcp:42102'
  service.init({
    getTarget(key) {
      const target = {}
      for (const name of ['listForwards', 'listReverses', 'forward', 'reverse', 'removeForward', 'removeReverse']) {
        target[name] = async (...args) => {
          calls.push([key, name, ...args])
          if (key === 'detached') throw Error('Device disconnected')
          return [{ target: key, local, remote }]
        }
      }
      return target
    },
  })
  for (const [name, args] of [
    ['listForwards', []], ['listReverses', []],
    ['forward', [local, remote]], ['removeForward', [local, remote]],
    ['reverse', [remote, local]], ['removeReverse', [remote, local]],
  ]) {
    const handler = handlers.get(name)
    const result = await handler('connected', ...args)
    assert.deepEqual(calls, [['connected', name, ...args]])
    calls.length = 0
    if (args.length) assert.equal(result, undefined)
    else assert.deepEqual(result, [{ local, remote }])
    await assert.rejects(handler('detached', ...args), /Device disconnected/)
    assert.deepEqual(calls, [['detached', name, ...args]])
    calls.length = 0
  }
})

test('automation port creation accepts mixed-case OK and rejects explicit HDC failures', async () => {
  const service = load('src/main/lib/hdc/port.ts', { 'share/main/lib/util': { handleEvent() {} } })
  const context = response => ({ deviceKey: 'phone', host: async () => response })
  await service.forward('phone', 'tcp:1', 'tcp:2', context('Forwardport result: ok'))
  await assert.rejects(service.forward('phone', 'tcp:1', 'tcp:2', context('[Fail] not OK')), /not confirmed/)
})

test('desktop mapping rejects both an obsolete selection and a replacement before dispatch', async () => {
  const handlers = new Map()
  const service = load('src/main/lib/hdc/port.ts', {
    'share/main/lib/util': { handleEvent: (channel, listener) => handlers.set(channel, listener) },
  })
  let generation = 2
  const ready = Promise.withResolvers()
  const resume = Promise.withResolvers()
  let writes = 0
  service.init({ getTarget: () => ({ async removeForward(_local, _remote, beforeDispatch) {
    ready.resolve()
    await resume.promise
    beforeDispatch()
    writes++
  } }) }, (_key, selected) => {
    function assertCurrent() {
      if (selected !== generation) throw Error('HDC device lifetime changed')
    }
    assertCurrent()
    return { assertCurrent }
  })
  const remove = handlers.get('removeForward')
  await assert.rejects(remove('same', 'tcp:1000', 'tcp:2000', 1), /lifetime changed/)
  const attempt = remove('same', 'tcp:1000', 'tcp:2000', 2)
  await ready.promise
  generation++
  resume.resolve()
  await assert.rejects(attempt, /lifetime changed/)
  assert.equal(writes, 0)
})
