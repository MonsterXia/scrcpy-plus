const assert = require('node:assert/strict')
const { test } = require('node:test')
const { screencastMain } = require('./helpers/screencast-main.cjs')

const key = 'synthetic-target'
const flush = () => new Promise(resolve => setImmediate(resolve))

function context(h, signal, deviceKey = key, deadline = Date.now() + 5000) {
  const request = { deviceKey, clientId: 'test', signal, deadline }
  return { ...request, wait: operation => h.waitForRead(request, operation) }
}

function layoutFor(target) {
  return { result: { attributes: { type: 'Window', device: target.connectKey, host: target.client.options.host, service: target.client.options.port } } }
}

test('layout and display share a driver only for the same target and HDC client', async () => {
  const h = screencastMain(undefined, { transport: target => layoutFor(target) })
  h.evictDriver()
  const display = h.invoke('getDisplaySize', [key])
  const layout = h.invoke('dumpWindowHierarchy', [key])
  const other = h.layout('other-target')
  assert.match(await layout, /device="synthetic-target"/)
  assert.match(await other, /device="other-target"/)
  await display
  assert.equal(h.initialization().targetRequests, 2)

  h.setEndpoint({ host: '127.0.0.2', port: 8710 })
  assert.match(await h.layout(key), /host="127.0.0.2"/)
  h.setEndpoint({ host: '127.0.0.1', port: 9720 })
  assert.match(await h.layout(key), /service="9720"/)
  h.setEndpoint({ host: '127.0.0.1', port: 8710 })
  assert.match(await h.layout(key), /host="127.0.0.1"/)
  assert.equal(h.initialization().targetRequests, 5)
})

test('late initialization from a replaced HDC client cannot publish or dispatch layout', async () => {
  const entered = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const closed = []
  const layoutRoutes = []
  const oldEndpoint = { host: '127.0.0.1', port: 8710 }
  const newEndpoint = { ...oldEndpoint }
  const h = screencastMain(undefined, {
    initialize(target) {
      if (target.client.options === oldEndpoint) {
        entered.resolve()
        return pending.promise
      }
    },
    controlClosed: target => closed.push(target.client.options),
    transport(target, _group, method) {
      if (method === 'captureLayout') layoutRoutes.push(target.client.options)
      return layoutFor(target)
    },
  })
  h.evictDriver()
  h.setEndpoint(oldEndpoint)
  const stale = h.layout(key)
  void stale.catch(() => {})
  await entered.promise
  h.setEndpoint(newEndpoint)
  const fresh = h.layout(key)
  await flush()
  pending.resolve()
  await assert.rejects(stale, /HDC service changed/)
  await fresh
  await h.layout(key)
  assert.equal(h.initialization().targetRequests, 2)
  assert.deepEqual(layoutRoutes, [newEndpoint, newEndpoint])
  assert.deepEqual(closed, [oldEndpoint])
})

test('cancelling layout acquisition preserves a parallel waiter and skips the abandoned layout RPC', async () => {
  const started = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const abort = new AbortController()
  const h = screencastMain(undefined, {
    initialize() { started.resolve(); return ready.promise },
    transport: target => layoutFor(target),
  })
  h.evictDriver()
  const cancelled = h.layout(key, context(h, abort.signal))
  await started.promise
  const sibling = h.layout(key)
  abort.abort()
  await assert.rejects(cancelled, { code: 'CANCELLED' })
  ready.resolve()
  assert.match(await sibling, /device="synthetic-target"/)
  assert.equal(h.initialization().targetRequests, 1)
  assert.equal(h.calls.filter(method => method === 'captureLayout').length, 1)
})

test('layout rejects mismatched or expired contexts and drops an RPC reply after cancellation', async () => {
  const called = Promise.withResolvers()
  const layout = Promise.withResolvers()
  const abort = new AbortController()
  const h = screencastMain(undefined, {
    transport(target, _group, method) {
      if (method !== 'captureLayout') return layoutFor(target)
      called.resolve()
      return layout.promise
    },
  })
  h.evictDriver()
  await assert.rejects(h.layout(key, context(h, abort.signal, 'other-target')), /Device context mismatch/)
  await assert.rejects(h.layout(key, context(h, abort.signal, key, Date.now() - 1)), { code: 'TIMEOUT' })
  assert.equal(h.initialization().targetRequests, 0)

  const result = h.layout(key, context(h, abort.signal))
  await called.promise
  abort.abort()
  await assert.rejects(result, { code: 'CANCELLED' })
  layout.resolve({ result: { invalid: true } })
  await flush()
  assert.equal(h.initialization().targetRequests, 1)
})

test('a cancelled warmup releases late native preparation and the foreground reuses control', async () => {
  const started = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const operations = []
  let valid = true
  const h = screencastMain(undefined, {
    transport: target => layoutFor(target),
    nativeAvailable() { operations.push('available'); return true },
    nativePrepare() { operations.push('prepare'); started.resolve(); return ready.promise },
    nativeRecover() { operations.push('recover') },
    nativeStop() { operations.push('stop') },
  })
  h.evictDriver()
  const preparing = h.prepareTarget(key, 0.5, () => valid)
  await started.promise
  assert.deepEqual(operations, ['available', 'prepare'])
  valid = false
  const cancelling = h.cancelPreparation()
  ready.resolve(true)
  assert.equal(await preparing, false)
  await cancelling
  assert.match(await h.layout(key), /device="synthetic-target"/)
  assert.deepEqual(operations, ['available', 'prepare', 'stop', 'recover'])
  assert.equal(h.initialization().targetRequests, 1)
})

test('an old capture lease releases its own driver while layout uses the new service', async () => {
  const started = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  const releases = []
  const h = screencastMain(undefined, {
    async transport(target, _group, method) {
      const port = target.client.options.port
      if (method === 'startCaptureScreen') return { sessionId: 'first-capture' }
      if (method === 'touchUp') releases.push(['touchUp', port])
      if (method === 'stopCaptureScreen') {
        releases.push(['stopCaptureScreen', port])
        started.resolve()
        await stopped.promise
      }
      return layoutFor(target)
    },
  })
  h.evictDriver()
  h.show()
  await h.start()
  await h.invoke('touchDown', [key, 10, 12])
  h.changeServer(9720)
  await started.promise
  try {
    assert.match(await h.layout(key), /service="9720"/)
    assert.deepEqual(releases, [['touchUp', 8710], ['stopCaptureScreen', 8710]])
  } finally {
    stopped.resolve()
    await flush()
  }
  assert.equal(h.initialization().targetRequests, 2)
})
