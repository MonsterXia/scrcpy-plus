const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

const context = (signal = new AbortController().signal) => ({ clientId: 'test', deadline: Date.now() + 2000, signal })
const target = { key: 'android:test', platform: 'android', state: 'ready', transport: 'usb' }

function androidHandlers(overrides = {}) {
  const { androidTools } = load('src/main/automation/adapters/androidTools.ts', {
    '../../lib/devices/android': {},
    '../../lib/devices/androidApps': { packageArgument: value => value },
    '../../lib/devices/androidInspection': {},
    '../../lib/devices/androidWebviews': {},
    '../../lib/hdc/webviewInspection': {},
    ...overrides,
  })
  return androidTools
}

test('advertised Android workspace operations match registered handlers and offline devices reject workspace reads', async () => {
  const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
  const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
  const android = androidHandlers()
  const offline = { ...target, key: 'android:offline', state: 'offline' }
  const ios = { key: 'ios:usb-test', platform: 'ios', transport: 'usb', state: 'ready' }
  const receiver = { ...ios, key: 'ios:airplay-receiver', transport: 'receiver', state: 'waiting' }
  const handlers = createDeviceToolHandlers({
    discover: async () => ({ targets: [target, offline, ios, receiver], errors: [] }),
  }, android, { 'overview.get': async (_p, _c, device) => device.key })
  const enabled = new Set(Object.keys(handlers))
  const caps = deviceCapabilities(target, enabled)
  assert.deepEqual(Object.keys(caps).filter(k => caps[k].supported).sort(), Object.keys(android).sort())
  assert.equal(deviceCapabilities(offline, enabled, true)['apps.list'].available, false)
  assert.equal(deviceCapabilities(receiver, enabled, true)['overview.get'].supported, false)
  assert.equal(await handlers['overview.get']({ device: ios.key }, context()), ios.key)
  for (const [name, device, code] of [['overview.get', receiver, 'UNSUPPORTED'], ['apps.list', ios, 'UNSUPPORTED'], ['apps.list', offline, 'UNAVAILABLE']]) {
    await assert.rejects(handlers[name]({ device: device.key }, context()), { code })
  }
})

test('Android app operations pin the user from preflight through the actual package command', async () => {
  const { parseRequest } = load('src/common/automation/protocol.ts')
  const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
  const adb = { withAndroidAdb: async (_key, run) => run({}) }
  const commands = []
  const apps = load('src/main/lib/devices/androidApps.ts', {
    './android': adb, './androidAppMetadata': {},
    './androidShell': { async readAndroidShell(_adb, command) {
      commands.push(command.split(';')[0])
      if (command.startsWith('am get-current-user;')) return '11\nSCRCPY_EXIT:0\n'
      if (command.startsWith('pm help;')) return '  clear [--user USER_ID] [--cache-only] PACKAGE\nSCRCPY_EXIT:0\n'
      return 'Success\nSCRCPY_EXIT:0\n'
    } },
  })
  const attempts = []
  const tools = androidHandlers({
    '../../lib/devices/androidApps': apps,
    './installSource': { async withInstallationSource(file, _context, install) {
      await install(file)
      return { cleanupConfirmed: true }
    } },
    '../../lib/devices/android': { async installAndroidApk(key, path, _dispatch, _signal, user) {
      attempts.push({ key, path, user })
      if (user !== '11') throw Error('Active Android user changed')
    } },
  })
  const device = target.key, bundle = 'io.scrcpyplus.verify.android'
  const request = (operation, args, androidUserId) => parseRequest({ apiVersion: 1, clientId: 'test',
    requestId: 'test', operation, params: { device, ...args, androidUserId } }).params
  for (const [operation, args] of Object.entries({
    'apps.list': {}, 'apps.info': { bundle }, 'apps.start': { bundle, ability: bundle + '/.MainActivity' },
    'apps.stop': { bundle }, 'apps.clear-data': { bundle }, 'apps.clear-cache': { bundle },
    'apps.uninstall': { bundle },
  })) {
    await assert.rejects(tools[operation](request(operation, args, 0), context(), target), /user changed/)
  }
  assert.ok(commands.every(cmd => ['pm help', 'am get-current-user'].includes(cmd)))
  const install = user => tools['apps.install'](request('apps.install', { path: 'fixture.apk' }, user), context(), target)
  await assert.rejects(install(0), /user changed/)
  assert.equal((await install(11)).completed, true)
  assert.deepEqual(attempts, ['0', '11'].map(user => ({ key: device, path: 'fixture.apk', user })))
  for (const bad of [-1, 1.5, '0', 2147483648]) {
    assert.throws(() => request('apps.clear-data', { bundle }, bad), { code: 'INVALID_ARGUMENT' })
  }
  const handlers = createDeviceToolHandlers({
    discover: async () => ({ targets: [{ ...target, platform: 'harmony' }], errors: [] }),
  }, tools)
  await assert.rejects(handlers['apps.clear-data']({ device, bundle, androidUserId: 0 }, context()),
    { code: 'INVALID_ARGUMENT' })
})

