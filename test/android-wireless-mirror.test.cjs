// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')
const nativeWindow = require('./helpers/native-mirror-window.cjs')

const endpoint = '192.0.2.10:37547'
const usb = { platform: 'android', name: 'Phone', model: 'Pixel', transport: 'usb',
  state: 'ready', connectionId: 'serial', key: 'android:serial', androidAttachment: 4 }
const wifi = { ...usb, transport: 'network', transientIdentity: true, connectionId: endpoint,
  key: 'android:wireless:' + endpoint, androidAttachment: 7 }

function inventory(t) {
  const handlers = {}
  const f = nativeWindow()
  const owner = new AbortController()
  let wireless = [wifi]
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on(_, handler) {
      t.after(() => handler({ preventDefault() {} }))
    }, quit() {} } },
    'share/main/lib/util': { handleEvent(name, fn) { handlers[name] = fn } },
    '../ios-provisioning': { disposeIosSetup() {} },
    '../hdc': { deviceEvents: new EventEmitter(), getHarmonyTargetSnapshot: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    './android': {
      discoverAndroid: async () => {
        if (wireless instanceof Error) throw wireless
        return { targets: [usb], temporaryAndroid: wireless }
      },
      isCurrentTemporaryAndroid: async (key, attachment) => Array.isArray(wireless) &&
        wireless.some(row => row.key === key && row.androidAttachment === attachment),
    },
    '../../window/nativeMirror': f,
    '../../window/screencast': { listSessions: () => [], closeSession: () => false, dispose() {} },
  })
  api.init()
  return { ...f, api, handlers, update: rows => { wireless = rows }, owner,
    start: (attachment = 7) => api.openTemporaryAndroidMirror(owner, wifi.key, attachment) }
}

test('the workspace alone receives wireless targets, and start checks the selected attachment again', async t => {
  const { api, handlers, update, start, owner, windows } = inventory(t)
  assert.deepEqual(await api.getDevices(), { targets: [usb], errors: [] })
  assert.deepEqual((await handlers.getDevices()).temporaryAndroid, [wifi])
  assert.equal(api.getCurrentDevice(wifi.key), undefined)
  assert.equal(api.getMirrorPreferenceDevice(wifi.key), undefined)
  await assert.rejects(api.startSelected(wifi.key))
  await assert.rejects(handlers.getDeviceOverview(wifi.key))
  for (const invalid of [0, -1, 8, NaN, '7']) await assert.rejects(start(invalid))
  update([{ ...wifi, androidAttachment: 8 }])
  await assert.rejects(start())
  assert.equal(windows.length, 0)
  await handlers.getDevices()
  const pending = start(8)
  owner.abort()
  await assert.rejects(pending)
  assert.equal(windows.length, 0)
})

test('a disappearing, ambiguous, offline or replaced wireless endpoint retires only its old session', async t => {
  const { api, handlers, update, start, nativeMirrors, windows } = inventory(t)
  await handlers.getDevices()
  await api.startSelected(usb.key)
  for (const rows of [[], [wifi, wifi], [{ ...wifi, ambiguousIdentity: true }], [{ ...wifi, state: 'offline' }],
    [{ ...wifi, state: 'unauthorized' }], [{ ...wifi, androidAttachment: 8 }], new Error('server gone')]) {
    update([wifi])
    await handlers.getDevices()
    await start()
    await assert.rejects(start())
    assert.equal(nativeMirrors.list().length, 2)
    update(rows)
    await handlers.getDevices()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(windows.at(-1).isDestroyed(), true)
    assert.equal(windows[0].isDestroyed(), false)
    await assert.rejects(start())
    assert.deepEqual(Array.from(nativeMirrors.list(), s => s.deviceKey), [usb.key])
  }
  update([{ ...wifi, androidAttachment: 9 }])
  await handlers.getDevices()
  assert.equal(nativeMirrors.list().length, 1)
  await start(9)
  const session = nativeMirrors.list().find(s => s.temporaryAndroid)
  assert.equal(session.temporaryAndroid.attachment, 9)
  await handlers.stopMirrorSession(session.id)
  assert.equal(windows.at(-1).isDestroyed(), true)
  assert.equal(windows[0].isDestroyed(), false)
})

test('the instance number leads the window title even when the device model is long', async t => {
  const { nativeMirrors, windows, invoke } = nativeWindow()
  t.after(() => nativeMirrors.dispose())
  for (const serial of ['emulator-5554', 'emulator-5556']) {
    await nativeMirrors.start({ ...wifi, name: 'sdk_gphone64_x86_64', transport: 'emulator',
      key: 'android:emulator:' + serial, connectionId: serial })
    const info = await invoke('nativeMirrorInfo', windows.at(-1))
    assert.ok(info.target.mirrorTitle.startsWith(serial + ' · Android · AVD'))
    assert.equal(info.temporaryAndroid.transport, 'emulator')
  }
})

