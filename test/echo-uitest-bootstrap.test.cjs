const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const { createConnection, createServer } = require('node:net')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const { screencastMain } = require('./helpers/screencast-main.cjs')
const { packet } = require('./helpers/uitest-stream.cjs')

const key = 'synthetic-target'
const install = 'param set persist.ace.testmode.enabled 1'
const launch = 'uitest start-daemon singleness'
const flush = () => new Promise(resolve => setImmediate(resolve))

async function bootstrap(t, pause, fail, { target, rpc, nativeStop, confirmSocketFree, afterDispatch, realControlRecovery } = {}) {
  const started = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const commands = []
  const legacy = []
  const sockets = new Set()
  const header = Buffer.byteLength('_uitestkit_rpc_message_head_')
  const tail = Buffer.byteLength('_uitestkit_rpc_message_tail_')
  const server = createServer(socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    let bytes = Buffer.alloc(0)
    socket.on('data', chunk => {
      bytes = Buffer.concat([bytes, chunk])
      while (bytes.length >= header + 8) {
        const id = bytes.readUInt32BE(header)
        const end = header + 8 + bytes.readUInt32BE(header + 4) + tail
        if (bytes.length < end) break
        const { params } = JSON.parse(bytes.subarray(header + 8, end - tail))
        bytes = bytes.subarray(end)
        const reply = value => socket.write(packet(id, JSON.stringify(value)))
        if (rpc?.(params.api, reply, socket, id)) continue
        const result = params.api === 'Driver.create' ? 'fixture' :
          params.api === 'captureLayout' ? { attributes: { type: 'Window' } } : { width: 100, height: 200 }
        reply({ result })
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    resume.resolve()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  const h = screencastMain(undefined, {
    realControlRecovery,
    bootstrap: {
      port: server.address().port,
      async shell(command, onDispatch, device) {
        if (command === pause) { started.resolve(); await resume.promise }
        onDispatch?.()
        if (command === fail) throw new Error('Scoped HDC transport failed')
        commands.push(command)
        const result = await afterDispatch?.(command, device)
        if (result !== undefined) return result
        if (command.startsWith('if [ -f /data/local/tmp/agent.so ]')) {
          if (pause === 'inventory') { started.resolve(); await resume.promise }
          return 'UITEST_AGENT_LIBRARY@v1.1.3\nUITEST_AGENT_INSPECTED'
        }
        return ''
      },
      legacy: command => legacy.push(command),
      target,
    },
    nativeStop,
    confirmSocketFree,
  })
  h.evictDriver()
  return { h, rpcPort: server.address().port, commands, legacy, started: started.promise, resume: resume.resolve }
}

function request(h, controller) {
  const context = { deviceKey: key, clientId: 'fixture', signal: controller.signal, deadline: Date.now() + 4000 }
  return h.layout(key, { ...context, wait: operation => h.waitForRead(context, operation) })
}

for (const retired of [false, true]) {
  test(`cold bootstrap fences device settings after ${retired ? 'generation replacement' : 'the last waiter cancels'}`, { timeout: 5000 }, async t => {
    const f = await bootstrap(t, 'inventory')
    const controller = new AbortController()
    const result = request(f.h, controller)
    const rejected = assert.rejects(result, retired ? /HDC service changed/ : { code: 'CANCELLED' })
    await f.started
    if (retired) f.h.setEndpoint({ host: '127.0.0.1', port: 8710 })
    else controller.abort()
    f.resume()
    await rejected
    await flush()
    assert.ok(!f.commands.includes(install))
    assert.ok(!f.commands.includes(launch))
    assert.deepEqual(f.legacy, [])
  })
}

test('a surviving layout waiter authorizes the shared cold bootstrap once', { timeout: 5000 }, async t => {
  const f = await bootstrap(t, 'inventory')
  const controller = new AbortController()
  const first = request(f.h, controller)
  await f.started
  const second = f.h.layout(key)
  controller.abort()
  await assert.rejects(first, { code: 'CANCELLED' })
  f.resume()
  assert.equal(await second, '<Window></Window>')
  assert.deepEqual(f.commands.filter(command => command === install || command === launch), [install, launch])
  assert.equal(f.h.initialization().targetRequests, 1)
  assert.deepEqual(f.legacy, [])
})

for (const write of [install, launch]) {
  test('cancellation after transport setup prevents dispatch of ' + write, { timeout: 5000 }, async t => {
    const f = await bootstrap(t, write)
    const controller = new AbortController()
    const result = request(f.h, controller)
    await f.started
    controller.abort()
    await assert.rejects(result, { code: 'CANCELLED' })
    f.resume()
    await flush()
    assert.deepEqual(f.commands.filter(command => command === install || command === launch),
      write === install ? [] : [install])
    assert.deepEqual(f.legacy, [])
  })
}

test('a scoped write failure does not fall back to the target shell or launch', { timeout: 5000 }, async t => {
  const f = await bootstrap(t, undefined, install)
  await assert.rejects(f.h.layout(key), /Scoped HDC transport failed/)
  assert.ok(!f.commands.includes(launch))
  assert.deepEqual(f.legacy, [])
})

test('a retired service cannot send a control forward after target readiness', { timeout: 5000 }, async t => {
  const probing = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const forwarded = []
  let channelClosed = false
  let connections = 0
  const { h } = await bootstrap(t, undefined, undefined, {
    target(key, options) {
      const client = Hdc.createClient(options)
      client.options = options
      client.listForwards = async () => []
      client.connection = async () => {
        if (++connections === 1) return {
          async send(bytes) { assert.equal(bytes.toString(), 'shell echo ready\n') },
          async readAll() {
            probing.resolve()
            await ready.promise
            return Buffer.from('ready')
          },
        }
        return {
          async send(bytes) { forwarded.push(bytes.toString()) },
          async readValue() { return Buffer.from('OK') },
          end() { channelClosed = true },
        }
      }
      return client.getTarget(key)
    },
  })
  const result = h.invoke('getDisplaySize', [key]).catch(error => error)
  await probing.promise
  h.setEndpoint({ host: '127.0.0.1', port: 8710 })
  ready.resolve()
  const error = await result
  assert.deepEqual(forwarded, [])
  assert.match(error.message, /HDC service changed/)
  assert.equal(channelClosed, true)
})

for (const [name, sent, retired] of [
  ['stopping JPEG capture during reconnect prevents the start RPC', false, false],
  ['retiring HDC during JPEG reconnect prevents the start RPC', false, true],
  ['stopping JPEG capture after send still cleans up', true, false],
]) {
  test(name,
    { timeout: 5000 }, async t => {
      const pending = Promise.withResolvers()
      const requests = []
      let firstSocket
      let disconnect = true
      const { h } = await bootstrap(t, undefined, undefined, {
        rpc(api, reply, socket) {
          requests.push(api)
          if (api === 'Driver.create' && !firstSocket) firstSocket = socket
          if (api === (sent ? 'startCaptureScreen' : 'Driver.create') && socket !== firstSocket) {
            pending.resolve(reply)
            return true
          }
        },
        async nativeStop() {
          if (!disconnect) return
          disconnect = false
          const closed = once(firstSocket, 'close')
          firstSocket.end()
          await closed
        },
      })
      h.show()
      const session = await h.create()
      const start = h.invoke('startCaptureScreen', [session, 0.5, 1, false])
      void start.catch(() => {})
      const reply = await pending.promise
      if (retired) {
        h.setEndpoint({ host: '127.0.0.1', port: 8710 })
        reply({ result: 'fixture' })
        await assert.rejects(start, /HDC service changed/)
        await h.stopSession(session)
      } else {
        const stop = h.stopSession(session)
        await flush()
        reply({ result: 'fixture' })
        await Promise.all([start, stop])
      }
      assert.deepEqual(requests.filter(api => api === 'startCaptureScreen' || api === 'stopCaptureScreen'),
        sent ? ['startCaptureScreen', 'stopCaptureScreen'] : [])
      assert.deepEqual(h.deliveries, [])
    })
}

test('a same-key replacement waits for a dispatched launch while its peer stays active', { timeout: 5000 }, async t => {
  const peer = 'active-peer'
  const entered = Promise.withResolvers()
  const settled = Promise.withResolvers()
  const launches = []
  let running = false
  const { h } = await bootstrap(t, undefined, undefined, {
    async afterDispatch(command, device) {
      if (command === 'pidof uitest' && device === key) return running ? '42' : ''
      if (command !== launch) return
      launches.push(device)
      if (device !== key || launches.filter(value => value === key).length !== 1) return
      entered.resolve()
      await settled.promise
      running = true
    },
  })
  const old = h.invoke('dumpWindowHierarchy', [key])
  const retired = assert.rejects(old, /HDC device lifetime changed/)
  await entered.promise
  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  const fresh = h.invoke('dumpWindowHierarchy', [key])
  void fresh.catch(() => {})
  try {
    h.show({ key: peer, name: 'Peer', platform: 'harmony', ohosVersion: '', sdkVersion: '' })
    await h.start(peer)
    await h.invoke('touchDown', [peer, 1, 2])
    await h.invoke('touchUp', [peer, 1, 2])
    assert.deepEqual(launches, [key, peer])
  } finally {
    settled.resolve()
  }
  await retired
  assert.equal(await fresh, '<Window></Window>')
  assert.deepEqual(launches, [key, peer])
  await h.stop()
})

test('retired capture rejects new touch and frames while its original lease completes cleanup', { timeout: 5000 }, async t => {
  const peer = 'active-peer'
  const sent = Promise.withResolvers()
  const requests = []
  const started = []
  const { h } = await bootstrap(t, undefined, undefined, {
    // The old socket and a second reader share the same live daemon.
    afterDispatch(command) { if (command === 'pidof uitest') return '123' },
    rpc(api, reply, socket, id) {
      requests.push({ api, socket })
      if (api === 'startCaptureScreen') started.push({ socket, id })
      if (api === 'touchDown' && socket === started[0].socket &&
          requests.filter(request => request.api === 'touchDown' && request.socket === socket).length === 1) {
        sent.resolve(reply)
        return true
      }
    },
  })
  h.show()
  const oldWindow = h.current()
  await h.start()
  h.show({ key: peer, name: 'Peer', platform: 'harmony', ohosVersion: '', sdkVersion: '' })
  const peerWindow = h.current()
  await h.start(peer)
  const touching = h.invoke('touchDown', [key, 5, 8], oldWindow)
  const reply = await sent.promise
  const { socket: oldSocket, id } = started[0]
  oldSocket.write(packet(id, Buffer.from([0xff, 0xd8, 0xff, 0xd9])))
  assert.equal(await h.invoke('dumpWindowHierarchy', [key]), '<Window></Window>')
  assert.equal(h.deliveries.length, 1)
  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  const stale = h.invoke('touchDown', [key, 9, 11], oldWindow)
  void stale.catch(() => {})
  oldSocket.write(packet(id, Buffer.from([0xff, 0xd8, 0xff, 0xd9])))

  try {
    assert.equal(await h.invoke('dumpWindowHierarchy', [key]), '<Window></Window>')
    await h.invoke('touchDown', [peer, 6, 9], peerWindow)
    await h.invoke('touchUp', [peer, 6, 9], peerWindow)
    assert.deepEqual(requests.filter(r => r.api === 'touchUp' && r.socket === oldSocket), [])
  } finally {
    reply({ result: {} })
  }
  await touching
  await assert.rejects(stale, /active capture session/)
  await h.closeCapture(oldWindow)
  assert.equal(h.deliveries.length, 1)
  assert.deepEqual(requests.filter(r => r.socket === oldSocket && ['touchDown', 'touchUp', 'stopCaptureScreen'].includes(r.api))
    .map(r => r.api), ['touchDown', 'touchUp', 'stopCaptureScreen'])
  assert.ok(requests.some(r => r.api === 'captureLayout' && r.socket !== oldSocket))
  await h.stop()
})

for (const change of ['none', 'process', 'peer', 'inventory', 'route', 'service',
  'retry', 'retry-peer', 'retry-process', 'retry-new-peer']) {
  test(`JPEG recovery after a lost USB socket checks the original daemon and exclusive channel (${change})`, { timeout: 6000 }, async t => {
    const requests = []
    let disconnected = false, lostStop = false, reconnected = false
    const { h, commands } = await bootstrap(t, undefined, undefined, {
      realControlRecovery: true,
      rpc(api, reply, socket) {
        requests.push({ api, socket })
        if (change.startsWith('retry') && disconnected && api === 'stopCaptureScreen' && !lostStop) {
          lostStop = true
          socket.end()
          return true
        }
        if (lostStop && api === 'getDisplaySize') reconnected = true
      },
      afterDispatch(command) {
        if (command === 'pidof uitest') return '123'
        if (command === 'cat /proc/sys/kernel/random/boot_id && echo CONTROL_READ_COMPLETE') {
          return 'a530d789-fba6-4849-b7d2-994aa387e984\nCONTROL_READ_COMPLETE'
        }
        if (command === 'ps -ef && echo CONTROL_READ_COMPLETE') {
          return 'UID PID PPID C STIME TTY TIME CMD\nshell 123 1 0 00:00 ? 00:00:00 uitest start-daemon singleness\nCONTROL_READ_COMPLETE'
        }
        if (command === 'cat /proc/123/stat') {
          const replaced = (disconnected && change === 'process') || (lostStop && change === 'retry-process')
          return '123 (uitest) S ' + '0 '.repeat(18) + (replaced ? '200' : '100')
        }
        if (command.startsWith('cat /proc/net/tcp')) {
          const ipv6 = command.includes('tcp6')
          if (ipv6 && change === 'inventory') return 'incomplete'
          if (ipv6 && change === 'route') h.trackerEvent('remove', key)
          const connected = !lostStop || reconnected
          const other = change === 'peer' || (lostStop && change === 'retry-peer') || (reconnected && change === 'retry-new-peer')
          const ours = connected ? '0: 00000000:1F4C 0100007F:AAAA 01\n' : ''
          const peer = other ? '1: 00000000:1F4C 0100007F:ABCD 01\n' : ''
          return 'sl local_address rem_address st\n' +
            (ipv6 ? '' : ours + peer) + 'CONTROL_READ_COMPLETE'
        }
      },
    })
    h.show()
    const old = h.current()
    await h.invoke('startCaptureScreen', [await h.create(), 0.5, 1, false])
    const channel = requests.find(r => r.api === 'startCaptureScreen').socket
    const closed = once(channel, 'close')
    channel.end()
    await closed
    disconnected = true
    h.trackerEvent('remove', key)
    if (change === 'service') h.setEndpoint({ host: '127.0.0.1', port: 8710 })
    h.trackerEvent('add', key)
    await assert.rejects(h.closeCapture(old))
    old.destroy()
    h.show()
    const reopened = h.current()
    const id = await h.create()
    const start = h.invoke('startCaptureScreen', [id, 0.5, 1, false])
    const capture = () => requests.filter(r => /CaptureScreen$/.test(r.api))
    if (change.startsWith('retry')) {
      await assert.rejects(start, /Retired JPEG capture stop unconfirmed/)
      assert.deepEqual(capture().map(r => r.api), ['startCaptureScreen', 'stopCaptureScreen'])
      const retry = h.invoke('startCaptureScreen', [id, 0.5, 2, false])
      if (change === 'retry') {
        await retry
        assert.deepEqual(capture().map(r => r.api),
          ['startCaptureScreen', 'stopCaptureScreen', 'stopCaptureScreen', 'startCaptureScreen'])
        assert.notEqual(capture()[1].socket, capture()[2].socket)
        assert.equal(capture()[2].socket, capture()[3].socket)
        await h.closeCapture(reopened)
      } else {
        await assert.rejects(retry, /ownership unconfirmed/)
        assert.equal(capture().length, 2)
      }
      assert.equal(reconnected, ['retry', 'retry-new-peer'].includes(change))
      assert.ok(!commands.includes(launch))
    } else if (change === 'none') {
      await start
      assert.deepEqual(capture().map(r => r.api), ['startCaptureScreen', 'stopCaptureScreen', 'startCaptureScreen'])
      assert.notEqual(capture()[1].socket, channel)
      assert.equal(capture()[1].socket, capture()[2].socket)
      await h.closeCapture(reopened)
    } else {
      await assert.rejects(start)
      assert.deepEqual(capture().map(r => r.api), ['startCaptureScreen'])
    }
    assert.ok(!commands.some(command => command.includes('kill ')))
  })
}

test('an unconfirmed dispatched launch fails closed on the same HDC authority', { timeout: 5000 }, async t => {
  const sent = Promise.withResolvers()
  const finished = Promise.withResolvers()
  let launches = 0
  const { h } = await bootstrap(t, undefined, undefined, {
    async afterDispatch(command) {
      if (command !== launch) return
      if (++launches !== 1) return
      sent.resolve()
      await finished.promise
      throw new Error('Launch acknowledgement timed out')
    },
  })
  const old = h.invoke('dumpWindowHierarchy', [key])
  const oldFailure = assert.rejects(old, /Launch acknowledgement timed out/)
  await sent.promise
  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  const freshFailure = assert.rejects(h.invoke('dumpWindowHierarchy', [key]), /bootstrap write outcome is unconfirmed/)
  finished.resolve()
  await Promise.all([oldFailure, freshFailure])
  h.loseTracker()
  await assert.rejects(h.invoke('dumpWindowHierarchy', [key]), /bootstrap write outcome is unconfirmed/)
  assert.equal(launches, 1)

  h.setEndpoint({ host: '127.0.0.1', port: 8711 })
  assert.equal(await h.invoke('dumpWindowHierarchy', [key]), '<Window></Window>')
  assert.equal(launches, 2)
})

test('tracker loss revokes the old capture session at an unchanged endpoint', { timeout: 5000 }, async t => {
  const requests = []
  const { h } = await bootstrap(t, undefined, undefined, {
    rpc(api) { requests.push(api) },
  })
  h.show()
  const window = h.current()
  await h.start()
  h.loseTracker()
  await assert.rejects(h.invoke('touchDown', [key, 5, 8], window), /active capture session/)
  await h.closeCapture(window)
  assert.deepEqual(requests.filter(api => ['touchDown', 'stopCaptureScreen'].includes(api)), ['stopCaptureScreen'])
  assert.equal(await h.invoke('dumpWindowHierarchy', [key]), '<Window></Window>')
  assert.equal(h.initialization().targetRequests, 2)
})

async function forwardBootstrap(t) {
  const { h, rpcPort } = await bootstrap(t, undefined, undefined, {
    afterDispatch(command) {
      if (command === 'pidof uitest') return '42'
    },
    target(device, endpoint) {
      const client = Hdc.createClient(endpoint)
      client.options = endpoint
      return client.getTarget(device)
    },
  })
  const first = Promise.withResolvers()
  const release = Promise.withResolvers()
  const requests = []
  const mappings = []
  const sockets = new Set()
  const tunnels = []
  function track(socket) {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
  }
  function frame(value) {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value)
    const header = Buffer.alloc(4)
    header.writeUInt32BE(bytes.length)
    return Buffer.concat([header, bytes])
  }
  async function bind(device, local, remote) {
    const tunnel = createServer(socket => {
      const rpc = createConnection(rpcPort, '127.0.0.1')
      track(socket)
      track(rpc)
      socket.pipe(rpc).pipe(socket)
    })
    tunnels.push(tunnel)
    tunnel.listen(Number(local.slice(4)), '127.0.0.1')
    await once(tunnel, 'listening')
    mappings.push([device, local, remote, '[Forward]'].join(' '))
  }
  const hello = Buffer.alloc(44)
  hello.write('OHOS HDC')
  const server = createServer(socket => {
    track(socket)
    socket.write(frame(hello))
    let device
    let bytes = Buffer.alloc(0)
    socket.on('data', data => {
      bytes = Buffer.concat([bytes, data])
      while (bytes.length >= 4 && bytes.length >= 4 + bytes.readUInt32BE(0)) {
        const end = 4 + bytes.readUInt32BE(0)
        const body = bytes.subarray(4, end)
        bytes = bytes.subarray(end)
        if (device === undefined) {
          device = body.subarray(12).toString().split('\0')[0]
        } else if (body.toString() === 'shell echo ready\n') {
          socket.end(frame('ready'))
        } else if (body.toString() === 'fport ls') {
          socket.end(frame(mappings.join('\n') || '[Empty]'))
        } else {
          const [op, local, remote] = body.toString().split(' ')
          assert.equal(op, 'fport')
          assert.equal(remote, 'tcp:8012')
          const held = !requests.some(request => request.device === key) && device === key
          requests.push({ device, local })
          void (async () => {
            if (held) first.resolve()
            const outcome = held ? await release.promise : 'acknowledged'
            if (outcome === 'rejected') return socket.end(frame('[Fail] synthetic conflict'))
            if (outcome === 'lost-mismatched') {
              const peerPort = requests.find(request => request.device !== key).local
              mappings.push([device, peerPort, remote, '[Forward]'].join(' '))
              mappings.push(['other-target', local, remote, '[Forward]'].join(' '))
            } else if (outcome !== 'lost-unmapped') {
              await bind(device, local, remote)
            }
            socket.end(outcome === 'acknowledged' ? frame('OK') : undefined)
          })().catch(error => socket.destroy(error))
        }
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    release.resolve('lost-unmapped')
    for (const socket of sockets) socket.destroy()
    await Promise.all([server, ...tunnels].map(listener => new Promise(resolve => listener.close(resolve))))
  })
  h.setEndpoint({ host: '127.0.0.1', port: server.address().port })
  return { h, first: first.promise, release: release.resolve, requests }
}

for (const outcome of ['acknowledged', 'rejected', 'lost-mapped', 'lost-unmapped', 'lost-mismatched']) {
  test('same-key display size waits for a control forward with reply ' + outcome, { timeout: 5000 }, async t => {
    const { h, first, release, requests } = await forwardBootstrap(t)
    const peer = 'active-peer'
    const size = { width: 100, height: 200 }
    const old = h.invoke('getDisplaySize', [key]).catch(error => error)
    await first
    h.trackerEvent('remove', key)
    h.trackerEvent('add', key)
    const fresh = h.invoke('getDisplaySize', [key]).catch(error => error)
    try {
      assert.deepEqual(await h.invoke('getDisplaySize', [peer]), size)
      assert.deepEqual(requests.map(request => request.device), [key, peer])
    } finally {
      release(outcome)
    }

    assert.match((await old).message, /HDC device lifetime changed|synthetic conflict|ended/)
    if (outcome === 'lost-unmapped' || outcome === 'lost-mismatched') {
      assert.match((await fresh).message, /control forward outcome is unconfirmed/)
      assert.match((await h.invoke('getDisplaySize', [key]).catch(error => error)).message, /control forward outcome is unconfirmed/)
    } else {
      assert.deepEqual(await fresh, size)
    }
    assert.deepEqual(requests.map(request => request.device), outcome === 'rejected' ? [key, peer, key] : [key, peer])
  })
}

const { NativeVideo } = require('./helpers/load-automation.cjs')('src/main/lib/hdc/nativeVideo.ts', {
  '@scrcpy-plus/utilities/getPort': async () => { throw Error('unexpected native video startup') },
})

for (const scenario of ['timeout', 'socket', 'gui', 'replacement', 'peer', 'handshake', 'new-peer', 'route',
  'empty-sockets', 'partial-sockets',
  'unconfirmed', 'refused', 'reopened', 'native', 'reading', 'missing', 'replaced-wedged']) {
  test('current JPEG close confirms a lost stop on only its own daemon: ' + scenario, { timeout: 8000 }, async t => {
    const stops = []
    const layout = Promise.withResolvers()
    const confirmation = Promise.withResolvers()
    let lost = false, reconnected = false, initial
    const { h, commands } = await bootstrap(t, undefined, undefined, {
      realControlRecovery: true,
      confirmSocketFree: () => NativeVideo.prototype.confirmSocketFree.call({
        async shell(command) {
          assert.equal(command, 'cat /proc/net/unix && echo NATIVE_SOCKET_READ_COMPLETE')
          const header = 'Num RefCount Proto Flags Type State Inode Path\n'
          if (scenario === 'empty-sockets') return ''
          if (scenario === 'partial-sockets') return header
          const row = scenario === 'native' ? '1: 2 0 10000 1 01 123 @scrcpy_grpc_socket\n' : ''
          return header + row + 'NATIVE_SOCKET_READ_COMPLETE'
        },
      }),
      rpc(api, reply, socket) {
        if (api === 'startCaptureScreen') initial = socket
        if (lost && scenario === 'replaced-wedged' && api === 'Driver.create') {
          socket.end()
          return true
        }
        if (api === 'captureLayout' && scenario === 'reading') {
          layout.resolve(reply)
          return true
        }
        if (api === 'getDisplaySize' && lost) reconnected = true
        if (api !== 'stopCaptureScreen') return
        stops.push(socket)
        if (stops.length === 2) confirmation.resolve()
        if (scenario === 'refused') {
          reply({ exception: { message: 'explicit refusal' } })
          return true
        }
        if (!lost || scenario === 'unconfirmed') {
          lost = true
          if (scenario !== 'timeout') socket.end()
          return true
        }
      },
      afterDispatch(command) {
        if (command === 'pidof uitest') return lost && scenario === 'missing' ? '' : '123'
        if (command === 'ps -ef && echo CONTROL_READ_COMPLETE') {
          return 'UID PID PPID C STIME TTY TIME CMD\nshell 123 1 0 00:00 ? 00:00:00 uitest start-daemon singleness\nCONTROL_READ_COMPLETE'
        }
        if (command === 'cat /proc/123/stat') {
          return '123 (uitest) S ' + '0 '.repeat(18) + (lost && ['replacement', 'reopened', 'replaced-wedged'].includes(scenario) ? '200' : '100')
        }
        if (command.startsWith('cat /proc/net/tcp')) {
          const v6 = command.includes('tcp6')
          if (v6 && scenario === 'route') h.trackerEvent('remove', key)
          const ours = !lost || reconnected || scenario === 'reopened'
          const other = scenario === 'peer' || (reconnected && scenario === 'new-peer')
          return 'sl local_address rem_address st\n' +
            (v6 ? '' : (ours ? '0: 00000000:1F4C 0100007F:AAAA 01\n' : '') +
            (other ? '1: 00000000:1F4C 0100007F:BBBB 01\n' : '') +
            (scenario === 'handshake' ? '2: 00000000:1F4C 0100007F:CCCC 03\n' : '')) + 'CONTROL_READ_COMPLETE'
        }
      },
    })
    h.show()
    await h.invoke('startCaptureScreen', [await h.create(), 0.5, 1, false])
    const lostBeforeClose = ['reopened', 'native', 'reading', 'missing', 'replaced-wedged'].includes(scenario)
    let pending
    if (lostBeforeClose) {
      lost = true
      const closed = once(initial, 'close')
      initial.end()
      await closed
      if (scenario === 'reopened') await h.invoke('dumpWindowHierarchy', [key])
      if (scenario === 'reading') {
        pending = h.invoke('dumpWindowHierarchy', [key])
        await layout.promise
      }
      if (scenario === 'missing' || scenario === 'replaced-wedged') {
        h.trackerEvent('remove', key)
        h.trackerEvent('add', key)
        await assert.rejects(h.invoke('dumpWindowHierarchy', [key]))
        const win = h.current()
        await assert.rejects(h.closeCapture(win))
        win.destroy()
        h.show()
        await assert.rejects(h.invoke('startCaptureScreen', [await h.create(), 0.5, 1, false]))
        assert.equal(stops.length, 0)
        assert.ok(!commands.some(command => command.includes('kill ') || command === launch || command === install))
        return
      }
    }
    if (['timeout', 'socket', 'gui'].includes(scenario)) {
      const window = h.current()
      if (scenario === 'gui') {
        h.close()
        // A later shutdown must not be responsible for retrying the stop.
        await confirmation.promise
        await h.shutdown()
        assert.equal(h.errors.length, 0)
      } else await h.closeCapture(window)
      assert.equal(stops.length, 2)
      assert.equal(stops[0], initial)
      assert.notEqual(stops[1], initial)
      await h.closeCapture(window)
      assert.equal(stops.length, 2, 'confirmed stop clears the obligation')
    } else {
      const closing = h.closeCapture(h.current())
      if (scenario === 'empty-sockets' || scenario === 'partial-sockets') {
        await assert.rejects(closing, /Native socket inventory unconfirmed/)
      } else await assert.rejects(closing)
      if (pending) {
        const reply = await layout.promise
        reply({ result: { attributes: { type: 'Window' } } })
        await pending
      }
      assert.equal(stops.length, scenario === 'unconfirmed' ? 2 : lostBeforeClose ? 0 : 1)
    }
    assert.ok(!commands.some(command => command.includes('kill ') || command === launch))
  })
}

for (const scenario of ['transient', 'wedged', 'timeout', 'new-pid', 'reused-pid', 'wrapper', 'reboot', 'unknown-boot',
  'uptime', 'uptime-changed', 'uptime-invalid', 'uptime-unavailable', 'hidden-gui', 'failed-launch', 'channel-changed',
  'healthy-reboot', 'healthy-unknown-boot', 'healthy-no-marker', 'healthy-partial-uptime',
  'peer', 'native', 'extension', 'touch', 'new-window', 'route-lost',
  'route-after-launch', 'lost-reset-reply', 'pid-still-present', 'still-wedged']) {
  test('USB window retries the UITest handshake before a single guarded recovery: ' + scenario, { timeout: 8000 }, async t => {
    const phone = { key, platform: 'harmony', transport: 'usb', name: 'Phone', model: 'Test', state: 'ready', connectionGeneration: 1 }
    const next = { ...phone, connectionGeneration: 2 }
    const requests = []
    const restarts = command => command.endsWith(`\n${launch} && echo CONTROL_RESTARTED`)
    let pid = '123', unplugged = false, connected = false, attempts = 0, renamed = false
    const { h, commands } = await bootstrap(t, undefined, undefined, {
      realControlRecovery: true,
      confirmSocketFree: async () => scenario !== 'native',
      async nativeStop() {
        if (scenario !== 'channel-changed' || pid !== '456') return
        // JPEG startup discards native preparation after verifying the daemon.
        // A different process can now answer the same forwarded control port.
        const { socket } = requests.at(-1)
        const closed = once(socket, 'close')
        socket.end()
        await closed
        pid = '789'
        connected = false
      },
      rpc(api, reply, socket, id) {
        requests.push({ api, socket, id, pid })
        if (unplugged && api === 'Driver.create' && pid !== '456' && pid !== '789' && !scenario.startsWith('healthy-')) {
          attempts++
          if (scenario !== 'transient' || attempts === 1) {
            if (scenario !== 'timeout') socket.end()
            return true
          }
        }
        if (api === 'getDisplaySize') {
          if (pid === '456' && scenario === 'still-wedged') {
            socket.end()
            return true
          }
          connected = true
        }
      },
      afterDispatch(command) {
        if (command === 'pidof uitest') return pid
        if (command === 'uptime -s && echo CONTROL_READ_COMPLETE') {
          if (scenario === 'healthy-partial-uptime') return '2026-12-18 11:00:00'
          if (!scenario.startsWith('uptime') || scenario === 'uptime-unavailable') return 'denied'
          if (scenario === 'uptime-invalid') return '2026-02-30 00:00:00\nCONTROL_READ_COMPLETE'
          if (unplugged && scenario === 'uptime-changed') return '2026-12-18 11:01:30\nCONTROL_READ_COMPLETE'
          return (unplugged ? '2026-12-18 11:00:00' : '2026-12-18 10:59:59') + '\nCONTROL_READ_COMPLETE'
        }
        if (command === 'cat /proc/sys/kernel/random/boot_id && echo CONTROL_READ_COMPLETE') {
          if (scenario.startsWith('uptime') || ['healthy-no-marker', 'healthy-partial-uptime'].includes(scenario)) return 'Permission denied'
          if (unplugged && scenario.endsWith('unknown-boot')) return ''
          return (unplugged && scenario.endsWith('reboot')
            ? 'b6555af2-4cc8-46aa-bf15-ac9c19845550' : 'a530d789-fba6-4849-b7d2-994aa387e984') + '\nCONTROL_READ_COMPLETE'
        }
        if (command === 'ps -ef && echo CONTROL_READ_COMPLETE') {
          if (pid === '456' && scenario === 'route-after-launch') h.trackerEvent('remove', key)
          const wrapper = unplugged && scenario === 'wrapper' ? 'sh -c ' : ''
          const cmd = renamed ? 'uitest --version' : wrapper + launch
          const row = pid ? `shell ${pid} 1 0 00:00 ? 00:00:00 ${cmd}\n` : ''
          const extension = unplugged && scenario === 'extension'
            ? 'shell 789 1 0 00:00 ? 00:00:00 uitest start-daemon singleness --extension-name other.so\n' : ''
          return 'UID PID PPID C STIME TTY TIME CMD\n' + row + extension + 'CONTROL_READ_COMPLETE'
        }
        if (command === `cat /proc/${pid}/stat`) {
          const changed = pid === '456' || (unplugged && scenario === 'reused-pid')
          return `${pid} (uitest) S ` + '0 '.repeat(18) + (changed ? '200' : '100')
        }
        if (command.startsWith('cat /proc/net/tcp')) {
          if (scenario === 'route-lost' && command.includes('tcp6')) h.trackerEvent('remove', key)
          const ours = connected ? '0: 00000000:1F4C 0100007F:AAAA 01\n' : ''
          const peer = scenario === 'peer' ? '1: 00000000:1F4C 0100007F:BBBB 01\n' : ''
          return 'sl local_address rem_address st\n' + (command.includes('tcp6') ? '' : ours + peer) + 'CONTROL_READ_COMPLETE'
        }
        if (command.includes('kill -9')) {
          assert.equal(attempts, 2)
          assert.match(command, /kill -9 123 && echo stopped/)
          if (scenario === 'lost-reset-reply') return ''
          if (scenario === 'pid-still-present') renamed = true
          else pid = ''
          return 'stopped'
        }
        if (restarts(command)) {
          assert.equal(pid, '')
          pid = '456'
          if (scenario === 'failed-launch') return 'sh: uitest: not found'
          return 'CONTROL_RESTARTED'
        }
      },
    })
    let gui = true
    if (scenario === 'hidden-gui') h.setAutomationHooks(() => ({
      hasGui: () => gui, closed: () => true, closeRequested() { gui = false; return true },
    }))
    h.show(phone)
    const win = h.current()
    const old = await h.invoke('getScreencastTarget', [])
    await h.invoke('startCaptureScreen', [await h.create(), 0.5, 1, false])
    await h.invoke('reportScreencastState', [old.documentGeneration, 'running'])
    if (scenario === 'touch') await h.invoke('touchDown', [key, 10, 20])
    const initial = requests.find(request => request.api === 'startCaptureScreen').socket
    const closed = once(initial, 'close')
    initial.end()
    await closed
    connected = false
    unplugged = true
    h.trackerEvent('remove', key)
    h.reconcileConnection(key)
    if (scenario === 'new-pid') pid = '321'
    h.trackerEvent('add', key)
    h.reconcileConnection(key, next)
    h.reconcileConnection(key, next)
    assert.equal(h.current(), win)
    assert.notEqual((await h.invoke('getScreencastTarget', [])).documentGeneration, old.documentGeneration)
    if (scenario === 'new-window') { win.destroy(); h.show(next) }
    if (scenario === 'hidden-gui') win.close()

    const session = await h.create()
    const start = generation => h.invoke('startCaptureScreen', [session, 0.5, generation, false])
    const capture = () => requests.filter(request => /CaptureScreen$/.test(request.api))
    if (['transient', 'wedged', 'timeout', 'uptime'].includes(scenario)) {
      await start(1)
      assert.equal(attempts, 2)
      assert.deepEqual(capture().map(({ api, pid }) => [api, pid]), scenario === 'transient'
        ? [['startCaptureScreen', '123'], ['stopCaptureScreen', '123'], ['startCaptureScreen', '123']]
        : [['startCaptureScreen', '123'], ['startCaptureScreen', '456']])
      const { socket, id } = capture().at(-1)
      socket.write(packet(id, Buffer.from([0xff, 0xd8, 0xff, 0xd9])))
      await h.invoke('getDisplaySize', [key]) // Its reply follows the frame on the same socket.
      assert.equal(h.deliveries.length, 1)
      assert.equal(h.deliveries[0].win, win)
      assert.deepEqual(h.deliveries[0].args.slice(0, 3), ['captureScreen', session, 1])
      await h.closeCapture(win)
    } else if (scenario === 'route-lost' || scenario === 'route-after-launch') {
      await start(1) // The cancelled start settles without publishing a driver.
      await assert.rejects(start(2), /no longer active/)
      assert.equal(capture().length, 1)
    } else if (scenario === 'channel-changed') {
      await assert.rejects(start(1), /channel changed/)
      assert.equal(pid, '789')
      await assert.rejects(start(2))
      await assert.rejects(start(3))
      assert.deepEqual(capture().map(request => request.pid), ['123'])
    } else {
      for (let generation = 1; generation <= 3; generation++) await assert.rejects(start(generation))
      if (scenario.startsWith('healthy-')) assert.equal(connected, true)
      assert.equal(capture().length, 1)
    }
    const launches = ['wedged', 'timeout', 'still-wedged', 'route-after-launch', 'uptime', 'failed-launch', 'channel-changed'].includes(scenario) ? 1 : 0
    const stops = ['lost-reset-reply', 'pid-still-present'].includes(scenario) ? 1 : launches
    assert.equal(commands.filter(command => command.includes('kill ')).length, stops)
    assert.equal(commands.filter(restarts).length, launches)
    assert.ok(!commands.includes(launch))
    assert.ok(!commands.some(command => /param set|mkdir|mv -f/.test(command)))
  })
}
