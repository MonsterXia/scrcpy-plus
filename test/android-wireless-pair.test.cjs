// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const load = require('./helpers/load-automation.cjs')
const { LocalAdbConnector } = load('src/main/lib/devices/androidServer.ts')
const ip = '192.0.2.1', port = '37233', endpoint = ip + ':' + port
const success = 'Successfully paired to ' + endpoint + ' [guid=adb-TEST-634]'
const code = String(require('node:crypto').randomInt(100000)).padStart(6, '0')
const frame = body => Buffer.byteLength(body).toString(16).padStart(4, '0') + body

async function fixture(t) {
  const handlers = {}, owner = new AbortController(), sockets = new Set()
  const state = { response: 'OKAY' + frame(success), calls: 0, unexpected: 0 }
  const listener = net.createServer(socket => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
    let buffer = ''
    socket.on('data', bytes => {
      buffer += bytes.toString()
      if (buffer.length < 4 || buffer.length < 4 + parseInt(buffer.slice(0, 4), 16)) return
      state.calls++
      if (buffer !== frame('host:pair:' + code + ':' + endpoint)) state.unexpected++
      if (state.wait) { state.wait.resolve(); return }
      if (!state.response) return socket.destroy()
      socket.end(state.response)
    })
  })
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => listener.close(resolve))
    assert.equal(state.unexpected, 0)
  })
  const origin = listener.address().port
  load('src/main/lib/devices/androidWireless.ts', {
    '../hdc/toolDocument': { registerHarmonyToolHandler: (name, handler) => { handlers[name] = handler } },
    './android': {},
    './androidServer': { LocalAdbConnector: class extends LocalAdbConnector { constructor() { super(origin) } } },
  }).registerAndroidWireless(() => assert.fail('pairing must not refresh or connect'))
  const pair = (value = code, address = ip, service = port, id = 'request-1') =>
    handlers.pairWirelessAndroid(owner, address, service, value, id)
  return { owner, handlers, state, pair }
}

test('pairing validates the address, pairing port, one-time code and request before contacting ADB', async t => {
  const { pair, state } = await fixture(t)
  for (const value of ['', '12345', '1234567', 123456, null, '12 345', '123456\n', '123:45', '１２３４５６']) {
    assert.deepEqual(await pair(value), { status: 'invalid' })
  }
  for (const args of [[code, 'localhost'], [code, 'host:kill'], [code, ip, '65536'], [code, ip, ''],
    [code, ip, port, {}], [code, ip, port, ''], [code, ip, port, 'x'.repeat(65)]]) {
    assert.deepEqual(await pair(...args), { status: 'invalid' })
  }
  assert.equal(state.calls, 0)
  assert.deepEqual(await pair(), { status: 'paired' })
  assert.equal(state.calls, 1)
})

test('a host acknowledgement is insufficient for pairing and service data never leaves the handler', async t => {
  const { pair, state } = await fixture(t)
  const failures = [
    'FAIL' + frame('service rejected ' + code), null,
    'OKAYFAIL' + frame('expired ' + code), 'OKAY' + frame('Failed: Wrong password or connection was dropped.'),
    'OKAY' + frame('Failed: ' + success), 'OKAY' + frame(success.replace(port, '37234')),
    'OKAY' + frame(success + ' ' + code), 'OKAY' + frame('Successfully paired to ' + endpoint),
    'OKAYZZZZ', 'OKAY0000', 'OKAY0401', 'OKAY0004x',
  ]
  for (const [i, response] of failures.entries()) {
    state.response = response
    assert.deepEqual(await pair(), { status: i < 2 ? 'unavailable' : 'failed' })
  }
  assert.equal(state.calls, failures.length)
  state.response = 'OKAY' + frame(success)
  assert.deepEqual(await pair(), { status: 'paired' })
})

test('only the same document and request can cancel pairing, then a manual retry starts fresh', async t => {
  const { owner, state, pair, handlers } = await fixture(t)
  state.wait = Promise.withResolvers()
  const first = pair()
  await state.wait.promise
  handlers.cancelWirelessAndroidPair(new AbortController(), 'request-1')
  handlers.cancelWirelessAndroidPair(owner, 'request-2')
  assert.deepEqual(await pair(), { status: 'busy' })
  assert.deepEqual(await handlers.connectWirelessAndroid(owner, ip, '37547'), { status: 'pending' })
  handlers.cancelWirelessAndroidPair(owner, 'request-1')
  assert.deepEqual(await first, { status: 'cancelled' })
  state.wait = undefined
  assert.deepEqual(await pair(code, ip, port, 'request-2'), { status: 'paired' })
  assert.equal(state.calls, 2)
})

test('closing the document cancels only the outstanding ADB socket', async t => {
  const { owner, state, pair } = await fixture(t)
  state.wait = Promise.withResolvers()
  const pending = pair()
  await state.wait.promise
  owner.abort()
  assert.deepEqual(await pending, { status: 'cancelled' })
  assert.deepEqual(await pair(), { status: 'cancelled' })
  assert.equal(state.calls, 1)
})
