// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const http = require('node:http')
const load = require('./helpers/load-automation.cjs')
const mirrorFixture = require('./helpers/native-mirror-window.cjs')

const target = { platform: 'ios', key: 'ios:01234567', connectionGeneration: 3 }
const request = { ...target, app: 'org.example.reader-app', marker: 'Chapter',
  url: 'notes://chapter/open?token=fixture-only#private-fragment' }

async function fixture(t) {
  const device = { ...target, state: 'ready', connectionId: '01234567', transport: 'usb' }
  const options = { online: true, installed: true, session: null, ready: true, version: 1 }
  const trace = []
  const controller = new AbortController()
  const server = http.createServer(async (req, res) => {
    let bytes = ''
    for await (const chunk of req) bytes += chunk
    const path = req.url
    trace.push([req.method, path])
    function reply(value, code = 200) {
      res.writeHead(code)
      res.end(JSON.stringify({ value, sessionId: options.session }))
    }
    if (path === '/status') return reply({
      ready: options.ready, scrcpyPlusProtocolVersion: options.version, scrcpyPlusRunnerId: 'runner-0123',
    })
    if (path === '/session') {
      options.session = 'own-session'
      return reply({ sessionId: options.session })
    }
    if (path.endsWith('/url')) {
      const body = JSON.parse(bytes)
      options.exact = body.url === request.url && body.bundleId === request.app
      if (options.reject) return reply({ error: 'unknown error', message: body.url, traceback: '' }, 500)
      if (options.exception) return reply({ error: 'unknown error', message: body.url, traceback: 'exception' }, 500)
      if (options.staleSession) return reply({ error: 'invalid session id', message: body.url, traceback: '' }, 404)
      if (options.lost) { res.destroy(); return }
    }
    if (path.endsWith('/wda/activeAppInfo')) {
      if (options.disconnect) { options.online = false; res.destroy(); return }
      return reply({ bundleId: request.app, pid: 911 })
    }
    if (path.endsWith('/source?format=json')) return reply({
      type: 'Application', isVisible: '1', children: [{ type: 'StaticText', label: request.marker,
        rect: { x: 2, y: 30, width: 200, height: 40 }, isVisible: '1' }],
    })
    if (req.method === 'DELETE') options.session = null
    return reply(null)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve) }))
  const mocks = {
    './ios-usbmux': {
      async connectIos(udid, port, _signal, generation) {
        if (udid !== device.connectionId || generation !== target.connectionGeneration || port !== 8100 ||
            !options.online || options.noService) throw Error('unavailable')
        if (options.stale && trace.at(-1)?.[1] === '/status' && options.session)
          device.connectionGeneration++
        const socket = net.connect(server.address().port, '127.0.0.1')
        socket.pause()
        return socket
      },
      async isCurrentIos(key, generation) {
        return options.online && key === device.key && device.connectionGeneration === generation
      },
      async currentIosGeneration() { return options.online ? device.connectionGeneration : undefined },
    },
    '../ios-provisioning/manager': { waitForSetup: value => value },
    '../ios-provisioning': { getIosHelper: () => ({ deviceExecutable: async () => 'fixture' }) },
    electron: {},
    './ios-workspace-runner': { async runIosHelper(_file, _id, op, _signal, row) {
      assert.equal(op.op, 'apps')
      row({ bundleId: options.installed ? request.app : 'org.example.other', name: 'Reader' })
      options.beforeSession?.()
    } },
    '../../automation/input': { UnsafeInputFault: Error },
  }
  const { IosMirror } = load('src/main/lib/devices/ios.ts', mocks)
  const api = load('src/main/lib/devices/iosLinks.ts', {
    ...mocks,
    '../../window/nativeMirror': { nativeMirrors: {
      ownsIosSession: () => false,
      async iosWorkspaceLink(current, ...args) {
        const mirror = new IosMirror(current, true)
        try { return await mirror.workspaceLink(...args) }
        finally { await mirror.close() }
      },
    } },
  })
  return {
    device, options, trace, controller,
    check: () => api.checkIosLink(target, controller.signal, () => device),
    open: (patch = {}) => api.openIosLink({ ...request, ...patch }, controller.signal, () => device),
    posts: () => trace.filter(([, path]) => path.endsWith('/url')).length,
  }
}