test('Android app launch passes the selected attachment to ADB and checks the workflow before writing', async () => {
  const targets = load('src/main/lib/devices/androidTarget.ts')
  const selected = { ...target, androidAttachment: 73 }
  const writes = []
  let connected = true
  const tools = androidHandlers({
    '../../lib/devices/androidTarget': targets,
    '../../lib/devices/androidApps': {
      packageArgument: value => value, isActivity: () => true, AndroidCacheUnsupportedError: class extends Error {},
      async androidStartBundle(device, app, _activity, beforeWrite, user) {
        assert.deepEqual(device, { key: selected.key, androidAttachment: 73 })
        if (!connected) throw new targets.AndroidConnectionChanged()
        beforeWrite()
        writes.push([app, user])
      },
    },
  })
  const app = { bundle: 'org.example', ability: 'org.example/.Main', androidUserId: 11 }
  const launch = checkWorkflowTarget => tools['apps.start'](app, { ...context(), checkWorkflowTarget }, selected)
  await launch(() => {})
  await assert.rejects(launch(() => { throw Error('late conflict') }), /late conflict/)
  connected = false
  await assert.rejects(launch(() => {}), { code: 'NOT_FOUND', outcome: 'not-started' })
  assert.deepEqual(writes, [['org.example', '11']])
})

test('Android app writes recheck cancellation immediately before device dispatch', async () => {
  let unblock, ready, writes = 0
  const started = new Promise(resolve => { ready = resolve })
  const gate = new Promise(resolve => { unblock = resolve })
  const android = androidHandlers({
    '../../lib/devices/androidApps': {
      packageArgument: value => value,
      AndroidCacheUnsupportedError: class extends Error {},
      androidStopBundle: async (_key, _name, beforeWrite) => {
        ready()
        await gate
        beforeWrite()
        writes++
        throw Error('lost acknowledgement')
      },
    },
  })
  const abort = new AbortController()
  const params = { bundle: 'example.app' }
  const result = android['apps.stop'](params, context(abort.signal), target)
  await started
  abort.abort()
  await assert.rejects(result, { code: 'CANCELLED', outcome: 'not-started' })
  unblock()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(writes, 0)
  await assert.rejects(android['apps.stop'](params, context(), target), { code: 'OUTCOME_UNKNOWN', outcome: 'unknown' })
  assert.equal(writes, 1)
})

