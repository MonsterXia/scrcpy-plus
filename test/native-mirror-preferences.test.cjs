// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const loadAutomation = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/native-mirror-window.cjs')

const android = (id, androidAttachment = 1) => ({ key: 'android:' + id, platform: 'android', connectionId: id,
  androidAttachment, name: 'Same model', transport: 'usb', state: 'ready' })
const iphone = (id, connectionGeneration = 1) => ({ key: 'ios:' + id, platform: 'ios', connectionId: id,
  connectionGeneration, name: 'Same model', transport: 'usb', state: 'ready' })

function application(t, store = new Map()) {
  const live = new Map()
  const preferences = loadAutomation('src/main/window/mirrorPreferences.ts', {
    '../lib/store': { getMirrorPreferenceStore: () => store },
  })
  preferences.initMirrorPreferences(key => live.get(key))
  const f = fixture({ preferences })
  t.after(() => f.nativeMirrors.dispose())
  async function open(device, screenshotsOnly = false) {
    live.set(device.key, device)
    await f.nativeMirrors.start(device, true, screenshotsOnly)
    const win = f.windows.at(-1)
    await f.invoke('nativeMirrorOpen', win)
    return win
  }
  const close = async win => f.nativeMirrors.stop((await f.invoke('nativeMirrorInfo', win)).id)
  return { ...f, live, open, close, saved: preferences.readMirrorPreference }
}

test('same-name Android tiles restore independent quality after restart and reset only the owner', async t => {
  const store = new Map()
  const first = application(t, store)
  const a = await first.open(android('one')), b = await first.open(android('two'))
  a.mirrorHost = b.mirrorHost = {}
  await first.invoke('androidQuality', a, 'smooth')
  await first.invoke('androidQuality', b, 'detail')
  await first.nativeMirrors.dispose()

  const next = application(t, store)
  const one = android('one', 3), two = android('two', 2)
  const right = await next.open(two), left = await next.open(one)
  assert.deepEqual(next.backends.map(backend => backend.preset), ['detail', 'smooth'])
  left.mirrorHost = right.mirrorHost = {}
  await next.invoke('resetMirrorPreference', left)
  assert.equal(next.backends.at(-1).preset, 'default')
  assert.equal(next.saved(one), undefined)
  assert.equal(next.saved(two), 'detail')
  assert.equal(next.backends[0].closed, false)
})

test('Android saves only a connected preset and ignores failed changes or a late connection from a replaced device', async t => {
  const f = application(t)
  const device = android('one')
  const win = await f.open(device)
  f.Android.prototype.start = async function(_frame, state) {
    if (this.preset === 'detail') throw Error('encoder unavailable')
    this.state = state
  }
  await f.invoke('androidQuality', win, 'smooth')
  assert.equal(f.saved(device), undefined)
  f.backends.at(-1).state('connected')
  assert.equal(f.saved(device), 'smooth')
  await assert.rejects(f.invoke('androidQuality', win, 'detail'), /connection failed/)
  assert.equal(f.saved(device), 'smooth')
  await f.invoke('androidQuality', win, 'default')
  const replacement = android('one', 2)
  f.live.set(device.key, replacement)
  f.backends.at(-1).state('connected')
  assert.equal(f.saved(replacement), 'smooth')
})

test('manually retrying a failed Android change persists only after the retry paints', async t => {
  const f = application(t)
  const device = android('retry')
  const win = await f.open(device)
  await f.invoke('androidQuality', win, 'detail')
  const original = f.Android.prototype.start
  f.Android.prototype.start = async function() { throw Error('busy') }
  await assert.rejects(f.invoke('androidQuality', win, 'smooth'), /connection failed/)
  assert.equal(f.saved(device), 'detail')
  f.Android.prototype.start = original
  await f.invoke('nativeMirrorOpen', win)
  assert.equal(f.backends.at(-1).preset, 'smooth')
  assert.equal(f.saved(device), 'smooth')
})

test('a conflicting Android uses temporary quality and the original can reset an unsupported saved preset', async t => {
  const f = application(t)
  const device = android('one')
  const win = await f.open(device)
  await f.invoke('androidQuality', win, 'smooth')
  await f.close(win)
  const conflict = await f.open({ ...android('one', 2), ambiguousIdentity: true })
  assert.equal(f.backends.at(-1).preset, 'default')
  await f.invoke('androidQuality', conflict, 'detail')
  assert.equal((await f.invoke('nativeMirrorInfo', conflict)).preferenceStatus, 'temporary')
  await f.close(conflict)

  const start = f.Android.prototype.start
  f.Android.prototype.start = async function(...args) {
    if (this.preset === 'smooth') throw Error('encoder unavailable')
    return start.apply(this, args)
  }
  const reconnected = android('one', 3)
  await assert.rejects(f.open(reconnected), /connection failed/)
  assert.equal(f.backends.at(-1).preset, 'smooth')
  const restored = f.windows.at(-1)
  assert.equal((await f.invoke('nativeMirrorInfo', restored)).quality.failure, 'startup')
  await f.invoke('resetMirrorPreference', restored)
  assert.equal(f.backends.at(-1).preset, 'default')
  assert.equal(f.saved(reconnected), undefined)
})

test('iPhone screenshot choice follows the original phone across restart and a new USB connection', async t => {
  const store = new Map()
  const first = application(t, store)
  const win = await first.open(iphone('01234567'))
  await first.invoke('nativeMirrorVideo', win, false)
  await first.nativeMirrors.dispose()

  const next = application(t, store)
  const phone = iphone('01234567', 2)
  const restored = await next.open(phone)
  assert.equal(next.backends[0].videoEnabled, undefined)
  assert.equal((await next.invoke('nativeMirrorInfo', restored)).videoMode, 'screenshot')
  await next.open(iphone('76543210'))
  assert.equal(next.backends[1].videoEnabled, true)
  await next.invoke('resetMirrorPreference', restored)
  assert.equal(next.backends[0].videoEnabled, true)
  assert.equal(next.saved(phone), undefined)
})

