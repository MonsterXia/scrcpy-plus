// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const http = require('node:http')
const net = require('node:net')
const { once } = require('node:events')
const load = require('./helpers/load-ios.cjs')
const png = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures/ios-screen.png'))
const display = { width: 390, height: 844, rotation: 0 }
const top = { bundleId: 'app.example.check', pid: 47, processArguments: { secret: 'private' } }
const app = { name: top.bundleId, id: '47' }
const keyboard = '/element/active', active = '/wda/activeAppInfo', actions = '/mobilerun/actions?scale=1'
const noEditor = [404, { error: 'no such element' }]

// Run both real input queues and the HTTP parser, replacing only the usbmux
// socket with a loopback Runner. A generation switch can precede discovery.
async function fixture(t, generation = 12) {
  const calls = [], pins = [], accepted = []
  const state = { editor: noEditor, app: top, focused: true, rotation: 0, generation, sessionId: 'ours' }
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const path = req.url.replace(/^\/session\/ours/, '')
    calls.push({ path, method: req.method, body: body && JSON.parse(body) })
    const reply = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ value, sessionId: path === '/status' ? null : state.sessionId }))
    }
    await state.onRequest?.(path, res)
    if (res.destroyed) return
    if (path === '/status') return reply(200, { ready: true, scrcpyPlusProtocolVersion: 1, scrcpyPlusRunnerId: 'runner-001' })
    if (path === '/session') return reply(200, { sessionId: 'ours' })
    if (path === '/wda/screen') return reply(200, { screenSize: display })
    if (path === '/rotation') return reply(200, { z: state.rotation })
    if (path === '/screenshot') return reply(200, png.toString('base64'))
    if (path === keyboard) return reply(...state.editor)
    if (path === active) return reply(200, state.app)
    reply(200, null)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const usb = { connectIos: async (_device, _port, signal, expected) => {
    signal.throwIfAborted()
    if (expected !== undefined) {
      pins.push(expected)
      const onConnect = state.onConnect
      state.onConnect = undefined
      onConnect?.()
      if (state.generation !== expected) throw Error('USB connection changed')
    }
    const socket = net.connect(server.address().port, '127.0.0.1')
    socket.pause()
    await once(socket, 'connect')
    return socket
  } }
  const { IosMirror } = load('src/main/lib/devices/ios.ts', { './ios-usbmux': usb })
  const mirror = new IosMirror({ platform: 'ios', transport: 'usb', connectionId: '01234567',
    key: 'ios:01234567', connectionGeneration: generation })
  t.after(async () => {
    try { await mirror.close() }
    finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
  })
  const { DeviceInputQueue } = load('src/main/automation/input.ts')
  const queue = new DeviceInputQueue()
  const touch = (action, controller, { x = .5, elapsedMs } = {}) => mirror.input({ type: 'touch', action, x, y: .25 }, display,
    () => accepted.push(action), () => state.focused, controller && { app, signal: controller.signal, elapsedMs })
  const gui = (action, controller, options) => queue.gui('phone', action === 'cancel' ? 'up' : action, () => touch(action, controller, options))
  const start = async () => {
    await mirror.start(() => {}, () => {})
    calls.length = 0
  }
  return { state, calls, pins, accepted, mirror, start, touch, gui, writes: () => calls.filter(call => call.path === actions) }
}

test('mapped foreground uses the owned session, strips private fields and requires a definite no-editor answer', async t => {
  const f = await fixture(t)
  const read = () => f.mirror.mappedForeground(new AbortController().signal)
  const refused = () => assert.rejects(read(), { message: 'iOS foreground unavailable' })
  await refused()
  assert.equal(f.calls.length, 0)
  await f.start()
  assert.deepEqual({ ...await read() }, app)
  assert.deepEqual(f.calls.map(c => [c.method, c.path]), [['GET', keyboard], ['GET', active]])
  assert.deepEqual(f.pins, [12, 12])
  for (const editor of [[200, { text: 'private' }], [200, false], [404, { error: 'unknown command' }],
    [404, null], [500, { error: 'no such element' }]]) {
    f.state.editor = editor
    await refused()
  }
  assert.equal(f.calls.filter(c => c.path === active).length, 1)
  f.state.editor = noEditor
  for (const value of [null, { ...top, pid: 0 }, { ...top, pid: '47' }, { ...top, bundleId: 'bad/id' }, { error: 'private' }]) {
    f.state.app = value
    await refused()
  }
  f.state.app = top
  f.state.sessionId = 'other'
  await refused()
  f.state.sessionId = 'ours'
  f.state.generation++
  await refused()
  await assert.rejects(f.mirror.mappedForeground(AbortSignal.abort(Error('private'))), { message: 'iOS foreground unavailable' })
  assert.ok(f.calls.every(call => call.method === 'GET' && !call.path.includes('/source')))
})

test('an unverified USB generation cannot inspect the foreground or begin a mapped gesture', async t => {
  const f = await fixture(t, 0), key = new AbortController()
  await f.start()
  await assert.rejects(f.mirror.mappedForeground(key.signal), { message: 'iOS foreground unavailable' })
  await f.gui('down', key)
  await f.gui('up', key)
  assert.deepEqual(f.accepted, [])
  assert.equal(f.calls.some(call => [keyboard, active, actions].includes(call.path)), false)
})

