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
test('retiring A to B to A closes idle drivers, but waits for an outstanding read', async () => {
  const reading = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const closed = []
  const a = { host: '127.0.0.1', port: 8710 }
  const b = { ...a, port: 9720 }
  const aAgain = { ...a }
  const h = screencastMain(undefined, {
    controlClosed: target => closed.push(target.client.options),
    async transport(target, _group, method) {
      if (method === 'captureLayout' && target.client.options === a) {
        reading.resolve()
        await finish.promise
      }
      return layoutFor(target)
    },
  })
  h.evictDriver()
  h.setEndpoint(a)
  const old = h.layout(key)
  void old.catch(() => {})
  await reading.promise
  h.setEndpoint(b)
  await h.layout(key)
  assert.deepEqual(closed, [])
  h.setEndpoint(aAgain)
  await h.layout(key)
  assert.deepEqual(closed, [b])
  finish.resolve()
  await assert.rejects(old, /HDC service changed/)
  assert.deepEqual(closed, [b, a])
})

test('an aborted sole waiter never starts orphan recovery after target lookup', async () => {
  const lookedUp = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const abort = new AbortController()
  const recoveries = []
  const h = screencastMain(undefined, {
    getTarget() { lookedUp.resolve(); return finish.promise },
    nativeRecover: route => recoveries.push(route.connectKey),
    transport: target => layoutFor(target),
  })
  h.evictDriver()
  const reading = h.layout(key, context(h, abort.signal))
  await lookedUp.promise
  abort.abort()
  await assert.rejects(reading, { code: 'CANCELLED' })
  finish.resolve()
  await flush()
  assert.deepEqual(recoveries, [])
})

test('aborting a foreground read during the control probe prevents the recovery fallback', async () => {
  const entered = Promise.withResolvers()
  const probe = Promise.withResolvers()
  const abort = new AbortController()
  let stops = 0
  const h = screencastMain(undefined, {
    initialize() { entered.resolve(); return probe.promise },
    nativeStop() { stops++ },
  })
  h.evictDriver()
  const read = h.layout(key, context(h, abort.signal))
  await entered.promise
  abort.abort()
  await assert.rejects(read, { code: 'CANCELLED' })
  probe.reject(Object.assign(new Error('Disconnected during probe'), { code: 'UITEST_TRANSPORT' }))
  await flush()
  assert.equal(stops, 0)
})

test('a closed capture waiting for target lookup cannot start recovery', async () => {
  const lookedUp = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const recoveries = []
  const h = screencastMain(undefined, {
    getTarget() { lookedUp.resolve(); return finish.promise },
    nativeRecover: route => recoveries.push(route.connectKey),
  })
  h.evictDriver()
  h.show()
  const starting = h.start()
  await lookedUp.promise
  h.close()
  finish.resolve()
  await starting
  assert.deepEqual(recoveries, [])
})

test('real control sockets retire across A to B to A, after the old capture stop is acknowledged', { timeout: 5000 }, async t => {
  const net = require('node:net')
  const { once } = require('node:events')
  const { packet } = require('./helpers/uitest-stream.cjs')
  const pendingStop = Promise.withResolvers()
  const sockets = []
  const header = Buffer.byteLength('_uitestkit_rpc_message_head_')
  const tail = Buffer.byteLength('_uitestkit_rpc_message_tail_')
  const server = net.createServer(socket => {
    const index = sockets.push({ socket, closed: once(socket, 'close') }) - 1
    let buffer = Buffer.alloc(0)
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk])
      while (buffer.length >= header + 8) {
        const id = buffer.readUInt32BE(header)
        const length = buffer.readUInt32BE(header + 4)
        const end = header + 8 + length + tail
        if (buffer.length < end) return
        const { params } = JSON.parse(buffer.subarray(header + 8, end - tail))
        buffer = buffer.subarray(end)
        const reply = value => socket.write(packet(id, JSON.stringify(value)))
        if (params.api === 'Driver.create') reply({ result: 'fixture' })
        else if (params.api === 'startCaptureScreen') reply({ sessionId: 17 })
        else if (params.api === 'stopCaptureScreen' && index === 0) pendingStop.resolve(reply)
        else if (params.api === 'captureLayout') reply({ result: { attributes: { type: 'Window' } } })
        else reply({ result: { width: 100, height: 200 } })
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const { socket } of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })

  const h = screencastMain(undefined, { controlPort: () => server.address().port })
  h.evictDriver()
  h.show()
  await h.start()
  h.changeServer(9720)
  const acknowledge = await pendingStop.promise
  assert.equal(await h.layout(key), '<Window></Window>')
  h.changeServer(8710)
  await sockets[1].closed
  assert.equal(await h.layout(key), '<Window></Window>')
  assert.equal(sockets.length, 3)
  assert.equal(sockets[0].socket.destroyed, false)
  assert.equal(sockets[2].socket.destroyed, false)
  acknowledge({})
  await sockets[0].closed
  assert.equal(sockets.filter(({ socket }) => !socket.destroyed).length, 1)
})

