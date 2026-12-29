// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { createApk, createZip } = require('./fixtures/deployment-apk.cjs')
const { ProjectDeployment } = load('src/main/lib/deployment/deployment.ts')
const { readApkMetadata } = load('src/main/lib/deployment/apk.ts')
const ios = 'org.example.apple'
const android = 'org.example.android'
const gen = 13

test('the desktop picker filters APK, HAP and IPA for their own platforms without accepting caller paths', async () => {
  const choices = []
  const window = { isDestroyed: () => false }
  const { desktopDeployment } = load('src/main/lib/deployment/desktop.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => window },
      dialog: { async showOpenDialog(owner, options) {
        assert.equal(owner, window)
        assert.deepEqual(options.properties, ['openFile'])
        choices.push(options.filters)
        return { canceled: true, filePaths: [] }
      } },
    },
    '../devices': { getCurrentDevice: assert.fail },
    './android': { androidDeployment: { extension: '.apk' } },
    './harmony': { harmonyDeployment: { extension: '.hap' } },
    './ios': { iosDeployment: { extension: '.ipa' } },
    '../../../common/util': { t: key => key },
  })
  const deployment = desktopDeployment({})
  const apps = { check: { android, harmony: 'org.example.harmony', ios } }
  const targets = Object.keys(apps.check).map(platform => ({ key: 'sample-' + platform, platform }))
  for (const platform of Object.keys(apps.check)) {
    const { preview } = await deployment.handle({
      command: 'choose', project: { apps }, app: 'check', targets, platform, path: 'not-a-picker-path',
    })
    assert.deepEqual(preview.rows.map(r => r.status), ['missing', 'missing', 'missing'])
  }
  assert.deepEqual(choices, [
    [{ name: 'deployChooseApk', extensions: ['apk'] }],
    [{ name: 'deployChooseHap', extensions: ['hap'] }],
    [{ name: 'deployChooseIpa', extensions: ['ipa'] }],
  ])
})

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'project-ipa-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const files = { android: path.join(dir, 'check.apk'), ios: path.join(dir, 'check.ipa') }
  const { build } = await import('plist')
  const bytes = createZip([['Payload/Check.app/Info.plist', Buffer.from(build({
    CFBundleIdentifier: ios, CFBundleShortVersionString: '3.2', CFBundleVersion: '112',
  }))]])
  await fs.writeFile(files.android, createApk(android, '1.1'))
  await fs.writeFile(files.ios, bytes)
  const targets = [
    { key: 'ios:0123abcd', name: 'Phone', platform: 'ios', state: 'ready', transport: 'usb',
      connectionId: '0123abcd', connectionGeneration: gen },
    { key: 'android:pixel', name: 'Phone', platform: 'android', state: 'ready', transport: 'usb',
      connectionId: 'pixel', androidAttachment: 21 },
  ]
  const calls = [], writes = []
  const state = { generation: gen, bundleId: ios, version: '3.2', versionCode: '112', reserved: false }
  const { iosDeployment } = load('src/main/lib/deployment/ios.ts', {
    '../devices/ios-usbmux': {
      isCurrentIos: async (key, id) => key === targets[0].key && id === state.generation,
    },
    '../devices/ios-workspace-operations': {
      iosWorkspaceDevice(target) { assert.equal(target.transport, 'usb'); return target.connectionId },
      reserveIosWorkspaceMutation(key) {
        assert.equal(key, targets[0].key)
        assert.equal(state.reserved, false)
        if (state.busy) throw Error('busy')
        state.reserved = true
        return () => { state.reserved = false }
      },
      async runIosWorkspace(device, request, signal, onRow, hooks) {
        assert.equal(device(), '0123abcd')
        assert.equal(request.expectedDeviceId, gen)
        calls.push(request.op)
        if (request.op === 'apps') {
          assert.equal(request.bundleId, ios)
          if (state.readError) throw Error(state.readError)
          if (state.newApp && !writes.includes('ios')) return
          const row = { bundleId: state.bundleId, version: state.version, versionCode: state.versionCode }
          onRow(row)
          if (state.duplicate) onRow(row)
          state.afterRead?.()
          return
        }
        assert.equal(state.reserved, true)
        assert.equal(request.op, 'install')
        assert.notEqual(request.path, files.ios)
        assert.deepEqual(await fs.readFile(request.path), bytes)
        await state.beforeDispatch?.()
        hooks.onDispatch()
        writes.push('ios')
        if (state.writeError) throw Error(state.writeError)
      },
    },
  })
  const deployment = new ProjectDeployment({
    current: key => targets.find(t => t.key === key), choose: async platform => files[platform],
    adapters: { ios: iosDeployment, android: {
      extension: '.apk', read: readApkMetadata, inspect: async () => ({ user: '10' }),
      readInstalled: async () => ({ installed: { identifier: android, version: '1.1' } }),
      async install({ source, check, metadata }) {
        check()
        assert.equal(path.extname(source), '.apk')
        assert.equal(metadata.identifier, android)
        writes.push('android')
        return 'success'
      },
    } },
  })
  const choose = async (expected = ios) => {
    const initial = await deployment.handle({ command: 'choose', project: { apps: { check: {
      android, ios: expected,
    } } }, app: 'check', targets, platform: 'android' })
    return (await deployment.handle({ command: 'choose', platform: 'ios', id: initial.preview.id })).preview
  }
  const run = async id => {
    const response = await deployment.handle({ command: 'confirm', id })
    assert.equal(state.reserved, false)
    return response.preview.rows.map(row => row.status)
  }
  return { calls, writes, state, choose, run, deployment, phone: targets[0], iosDeployment }
}

