// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')

const bundle = 'com.example.notes'
const url = 'https://example.test/page?token=fixture-only'
const marker = 'Details'
const expected = { receipt: 'accepted', state: 'matched', foreground: bundle }
const targets = {
  android: { key: 'android:fixture', connectionId: 'fixture', androidAttachment: 8 },
  harmony: { key: 'harmonyFixture', connectionId: 'harmonyFixture', connectionGeneration: 8 },
  ios: { key: 'ios:01234567', connectionId: '01234567', connectionGeneration: 8 },
}

function fixture(platform) {
  const target = { ...targets[platform], platform, name: 'Fixture', state: 'ready', transport: 'usb' }
  const key = target.key
  const state = {
    current: { ...target }, app: bundle, user: '12', wda: 'owned', mode: '-U, --uri\n-A, --action',
    leases: [], writes: 0, opens: 0, verified: 0,
  }
  const nativeMirrors = {
    setAutomationHooks() {},
    start() { state.opens++; throw Error('unexpected provisioning') },
    ownsIosSession(device, runner, id) {
      return device.connectionGeneration === 8 && runner === 'runner-0123' && id === 'owned' && state.wda === id
    },
    async iosWorkspaceLink(_target, request, _signal, beforeDispatch, accepted) {
      assert.equal(request.url, url)
      state.beforeWrite?.()
      beforeDispatch()
      state.writes++
      accepted()
      return expected
    },
  }
  const getCurrentDevice = device => device === key ? state.current : undefined
  const getDevices = async () => ({ targets: [state.current], errors: [] })
  const { createAutomationRuntime } = load('src/main/automation/runtime.ts', {
    electron: { ipcMain: { handle() {} } },
    '../window/mergedMirrors': {}, '../window/main': {},
    '../window/nativeMirror': { nativeMirrors }, '../../window/nativeMirror': { nativeMirrors },
    '../window/screencast': { setAutomationHooks() {} },
    '../lib/devices': {
      getCurrentDevice, getDevices,
      getCurrentAutomationDevice: getCurrentDevice, getAutomationDevices: getDevices,
    },
    './adapters/iosTools': { createIosTools: () => ({ tools: {} }) },
    './adapters/webTools': { harmonyWebTools: {} },
    './adapters/usbPorts': { createUsbPorts: () => ({ tools: {} }) },
    './adapters/androidTools': { androidTools: {} },
    '../lib/hdc': {}, '../lib/hdc/port': {}, '../lib/hdc/hilog': {}, '../lib/hdc/uitest': {},
    '../lib/hdc/base': {}, '../lib/hdc/bundle': {}, '../lib/hdc/screencastInput': {},
    '../lib/hdc/captureSessions': { setCaptureInputGate() {} },
    './android': {
      AndroidConnectionChanged: class extends Error {},
      async withAndroidAdb(binding, work) {
        state.leases.push(binding)
        return work({}, {
          generation: 120 + state.leases.length, matchesAttachment: id => id === 8,
          assertCurrent() {}, async verifyAttachment() { state.verified++; state.beforeWrite?.() },
        })
      },
    },
    './androidAppMetadata': {},
    './androidShell': { async readAndroidShell(_adb, command) {
      if (command.startsWith('am get-current-user;')) return state.user + '\nSCRCPY_EXIT:0'
      if (command.startsWith('pm list packages --user 12 ')) return 'package:' + state.app + '\nSCRCPY_EXIT:0'
      assert.ok(command.startsWith('am start -W --user 12 ') && command.includes(url))
      state.writes++
      return 'Starting: Intent\nStatus: ok\nComplete\nSCRCPY_EXIT:0'
    } },
    './androidInspection': {
      resumedActivity: async () => ({ user: '12', name: bundle, token: 't1', component: '.Main' }),
      androidDumpLayout: async () => `<hierarchy><node package="${bundle}" enabled="true" bounds="[0,0][10,10]" text="Details"/></hierarchy>`,
    },
    './base': { HdcConnectionChanged: class extends Error {}, bindHdcRoute(device, generation, dispatch) {
      assert.equal(device, key)
      assert.equal(generation, 8)
      return {
        signal: new AbortController().signal, assertCurrent() {},
        async shell(command, _signal, sensitive) {
          if (command === 'aa start -h') return state.mode
          if (command.startsWith('bm dump -a')) return 'ID:\n' + state.app + '\nSCRCPY_APP_EXIT:0'
          if (command === 'aa dump -a') return `process name [${bundle}]\npid #12\nstate #FOREGROUND`
          assert.ok(command.startsWith('aa start -A ohos.want.action.viewData -U ') && command.includes(url))
          assert.equal(sensitive, true)
          state.beforeWrite?.()
          dispatch()
          state.writes++
          if (state.reply) return state.reply()
          return 'start ability successfully.\nSCRCPY_LINK_EXIT:0'
        },
      }
    } },
    './uitest': { dumpWindowHierarchy: async () => `<Text bundleName="${bundle}" bounds="[0,0][10,10]" text="Details"/>` },
    './ios-wda': { WdaClient: class {
      async request(method, path) {
        assert.deepEqual([method, path], ['GET', '/status'])
        return { sessionId: state.wda, value: { ready: true, scrcpyPlusRunnerId: 'runner-0123', scrcpyPlusProtocolVersion: 1 } }
      }
    } },
    './ios-usbmux': { isCurrentIos: async (device, generation) => device === key && generation === 8 },
    './ios-workspace-operations': {
      iosWorkspaceDevice: device => device.connectionId,
      reserveIosWorkspaceMutation: () => () => {},
      async runIosWorkspace(device, operation, _signal, row) {
        assert.equal(device(), target.connectionId)
        assert.deepEqual(operation, { op: 'apps' })
        row({ bundleId: state.app })
      },
    },
  })
  const service = createAutomationRuntime('fixture', 'test')
  const { controller } = service
  const base = { device: key, bundle, platform }
  const call = (operation, params, changes) => {
    const c = { clientId: 'runner', clientRole: 'workflow', deadline: Date.now() + 10000,
      signal: new AbortController().signal, ...changes }
    return service.dispatch({ apiVersion: 1, requestId: 'fixture', clientId: c.clientId, operation, params }, c)
  }
  const attach = () => {
    controller.attach({ target, gui: true, window: { webContents: new EventEmitter(), isDestroyed: () => false } })
    controller.sessions.setState(controller.sessions.forDevice(key), 'running')
  }
  return {
    state, attach, service,
    start: () => call('sessions.start', { device: key, existingOnly: true }),
    release: lease => call('sessions.release', { lease }),
    check: (patch, changes) => call('apps.link-check', { ...base, web: true, ...patch }, changes),
    open: (patch, changes) => call('apps.link', { ...base, url, marker, connectionGeneration: 8,
      ...(platform === 'android' && { androidUserId: '12' }), ...patch }, changes),
  }
}

