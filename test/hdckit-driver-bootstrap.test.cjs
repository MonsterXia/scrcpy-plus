// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const net = require('node:net')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { UiDriver } = require('hdckit')
const { FrameReader, packet } = require('hdckit/dist/hdc/uiTestFrames')

async function fixture(t) {
  const received = []
  const arrivals = new EventEmitter()
  const sockets = new Set()
  const server = net.createServer(socket => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.once('close', () => sockets.delete(socket))
    const frames = new FrameReader()
    socket.on('data', bytes => frames.push(bytes, (id, payload) => {
      const request = JSON.parse(payload)
      assert.deepEqual(request.params, { api: 'Driver.create', this: null, args: [], message_type: 'hypium' })
      received.push(() => socket.write(packet(id, Buffer.from(JSON.stringify({ result: 'driver' })))))
      arrivals.emit('handshake')
    }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const driver = new UiDriver({})
  let starts = 0
  driver.start = async () => { starts++; driver.port = server.address().port; return false }
  t.after(async () => {
    driver.closeControlConnection()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  return { driver, starts: () => starts, async wait(index) {
    if (!received[index]) await new Promise(resolve => arrivals.once('handshake', resolve))
    return received[index]
  } }
}

test('concurrent opens share one Driver.create and explicit close requires a fresh handshake', { timeout: 5000 }, async t => {
  const f = await fixture(t)
  const first = f.driver.getConnection(), second = f.driver.getConnection()
  const reply = await f.wait(0)
  reply()
  const established = await first
  assert.equal(await second, established)
  assert.equal(await f.driver.getConnection(), established)
  assert.equal(f.starts(), 1)
  f.driver.closeControlConnection()
  const reopen = f.driver.getConnection()
  const replyAgain = await f.wait(1)
  replyAgain()
  assert.notEqual(await reopen, established)
  assert.equal(f.starts(), 2)
})

test('closing before Driver.create replies rejects waiters and prevents late adoption', { timeout: 5000 }, async t => {
  const f = await fixture(t)
  const opening = f.driver.getConnection()
  const bootstrap = await f.wait(0)
  f.driver.closeControlConnection()
  bootstrap()
  await assert.rejects(opening)
  assert.equal(f.driver.connection, null)
  const reopen = f.driver.getConnection()
  const replyAgain = await f.wait(1)
  replyAgain()
  await reopen
  assert.equal(f.starts(), 2)
})
