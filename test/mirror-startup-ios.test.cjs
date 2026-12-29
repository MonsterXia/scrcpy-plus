// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const native = require('./helpers/native-mirror-window.cjs')
const load = require('./helpers/load-automation.cjs')

const phone = { key: 'ios:ab123456', connectionId: 'ab123456', connectionGeneration: 1,
  platform: 'ios', name: 'Phone', transport: 'usb', state: 'ready' }

// Exercise the actual WDA client, mirror and capture cleanup. Replace only
// USB discovery and the HTTP exchange below the generation checks.
function transport() {
  const state = { runner: 'runner-0001', session: null, generation: 1, calls: [], capture: null }
  const usb = { currentIosGeneration: async key => {
    assert.equal(key, phone.key)
    return state.generation
  } }
  const wda = load('src/main/lib/devices/ios-wda.ts', { './ios-usbmux': usb })
  const png = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures/ios-screen.png'))
  wda.WdaClient.prototype.exchange = async function (method, path, _body, signal, _timeout, _dispatch, generation) {
    signal?.throwIfAborted()
    if (generation !== state.generation) throw Error('USB connection changed')
    state.calls.push([generation, method, path])
    if (path === '/status') return { sessionId: state.session,
      value: { ready: true, scrcpyPlusProtocolVersion: 1, scrcpyPlusRunnerId: state.runner } }
    if (path === '/session') {
      state.session = 'owned'
      if (state.loseReply) throw Error('lost reply')
      return { value: { sessionId: state.session } }
    }
    if (path.endsWith('/rotation')) return { value: { z: 0 } }
    if (path.endsWith('/wda/screen')) return { value: { screenSize: { width: 390, height: 844 }, scale: 3 } }
    if (path.endsWith('/screenshot')) return { value: png.toString('base64') }
    if (path === '/mobilerun/screencapture/7') return { value: state.capture }
    if (method === 'DELETE') state.session = null
    return { value: null }
  }
  const mocks = { './ios-wda': wda, './ios-usbmux': usb }
  const { IosMirror } = load('src/main/lib/devices/ios.ts', mocks)
  const { IosVideo } = load('src/main/lib/devices/ios-video.ts', mocks)
  const mirror = new IosMirror(phone, true)
  const start = () => mirror.start(() => {}, () => {})
  const addCapture = () => {
    const video = new IosVideo(mirror.client, 'owned', {}, () => {}, () => {}, 'runner-0001')
    video.captureId = 7
    mirror.video = video
  }
  return { mirror, state, start, addCapture }
}

test('unplugged startup cleanup can retry on a unique generation without migrating its live WDA client', async () => {
  const { start, mirror, addCapture, state } = transport()
  await start()
  addCapture()
  state.generation = undefined
  await assert.rejects(mirror.close(), /connection unavailable/)
  state.generation = 2
  state.calls.length = 0
  await mirror.close()
  assert.deepEqual(state.calls, [
    [2, 'GET', '/status'], [2, 'POST', '/session/owned/mobilerun/screencapture/7/stop'],
    [2, 'GET', '/status'], [2, 'DELETE', '/session/owned'],
  ])
  assert.equal(mirror.client.startupGeneration, 1)
  await assert.rejects(mirror.client.request('GET', '/status'), /connection changed/)
})

test('a different Runner or session cannot inherit a cleanup write for a startup mirror or capture', async () => {
  for (const differentRunner of [true, false]) {
    const { start, mirror, addCapture, state } = transport()
    await start()
    addCapture()
    state.generation = 2
    state.calls.length = 0
    if (differentRunner) state.runner = 'runner-0002'
    else {
      state.session = 'another'
      state.capture = { id: 7 }
      await assert.rejects(mirror.close(), /Capture owner changed/)
      state.capture = null
    }
    await mirror.close()
    assert.ok(state.calls.length > 0 && state.calls.every(([gen, method]) => gen === 2 && method === 'GET'))
  }
})

test('an unknown startup allocation still needs a different ready Runner to prove cleanup', async () => {
  const { start, mirror, state } = transport()
  state.loseReply = true
  await assert.rejects(start(), /lost reply/)
  state.calls.length = 0
  state.generation = 2
  await assert.rejects(mirror.close(), error => error.code === 'IOS_WDA_ALLOCATION_UNKNOWN')
  state.runner = 'runner-0002'
  await mirror.close()
  assert.ok(state.calls.every(([, method]) => method === 'GET'))
})

function fixture(t) {
  const calls = []
  const f = native({
    prepareManagedIos: async () => { calls.push('prepare') },
    recoverManagedIos: async () => { calls.push('recover') },
    offerStalledIos: async () => { calls.push('offer'); return false },
    inspectContendedIos: async () => { calls.push('inspect') },
    iosSetup: async (_udid, action) => { calls.push('setup:' + action.action); return { phase: 'ready' } },
  })
  const manager = f.nativeMirrors
  t.after(() => manager.dispose())
  return { ...f, calls, automatic: (target = phone) => manager.start(target, true, true, true),
    open: (...args) => f.invoke('nativeMirrorOpen', f.windows[0], ...args),
    discover: targets => manager.reconcileIos(targets), info: () => manager.list()[0] }
}