for (const platform of Object.keys(targets)) {
  test(`${platform} workflow links validate installation, lease, platform and the final connection before one write`, async () => {
    const f = fixture(platform)
    const { state } = f
    f.attach()
    assert.equal((await f.check({}, { clientRole: 'persistent' })).error.code, 'UNAUTHORIZED')
    assert.deepEqual((await f.check({ platform: platform === 'android' ? 'ios' : 'android' })).data, { available: false })
    state.app += '.other'
    assert.deepEqual((await f.check()).data, { available: false })
    state.app = bundle
    assert.deepEqual((await f.check()).data, {
      available: true, connectionGeneration: 8, ...(platform === 'android' && { androidUserId: '12' }),
    })
    assert.equal((await f.open()).ok, false)
    const lease = (await f.start()).data.leaseId
    assert.equal((await f.open({}, { clientRole: 'interactive' })).error.code, 'UNAUTHORIZED')
    assert.equal((await f.open({}, { clientId: 'other' })).ok, false)
    assert.equal((await f.open({ connectionGeneration: 9 })).data.receipt, 'unsent')
    state.beforeWrite = () => { state.current[platform === 'android' ? 'androidAttachment' : 'connectionGeneration']++ }
    assert.equal((await f.open()).data.receipt, 'unsent')
    state.current[platform === 'android' ? 'androidAttachment' : 'connectionGeneration'] = 8
    if (platform === 'android') {
      state.beforeWrite = () => { state.user = '0' }
      assert.equal((await f.open()).data.receipt, 'unsent')
      state.user = '12'
    }
    state.beforeWrite = undefined
    assert.equal(state.writes, 0)
    assert.deepEqual((await f.open()).data, expected)
    assert.equal(state.writes, 1)
    if (platform === 'android') {
      assert.equal(state.verified, 3)
      for (const binding of state.leases) assert.deepEqual(binding, { key: targets.android.key, androidAttachment: 8 })
    }
    assert.doesNotMatch(JSON.stringify(f.service.activity), /fixture-only|example\.test|Details/)
    assert.equal((await f.release(lease)).ok, true)
  })
}

