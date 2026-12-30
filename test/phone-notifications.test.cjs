// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { PhoneNotifications } = load('src/main/lib/devices/phoneNotifications.ts')

const first = { key: 'android:a', androidAttachment: 12, state: 'ready', transport: 'usb', platform: 'android' }
const second = { ...first, key: 'android:b', androidAttachment: 13 }
const app = 'org.example.notes'
const post = { type: 'post', id: randomUUID(), app }
const request = { command: 'start', apps: [app], body: false, key: first.key, androidAttachment: 12, pairing: '012345af' }

function fixture(t) {
  let now = 0
  const devices = new Map([first, second].map(device => [device.key, device]))
  const connections = []
  const stream = (target, hello, signal, send, end) => new Promise(resolve => {
    connections.push({ target, hello, signal, send, end, resolve })
    signal.addEventListener('abort', resolve)
  })
  const inbox = new PhoneNotifications(key => devices.get(key), stream, () => now)
  t.after(() => inbox.stop())
  const start = (args = {}) => {
    const { state, session, code } = inbox.request({ ...request, ...args })
    assert.equal(state, 'connecting')
    const link = connections.at(-1)
    assert.match(code, /^[a-f0-9]{8}$/)
    assert.equal(link.hello.code, code)
    const read = () => inbox.request({ session, command: 'read' })
    const stop = () => inbox.request({ session, command: 'stop' })
    return { ...link, read, stop, accept() {
      link.send({ type: 'waiting' })
      assert.deepEqual(read(), { state: 'waiting', session, code })
      link.send({ type: 'ready' })
      assert.deepEqual(read(), { state: 'active', session, items: [] })
    } }
  }
  return { inbox, start, devices, connections, advance(ms) { now += ms } }
}

test('only an explicit one-time request for an unambiguous USB attachment opens the companion', t => {
  const { inbox, devices, connections } = fixture(t)
  for (const args of [{ apps: [] }, { apps: [app, app] }, { apps: [app, '*'] }, { apps: ['android'] },
    { apps: [app + 'a'.repeat(250)] }, { apps: Array.from({ length: 9 }, (_, i) => app + i) },
    { apps: [app, null] }, { apps: new Array(1) }, { pairing: '0000000Z' }, { body: 'true' },
    { command: 'start', scope: 'all' }, { command: 'subscribe' }, { androidAttachment: 11 }])
    assert.notEqual(inbox.request({ ...request, ...args }).state, 'connecting')
  for (const change of [{ ambiguousIdentity: true }, { transientIdentity: true }, { state: 'unauthorized' },
    { transport: 'network' }, { platform: 'ios' }, { androidAttachment: 13 }, { key: second.key }]) {
    devices.set(first.key, { ...first, ...change })
    assert.deepEqual(inbox.request(request), { state: 'unavailable' })
  }
  assert.equal(connections.length, 0)
})

test('no content grant by default, no code after consent, remove by package and ephemeral UUID', t => {
  const link = fixture(t).start({ apps: [app, 'org.example.clock'] })
  assert.equal(link.hello.body, false)
  assert.equal(link.hello.version, 1)
  assert.equal(Object.hasOwn(link.hello, 'pairing'), false)
  link.accept()
  link.send(post)
  link.send({ ...post, app: 'org.example.clock' })
  link.send({ ...post, type: 'remove' })
  assert.deepEqual(link.read().items, [{ id: post.id, app: 'org.example.clock', revision: 2 }])
  link.send({ ...post, app: 'org.example.clock', type: 'remove' })
  assert.deepEqual(link.read().items, [])
})

test('an update replaces the full item, including removal of text and control characters', t => {
  const link = fixture(t).start({ body: true })
  link.accept()
  link.send({ ...post, body: 'old text' })
  link.send({ ...post, body: 'new\u202etext' })
  assert.deepEqual(link.read().items, [{ app, id: post.id, body: 'new text', revision: 2 }])
  link.send(post)
  assert.deepEqual(link.read().items, [{ app, id: post.id, revision: 3 }])
  for (let i = 0; i < 50; i++) link.send({ ...post, id: randomUUID() })
  assert.equal(link.read().items.length, 50)
  assert.ok(link.read().items.every(item => item.id !== post.id))
})

for (const [name, frames] of Object.entries({
  'ready before proposal': [{ type: 'ready' }],
  'data before decision': [{ type: 'waiting' }, post],
  'ambiguous permission': [{ type: 'waiting' }, { type: 'ready', body: true }],
  'unsupported message': [null],
})) test(name, t => {
  const link = fixture(t).start()
  frames.forEach(link.send)
  assert.ok(link.signal.aborted)
  assert.deepEqual(link.read(), { state: 'invalid' })
})

