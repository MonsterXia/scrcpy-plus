// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const load = require('./helpers/load-automation.cjs')
const { androidEndpoint } = load('src/common/androidEndpoint.ts')
const { LocalAdbConnector } = load('src/main/lib/devices/androidServer.ts')
const ip = '192.0.2.1', port = '37547', endpoint = ip + ':' + port
const target = { platform: 'android', transport: 'network', key: 'android:wireless:' + endpoint,
  connectionId: endpoint, name: 'Same', androidAttachment: 7, state: 'ready' }

test('manual wireless addresses are canonical, unicast, explicit and contain no host commands', () => {
  assert.equal(androidEndpoint(ip, port), endpoint)
  assert.equal(androidEndpoint('2001:0db8::01', '65535'), '[2001:db8::1]:65535')
  assert.equal(androidEndpoint('[2001:DB8::1]', '1'), '[2001:db8::1]:1')
  for (const address of [null, false, [], {}, 1, '', ' 192.0.2.1', 'localhost', 'host:kill', endpoint,
    '192.0.2.01', '192.0.2.256', '192.0.2.1\0', '192.0.2.1\n', '127.0.0.1', '0.0.0.0', '224.0.0.1',
    '2130706433', '0x7f000001', '::1', '[::]', 'ff02::1', '::ffff:7f00:1', 'fe80::1%en0',
    '[::1]:5555', 'adb-phone._adb-tls-connect._tcp', 'emulator-5554', '1.2.3.4/24', '1.2.3.4:kill'])
    assert.equal(androidEndpoint(address, port), undefined, String(address))
  for (const invalid of [undefined, {}, [], 37547, '', '0', '01', '+5555', '65536', '3.5', '5555:kill', '5555\n'])
    assert.equal(androidEndpoint(ip, invalid), undefined)
})

async function fixture(t) {
  const calls = [], sockets = new Set()
  const state = { response: 'connected to ' + endpoint, rows: [target], current: true, refreshes: 0, checks: [] }
  const listener = net.createServer(socket => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
    let buffer = ''
    socket.on('data', chunk => {
      buffer += chunk
      if (buffer.length < 4 || buffer.length < 4 + Number.parseInt(buffer.slice(0, 4), 16)) return
      calls.push(buffer.slice(4))
      if (state.wait) { state.wait.resolve(); return }
      if (state.response === null) { socket.destroy(); return }
      socket.end('OKAY' + Buffer.byteLength(state.response).toString(16).padStart(4, '0') + state.response)
    })
  })
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => listener.close(resolve))
  })
  const origin = listener.address().port
  const api = load('src/main/lib/devices/androidWireless.ts', {
    '../hdc/toolDocument': { registerHarmonyToolHandler(name, handler) {
      assert.equal(name, 'connectWirelessAndroid')
      state.handler = handler
    } },
    './android': { async isCurrentTemporaryAndroid(key, attachment) {
      state.checks.push([key, attachment])
      state.abortAtCheck?.()
      return state.current
    } },
  })
  const refresh = async () => { state.refreshes++; return state.rows }
  const run = async (address = ip, value = port, signal = new AbortController().signal) =>
    api.connectEndpoint(address, value, signal, refresh, new LocalAdbConnector(origin))
  return { state, api, run, calls, sockets }
}

test('only one confirmed endpoint goes to the existing server and only an exact live network attachment is returned', async t => {
  const { state, run, calls } = await fixture(t)
  state.rows = [{ ...target, transport: 'usb' }, { ...target, connectionId: ip + ':5555' },
    { ...target, connectionId: 'adb-phone._adb-tls-connect._tcp' }, target]
  const connected = { status: 'connected', key: target.key, attachment: 7 }
  assert.deepEqual(await run(), connected)
  state.response = 'already connected to ' + endpoint
  assert.deepEqual(await run(), connected)
  assert.deepEqual(state.checks, [[target.key, 7], [target.key, 7]])
  for (const [rows, status] of [
    [[], 'pending'], [[{ ...target, transport: 'usb' }], 'pending'],
    [[target, target], 'ambiguous'], [[{ ...target, ambiguousIdentity: true }], 'ambiguous'],
    [[{ ...target, state: 'offline' }], 'pending'], [[{ ...target, state: 'unauthorized' }], 'unpaired'],
    [[{ ...target, androidAttachment: undefined }], 'pending'],
  ]) {
    state.rows = rows
    assert.deepEqual(await run(), { status })
  }
  state.rows = [target]
  state.current = false
  assert.deepEqual(await run(), { status: 'pending' })
  state.current = true
  const controller = new AbortController()
  state.abortAtCheck = () => controller.abort()
  assert.deepEqual(await run(ip, port, controller.signal), { status: 'pending' })
  assert.equal(calls.length, state.refreshes)
  assert.ok(calls.every(request => request === 'host:connect:' + endpoint))
})

test('equivalent IPv6 representation can select the listed key but never a different port', async t => {
  const { run, state, calls } = await fixture(t)
  state.response = 'connected to [2001:db8::1]:37547'
  const serial = '[2001:0db8::1]:37547'
  const key = 'android:wireless:' + serial
  state.rows = [{ ...target, connectionId: serial, key }]
  assert.deepEqual(await run('2001:db8::1'), { status: 'connected', key, attachment: 7 })
  assert.deepEqual(calls, ['host:connect:[2001:db8::1]:37547'])
  state.rows = [{ ...target, connectionId: '[2001:db8::1]:37546' }]
  assert.deepEqual(await run('2001:db8::1'), { status: 'pending' })
})

test('invalid input, authentication failure, bad ports and missing ADB never refresh, retry or leak service text', async t => {
  const { run, state, calls } = await fixture(t)
  assert.deepEqual(await run('host:kill'), { status: 'invalid' })
  assert.deepEqual(await run(ip, '70000'), { status: 'invalid' })
  assert.deepEqual(calls, [])
  for (const [response, status] of [
    ['failed to authenticate to ' + endpoint, 'unpaired'], ['failed to connect to ' + endpoint, 'unpaired'],
    ['cannot connect to ' + endpoint + ': connection refused', 'failed'],
    ['connected to 192.0.2.2:37547', 'failed'], ['private error', 'failed'], [null, 'unavailable'],
  ]) {
    state.response = response
    assert.deepEqual(await run(), { status })
  }
  assert.equal(calls.length, 6)
  assert.equal(state.refreshes, 0)
  assert.equal(state.checks.length, 0)
})

test('closing the document interrupts a hanging host request and releases the request for a manual retry', async t => {
  const { run, state, calls } = await fixture(t)
  const controller = new AbortController()
  state.wait = Promise.withResolvers()
  const first = run(ip, port, controller.signal)
  await state.wait.promise
  controller.abort()
  assert.deepEqual(await first, { status: 'unavailable' })
  assert.equal(state.refreshes, 0)
  state.wait = undefined
  assert.equal((await run()).status, 'connected')
  assert.deepEqual(calls, ['host:connect:' + endpoint, 'host:connect:' + endpoint])
})
