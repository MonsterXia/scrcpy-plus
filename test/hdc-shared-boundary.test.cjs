const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const key = 'synthetic-device'
const remote = 'localabstract:webview_devtools_remote_42'
const top = 'top -b -n 1 -o pid -o %cpu -o time+ -o res -o user -o name -o args'

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

async function fixture(target, getPort = async () => 43000) {
  const base = load('src/main/lib/hdc/base.ts', {
    'share/main/lib/util': { handleEvent() {} },
    'share/common/log': () => ({ debug() {} }),
    'licia/getPort': getPort,
  })
  let options = { host: '127.0.0.1', port: 8710 }
  await base.init({
    get options() { return options },
    getTarget(device) { return target(options, device) },
  })
  return { base, replace: (changes = {}) => { options = { ...options, ...changes } } }
}

test('pending HiLog PID reads and stored names are isolated when an HDC client is replaced on the same port', async () => {
  const oldRead = deferred()
  const calls = []
  const { base, replace } = await fixture(options => ({
    async shell(command) {
      assert.equal(command, top)
      calls.push(options)
      const reply = calls.length === 1 ? oldRead.promise : 'new.app'
      return { readAll: async () => Buffer.from('PID\n42 0 0:00 1M user ' + await reply) }
    },
  }))

  base.setTargetStore(key, 'pidNames', { 7: 'old.cached' })
  const before = base.getPidNames(key)
  const stale = assert.rejects(before, /HDC endpoint changed/)
  replace()
  assert.equal(base.getTargetStore(key, 'pidNames'), undefined)
  const current = Promise.all([base.getPidNames(key), base.getPidNames(key)])
  oldRead.resolve('old.app')
  const [names] = await Promise.all([current, stale])
  assert.equal(names[0][42], 'new.app')
  assert.equal(names[0], names[1])
  assert.equal(calls.length, 2)
  assert.notEqual(calls[0], calls[1])
  replace()
  base.setTargetStore(key, 'pidNames', names[0])
  assert.equal(base.getTargetStore(key, 'pidNames'), undefined)
})

test('target store keeps port and device namespaces distinct across endpoint changes', async () => {
  const { base, replace } = await fixture(() => assert.fail('cache must not open a target'))
  base.setTargetStore('8710:device', 'driver', 'unqualified')
  base.setTargetStore('device', 'driver', 'qualified', 8710)
  base.setTargetStore('device', 'driver', 'different port', 8711)
  assert.equal(base.getTargetStore('8710:device', 'driver'), 'unqualified')
  assert.equal(base.getTargetStore('device', 'driver', 8710), 'qualified')
  assert.equal(base.getTargetStore('device', 'driver', 8711), 'different port')
  assert.equal(base.getTargetStore('device', 'driver'), undefined)
  replace({ host: '127.0.0.2' })
  assert.equal(base.getTargetStore('device', 'driver', 8710), undefined)
})

test('forwarding skips leased and non-TCP mappings and an old release cannot free a reused port', async () => {
  const writes = []
  const ports = [43000, 43000, 43002]
  const { base } = await fixture((_options, target) => ({
    async listForwards() {
      return [
        { target, local: 'tcp:43000', remote },
        { target, local: 'localabstract:unusable', remote },
        { target, local: 'tcp:43001', remote },
      ]
    },
    async forward(...args) { writes.push(args) },
  }), async () => ports.shift())
  const prior = await base.reserveWebviewPort()
  prior.release()
  const lease = await base.reserveWebviewPort()
  try {
    assert.equal(lease.port, prior.port)
    prior.release()
    assert.equal(await base.forwardTcp(key, remote), 43001)
    assert.deepEqual(writes, [])
  } finally {
    lease.release()
  }
  assert.equal(await base.forwardTcp(key, remote), 43000)
})

test('an endpoint change before a forward write leaves the old device untouched', async () => {
  const list = deferred()
  const writes = []
  const { base, replace } = await fixture((options, device) => ({
    listForwards: () => options.port === 8710 ? list.promise : Promise.resolve([
      { target: device, local: 'tcp:43001', remote },
    ]),
    async forward(...args) { writes.push([options.port, device, ...args]) },
  }))
  const pending = base.forwardTcp(key, remote)
  const stale = assert.rejects(pending, /HDC endpoint changed/)
  replace({ port: 8711 })
  assert.equal(await base.forwardTcp(key, remote), 43001)
  list.resolve([])
  await stale
  assert.deepEqual(writes, [])
})

test('overlapping forward requests share one failing write and later calls recheck daemon mappings', async () => {
  const written = deferred()
  const reply = deferred()
  const failure = new Error('forward acknowledgement lost')
  const writes = []
  let listed = []
  let nextPort = 43000
  const { base } = await fixture((_options, device) => ({
    async listForwards() { return listed },
    async forward(local, destination) {
      writes.push([device, local, destination])
      written.resolve()
      await reply.promise
      throw failure
    },
  }), async () => nextPort++)
  const first = base.forwardTcp(key, remote)
  const second = base.forwardTcp(key, remote)
  const failed = Promise.all([first, second].map(request =>
    assert.rejects(request, error => error === failure)))
  await written.promise
  reply.resolve()
  await failed
  assert.deepEqual(writes, [[key, 'tcp:43000', remote]])

  listed = [{ target: key, local: 'tcp:43000', remote }]
  assert.equal(await base.forwardTcp(key, remote), 43000)
  assert.equal(writes.length, 1)
})
