// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const net = require('node:net')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const { readTargets } = require('@scrcpy-plus/hdc-client/dist/hdc/util')
const Tracker = require('@scrcpy-plus/hdc-client/dist/hdc/Tracker').default
const { frame } = require('./helpers/overview-fixture.cjs')

test('the legacy deep import preserves opaque keys and the Empty marker', () => {
  for (const [wire, keys] of [
    ['[Empty]\r\n', []], ['Empty', []], ['prefixEmptySuffix\nx', ['prefixEmptySuffix', 'x']],
    ['empty\nEMPTY\n', ['empty', 'EMPTY']],
    ['a\n\n  b:1\t\r\na\n', ['a', '  b:1\t\r', 'a']],
  ]) assert.deepEqual(readTargets(wire), keys)
  for (const reply of ['', '[Fail]unavailable\n', '[E000004] lost', '[Empty]\nlive'])
    assert.throws(() => readTargets(reply), /HDC target inventory/)
})

function controlledClient() {
  const client = Hdc.createClient()
  const socket = new EventEmitter()
  socket.destroyed = false
  socket.destroy = () => { socket.destroyed = true }
  const writes = []
  const reads = []
  let ends = 0
  client.connection = async () => ({
    socket,
    async send(bytes) { writes.push(bytes.toString()) },
    readValue() {
      const reply = Promise.withResolvers()
      reads.push(reply)
      return reply.promise
    },
    end() { ends++ },
  })
  return { client, socket, writes, reads, ends: () => ends }
}

test('tracker waits one second after each reply and emits ordered membership changes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = controlledClient()
  const tracker = await f.client.trackTargets()
  t.after(() => tracker.end())
  assert.ok(tracker instanceof Tracker)
  const events = []
  for (const kind of ['add', 'remove', 'error']) tracker.on(kind, key => events.push([kind, key]))
  await nextTurn()
  assert.deepEqual(f.writes, ['alive', 'list targets'])
  t.mock.timers.tick(5000)
  assert.equal(f.reads.length, 1)
  f.reads[0].resolve(Buffer.from('usb\nwifi:1\nusb'))
  await nextTurn()
  t.mock.timers.tick(999)
  assert.equal(f.writes.length, 2)
  t.mock.timers.tick(1)
  await nextTurn()
  assert.deepEqual(f.writes, ['alive', 'list targets', 'list targets'])
  f.reads[1].resolve(Buffer.from('wifi:1\nnew'))
  await nextTurn()
  assert.deepEqual(events, [
    ['add', 'usb'], ['add', 'wifi:1'], ['add', 'usb'],
    ['add', 'new'], ['remove', 'usb'], ['remove', 'usb'],
  ])
  tracker.end()
  t.mock.timers.tick(2000)
  await nextTurn()
  assert.equal(f.writes.length, 3)
})

test('stopping a tracker discards its pending snapshot and ignores the peer FIN', async () => {
  const f = controlledClient()
  const tracker = await f.client.trackTargets()
  const events = []
  for (const name of ['add', 'error']) tracker.on(name, value => events.push(value))
  await nextTurn()
  tracker.end()
  f.socket.emit('end')
  f.reads[0].resolve(Buffer.from('late'))
  await nextTurn()
  assert.equal(f.ends(), 1)
  assert.equal(f.socket.destroyed, true)
  assert.deepEqual(events, [])
})

test('a stop inside an add callback completes the current snapshot without another poll', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = controlledClient()
  const tracker = await f.client.trackTargets()
  const added = []
  tracker.on('add', key => {
    added.push(key)
    if (key === 'first') tracker.end()
  })
  await nextTurn()
  f.reads[0].resolve(Buffer.from('first\nsecond'))
  await nextTurn()
  t.mock.timers.tick(2000)
  await nextTurn()
  assert.deepEqual(added, ['first', 'second'])
  assert.deepEqual(f.writes, ['alive', 'list targets'])
})