for (const stage of ['before opening', 'after failure', 'while preparing']) {
  test('an iPhone conflict ' + stage + ' cannot inherit the old screenshot mode', async t => {
    const f = application(t)
    const phone = iphone('01234567')
    const first = await f.open(phone)
    await f.invoke('nativeMirrorVideo', first, false)
    await f.close(first)
    await f.nativeMirrors.start(phone)
    const win = f.windows.at(-1)
    const original = f.Android.prototype.start
    const started = Promise.withResolvers(), resume = Promise.withResolvers()
    let opening
    if (stage === 'after failure') {
      f.Android.prototype.start = async () => { throw Error('busy') }
      await assert.rejects(f.invoke('nativeMirrorOpen', win), /connection failed/)
      f.Android.prototype.start = original
    }
    if (stage === 'while preparing') {
      f.Android.prototype.start = async function(...args) {
        started.resolve()
        await resume.promise
        return original.apply(this, args)
      }
      opening = f.invoke('nativeMirrorOpen', win)
      await started.promise
    }
    const live = { ...phone, connectionGeneration: stage === 'while preparing' ? 1 : 2, ambiguousIdentity: true }
    f.live.set(live.key, live)
    await f.nativeMirrors.reconcileIos([live])
    resume.resolve()
    await (opening ?? f.invoke('nativeMirrorOpen', win))
    const info = await f.invoke('nativeMirrorInfo', win)
    assert.equal(info.target.connectionGeneration, live.connectionGeneration)
    assert.equal(info.preferenceStatus, 'temporary')
    assert.equal(info.videoMode, 'video')
    assert.equal(f.backends.at(-1).videoEnabled, true)
  })
}

test('USB replacement during iPhone startup opens a fresh backend and publishes the restored mode', async t => {
  const f = application(t)
  const phone = iphone('01234567')
  const first = await f.open(phone)
  await f.invoke('nativeMirrorVideo', first, false)
  await f.close(first)

  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const generations = [], original = f.Android.prototype.start
  f.Android.prototype.start = async function(...args) {
    generations.push(this.target.connectionGeneration)
    started.resolve()
    await resume.promise
    return original.apply(this, args)
  }
  const opening = f.open({ ...iphone('01234567', 2), transientIdentity: true })
  await started.promise
  const replacement = iphone('01234567', 3)
  f.live.set(phone.key, replacement)
  await f.nativeMirrors.reconcileIos([replacement])
  resume.resolve()
  const win = await opening
  await f.nativeMirrors.reconcileIos([replacement])
  const info = await f.invoke('nativeMirrorInfo', win)
  assert.deepEqual(generations, [2, 3])
  assert.equal(f.backends[1].closed, true)
  assert.equal(f.backends[1].videoEnabled, undefined)
  assert.equal(f.backends[2].videoEnabled, undefined)
  assert.equal(info.target.connectionGeneration, 3)
  assert.equal(info.videoMode, 'screenshot')
  assert.equal(info.preferenceStatus, undefined)
  const state = win.frames.filter(([name]) => name === 'nativeMirrorState').at(-1)[1]
  assert.equal(state.state, 'running')
  assert.equal(state.videoMode, 'screenshot')
  assert.equal(state.preferenceStatus, undefined)
})

test('an open iPhone window rechecks the USB generation and ignores a transient replacement', async t => {
  const f = application(t)
  const phone = iphone('01234567')
  const win = await f.open(phone)
  await f.invoke('nativeMirrorVideo', win, false)

  const transient = { ...phone, connectionGeneration: 2, transientIdentity: true }
  f.live.set(phone.key, transient)
  await f.nativeMirrors.reconcileIos([transient])
  assert.equal(f.backends[0].closed, true)
  assert.equal(f.backends[1].videoEnabled, true)
  assert.equal((await f.invoke('nativeMirrorInfo', win)).preferenceStatus, 'temporary')
  await f.invoke('resetMirrorPreference', win)

  f.live.clear()
  await f.nativeMirrors.reconcileIos([])
  const reconnected = { ...phone, connectionGeneration: 3 }
  f.live.set(phone.key, reconnected)
  await f.nativeMirrors.reconcileIos([reconnected])
  assert.equal(f.nativeMirrors.iosDiagnosticSession(phone.key, 3).videoMode, 'screenshot')
  await f.invoke('nativeMirrorVideo', win, true)
  assert.equal(f.saved(reconnected), 'video')
})

test('explicit iPhone screenshot launch and decoder fallback leave the saved video choice intact', async t => {
  const f = application(t)
  const phone = iphone('01234567')
  const win = await f.open(phone, true)
  await f.invoke('nativeMirrorVideo', win, true)
  assert.equal(f.saved(phone), 'video')
  await f.invoke('nativeMirrorVideo', win, false, 'decode-error')
  assert.equal((await f.invoke('nativeMirrorInfo', win)).videoMode, 'video-error')
  assert.equal(f.saved(phone), 'video')
  await f.close(win)

  const explicit = await f.open(phone, true)
  assert.equal(f.backends.at(-1).videoEnabled, undefined)
  assert.equal(f.saved(phone), 'video')
  await f.close(explicit)
  await f.open(phone)
  assert.equal(f.backends.at(-1).videoEnabled, true)
})
