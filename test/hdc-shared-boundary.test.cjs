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
    '@scrcpy-plus/utilities/getPort': getPort,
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
    const shared = await base.forwardTcp(key, remote)
    assert.equal(shared.port, 43001)
    await shared.release()
    assert.deepEqual(writes, [])
  } finally {
    lease.release()
  }
  assert.equal((await base.forwardTcp(key, remote)).port, 43000)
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
  assert.equal((await base.forwardTcp(key, remote)).port, 43001)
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
    async transport() {
      return {
        async send(bytes) {
          const [, local, destination] = bytes.toString().split(' ')
          writes.push([device, local, destination])
          written.resolve()
        },
        async readValue() {
          await reply.promise
          throw failure
        },
        end() {},
      }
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
  assert.equal((await base.forwardTcp(key, remote)).port, 43000)
  assert.equal(writes.length, 1)
})

test('reopen waits for the exact forward to become visible after an acknowledgement is lost', async () => {
  const failure = new Error('forward acknowledgement lost')
  const writes = []
  const allocations = [43000, 43000, 43001, 43002]
  let listed = []
  const { base, replace } = await fixture((options, device) => {
    return {
      async listForwards() {
        if (options.port === 8711) return [{ target: device, local: 'tcp:43007', remote }]
        return listed.filter(row => row.target === device)
      },
      async transport() {
        return {
          async send(bytes) {
            const [, local, destination] = bytes.toString().split(' ')
            writes.push([options.port, device, local, destination])
          },
          async readValue() { throw failure },
          end() {},
        }
      },
    }
  }, async () => allocations.shift())

  await assert.rejects(base.forwardTcp(key, remote), error => error === failure)
  // Reopen immediately while the daemon inventory is still empty.
  await assert.rejects(base.forwardTcp(key, remote), error => error === failure)
  assert.deepEqual(writes, [[8710, key, 'tcp:43000', remote]])
  const anotherLease = await base.reserveWebviewPort()
  assert.equal(anotherLease.port, 43001)
  anotherLease.release()

  replace({ port: 8711 })
  assert.equal((await base.forwardTcp(key, remote)).port, 43007)
  replace({ port: 8710 })
  listed = [
    { target: 'another-device', local: 'tcp:43000', remote },
    { target: key, local: 'tcp:43099', remote },
  ]
  await assert.rejects(base.forwardTcp(key, remote), error => error === failure)
  listed.push({ target: key, local: 'tcp:43000', remote })
  await assert.rejects(base.forwardTcp(key, remote), error => error === failure)
  assert.equal(writes.length, 1)
})

test('a readiness failure and a complete rejection leave the forward safe to request again', async () => {
  const readinessError = new Error('Wait timed out after 10000 ms')
  const attempts = []
  const reply = '[Fail] synthetic port unavailable'
  let transportCalls = 0
  const { base } = await fixture(() => ({
    async listForwards() { return [] },
    async transport() {
      const attempt = ++transportCalls
      if (attempt === 1) throw readinessError
      return {
        async send(bytes) { attempts.push(bytes.toString()) },
        async readValue() { return Buffer.from(attempt === 2 ? reply : 'OK') },
        end() {},
      }
    },
  }))
  await assert.rejects(base.forwardTcp(key, remote), error => error === readinessError)
  assert.deepEqual(attempts, [])
  await assert.rejects(base.forwardTcp(key, remote), { message: reply })
  assert.equal((await base.forwardTcp(key, remote)).port, 43000)
  assert.deepEqual(attempts, Array(2).fill('fport tcp:43000 ' + remote))
})

test('switching services during forward readiness closes the old channel without writing', async () => {
  const ready = deferred()
  const started = deferred()
  const { base, replace } = await fixture(() => ({
    async listForwards() { return [] },
    transport() { started.resolve(); return ready.promise },
  }))
  const pending = base.forwardTcp(key, remote)
  const stale = assert.rejects(pending, /HDC endpoint changed/)
  await started.promise
  replace({ port: 8711 })
  let ended = 0
  ready.resolve({
    send() { assert.fail('stale transport sent the forward') },
    end() { ended++ },
  })
  await stale
  assert.equal(ended, 1)
  const lease = await base.reserveWebviewPort()
  assert.equal(lease.port, 43000)
  lease.release()
})