test('apps.info keeps its v1 launch field while desktop metadata uses launchEntry', async () => {
  const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
  const harmony = { ...target, key: 'harmony', platform: 'harmony' }
  const bundle = 'org.example'
  const app = { bundleName: bundle, label: 'Example' }
  const android = androidHandlers({
    '../../lib/devices/androidApps': {
      packageArgument: value => value,
      androidGetBundleInfos: async () => [{ ...app, launchEntry: bundle + '/.Main' }],
    },
  })
  const handlers = createDeviceToolHandlers({
    discover: async () => ({ targets: [target, harmony], errors: [] }),
    bindRoute: () => ({ signal: new AbortController().signal, assertCurrent() {} }),
    appsInfo: async () => [{ ...app, launchEntry: 'EntryAbility' }],
  }, android)
  for (const [device, mainAbility] of [[target.key, bundle + '/.Main'], [harmony.key, 'EntryAbility']]) {
    assert.deepEqual(await handlers['apps.info']({ device, bundle }, context()), { ...app, mainAbility })
  }
})

test('apps.info propagates client cancellation and the request deadline to the device reader', async () => {
  for (const expires of [false, true]) {
    const started = Promise.withResolvers(), stopped = Promise.withResolvers()
    const android = androidHandlers({
      '../../lib/devices/androidApps': {
        packageArgument: value => value,
        async androidGetBundleInfos(key, packages, signal) {
          assert.equal(key, target.key)
          assert.deepEqual(packages, ['example.app'])
          started.resolve()
          await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
          stopped.resolve()
          throw signal.reason
        },
      },
    })
    const abort = new AbortController()
    const c = context(abort.signal)
    if (expires) c.deadline = Date.now() + 40
    const result = android['apps.info']({ bundle: 'example.app' }, c, target)
    await started.promise
    if (!expires) abort.abort()
    await assert.rejects(result, { code: expires ? 'TIMEOUT' : 'CANCELLED' })
    await stopped.promise
  }
})

test('APK cancellation reports whether pm install was dispatched and removes its staged file', async t => {
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const { tmpdir } = require('node:os')
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'scrcpy-plus-install-test-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const source = path.join(dir, 'test.apk')
  await fs.writeFile(source, Buffer.from([0x50, 0x4b, 3, 4]))
  for (const sent of [false, true]) {
    const abort = new AbortController()
    const started = Promise.withResolvers()
    const android = androidHandlers({
      '../../lib/devices/androidApps': { AndroidCacheUnsupportedError: class extends Error {} },
      '../../lib/devices/android': {
        async installAndroidApk(key, staged, dispatch, signal) {
          assert.equal(key, target.key)
          if (sent) dispatch()
          started.resolve(staged)
          return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        },
      },
    })
    const result = android['apps.install']({ path: source }, context(abort.signal), target)
    const staged = await started.promise
    abort.abort()
    await assert.rejects(result, { code: 'CANCELLED', outcome: sent ? 'unknown' : 'not-started' })
    // The client can finish before request-owned cleanup.
    await require('node:timers/promises').setImmediate()
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 1000
      const check = () => fs.stat(staged).then(() => {
        if (Date.now() >= deadline) reject(new Error('staged file was retained'))
        else setTimeout(check, 5)
      }, error => error.code === 'ENOENT' ? resolve() : reject(error))
      check()
    })
  }
})

test('Android WebView enumeration checks foreground PID and snapshot carries no frame reference', async () => {
  const calls = []
  let pid = 0
  const android = androidHandlers({
    '../../lib/devices/androidInspection': {
      androidGetTopBundle: async () => ({ pid }),
      captureAndroidPng: async () => Buffer.from('png fixture'),
    },
    '../../lib/devices/androidWebviews': {
      androidGetWebviews: async (key, pid) => { calls.push([key, pid]); return [{ id: 'page' }] },
    },
  })
  assert.deepEqual(await android['webviews.list']({}, context(), target), [])
  pid = 23
  assert.deepEqual(await android['webviews.list']({}, context(), target), [{ id: 'page' }])
  assert.deepEqual(calls, [[target.key, pid]])
  const image = await android['screen.snapshot']({}, context(), target)
  assert.equal(image.artifact.mimeType, 'image/png')
  assert.equal(image.frame, undefined)
  assert.equal(image.bytes.toString(), 'png fixture')
})

