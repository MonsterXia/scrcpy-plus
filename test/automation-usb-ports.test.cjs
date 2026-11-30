const { test } = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { once } = require('node:events')
const { Duplex, PassThrough } = require('node:stream')
const load = require('./helpers/load-automation.cjs')

const android = { key: 'android:pixel', platform: 'android', transport: 'usb', state: 'ready', connectionId: 'pixel' }
const ios = { key: 'ios:abcd1234', platform: 'ios', transport: 'usb', state: 'ready', connectionId: 'abcd1234' }
const context = () => ({ clientId: 'test', deadline: Date.now() + 2000, signal: new AbortController().signal })
const tcp = number => 'tcp:' + number
const framed = body => Buffer.byteLength(body).toString(16).padStart(4, '0') + body
class AdbServerTransport {}

async function listener(t, callback) {
  const server = net.createServer(callback)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(() => resolve())))
  return server
}
async function freePort(t) {
  const server = await listener(t, client => client.destroy())
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}
async function connect(port) {
  const client = net.connect(port, '127.0.0.1')
  await once(client, 'connect')
  return client
}
function deviceSocket(stream) {
  return { ...Duplex.toWeb(stream), close: () => stream.destroy() }
}
function reply(text) {
  const stream = new PassThrough()
  stream.end(text)
  return deviceSocket(stream)
}
function fixture(t, overrides = {}, shared = false) {
  const disconnect = Promise.withResolvers()
  const table = new Map()
  const calls = [], removed = [], acquires = [], handlers = new Map()
  let releases = 0
  const transport = shared ? new AdbServerTransport() : {
    addReverseTunnel(handler, address) { handlers.set(address, handler); return address },
    removeReverseTunnel(address) { removed.push(address); handlers.delete(address) },
  }
  const adb = {
    transport, disconnected: disconnect.promise,
    async createSocket(command) {
      calls.push(command)
      if (overrides.command) {
        const result = await overrides.command(command)
        if (result !== undefined) return result
      }
      if (command === 'reverse:list-forward') return reply(framed([...table].map(([remote, local]) => '(reverse) ' + remote + ' ' + local + '\n').join('')))
      const add = /^reverse:forward:norebind:tcp:localhost:(\d+);(\S+)$/.exec(command)
      if (add) {
        if (table.has(tcp(add[1]))) return reply('FAIL' + framed('cannot rebind existing socket'))
        table.set(tcp(add[1]), add[2])
        return reply('OKAY' + framed(add[1]))
      }
      if (command.startsWith('reverse:killforward:')) {
        assert.ok(table.delete(command.slice('reverse:killforward:'.length)))
        return reply('OKAY')
      }
      throw Error('Unexpected ADB endpoint ' + command)
    },
  }
  const { createUsbPorts } = load('src/main/automation/adapters/usbPorts.ts', {
    '@yume-chan/adb': { AdbServerTransport },
    '../../lib/devices/android': {
      async acquireAndroidAdb(key) { acquires.push(key); return { adb, release: async () => { releases++ } } },
    },
    '../../lib/devices/ios-usbmux': { connectIos: overrides.connectIos },
  })
  const registry = createUsbPorts()
  t.after(() => registry.dispose())
  function call(action, target, direction, local, remote, ctx = context()) {
    return registry.tools['ports.' + action]({ device: target.key, direction, local, remote }, ctx, target)
  }
  return { registry, call, table, calls, handlers, removed, acquires, disconnect, get releases() { return releases } }
}

test('USB port operations validate target, direction and canonical TCP endpoints before opening a device', async t => {
  const f = fixture(t)
  for (const endpoint of ['tcp:0', 'tcp:65536', 'tcp:127.0.0.1:22', 'tcp:01', 'localabstract:service', 80])
    await assert.rejects(f.call('add', android, 'forward', 'tcp:5', endpoint), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.call('list', ios, 'reverse'), { code: 'UNSUPPORTED' })
  await assert.rejects(f.call('list', { ...ios, transport: 'receiver' }, 'forward'), { code: 'UNSUPPORTED' })
  await assert.rejects(f.call('list', { ...android, state: 'offline' }, 'forward'), { code: 'UNAVAILABLE' })
  await assert.rejects(f.call('list', { ...android, connectionId: 'other' }, 'forward'), { code: 'UNAVAILABLE' })
  assert.deepEqual(f.acquires, [])
})