for (const [name, frame] of Object.entries({
  'body without scope': { ...post, body: 'hidden' },
  'unknown app': { ...post, app: app + '.extra' },
  'non-opaque Android key': { ...post, id: 'android payload' },
  'non-protocol field': { ...post, title: 'sensitive' },
  'body on removal': { ...post, type: 'remove', body: '' },
  'oversize body': { ...post, body: 'a'.repeat(257) },
  'repeated consent': { type: 'ready' },
  'invalid heartbeat': { type: 'ping', text: 'sensitive' },
})) test(name + ' immediately discards the inbox', t => {
  const link = fixture(t).start({ body: name !== 'body without scope' })
  link.accept()
  link.send(post)
  link.send(frame)
  assert.ok(link.signal.aborted)
  assert.deepEqual(link.read(), { state: 'invalid' })
})

test('device change aborts old reader, late frame, stop or delayed socket completion cannot affect replacement', async t => {
  const { start } = fixture(t)
  const a = start({ body: true })
  a.accept()
  a.send({ ...post, body: 'private' })
  const b = start({ key: second.key, androidAttachment: second.androidAttachment })
  assert.ok(a.signal.aborted)
  b.accept()
  a.send(post)
  a.end()
  a.stop()
  await Promise.resolve()
  assert.deepEqual(b.read().items, [])
  assert.equal(b.signal.aborted, false)
  b.send(post)
  assert.deepEqual(a.read(), { state: 'disconnected' })
  b.stop()
  assert.ok(b.signal.aborted)
  assert.deepEqual(b.read(), { state: 'disconnected' })
})

for (const reason of ['denied', 'permission', 'disconnect', 'reattach', 'heartbeat', 'reader']) {
  test('discard text on ' + reason, t => {
    const { start, devices, advance } = fixture(t)
    const link = start({ body: true })
    link.accept()
    link.send({ ...post, body: 'private' })
    if (reason === 'disconnect') link.end()
    else if (reason === 'reattach') devices.set(first.key, { ...first, androidAttachment: 14 })
    else if (reason === 'heartbeat') advance(4000)
    else if (reason === 'reader') {
      advance(3500)
      link.send({ type: 'ping' })
      advance(1500)
    } else link.send({ type: reason })
    link.send(post)
    assert.deepEqual(link.read(), { state: ['disconnect', 'reattach'].includes(reason) ? 'disconnected'
      : ['heartbeat', 'reader'].includes(reason) ? 'timeout' : reason })
    assert.ok(link.signal.aborted)
  })
}

test('no extension of decision window by polling', t => {
  const { start, advance } = fixture(t)
  const link = start()
  link.send({ type: 'waiting' })
  for (let i = 0; i < 15; i++) {
    assert.equal(link.read().state, 'waiting')
    advance(4000)
  }
  link.send({ type: 'ready' })
  assert.ok(link.signal.aborted)
  assert.deepEqual(link.read(), { state: 'timeout' })
})

test('only the visible main frame may request a stream, and window lifecycle clears it', t => {
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' }, isDestroyed: () => false })
  const workspace = Object.assign(new EventEmitter(), { isVisible: () => true, isMinimized: () => false })
  let handler
  let current
  const { initPhoneNotifications } = load('src/main/lib/devices/phoneNotificationsIpc.ts', {
    'share/common/util': { isDev: () => true }, 'share/main/lib/util': {},
    './androidNotificationSocket': { streamAndroidNotifications: async (_, _hello, signal) => {
      current = signal
      return new Promise(resolve => signal.addEventListener('abort', resolve))
    } },
    electron: { BrowserWindow: { fromWebContents: () => workspace }, ipcMain: {
      handle(key, callback) { assert.equal(key, 'phoneNotifications'); handler = callback },
      removeHandler() { handler = undefined },
    } },
  })
  const dispose = initPhoneNotifications(contents, () => first)
  const owner = { sender: contents, senderFrame: contents.mainFrame }
  for (const invalid of [{ ...owner, sender: {} }, { ...owner, senderFrame: { ...contents.mainFrame } }])
    assert.equal(handler(invalid, request).state, 'unavailable')
  contents.mainFrame.url += 'other'
  assert.equal(handler(owner, request).state, 'unavailable')
  assert.equal(current, undefined)
  contents.mainFrame.url = 'http://localhost:8080/'
  for (const [source, event] of [[workspace, 'hide'], [workspace, 'minimize'], [contents, 'destroyed'],
    [contents, 'did-start-navigation'], [contents, 'render-process-gone']]) {
    assert.equal(handler(owner, request).state, 'connecting')
    assert.ok(!current.aborted)
    source.emit(event)
    assert.ok(current.aborted)
  }
  handler(owner, request)
  dispose()
  assert.ok(current.aborted)
  assert.equal(handler, undefined)
})