test('wireless windows allow manual input only and cannot reconnect, install, record or join layouts', async t => {
  const { nativeMirrors, windows, backends, invoke, recorder } = nativeWindow()
  t.after(() => nativeMirrors.dispose())
  nativeMirrors.setAutomationHooks(() => assert.fail('wireless window registered with automation'))
  recorder.observe = () => assert.fail('wireless input reached recording')
  await assert.rejects(nativeMirrors.start(wifi, false))
  await assert.rejects(nativeMirrors.start({ ...wifi, androidAttachment: undefined }))
  await nativeMirrors.start(wifi)
  const win = windows[0]
  const call = (name, ...args) => invoke(name, win, ...args)
  const info = await call('nativeMirrorInfo')
  assert.ok(info.target.mirrorTitle.includes(endpoint))
  assert.equal(info.temporaryAndroid.endpoint, endpoint)
  assert.equal(nativeMirrors.getWindows().length, 0)
  assert.equal(nativeMirrors.getSources().length, 0)
  assert.equal(nativeMirrors.getSources(8).length, 0)
  assert.equal(nativeMirrors.getSources(7)[0].window, win)
  await call('nativeMirrorOpen')
  const sender = win.mirrorView.webContents
  assert.throws(() => nativeMirrors.inputBackend(wifi.key))
  assert.throws(() => nativeMirrors.reportSource({ sender, senderFrame: sender.mainFrame }))
  for (const args of [['beginMirrorApkBatch'], ['androidQuality', 'detail'], ['androidAudio', true],
    ['androidRecording', 'start', false], ['nativeMirrorOpen'], ['nativeMirrorOpen', true]]) {
    await assert.rejects(call(...args))
  }
  const key = { type: 'key', keyCode: 4, display: { width: 720, height: 1280, rotation: 0, geometryEpoch: 1 } }
  backends[0].state('authorizing')
  assert.equal(nativeMirrors.getSources(7)[0].window, win)
  backends[0].state('connected')
  await call('nativeMirrorInput', key)
  assert.equal(backends[0].inputs.length, 1)
  backends[0].state('disconnected')
  assert.equal(nativeMirrors.getSources(7).length, 0)
  await assert.rejects(call('nativeMirrorInput', key))
  await assert.rejects(call('nativeMirrorOpen'))
  assert.equal(backends.length, 1)
  assert.equal(backends[0].inputs.length, 1)
})

test('workflow discovery binds emulators to their own alias without exposing raw Android or wireless rows', async t => {
  const { api, update, nativeMirrors, windows, invoke, backends } = inventory(t)
  const serial = 'emulator-5554'
  const key = 'android:emulator:' + serial
  const workflowKey = key + '@' + require('node:crypto').randomUUID()
  const row = { ...wifi, transport: 'emulator', connectionId: serial, key, workflowKey }
  update([wifi, row])
  const found = await api.getAutomationDevices()
  assert.deepEqual(found.targets, [usb])
  assert.deepEqual(found.workflowEmulators, [{ ...row, key: workflowKey, source: 'emulator' }])
  const [selected] = found.workflowEmulators
  assert.deepEqual(api.getCurrentAutomationDevice(workflowKey), selected)
  assert.equal(api.getCurrentAutomationDevice(key), undefined)
  assert.equal(api.getCurrentDevice(workflowKey), undefined)
  assert.equal(api.getMirrorPreferenceDevice(workflowKey), undefined)
  await assert.rejects(api.startSelected(workflowKey))
  await assert.rejects(nativeMirrors.start(row, false))
  const registrations = []
  nativeMirrors.setAutomationHooks(source => {
    registrations.push([source.target.key, source.target.androidAttachment, source.gui])
    return { inUse: () => true, hasGui: () => false, state() {}, closed() {} }
  })
  await nativeMirrors.start(selected, false)
  assert.deepEqual(registrations, [[workflowKey, 7, false]])
  const win = windows[0]
  assert.equal((await invoke('nativeMirrorInfo', win)).target.key, key)
  await invoke('nativeMirrorOpen', win)
  assert.equal(backends[0].target.key, key)
  assert.throws(() => nativeMirrors.inputBackend(key))
  assert.throws(() => nativeMirrors.inputBackend(key + '@' + require('node:crypto').randomUUID()))
  await nativeMirrors.inputBackend(workflowKey)({ type: 'key', keyCode: 4 }, new AbortController().signal)
  assert.equal(backends[0].inputs.length, 1)
  assert.equal(nativeMirrors.getWindows().length, 0)
  await assert.rejects(invoke('beginMirrorApkBatch', win))
  const replacement = { ...row, workflowKey: key + '@' + require('node:crypto').randomUUID(), androidAttachment: 10 }
  update([replacement, wifi])
  assert.equal((await api.getAutomationDevices()).workflowEmulators[0].key, replacement.workflowKey)
  assert.equal(api.getCurrentAutomationDevice(workflowKey), undefined)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(win.isDestroyed())
  for (const rows of [[row, row], [{ ...row, state: 'offline' }], [wifi], [{ ...row, workflowKey: key }]]) {
    update(rows)
    assert.equal((await api.getAutomationDevices()).workflowEmulators, undefined)
  }
})