test('a failed list or keepalive write rejects before consuming any reply', async () => {
  for (const [method, expected] of [['listTargets', 'list targets'], ['trackTargets', 'alive']]) {
    const client = Hdc.createClient()
    const failure = new Error('write failed')
    const writes = []
    let reads = 0
    client.connection = async () => ({
      async send(bytes) { writes.push(bytes.toString()); throw failure },
      async readValue() { reads++; return Buffer.alloc(0) },
    })
    await assert.rejects(client[method](), error => error === failure)
    assert.equal(reads, 0)
    assert.deepEqual(writes, [expected])
  }
})

test('a tracker surfaces the original socket error to its owner', async () => {
  const f = controlledClient()
  const tracker = await f.client.trackTargets()
  const errors = []
  tracker.on('error', error => { errors.push(error) })
  await nextTurn()
  const reset = new Error('connection reset')
  f.socket.emit('error', reset)
  f.reads[0].reject(reset)
  await nextTurn()
  assert.deepEqual(errors, [reset])
  assert.equal(f.ends(), 1)
})

test('tracker reports peer FIN and read failure, then a new tracker starts empty', async () => {
  for (const cause of ['FIN', 'read']) {
    const f = controlledClient()
    const tracker = await f.client.trackTargets()
    const errors = []
    tracker.on('error', e => errors.push(e.message))
    await nextTurn()
    if (cause === 'FIN') f.socket.emit('end')
    f.reads[0].reject(new Error('read failed'))
    await nextTurn()
    assert.deepEqual(errors, [cause === 'FIN' ? 'Connection closed' : 'read failed'])
    tracker.end()
    const next = await f.client.trackTargets()
    const added = []
    next.on('add', value => added.push(value))
    await nextTurn()
    f.reads[1].resolve(Buffer.from('back'))
    await nextTurn()
    next.end()
    assert.deepEqual(added, ['back'])
  }
})

test('real client keeps tracker and one-shot lists on separate host channels', { timeout: 5000 }, async t => {
  const peers = new Set()
  const channels = []
  const trackerClosed = Promise.withResolvers()
  const server = net.createServer(socket => {
    peers.add(socket)
    const commands = []
    socket.on('close', () => {
      peers.delete(socket)
      if (commands[0] === 'alive') trackerClosed.resolve()
    })
    channels.push(commands)
    const hello = Buffer.alloc(16)
    hello.write('OHOS HDC')
    socket.write(frame(hello))
    let pending = Buffer.alloc(0)
    let greeted = false
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk])
      while (pending.length >= 4) {
        const length = pending.readUInt32BE(0)
        if (pending.length < 4 + length) break
        const body = pending.subarray(4, 4 + length)
        pending = pending.subarray(4 + length)
        if (!greeted) {
          assert.equal(body.length, 44)
          assert.deepEqual(body.subarray(12), Buffer.alloc(32))
          greeted = true
          continue
        }
        commands.push(body.toString())
        if (body.toString() === 'alive') continue
        assert.equal(body.toString(), 'list targets')
        if (commands[0] === 'alive') socket.write(frame('watch'))
        else socket.end(frame('manual\n手持:1\n'))
      }
    })
  })
  t.after(async () => {
    for (const socket of peers) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const client = Hdc.createClient({ host: '127.0.0.1', port: server.address().port, bin: '__no_hdc__' })
  const [manual, { tracker, watched }] = await Promise.all([
    client.listTargets(),
    client.trackTargets().then(tracker => {
      t.after(() => tracker.end())
      return { tracker, watched: new Promise(resolve => tracker.once('add', resolve)) }
    }),
  ])
  assert.deepEqual(manual, ['manual', '手持:1'])
  assert.equal(await watched, 'watch')
  assert.deepEqual(channels.sort((a, b) => a.length - b.length), [['list targets'], ['alive', 'list targets']])
  tracker.end()
  await trackerClosed.promise
})