test('project IPA preview can check trust before first install and pin USB through verification', async t => {
  const { choose, run, calls, writes, state } = await fixture(t)
  state.newApp = true
  const { id, rows } = await choose()
  assert.deepEqual(rows.map(r => [r.file, r.metadata.identifier]), [['check.ipa', ios], ['check.apk', android]])
  assert.deepEqual(calls, ['apps'])
  assert.deepEqual(writes, [])
  assert.deepEqual(await run(id), ['success', 'success'])
  assert.deepEqual(calls, ['apps', 'apps', 'install', 'apps', 'apps'])
  assert.deepEqual(writes, ['ios', 'android'])
})

test('project IPA readback preserves an old build and rejects ambiguous or unpinned evidence', async t => {
  const { iosDeployment, phone, state, choose, run, writes } = await fixture(t)
  const { id, rows } = await choose()
  const read = () => iosDeployment.readInstalled(phone, rows[0].metadata)
  assert.equal(rows[0].metadata.versionCode, '112')
  state.versionCode = '111'
  assert.deepEqual((await read()).installed, { identifier: ios, version: '3.2', versionCode: '111' })
  assert.deepEqual(writes, [])
  assert.deepEqual(await run(id), ['unknown', 'success'])
  delete state.versionCode
  assert.equal((await read()).installed.versionCode, undefined)
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success'])
  state.versionCode = '112'
  state.duplicate = true
  assert.equal((await read()).installed, undefined)
  state.duplicate = false
  state.afterRead = () => state.generation++
  await assert.rejects(read(), /disconnected/)
})

test('project IPA skips a mismatched ID, an untrusted device and a new USB generation', async t => {
  const { choose, run, calls, writes, state } = await fixture(t)
  assert.deepEqual(await run((await choose('org.example.other')).id), ['mismatch', 'success'])
  assert.deepEqual(calls, [])
  state.readError = 'trust-computer'
  const locked = await choose()
  assert.deepEqual(locked.rows.map(r => r.status), ['trust', 'ready'])
  assert.deepEqual(await run(locked.id), ['trust', 'success'])
  delete state.readError
  let preview = await choose()
  state.readError = 'device-locked'
  assert.deepEqual(await run(preview.id), ['trust', 'success'])
  delete state.readError
  preview = await choose()
  state.generation++
  assert.deepEqual(await run(preview.id), ['disconnected', 'success'])
  assert.deepEqual(writes, Array(4).fill('android'))
})

test('project IPA needs the previewed USB attachment before even reading app inventory', async t => {
  const { choose, run, calls, writes, phone } = await fixture(t)
  phone.transport = 'network'
  assert.deepEqual(await run((await choose()).id), ['disconnected', 'success'])
  phone.transport = 'usb'
  delete phone.connectionGeneration
  assert.deepEqual(await run((await choose()).id), ['disconnected', 'success'])
  assert.deepEqual(calls, [])
  assert.deepEqual(writes, ['android', 'android'])
})

test('project IPA distinguishes unavailable services and busy workspaces from lost USB evidence', async t => {
  const { choose, run, writes, state } = await fixture(t)
  state.readError = 'helper-unavailable'
  assert.deepEqual(await run((await choose()).id), ['unavailable', 'success'])
  delete state.readError
  const preview = await choose()
  state.readError = 'app-unavailable'
  assert.deepEqual(await run(preview.id), ['unavailable', 'success'])
  delete state.readError
  state.busy = true
  assert.deepEqual(await run((await choose()).id), ['busy', 'success'])
  state.busy = false
  state.afterRead = () => state.generation++
  assert.deepEqual(await run((await choose()).id), ['disconnected', 'success'])
  assert.deepEqual(writes, Array(4).fill('android'))
})

test('project IPA errors and unverified actual bundle ID never prevent the APK from running', async t => {
  const { choose, run, state } = await fixture(t)
  for (const [code, status] of [
    ['signature-invalid', 'signature'], ['disconnected', 'disconnected'],
    ['install-failed', 'rejected'], ['install-outcome-unknown', 'unknown'],
  ]) {
    state.writeError = code
    assert.deepEqual(await run((await choose()).id), [status, 'success'])
  }
  delete state.writeError
  state.bundleId = 'org.example.other'
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success'])
  state.bundleId = ios
  state.version = '3.1'
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success'])
  state.version = '3.2'
  state.duplicate = true
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success'])
})

test('project IPA cannot verify a positive lookup if USB changes during the final read', async t => {
  const { choose, run, state, writes } = await fixture(t)
  state.afterRead = () => { if (writes.includes('ios')) state.generation++ }
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success'])
  assert.deepEqual(writes, ['ios', 'android'])
})

test('project IPA cancellation during helper setup blocks dispatch and the pending APK', async t => {
  const { choose, run, state, writes, deployment } = await fixture(t)
  const { id } = await choose()
  state.beforeDispatch = () => deployment.handle({ command: 'cancel', id })
  assert.deepEqual(await run(id), ['cancelled', 'cancelled'])
  assert.deepEqual(writes, [])
})