test('finite Logcat captures enforce duration and byte limits, and close only their reader', async () => {
  const { captureLogcat } = load('src/main/automation/adapters/logcat.ts')
  for (const full of [true, false]) {
    let killed = 0
    const adb = { subprocess: { noneProtocol: { spawn: async command => {
      assert.match(command, /^logcat .* -T 1 /)
      return {
        output: new ReadableStream({ start(stream) {
          if (full) stream.enqueue(Buffer.from('abcdef'))
        } }),
        exited: Promise.resolve(), kill: async () => { killed++ },
      }
    } } } }
    const result = await captureLogcat(adb, 10, 3, context())
    assert.equal(result.bytes.toString(), full ? 'abc' : '')
    assert.equal(result.artifact.truncated, full)
    assert.equal(killed, 1)
  }
})

test('runtime routes mirror commands to existing windows and USB iOS overview to the discovered target', async () => {
  let layout = 'independent', focused
  const usb = { key: 'ios:phone', platform: 'ios', state: 'ready', transport: 'usb' }
  const { createAutomationRuntime } = load('src/main/automation/runtime.ts', {
    electron: { ipcMain: { handle() {} } },
    '../window/mergedMirrors': { getMergedMirrorWindow: () => undefined },
    '../window/main': {
      currentMirrorLayout: () => layout,
      setWorkspaceLayout: request => { layout = request.layout },
      focusWorkspaceMirror: key => { focused = key },
    },
    '../window/nativeMirror': { nativeMirrors: { setAutomationHooks() {} } },
    '../window/screencast': { setAutomationHooks() {} },
    '../lib/devices': { getAutomationDevices: async () => ({ targets: [usb], errors: [] }) },
    './adapters/iosTools': { createIosTools: () => ({ tools: { 'overview.get': async (_p, _c, target) => ({ key: target.key }) } }) },
    './adapters/webTools': { harmonyWebTools: {} },
    './adapters/usbPorts': { createUsbPorts: () => ({ tools: {} }) },
    './adapters/androidTools': { androidTools: {} },
    '../lib/hdc': {}, '../lib/hdc/port': {}, '../lib/hdc/hilog': {}, '../lib/hdc/uitest': {},
    '../lib/hdc/base': {}, '../lib/hdc/bundle': {}, '../lib/hdc/screencastInput': {},
    '../lib/hdc/captureSessions': { setCaptureInputGate() {} },
  })
  const runtime = createAutomationRuntime('workspace-test', 'test')
  const call = (operation, params = {}) => runtime.dispatch({
    apiVersion: 1, requestId: 'workspace-test', clientId: 'test', operation, params,
  }, context())
  assert.equal((await call('mirrors.capture')).error.code, 'UNAVAILABLE')
  assert.deepEqual((await call('mirrors.layout')).data, { layout: 'independent' })
  assert.equal((await call('mirrors.arrange', { layout: 'merged' })).error.code, 'UNAVAILABLE')
  assert.equal((await call('mirrors.focus', { device: usb.key })).error.code, 'NOT_FOUND')
  assert.deepEqual((await call('overview.get', { device: usb.key })).data, { key: usb.key })
  const emulator = { platform: 'android', key: 'android:emulator:emulator-5554@' + require('node:crypto').randomUUID() }
  runtime.controller.sessions.register(emulator, { close() {}, hide() {}, show() {} })
  assert.deepEqual((await call('sessions.list')).data, [])
  assert.equal((await call('mirrors.arrange', { layout: 'merged' })).error?.code, 'UNAVAILABLE')
  assert.equal((await call('mirrors.focus', { device: emulator.key })).error?.code, 'NOT_FOUND')
  assert.equal(layout, 'independent')
  assert.equal(focused, undefined)
  runtime.controller.sessions.register(usb, { close() {}, hide() {}, show() {} })
  assert.deepEqual((await call('sessions.list')).data.map(row => row.deviceKey), [usb.key])
  assert.equal((await call('mirrors.focus', { device: emulator.key })).error?.code, 'NOT_FOUND')
  assert.deepEqual((await call('mirrors.arrange', { layout: 'merged' })).data, { layout: 'merged' })
  assert.deepEqual((await call('mirrors.focus', { device: usb.key })).data, { completed: true })
  assert.equal(focused, usb.key)
})

