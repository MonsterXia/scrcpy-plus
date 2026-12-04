const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const { createServer } = require('node:net')
const { Hdc } = require('hdckit')
const { screencastMain } = require('./helpers/screencast-main.cjs')
const { packet } = require('./helpers/uitest-stream.cjs')

const key = 'synthetic-target'
const install = 'param set persist.ace.testmode.enabled 1'
const launch = 'uitest start-daemon singleness'
const flush = () => new Promise(resolve => setImmediate(resolve))

async function bootstrap(t, pause, fail, { target, rpc, nativeStop } = {}) {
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
        if (rpc?.(params.api, reply, socket)) continue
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
    bootstrap: {
      port: server.address().port,
      async shell(command, onDispatch) {
        if (command === pause) { started.resolve(); await resume.promise }
        onDispatch?.()
        if (command === fail) throw new Error('Scoped HDC transport failed')
        commands.push(command)
        if (command.startsWith('if [ -f /data/local/tmp/agent.so ]')) {
          if (pause === 'inventory') { started.resolve(); await resume.promise }
          return 'UITEST_AGENT_LIBRARY@v1.1.0\nUITEST_AGENT_INSPECTED'
        }
        return ''
      },
      legacy: command => legacy.push(command),
      target,
    },
    nativeStop,
  })
  h.evictDriver()
  return { h, commands, legacy, started: started.promise, resume: resume.resolve }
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
