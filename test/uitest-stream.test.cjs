const assert = require('node:assert/strict')
const { test } = require('node:test')
const { loadConnection, packet } = require('./helpers/uitest-stream.cjs')

function fixture() {
  const Connection = loadConnection()
  const connection = new Connection()
  const frames = []
  connection.setOnMessage((id, data) => frames.push([id, data.toString()]))
  return { connection, frames }
}

test('uitest delivers every frame coalesced into one TCP chunk', () => {
  const { connection, frames } = fixture()
  connection.onData(Buffer.concat([packet(1, 'first'), packet(2, 'second'), packet(3, 'third')]))
  assert.deepEqual(frames, [[1, 'first'], [2, 'second'], [3, 'third']])
})

test('uitest preserves a partial next message at every possible TCP split', () => {
  const first = packet(1, 'first')
  const second = packet(2, 'second')
  for (let split = 1; split < second.length; split++) {
    const { connection, frames } = fixture()
    connection.onData(first.subarray(0, 10))
    connection.onData(Buffer.concat([first.subarray(10), second.subarray(0, split)]))
    connection.onData(second.subarray(split))
    assert.deepEqual(frames, [[1, 'first'], [2, 'second']], `split ${split}`)
  }
})

test('uitest resolves a control response following a JPEG in the same chunk', async () => {
  const { connection, frames } = fixture()
  let requestId
  connection.socket = { write(bytes) { requestId = bytes.readUInt32BE(Buffer.byteLength('_uitestkit_rpc_message_head_')) } }
  const response = connection.sendMessage({ method: 'getDisplaySize' })
  connection.onData(Buffer.concat([
    packet(1001, 'jpeg'),
    packet(requestId, JSON.stringify({ result: { width: 1080, height: 2400 } })),
    packet(1001, 'next-jpeg'),
  ]))
  assert.equal(connection.pending.size, 0, 'control reply must not be lost')
  assert.deepEqual((await response).result, { width: 1080, height: 2400 })
  assert.deepEqual(frames, [[1001, 'jpeg'], [1001, 'next-jpeg']])
})

test('uitest handles bytewise fragmentation and separate complete messages', () => {
  const { connection, frames } = fixture()
  for (const byte of packet(1, 'fragmented')) connection.onData(Buffer.from([byte]))
  connection.onData(packet(2, 'complete'))
  assert.deepEqual(frames, [[1, 'fragmented'], [2, 'complete']])
})

test('out-of-order control replies retain exceptions, binary bodies and the originating IDs', async () => {
  const { connection, frames } = fixture()
  const ids = []
  connection.socket = { write(bytes) { ids.push(bytes.readUInt32BE(Buffer.byteLength('_uitestkit_rpc_message_head_'))) } }
  const first = connection.sendMessage({ method: 'one' })
  const second = assert.rejects(connection.sendMessage({ method: 'two' }), { message: 'unavailable' })
  connection.onData(Buffer.concat([packet(ids[1], '{"exception":{"message":"unavailable"}}'), packet(ids[0], Buffer.from([0xff, 0x01]))]))
  await second
  assert.deepEqual(await first, { sessionId: ids[0], result: Buffer.from([0xff, 0x01]) })
  assert.deepEqual(frames, [])
})

test('invalid request deadlines cannot write a control packet', async () => {
  const { connection } = fixture()
  let writes = 0
  connection.socket = { write() { writes++ } }
  for (const timeout of [0, -1, NaN, Infinity, 2147483648]) {
    await assert.rejects(connection.sendMessage({ method: 'one' }, timeout), /Invalid UITest request timeout/)
  }
  assert.equal(writes, 0)
})

test('an invalid UITest frame retires the channel and releases pending ordinary requests immediately', async () => {
  const { connection, frames } = fixture()
  let destroyed = false
  connection.socket = { write() {}, destroy() { destroyed = true } }
  const rejected = assert.rejects(connection.sendMessage({ method: 'getDisplaySize' }, 500), /invalid UITest frame/i)
  const invalid = packet(1, 'unavailable')
  invalid[invalid.length - 1] = 0
  connection.onData(invalid)
  await rejected
  assert.equal(destroyed, true)
  connection.onData(packet(1, 'ignored'))
  assert.deepEqual(frames, [])
})