test('USB iOS forward relays binary TCP to the selected UDID and closes accepted and late sockets on device loss', async t => {
  const echo = await listener(t, socket => socket.pipe(socket))
  const pending = Promise.withResolvers(), started = Promise.withResolvers()
  const calls = []
  const f = fixture(t, { async connectIos(udid, port) {
    calls.push([udid, port])
    if (calls.length === 2) { started.resolve(); return pending.promise }
    return connect(echo.address().port)
  } })
  const port = await freePort(t), local = tcp(port)
  const add = f.call('add', ios, 'forward', local, 'tcp:7000')
  await assert.rejects(f.call('add', ios, 'forward', local, 'tcp:7001'), { code: 'BUSY' })
  await add
  assert.deepEqual(await f.call('list', ios, 'forward'), [{ local, remote: 'tcp:7000' }])
  assert.deepEqual(await f.call('list', android, 'forward'), [])
  await assert.rejects(f.call('remove', ios, 'forward', local, 'tcp:7001'), { code: 'NOT_FOUND' })
  const client = await connect(port), bytes = Buffer.from([0, 1, 255, 2])
  client.write(bytes)
  assert.deepEqual((await once(client, 'data'))[0], bytes)
  const other = await connect(port)
  await started.promise
  const closed = Promise.all([once(client, 'close'), once(other, 'close')])
  f.registry.reconcileIos([])
  await closed
  const late = new PassThrough()
  const lateClosed = once(late, 'close')
  pending.resolve(late)
  await lateClosed
  assert.deepEqual(calls, [[ios.connectionId, 7000], [ios.connectionId, 7000]])
  assert.deepEqual(await f.call('list', ios, 'forward'), [])
  await assert.rejects(connect(port), { code: 'ECONNREFUSED' })
})

test('Android forward keeps one selected ADB lease and relays binary data until disconnect', async t => {
  const f = fixture(t, { command: command => command === 'tcp:7000' ? deviceSocket(new PassThrough()) : undefined })
  const port = await freePort(t)
  await f.call('add', android, 'forward', tcp(port), 'tcp:7000')
  const client = await connect(port)
  client.write(Buffer.from([3, 0, 255]))
  assert.deepEqual((await once(client, 'data'))[0], Buffer.from([3, 0, 255]))
  const closed = once(client, 'close')
  f.disconnect.resolve()
  await closed
  assert.deepEqual(f.acquires, [android.key])
  assert.deepEqual(f.calls, ['tcp:7000'])
  assert.deepEqual(await f.call('list', android, 'forward'), [])
  await f.registry.dispose()
  assert.equal(f.releases, 1)
})

test('iOS forward preserves the host upload after the device half-closes its response', async t => {
  const upload = Promise.withResolvers()
  const service = await listener(t, socket => {
    const chunks = []
    socket.on('data', chunk => chunks.push(chunk))
    socket.once('end', () => upload.resolve(Buffer.concat(chunks).toString()))
    socket.end('ready')
  })
  const f = fixture(t, { connectIos: () => connect(service.address().port) })
  const port = await freePort(t)
  await f.call('add', ios, 'forward', tcp(port), 'tcp:7000')
  const client = net.connect({ port, host: '127.0.0.1', allowHalfOpen: true })
  const response = []
  client.on('data', chunk => response.push(chunk))
  await once(client, 'end')
  assert.equal(Buffer.concat(response).toString(), 'ready')
  client.end('upload')
  assert.equal(await upload.promise, 'upload')
})

for (const shared of [false, true]) test('Android reverse uses loopback and removes its exact normalized listener (' + (shared ? 'shared server' : 'direct USB') + ')', async t => {
  const echo = await listener(t, socket => socket.pipe(socket))
  const local = tcp(echo.address().port), remote = 'tcp:7000'
  const f = fixture(t, {}, shared)
  await f.call('add', android, 'reverse', local, remote)
  const address = f.table.get(remote)
  assert.ok(f.calls.includes('reverse:forward:norebind:tcp:localhost:7000;' + address))
  assert.deepEqual(await f.call('list', android, 'reverse'), [{ local, remote }])
  if (shared) {
    const client = await connect(Number(address.slice(4)))
    client.write('hello')
    assert.equal((await once(client, 'data'))[0].toString(), 'hello')
    client.destroy()
  } else {
    const [readable, writable] = [new PassThrough(), new PassThrough()]
    const channel = Duplex.from({ readable, writable })
    f.handlers.get(address)(deviceSocket(channel))
    readable.write('hello')
    assert.equal((await once(writable, 'data'))[0].toString(), 'hello')
  }
  await assert.rejects(f.call('remove', android, 'reverse', 'tcp:1', remote), { code: 'NOT_FOUND' })
  await f.call('remove', android, 'reverse', local, remote)
  assert.equal(f.releases, 1)
  assert.deepEqual([...f.table], [])
  assert.deepEqual(f.calls.slice(-2), ['reverse:list-forward', 'reverse:killforward:tcp:7000'])
  if (shared) await assert.rejects(connect(Number(address.slice(4))), { code: 'ECONNREFUSED' })
  else assert.deepEqual(f.removed, [address])
})

