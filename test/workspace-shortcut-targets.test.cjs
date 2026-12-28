// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

const phone = { key: 'android:twin', platform: 'android', connectionId: 'twin', state: 'ready',
  transport: 'usb', androidAttachment: 6, name: 'Lab' }
const harmony = { key: 'testABC', platform: 'harmony', state: 'ready', connectionGeneration: 7, name: 'Lab' }
const iphone = { key: 'ios:abcd1234', platform: 'ios', connectionId: 'abcd1234', state: 'ready',
  transport: 'usb', connectionGeneration: 13, name: 'Lab' }
const pkg = 'org.example.notes'

function fixture(target = phone, kind = 'mirror') {
  const binding = { chord: 'Ctrl+Shift+1', deviceLabel: target.name, deviceId: target.platform + '/' + target.key, kind }
  if (kind === 'app') {
    binding.bundleId = pkg
    if (target.platform === 'android') binding.androidUserId = '12'
  }
  const favorite = 'appFavorites/' + JSON.stringify([target.platform, target.key, binding.androidUserId ?? null])
  const storage = new Map([['workspaceShortcuts', [binding]], [favorite, [pkg]]])
  const controller = new AbortController()
  const writes = []
  const state = {
    current: target, targets: [target], errors: [], sessions: [], appId: pkg, releases: 0,
    async discover() {}, async beforeWrite() {}, async usb() { return true },
  }
  let handler
  const api = load('src/main/window/workspaceShortcuts.ts', {
    '../lib/hdc/toolDocument': {
      registerHarmonyToolHandler(channel, fn) { assert.equal(channel, 'runWorkspaceShortcut'); handler = fn },
    },
    '../lib/store': { getMainStore: () => storage },
    '../lib/devices': {
      getCurrentDevice: key => state.current?.key === key ? state.current : undefined,
      getDevices: async () => { await state.discover(); return { targets: state.targets, errors: state.errors } },
      mirrorSessions: { list: () => state.sessions },
      startSelected: key => writes.push(['mirror', key]),
    },
    './screencast': { listSessions: () => [] },
    '../lib/devices/androidApps': {
      async androidStartFavorite(scope, name, user, check) {
        await state.beforeWrite()
        check()
        writes.push(['android', scope, name, user])
      },
    },
    '../lib/hdc/bundle': {
      async startHarmonyFavorite(key, name, generation, check) {
        await state.beforeWrite()
        check()
        writes.push(['harmony', key, name, generation])
      },
    },
    '../lib/devices/ios-usbmux': { isCurrentIos: (key, generation) => state.usb(key, generation) },
    '../lib/devices/ios-workspace-operations': {
      iosBundleId: id => id,
      iosWorkspaceDevice: target => target.connectionId,
      reserveIosWorkspaceMutation: () => () => { state.releases++ },
      async runIosWorkspace(device, input, signal, row) {
        if (input.op === 'apps') return row({ bundleId: state.appId })
        await state.beforeWrite()
        writes.push([input.op, device(), input.bundleId])
      },
    },
  })
  api.registerWorkspaceShortcuts()
  const run = (input = binding, device = target) => handler({ signal: controller.signal }, input, device)
  return { state, binding, controller, storage, favorite, writes, run }
}

test('workspace shortcuts never substitute a namesake, ambiguous or unconfirmed connection', async () => {
  for (const targets of [[], [harmony], [phone, phone], [{ ...phone, ambiguousIdentity: true }],
    [{ ...phone, transientIdentity: true }], [{ ...phone, state: 'unauthorized' }],
    [{ ...phone, androidAttachment: 7 }], [{ ...phone, androidAttachment: undefined }]]) {
    const f = fixture()
    f.state.targets = targets
    assert.equal(await f.run(), 'unavailable')
    assert.deepEqual(f.writes, [])
  }
  const f = fixture()
  f.state.errors = ['android']
  assert.equal(await f.run(), 'unavailable')
  f.state.errors = []
  f.state.sessions = [{ deviceKey: phone.key, platform: 'android', state: 'stopping' }]
  assert.equal(await f.run(), 'unavailable')
  assert.deepEqual(f.writes, [])
})

test('a held shortcut cannot open two mirrors and a cleared binding cannot run late', async () => {
  const f = fixture()
  const gate = Promise.withResolvers()
  f.state.discover = () => gate.promise
  const first = f.run()
  assert.equal(await f.run(), 'busy')
  gate.resolve()
  assert.equal(await first, 'started')
  f.state.discover = () => f.storage.delete('workspaceShortcuts')
  assert.equal(await f.run(), 'unavailable')
  assert.deepEqual(f.writes, [['mirror', phone.key]])
})

test('application actions require the saved chord, exact favorite, original attachment and Android user', async () => {
  const f = fixture(phone, 'app')
  assert.equal(await f.run({ ...f.binding, androidUserId: '2' }), 'unavailable')
  assert.equal(await f.run({ ...f.binding, bundleId: pkg + '.beta' }), 'unavailable')
  assert.equal(await f.run({ ...f.binding, chord: 'Ctrl+K' }), 'unavailable')
  assert.equal(await f.run(), 'started')
  f.state.beforeWrite = () => f.storage.delete(f.favorite)
  assert.equal(await f.run(), 'unavailable')
  assert.deepEqual(f.writes, [['android', { key: phone.key, androidAttachment: 6 }, pkg, '12']])
})

test('HarmonyOS shortcuts reject navigation or a changed generation before dispatch', async () => {
  const f = fixture(harmony, 'app')
  assert.equal(await f.run(), 'started')
  f.state.beforeWrite = () => { f.state.current = { ...harmony, connectionGeneration: 8 } }
  assert.equal(await f.run(), 'unavailable')
  f.state.current = harmony
  f.state.beforeWrite = () => f.controller.abort()
  assert.equal(await f.run(), 'unavailable')
  assert.deepEqual(f.writes, [['harmony', harmony.key, pkg, 7]])
})

test('iPhone shortcuts recheck the bundle, USB generation and helper owner and release reservations', async () => {
  const f = fixture(iphone, 'app')
  assert.equal(await f.run(), 'started')
  f.state.appId = pkg + '.beta'
  assert.equal(await f.run(), 'unavailable')
  f.state.appId = pkg
  f.state.usb = () => false
  assert.equal(await f.run(), 'unavailable')
  f.state.usb = () => true
  f.state.beforeWrite = () => { f.state.current = undefined }
  assert.equal(await f.run(), 'unavailable')
  assert.equal(f.state.releases, 4)
  assert.deepEqual(f.writes, [['launch', iphone.connectionId, pkg]])
})
