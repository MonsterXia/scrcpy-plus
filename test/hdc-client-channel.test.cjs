// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const net = require('node:net')
const { setImmediate: tick } = require('node:timers/promises')
const Connection = require('@scrcpy-plus/hdc-client/dist/hdc/Connection').default
const ChannelHandShake = require('@scrcpy-plus/hdc-client/dist/hdc/ChannelHandShake').default
const Command = require('@scrcpy-plus/hdc-client/dist/hdc/Command').default
const { frame, load } = require('./helpers/overview-fixture.cjs')

function hello(length = 16) {
  const greeting = Buffer.alloc(length, 0)
  greeting.write('OHOS HDC')
  greeting.writeUInt32BE(0x01020304, 12)
  return greeting
}

test('the greeting echoes the 12 banner bytes and UTF-8 truncates the padded 32-byte key', () => {
  for (const length of [16, 44]) {
    const original = hello(length)
    original[11] = 0x78
    const channel = new ChannelHandShake()
    channel.deserialize(original)
    assert.equal(channel.channelId, 0x01020304)
    channel.connectKey = 'x'.repeat(30) + '汉'
    const reply = channel.serialize()
    assert.equal(reply.length, 44)
    assert.deepEqual(reply.subarray(0, 12), original.subarray(0, 12))
    assert.equal(reply.subarray(12).toString(), 'x'.repeat(30) + '\0\0')
  }
})

async function endpoint(t) {
  const peers = new Set()
  const accepted = Promise.withResolvers()
  const server = net.createServer({ allowHalfOpen: true }, peer => {
    peers.add(peer)
    peer.on('error', () => {})
    peer.once('close', () => peers.delete(peer))
    peer.write(frame(hello(44)))
    accepted.resolve(peer)
  })
  t.after(async () => {
    for (const peer of peers) peer.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { peer: accepted.promise, host: '127.0.0.1', port: server.address().port }
}

test('host channel keeps frames and subsequent raw shell bytes on the same socket', { timeout: 5000 }, async t => {
  const host = await endpoint(t)
  const channel = new Connection({ host: host.host, port: host.port })
  await channel.connect('usb')
  const peer = await host.peer
  // Read the client's greeting and text command using a second channel's
  // framing reader. The host greeting itself came from independent wire bytes.
  const incoming = new Connection({ port: host.port })
  incoming.socket = peer
  const greeting = await incoming.readValue()
  assert.equal(greeting.length, 44)
  assert.equal(greeting.subarray(12, 15).toString(), 'usb')
  await new Command(channel).send('list targets')
  assert.deepEqual(await incoming.readValue(), Buffer.from('list targets'))

  const first = channel.readValue()
  const second = channel.readValue()
  const empty = channel.readValue()
  const packet = Buffer.concat([frame('first'), frame('第二'), frame(''), Buffer.from('raw')])
  peer.write(packet.subarray(0, 2))
  await tick()
  peer.write(packet.subarray(2, 7))
  await tick()
  peer.write(packet.subarray(7))
  assert.deepEqual(await Promise.all([first, second, empty]), [Buffer.from('first'), Buffer.from('第二'), Buffer.alloc(0)])
  assert.deepEqual(channel.socket.read(3), Buffer.from('raw'))
  channel.end()
})

test('readAll returns complete frames before EOF and releases read listeners', { timeout: 5000 }, async t => {
  const host = await endpoint(t)
  const connection = new Connection({ host: host.host, port: host.port })
  await connection.connect()
  const peer = await host.peer
  const socket = connection.socket
  const all = connection.readAll()
  peer.end(Buffer.concat([frame('one'), frame(''), frame('two')]))
  assert.deepEqual(await all, Buffer.from('onetwo'))
  assert.equal(socket.listenerCount('readable'), 0)
  assert.equal(connection.socket, null)
  assert.deepEqual(await connection.readAll(), Buffer.alloc(0))
})

test('readAll rejects an incomplete frame following prior valid frames', { timeout: 5000 }, async t => {
  const host = await endpoint(t)
  const connection = new Connection({ host: host.host, port: host.port })
  await connection.connect()
  const peer = await host.peer
  const all = connection.readAll()
  peer.end(Buffer.concat([frame('one'), Buffer.from([0, 0, 0, 5, 65])]))
  await assert.rejects(all, /HDC channel closed/)
})

test('the reader rejects a missing connection and invalid byte counts before waiting', async () => {
  const channel = new Connection({ port: 8710 })
  await assert.rejects(channel.readAll(), /not connected/)
  const socket = new net.Socket()
  channel.socket = socket
  try {
    await assert.rejects(channel.readBytes(2 ** 30 + 1), { code: 'ERR_OUT_OF_RANGE' })
    assert.equal(socket.listenerCount('readable'), 0)
  } finally {
    socket.destroy()
  }
})

test('a refused endpoint starts the selected server exactly once before retrying', { timeout: 5000 }, async t => {
  const host = await endpoint(t)
  let attempts = 0
  const starts = []
  const launch = Promise.withResolvers()
  const { default: IsolatedConnection } = load(require.resolve('@scrcpy-plus/hdc-client/dist/hdc/Connection'), {
    'node:net': { connect(options) {
      if (++attempts === 2) return net.connect(options)
      const socket = new net.Socket()
      process.nextTick(() => socket.destroy(Object.assign(new Error('synthetic refusal'), { code: 'ECONNREFUSED' })))
      return socket
    } },
    'node:child_process': { execFile(bin, args, opts, done) {
      starts.push([bin, Array.from(args), opts.env.OHOS_HDC_SERVER_PORT])
      launch.resolve(done)
    } },
  }, { process })
  const connection = new IsolatedConnection({ host: host.host, port: host.port, bin: 'synthetic-hdc' })
  const connecting = connection.connect()
  const finishLaunch = await launch.promise
  await assert.rejects(connection.connect('other'), /already open/)
  finishLaunch(null, '', '')
  assert.equal(await connecting, connection)
  connection.end()
  assert.equal(attempts, 2)
  assert.deepEqual(starts, [['synthetic-hdc', ['start'], String(host.port)]])
})