test('a background waiter shares the probe without inheriting cancelled foreground recovery', async () => {
  const lookedUp = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const available = Promise.withResolvers()
  const abort = new AbortController()
  const recoveries = []
  const h = screencastMain(undefined, {
    getTarget() { lookedUp.resolve(); return finish.promise },
    nativeAvailable() { available.resolve(); return true },
    nativeRecover: route => recoveries.push(route.connectKey),
    transport: target => layoutFor(target),
  })
  h.evictDriver()
  const reading = h.layout(key, context(h, abort.signal))
  await lookedUp.promise
  const warming = h.prepareTarget(key, 0.5, () => true)
  await available.promise
  await flush()
  abort.abort()
  await assert.rejects(reading, { code: 'CANCELLED' })
  finish.resolve()
  assert.equal(await warming, false)
  assert.deepEqual(recoveries, [])
  assert.equal(h.initialization().targetRequests, 1)
  assert.ok(h.initialization().initializationQueries > 0)
})

test('tracker remove and re-add opens a fresh driver for A while B keeps its capture', async () => {
  const peer = 'second-target'
  const closed = []
  const h = screencastMain(undefined, {
    controlClosed: target => closed.push(target.connectKey),
    transport(target, _group, method) {
      return method === 'startCaptureScreen' ? { sessionId: 17 } : layoutFor(target)
    },
  })
  h.evictDriver()
  h.show({ key: peer, name: 'Active peer', platform: 'harmony', ohosVersion: '', sdkVersion: '' })
  await h.start(peer)
  assert.match(await h.invoke('dumpWindowHierarchy', [key]), /device="synthetic-target"/)
  assert.equal(h.initialization().targetRequests, 2)

  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  assert.deepEqual(closed, [key])
  assert.match(await h.invoke('dumpWindowHierarchy', [key]), /device="synthetic-target"/)
  await h.invoke('touchDown', [peer, 4, 7])
  await h.invoke('touchUp', [peer, 4, 7])
  assert.match(await h.invoke('dumpWindowHierarchy', [peer]), /device="second-target"/)
  assert.equal(h.initialization().targetRequests, 3)
  assert.deepEqual(closed, [key])
  await h.stop()
})

test('a pending target retired on removal cannot publish or delete the new same-key driver', async () => {
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  let attempts = 0
  const closed = []
  const h = screencastMain(undefined, {
    initialize() {
      if (++attempts !== 1) return
      started.resolve()
      return resume.promise
    },
    controlClosed: target => closed.push(target.connectKey),
    transport: target => layoutFor(target),
  })
  h.evictDriver()
  const old = h.invoke('dumpWindowHierarchy', [key])
  void old.catch(() => {})
  await started.promise
  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  const fresh = h.invoke('dumpWindowHierarchy', [key])
  await flush()
  resume.resolve()

  await assert.rejects(old, /HDC device lifetime changed/)
  await fresh
  await h.invoke('dumpWindowHierarchy', [key])
  assert.equal(h.initialization().targetRequests, 2)
  assert.deepEqual(closed, [key])
})

test('removing a target keeps its control lease pinned until the dispatched capture is stopped', async () => {
  const stopping = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const closed = []
  const h = screencastMain(undefined, {
    controlClosed: target => closed.push(target.connectKey),
    async transport(target, _group, method) {
      if (method === 'startCaptureScreen') return { sessionId: 17 }
      if (method === 'stopCaptureScreen') { stopping.resolve(); await finish.promise }
      return layoutFor(target)
    },
  })
  h.evictDriver()
  h.show()
  await h.start()
  h.trackerEvent('remove', key)
  assert.deepEqual(closed, [])
  await stopping.promise
  const stopped = h.closeCapture(h.current())
  h.trackerEvent('add', key)
  await h.invoke('dumpWindowHierarchy', [key])
  assert.equal(h.initialization().targetRequests, 2)
  assert.deepEqual(closed, [])
  finish.resolve()
  await stopped
  assert.deepEqual(closed, [key])
})

test('tracker loss retires both cached targets even if the client options are unchanged', async () => {
  const closed = []
  const h = screencastMain(undefined, {
    controlClosed: target => closed.push(target.connectKey),
    transport: target => layoutFor(target),
  })
  h.evictDriver()
  await Promise.all([h.invoke('dumpWindowHierarchy', [key]), h.invoke('dumpWindowHierarchy', ['peer'])])
  h.trackerEvent('trackerLost')
  assert.deepEqual(closed.sort(), ['peer', key])
  await h.invoke('dumpWindowHierarchy', [key])
  assert.equal(h.initialization().targetRequests, 3)
})