test('mapping retains the original hold and keeps other WDA work outside the final foreground check and write', async t => {
  const f = await fixture(t), key = new AbortController()
  await f.start()
  await f.gui('down', key)
  assert.equal(f.writes().length, 0)
  let queued
  f.state.onRequest = path => {
    if (path === active) queued = f.mirror.client.request('GET', '/session/ours/source?format=json')
  }
  await f.gui('up', key, { elapsedMs: 643 })
  await queued
  const i = f.calls.findIndex(call => call.path === active)
  assert.deepEqual(f.calls.slice(i - 2, i + 3).map(c => c.path), [keyboard, '/rotation', active, actions, '/source?format=json'])
  assert.deepEqual(f.pins, [12, 12, 12, 12])
  assert.deepEqual(f.accepted, ['down', 'up'])
  const [write] = f.writes()
  assert.equal(f.writes().length, 1)
  assert.equal(write.method, 'POST')
  assert.deepEqual(write.body.map(action => action.type), ['pointerDown', 'pause', 'pointerUp'])
  assert.deepEqual(write.body[0], { type: 'pointerDown', x: 195, y: 211 })
  assert.equal(write.body[1].duration, 643)
})

test('invalid keyboard duration or a changed landing point is discarded before input', async t => {
  const f = await fixture(t)
  await f.start()
  const invalid = [0, -1, 1.5, NaN, '430', 9001].map(elapsedMs => ({ elapsedMs }))
  for (const options of [...invalid, { x: .7 }]) {
    const key = new AbortController()
    await f.gui('down', key)
    await f.gui('up', key, options)
    assert.deepEqual(f.accepted.splice(0), ['down'])
  }
  assert.equal(f.writes().length, 0)
  for (const elapsedMs of [1, 9000]) {
    const key = new AbortController()
    await f.gui('down', key)
    await f.gui('up', key, { elapsedMs })
  }
  assert.deepEqual(f.writes().map(call => call.body[1].duration), [50, 9000])
})

test('bundle, pid, editor, late blur, abort and USB replacement cancel without quarantining the next gesture', async t => {
  const f = await fixture(t)
  await f.start()
  for (const change of [
    () => { f.state.onConnect = () => { f.state.app = { ...top, bundleId: 'app.another' } } },
    () => { f.state.app = { ...top, pid: 48 } },
    () => { f.state.editor = [200, { element: 'editing' }] },
    () => { f.state.onRequest = path => { if (path === active) f.state.focused = false } },
    key => { f.state.onRequest = path => { if (path === active) key.abort() } },
    () => { f.state.onConnect = () => { f.state.generation++ } },
  ]) {
    const key = new AbortController()
    await f.gui('down', key)
    change(key)
    await f.gui('up', key)
    assert.deepEqual(f.accepted.splice(0), ['down'])
    assert.equal(f.writes().length, 0)
    Object.assign(f.state, { app: top, focused: true, editor: noEditor, onRequest: undefined, generation: 12 })
  }
  const valid = new AbortController()
  await f.gui('down', valid)
  await f.gui('up', valid)
  assert.deepEqual(f.accepted, ['down', 'up'])
  assert.equal(f.writes().length, 1)
})

test('a rotation during final validation retires even a previously validated release', async t => {
  const f = await fixture(t), key = new AbortController()
  await f.start()
  await f.gui('down', key)
  f.state.onRequest = path => { if (path === keyboard) f.state.rotation = 90 }
  await f.gui('up', key)
  assert.deepEqual(f.accepted, ['down'])
  assert.equal(f.writes().length, 0)
  assert.equal(f.mirror.inputRevision, undefined)
})

for (const stage of ['geometry', 'write']) test('cancel queued ' + stage + ' without waiting for a slow WDA hierarchy', async t => {
  const f = await fixture(t), key = new AbortController()
  await f.start()
  await f.gui('down', key)
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  const read = () => f.mirror.client.request('GET', '/session/ours/source?format=json')
  let layout
  f.state.onRequest = path => {
    if (stage === 'write' && path === '/rotation') layout ??= read()
    if (path.endsWith('/source?format=json')) { entered.resolve(); return resume.promise }
  }
  if (stage === 'geometry') layout = read()
  let released = false
  const up = f.gui('up', key).then(() => { released = true })
  await entered.promise
  await new Promise(setImmediate)
  key.abort()
  await new Promise(setImmediate)
  const cancelledBeforeDrain = released
  resume.resolve()
  await Promise.all([up, layout])
  assert.equal(cancelledBeforeDrain, true)
  assert.equal(f.writes().length, 0)
})

test('cancel after abort and late mouse or key releases cannot commit or discard another press', async t => {
  const f = await fixture(t), old = new AbortController(), key = new AbortController()
  await f.start()
  await f.touch('down', old)
  old.abort()
  await f.touch('cancel', old)
  await f.touch('down', key)
  await f.touch('up')
  await f.touch('cancel', old)
  await f.touch('up', old)
  assert.equal(f.writes().length, 0)
  await f.touch('up', key)
  assert.equal(f.writes().length, 1)
  await f.touch('down')
  await f.touch('cancel', key)
  await f.touch('up')
  assert.equal(f.writes().length, 2)
  assert.equal(f.calls.filter(c => c.path === active).length, 1)
})

test('cancelling after dispatch preserves the acknowledgement and isolates an unconfirmed write', async t => {
  const f = await fixture(t)
  await f.start()
  for (const lose of [false, true]) {
    const key = new AbortController()
    f.state.onRequest = (path, res) => {
      if (path === actions) {
        key.abort()
        if (lose) res.destroy()
      }
    }
    await f.touch('down', key)
    if (lose) await assert.rejects(f.touch('up', key), { code: 'OUTCOME_UNKNOWN' })
    else await f.touch('up', key)
  }
  assert.deepEqual(f.accepted, ['down', 'up', 'down'])
  await assert.rejects(f.touch('down'), { code: 'OUTCOME_UNKNOWN' })
  assert.equal(f.writes().length, 2)
})
