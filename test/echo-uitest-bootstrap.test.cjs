const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const { createServer } = require('node:net')
const { screencastMain } = require('./helpers/screencast-main.cjs')
const { packet } = require('./helpers/uitest-stream.cjs')

const key = 'synthetic-target'
const install = 'param set persist.ace.testmode.enabled 1'
const launch = 'uitest start-daemon singleness'
const flush = () => new Promise(resolve => setImmediate(resolve))

async function bootstrap(t, pause, fail) {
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
        const result = params.api === 'Driver.create' ? 'fixture' :
          params.api === 'captureLayout' ? { attributes: { type: 'Window' } } : { width: 100, height: 200 }
        socket.write(packet(id, JSON.stringify({ result })))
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
    },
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