test('iOS needs an already running mirror with its own WDA session, never automatic preparation', async () => {
  const f = fixture('ios')
  assert.deepEqual((await f.check()).data, { available: false })
  assert.equal((await f.start()).error.code, 'UNAVAILABLE')
  assert.equal(f.state.opens, 0)
  f.attach()
  const lease = (await f.start()).data.leaseId
  for (const session of [null, 'foreign']) {
    f.state.wda = session
    assert.deepEqual((await f.check()).data, { available: false })
    assert.equal((await f.open()).data.receipt, 'unsent')
  }
  assert.equal(f.state.writes, 0)
  assert.equal((await f.release(lease)).ok, true)
})

test('URI-only HDC excludes web links at preflight and cancellation before dispatch blocks the write', async () => {
  const f = fixture('harmony')
  f.state.mode = '-U, --uri'
  assert.deepEqual((await f.check()).data, { available: false })
  assert.equal((await f.check({ web: false })).data.available, true)
  f.state.mode += '\n-A, --action'
  f.attach()
  const lease = (await f.start()).data.leaseId
  const cancel = new AbortController()
  f.state.beforeWrite = () => cancel.abort()
  assert.equal((await f.open({}, { signal: cancel.signal })).data.receipt, 'unsent')
  assert.equal(f.state.writes, 0)
  assert.equal((await f.release(lease)).ok, true)
})

test('unknown dispatch stops queued input on its lease but cleanup and a new lease still work', async () => {
  const f = fixture('harmony')
  f.attach()
  const lease = (await f.start()).data.leaseId
  const pending = Promise.withResolvers(), sent = Promise.withResolvers()
  f.state.reply = () => { sent.resolve(); return pending.promise }
  const first = f.open()
  await sent.promise
  const queued = f.open()
  pending.reject(Error(url))
  assert.deepEqual((await first).data, { receipt: 'unknown', state: 'unavailable', foreground: undefined })
  assert.equal((await queued).ok, false)
  assert.equal(f.state.writes, 1)
  assert.equal((await f.release(lease)).ok, true)
  f.state.reply = undefined
  const second = (await f.start()).data.leaseId
  assert.notEqual(second, lease)
  assert.deepEqual((await f.open()).data, expected)
  assert.equal((await f.release(second)).ok, true)
})

test('an obsolete response cannot cancel a replacement lease for the same workflow client', async () => {
  const f = fixture('harmony')
  f.attach()
  const first = (await f.start()).data
  const { sessions } = f.service.controller
  const { inputSignal } = sessions.requireLease(first.sessionId, 'runner')
  assert.equal((await f.release(first.leaseId)).ok, true)
  const second = (await f.start()).data.leaseId
  sessions.unconfirmedLink(first.deviceKey, inputSignal)
  assert.deepEqual((await f.open()).data, expected)
  assert.equal((await f.release(second)).ok, true)
})