test('iPhone links use a temporary session or the matching live mirror and reject stale generations', async t => {
  const f = mirrorFixture()
  t.after(() => f.nativeMirrors.dispose())
  const phone = { ...target, name: 'Phone', transport: 'usb', connectionId: '01234567', state: 'ready' }
  const signal = new AbortController().signal
  f.Android.prototype.ownsSession = (runner, session) => runner === 'runner' && session === 'ours'
  f.Android.prototype.workspaceLink = async () => ({ state: 'matched' })
  const open = current => f.nativeMirrors.iosWorkspaceLink(current, request, signal, () => {}, () => {})
  assert.equal((await open(phone)).state, 'matched')
  assert.equal(f.backends[0].closed, true)
  assert.equal(f.windows.length, 0)
  await f.nativeMirrors.start(phone)
  await f.invoke('nativeMirrorOpen', f.windows[0])
  assert.equal(f.nativeMirrors.ownsIosSession(phone, 'runner', 'ours'), true)
  assert.equal(f.nativeMirrors.ownsIosSession(phone, 'runner', 'foreign'), false)
  const stale = { ...phone, connectionGeneration: 4 }
  assert.equal(f.nativeMirrors.ownsIosSession(stale, 'runner', 'ours'), false)
  await assert.rejects(open(stale), /USB connection changed/)
  assert.equal((await open(phone)).state, 'matched')
  assert.equal(f.backends.length, 2)
  assert.equal(f.backends[1].closed, false)
})

test('iPhone probe never allocates a session or takes over a busy, untrusted, or incompatible Runner', async t => {
  const f = await fixture(t)
  assert.equal(await f.check(), 'iosWda')
  f.options.session = 'external'
  assert.equal(await f.check(), 'iosBusy')
  assert.deepEqual(await f.open(), { receipt: 'unsent', state: 'unavailable' })
  f.options.version = 0
  assert.equal(await f.check(), 'iosUpdate')
  f.options.ready = false
  assert.equal(await f.check(), 'unavailable')
  f.options.noService = true
  assert.equal(await f.check(), 'unavailable')
  f.device.state = 'unauthorized'
  assert.equal(await f.check(), 'disconnected')
  assert.ok(f.trace.every(([method, path]) => method === 'GET' && path === '/status'))
})

test('iPhone rechecks the exact installed bundle, opens once, verifies the page and releases its session', async t => {
  const f = await fixture(t)
  for (const invalid of [{ androidUserId: '0' }, { app: 'org.example.bad_id' }, { connectionGeneration: 1 }])
    assert.equal((await f.open(invalid)).receipt, 'unsent')
  f.options.installed = false
  assert.deepEqual(await f.open(), { receipt: 'unsent', state: 'unmatched' })
  assert.equal(f.posts(), 0)
  f.options.installed = true
  assert.deepEqual(await f.open(), { receipt: 'accepted', state: 'matched', foreground: request.app })
  assert.equal(f.options.exact, true)
  assert.equal(f.posts(), 1)
  assert.deepEqual(f.trace.at(-1), ['DELETE', '/session/own-session'])
})

test('iPhone cancels before session creation and pins the USB generation even at the final write', async t => {
  const f = await fixture(t)
  f.options.stale = true
  assert.deepEqual(await f.open(), { receipt: 'unsent', state: 'disconnected' })
  assert.equal(f.posts(), 0)
  const other = await fixture(t)
  other.options.beforeSession = () => other.controller.abort()
  assert.deepEqual(await other.open(), { receipt: 'unsent', state: 'cancelled' })
  assert.ok(other.trace.every(([method]) => method === 'GET'))
})

for (const [mode, receipt, state] of [
  ['reject', 'rejected', 'rejected'], ['lost', 'unknown', 'unavailable'], ['disconnect', 'accepted', 'disconnected'],
  ['exception', 'unknown', 'unavailable'], ['staleSession', 'unknown', 'unavailable'],
]) test('iPhone ' + mode + ' returns only the known receipt and state with no replay', async t => {
  const f = await fixture(t)
  f.options[mode] = true
  assert.deepEqual(await f.open(), { receipt, state })
  assert.equal(f.posts(), 1)
  if (mode !== 'disconnect') assert.ok(!f.trace.some(([, path]) => path.endsWith('/wda/activeAppInfo')))
})