test('startup only opens a free existing WDA once and does not take over another mirror', async t => {
  const f = fixture(t)
  for (const target of [{ ...phone, ambiguousIdentity: true }, { ...phone, transientIdentity: true },
    { ...phone, connectionGeneration: 0 }, { ...phone, state: 'unauthorized' }]) {
    await assert.rejects(f.automatic(target), /unavailable/)
  }
  assert.equal(f.windows.length, 0)
  await f.automatic()
  await f.discover([phone])
  await f.open()
  await f.open()
  await f.discover([phone])
  assert.equal(f.info().state, 'running')
  assert.equal(f.backends.length, 1)
  assert.equal(f.backends[0].preset, true) // The fixture records the constructor's second argument.
  assert.equal(f.backends[0].videoEnabled, undefined)
  assert.equal(f.info().videoMode, 'screenshot')
  await f.invoke('nativeMirrorVideo', f.windows[0], true)
  assert.equal(f.backends[0].videoEnabled, true)
  await assert.rejects(f.automatic(), /unavailable/)
  assert.equal(f.windows[0].focused, undefined)
  assert.deepEqual(f.calls, [])
})

test('a busy WDA after preflight never opens account recovery or retries the failed startup', async t => {
  const f = fixture(t)
  const start = f.Android.prototype.start
  f.Android.prototype.start = async () => { throw Object.assign(Error('busy'), { code: 'IOS_WDA_SESSION_BUSY' }) }
  await f.automatic()
  await assert.rejects(f.open(), /connection failed/)
  assert.equal(f.info().state, 'error')
  assert.equal(f.info().connectionIssue, undefined)
  assert.equal(f.backends[0].closed, true)
  f.Android.prototype.start = start
  await f.discover([phone])
  await assert.rejects(f.open(), /Manual/)
  assert.equal(f.backends.length, 1)
  assert.deepEqual(f.calls, [])
  // Renderer retries initiated by the user pass an explicit false argument.
  await f.open(false)
  assert.deepEqual(f.calls, ['prepare'])
  assert.equal(f.info().state, 'running')
  assert.equal(f.backends[1].preset, false)
})

test('a disconnected startup backend releases its session and cannot resume from late frames or discovery', async t => {
  const f = fixture(t)
  await f.automatic()
  await f.open()
  const backend = f.backends[0]
  backend.state('disconnected')
  assert.equal(backend.closed, true)
  const before = f.windows[0].frames.length
  backend.state('connected')
  backend.frame({ format: 'png', data: Uint8Array.of(137), timestamp: 1, rotation: 0 })
  assert.equal(f.windows[0].frames.length, before)
  await f.discover([phone])
  assert.equal(f.info().state, 'disconnected')
  assert.equal(f.backends.length, 1)
  await assert.rejects(f.open(), /Manual/)
  assert.deepEqual(f.calls, [])
  await f.nativeMirrors.start(phone)
  assert.deepEqual(f.calls, ['prepare'])
  assert.equal(f.info().state, 'running')
})

test('discovery cannot transfer startup consent to a new USB generation before or during open', async t => {
  const f = fixture(t)
  const next = { ...phone, connectionGeneration: 2 }
  await f.automatic()
  await f.discover([next])
  await assert.rejects(f.open(), /unavailable/)
  assert.equal(f.backends.length, 0)
  await f.nativeMirrors.stop(f.info().id)
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  const start = f.Android.prototype.start
  f.Android.prototype.start = async function (_frame, state) {
    entered.resolve()
    await resume.promise
    state('connected')
  }
  await f.automatic()
  const opening = f.invoke('nativeMirrorOpen', f.windows.at(-1))
  await entered.promise
  await f.discover([next])
  resume.resolve()
  await opening
  await f.discover([next])
  assert.equal(f.info().state, 'disconnected')
  assert.equal(f.backends[0].closed, true)
  assert.equal(f.backends.length, 1)
  assert.deepEqual(f.calls, [])
  f.Android.prototype.start = start
  await f.nativeMirrors.start(next)
  assert.deepEqual(f.calls, ['prepare'])
  assert.equal(f.backends.at(-1).target.connectionGeneration, 2)
})

test('an identity conflict or unplug retires the automatic session even after the device comes back', async t => {
  for (const inventory of [[], [phone, phone], [{ ...phone, ambiguousIdentity: true }],
    [{ ...phone, transientIdentity: true }], [{ ...phone, state: 'unauthorized' }]]) {
    const f = fixture(t)
    await f.automatic()
    await f.open()
    await f.discover(inventory)
    assert.equal(f.backends[0].closed, true)
    await assert.rejects(f.open(false), /unavailable/)
    await f.discover([phone])
    await f.discover([phone])
    assert.equal(f.info().state, 'disconnected')
    assert.equal(f.backends.length, 1)
    assert.deepEqual(f.calls, [])
    await f.open(false)
    assert.equal(f.info().state, 'running')
    assert.deepEqual(f.calls, ['prepare'])
  }
})

test('manual iOS startup and reconnect retain preparation and cannot be claimed by auto-start', async t => {
  const f = fixture(t)
  await f.nativeMirrors.start(phone)
  await f.open()
  await assert.rejects(f.automatic(), /unavailable/)
  await f.discover([])
  await f.discover([phone])
  assert.deepEqual(f.calls, ['prepare', 'prepare'])
  assert.equal(f.info().state, 'running')
})

test('explicit user repair of an existing-WDA mirror can switch back to managed setup', async t => {
  const f = fixture(t)
  await f.automatic()
  await f.open(false)
  assert.deepEqual(f.calls, [])
  await f.invoke('iosSetup', f.windows[0], { action: 'prepare' })
  assert.equal(f.backends[0].closed, true)
  assert.equal(f.info().state, 'disconnected')
  await f.discover([phone])
  assert.deepEqual(f.calls, ['setup:prepare'])
  await f.open(false)
  assert.equal(f.info().state, 'running')
  assert.equal(f.backends[1].preset, false)
  assert.deepEqual(f.calls, ['setup:prepare', 'prepare'])
})