test('Android reverse refuses occupied ports and leaves externally replaced rules intact', async t => {
  const f = fixture(t)
  f.table.set('tcp:7000', 'other-owner')
  await assert.rejects(f.call('add', android, 'reverse', 'tcp:8000', 'tcp:7000'), { code: 'BUSY' })
  await f.call('add', android, 'reverse', 'tcp:8000', 'tcp:7001')
  f.table.set('tcp:7001', 'replacement')
  await f.registry.dispose()
  assert.deepEqual([...f.table], [['tcp:7000', 'other-owner'], ['tcp:7001', 'replacement']])
  assert.ok(!f.calls.some(command => command.includes('killforward')))
})

test('cancelling reverse add retains ownership through late acknowledgement and removes the resulting rule', async t => {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  const f = fixture(t, { async command(command) {
    if (command.startsWith('reverse:forward:')) { entered.resolve(); await resume.promise }
  } })
  const controller = new AbortController()
  const adding = f.call('add', android, 'reverse', 'tcp:8100', 'tcp:7000', { ...context(), signal: controller.signal })
  await entered.promise
  controller.abort()
  await assert.rejects(adding, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown' })
  resume.resolve()
  await f.registry.dispose()
  assert.deepEqual([...f.table], [])
  assert.equal(f.releases, 1)
})

test('reverse inventory omits externally replaced mappings and only releases its local handler', async t => {
  const f = fixture(t)
  const remote = 'tcp:7000', local = 'tcp:8000'
  await f.call('add', android, 'reverse', local, remote)
  f.table.set(remote, 'another-owner')
  assert.deepEqual(await f.call('list', android, 'reverse'), [])
  await f.registry.dispose()
  assert.equal(f.table.get(remote), 'another-owner')
  assert.equal(f.releases, 1)
  assert.ok(!f.calls.some(command => command.includes('killforward')))
})

test('unrelated reverse endpoints containing spaces do not block inventory or cleanup', async t => {
  const f = fixture(t, {}, true)
  const external = ['localfilesystem:/data/local/tmp/a socket', 'localabstract:external socket']
  f.table.set(...external)
  const local = 'tcp:8000', remote = 'tcp:7000'
  await f.call('add', android, 'reverse', local, remote)
  assert.deepEqual(await f.call('list', android, 'reverse'), [{ local, remote }])
  await f.call('remove', android, 'reverse', local, remote)
  assert.deepEqual([...f.table], [external])
  assert.equal(f.releases, 1)
})

test('disconnect during reverse removal releases the shared ADB relay and lease', async t => {
  const entered = Promise.withResolvers(), listing = Promise.withResolvers()
  const f = fixture(t, { command(command) {
    if (command === 'reverse:list-forward') { entered.resolve(); return listing.promise }
  } }, true)
  const local = 'tcp:8000', remote = 'tcp:7000'
  await f.call('add', android, 'reverse', local, remote)
  const relay = Number(f.table.get(remote).slice(4))
  const removing = f.call('remove', android, 'reverse', local, remote)
  await entered.promise
  f.disconnect.resolve()
  listing.reject(Error('USB disconnected'))
  await removing
  assert.equal(f.releases, 1)
  await assert.rejects(connect(relay), { code: 'ECONNREFUSED' })
  assert.ok(!f.calls.some(command => command.includes('killforward')))
})

test('a host port collision preserves the existing listener and releases the Android lease', async t => {
  const server = await listener(t, socket => socket.end('original'))
  const f = fixture(t)
  await assert.rejects(f.call('add', android, 'forward', tcp(server.address().port), 'tcp:7000'), { code: 'BUSY' })
  await f.registry.dispose()
  assert.equal(f.releases, 1)
  const client = await connect(server.address().port)
  assert.equal((await once(client, 'data'))[0].toString(), 'original')
  client.destroy()
})