test('Android MCP display metadata uses the active override and scoped labels are exact and batched', async () => {
  const sizes = [], batches = []
  const names = Array.from({ length: 65 }, (_, i) => 'com.test.p' + i)
  const tools = androidHandlers({
    '../../lib/devices/android': { withAndroidAdb: async (key, run) => run({ key }) },
    '../../lib/devices/androidInspection': { androidDumpLayout: async () => '<hierarchy rotation="1"/>' },
    '../../lib/devices/androidShell': {
      async readAndroidShellOutput(adb, command) {
        sizes.push([adb.key, command])
        return Buffer.from('Physical size: 1440x3200\nOverride size: 1080x2400\n')
      },
    },
    '../../lib/devices/androidApps': {
      async androidGetBundleCatalog(key, system, user) {
        assert.equal(key, target.key)
        assert.equal(system, false)
        assert.equal(user, '10')
        return { names, scope: { androidUserId: user } }
      },
      async androidGetBundleInfos(key, ids, signal, user) {
        assert.equal(key, target.key)
        signal.throwIfAborted()
        batches.push([ids.length, user])
        return ids.map(bundleName => ({ bundleName, label: names[64] === bundleName ? 'Wi-Fi' : 'Wi-Fi extra' }))
      },
    },
  })
  const plain = await tools['layout.dump']({}, context(), target)
  assert.equal(plain.artifact.width, undefined)
  const { artifact, bytes } = await tools['layout.dump']({ withDisplay: true }, context(), target)
  assert.equal(artifact.width, 1080)
  assert.equal(artifact.height, 2400)
  assert.deepEqual(bytes, plain.bytes)
  assert.deepEqual(sizes, [[target.key, 'wm size']])
  const request = { androidUserId: 10, userOnly: true }
  assert.deepEqual(await tools['apps.list']({ ...request, withAndroidUser: true }, context(), target),
    { bundles: names, androidUserId: 10 })
  assert.deepEqual(await tools['apps.list']({ ...request, matchLabel: ' wi-Fi ' }, context(), target), [names[64]])
  assert.deepEqual(batches, [[64, '10'], [1, '10']])
})

test('Harmony MCP label and display reads stay on the selected route and validate identifiers before lookup', async () => {
  const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
  const phone = { platform: 'harmony', key: 'h', state: 'ready' }
  const calls = []
  let names = ['com.example.app', 'com.example.other']
  const handlers = createDeviceToolHandlers({
    discover: async () => ({ targets: [phone], errors: [] }),
    bindRoute: () => ({ signal: new AbortController().signal, assertCurrent() {} }),
    layout: async () => '<Root/>',
    displaySize: async key => {
      assert.equal(key, phone.key)
      return { width: 900, height: 1800 }
    },
    appsList: async () => names,
    appsInfo: async (key, bundles) => {
      calls.push([key, bundles])
      return bundles.map((bundleName, index) => ({ bundleName, label: index ? 'Demo App' : 'Demo' }))
    },
  })
  const run = (name, args) => handlers[name]({ device: phone.key, ...args }, context())
  const { artifact } = await run('layout.dump', { withDisplay: true })
  assert.deepEqual([artifact.width, artifact.height], [900, 1800])
  assert.deepEqual(await run('apps.list', { matchLabel: 'demo' }), [names[0]])
  assert.deepEqual(calls, [[phone.key, names]])
  await assert.rejects(run('apps.list', { withAndroidUser: true }), { code: 'INVALID_ARGUMENT' })
  names = [...names, 'invalid package']
  await assert.rejects(run('apps.list', { matchLabel: 'Demo' }), { code: 'INVALID_ARGUMENT' })
  assert.equal(calls.length, 1)
})
