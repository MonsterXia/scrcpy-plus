const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')

const target = { key: 'ios:abcdef01', connectionId: 'abcdef01', platform: 'ios', transport: 'usb', state: 'ready' }

function fixture({ helper = async () => {}, executable = async () => 'verified', snapshot, wda, choose } = {}) {
  const handlers = new Map(), requests = []
  const electron = {
    app: { getPath: () => '/profile' }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    BrowserWindow: { fromWebContents: () => ({}) }, dialog: { showOpenDialog: choose },
  }
  const mocks = {
    electron,
    '../ios-provisioning': { getIosHelper: () => ({ deviceExecutable: executable }) },
    './ios-workspace-runner': { runIosHelper: (exe, udid, req, ...args) => {
      assert.equal(exe, 'verified')
      assert.equal(udid, target.connectionId)
      requests.push(req)
      return helper(req, ...args)
    } },
  }
  const shared = load('src/main/lib/devices/ios-workspace-operations.ts', mocks)
  const iosModule = load('src/main/automation/adapters/iosTools.ts', {
    '../../lib/devices/ios-workspace-operations': shared,
    '../../lib/devices/ios-usbmux': { getIosOverview: async (selected, signal) => {
      assert.equal(selected, target)
      signal.throwIfAborted()
      return { brand: 'Apple' }
    } },
    '../../lib/devices/ios-wda': { WdaClient: class {
      constructor(udid) { assert.equal(udid, target.connectionId) }
      request(method, route, body, signal) {
        assert.equal(method, 'GET')
        assert.equal(body, undefined)
        signal.throwIfAborted()
        return wda(route)
      }
    } },
    '../../window/nativeMirror': { nativeMirrors: { iosWorkspaceSnapshot: snapshot } },
  })
  const lifecycle = iosModule.createIosTools()
  const iosTools = lifecycle.tools
  const { initIosWorkspace } = load('src/main/lib/devices/ios-workspace.ts', {
    ...mocks, './ios-workspace-operations': shared, 'share/common/util': { isDev: () => true }, 'share/main/lib/util': {},
  })
  const sender = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  initIosWorkspace(sender, () => target)
  return {
    requests, iosTools, lifecycle,
    gui: (request, id = 'gui') => handlers.get('ios:workspace')({ sender, senderFrame: sender.mainFrame }, target.key, request, id),
    call: (name, params = {}, abort = new AbortController(), deadline = 5000, selected = target) =>
      iosTools[name]({ device: target.key, ...params }, { clientId: 'test', signal: abort.signal, deadline: Date.now() + deadline }, selected),
  }
}

test('iOS reads use the selected USB identifier and transfer GUI metadata, file rows and joined inert Web Inspector markup', async () => {
  const apps = [{ bundleId: 'me.demo', name: 'Demo', user: true, version: '2', fileSharing: true },
    { bundleId: 'com.apple.system', name: 'System', user: false, version: '1' }]
  const data = {
    apps, files: [{ name: 'Folder', isDirectory: true }], webPages: [{ targetId: 'PID:1:3', title: 'page' }],
    webDom: [{ html: '<script>', truncated: true }, { html: '</script>', truncated: true }],
    processes: [{ pid: 555, name: 'Demo', bundleId: 'me.demo' }],
  }
  const f = fixture({ helper: async (req, _signal, row) => { data[req.op].forEach(row) } })
  assert.deepEqual(await f.call('overview.get'), { brand: 'Apple' })
  assert.deepEqual(await f.call('apps.list'), ['com.apple.system', 'me.demo'])
  assert.deepEqual(await f.call('apps.list', { userOnly: true }), ['me.demo'])
  assert.deepEqual(await f.call('apps.list', { matchLabel: '  DEMO ' }), ['me.demo'])
  assert.deepEqual(await f.call('apps.list', { matchLabel: 'Dem' }), [])
  assert.deepEqual(await f.call('apps.list', { matchLabel: 'System', userOnly: true }), [])
  const info = await f.call('apps.info', { bundle: 'me.demo' })
  assert.equal(info.bundleName, apps[0].bundleId)
  assert.equal(info.fileSharing, true)
  await assert.rejects(f.call('apps.info', { bundle: 'other' }), { code: 'UNAVAILABLE' })
  assert.deepEqual(await f.call('processes.list'), data.processes)
  assert.deepEqual(await f.call('files.list'), data.files)
  assert.equal(f.requests.at(-1).path, '/')
  await f.call('files.list', { path: '/Documents Child', bundle: 'me.demo' })
  assert.equal(f.requests.at(-1).bundleId, 'me.demo')
  assert.deepEqual(await f.call('webviews.list'), [{ id: 'PID:1:3', ...data.webPages[0] }])
  const dom = await f.call('webviews.dom', { targetId: 'PID:1:3' })
  assert.equal(dom.artifact.mimeType, 'text/html')
  assert.equal(dom.artifact.truncated, true)
  assert.equal(dom.bytes.toString(), '<script></script>')
  const count = f.requests.length
  await assert.rejects(f.call('files.list', { path: '/../escape' }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.call('webviews.dom', { targetId: '\n' }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.call('apps.list', {}, undefined, 5000, { ...target, connectionId: '77777777' }), { code: 'UNAVAILABLE' })
  await assert.rejects(f.call('apps.list', {}, undefined, 5000, { ...target, transport: 'wireless' }), { code: 'UNAVAILABLE' })
  assert.equal(f.requests.length, count)
  assert.equal(f.iosTools['shell.run'], undefined)
})

test('WDA snapshots carry screen point geometry and apps.top reads the selected runner without opening a session', async () => {
  const routes = [], panels = []
  const elements = [{ type: 'Button', depth: 0, name: 'Done', rect: { x: 2, y: 3, width: 4, height: 5 } }]
  const f = fixture({
    wda: async route => {
      routes.push(route)
      return route === '/status' ? { value: { scrcpyPlusProtocolVersion: 1, scrcpyPlusRunnerId: 'test-runner' } } :
        { value: { name: 'Demo', pid: 73, bundleId: 'example.test', processArguments: { env: 'private' } } }
    },
    snapshot: async (selected, panel, signal) => {
      assert.equal(selected, target)
      panels.push(panel)
      signal.throwIfAborted()
      return { png: 'aGVsbG8=', width: 800, height: 1600, screenWidth: 400, screenHeight: 800, elements, rotation: 180 }
    },
  })
  assert.deepEqual(await f.call('apps.top'), { name: 'example.test', pid: 73 })
  assert.deepEqual(routes, ['/status', '/wda/activeAppInfo'])
  const screen = await f.call('screen.snapshot')
  assert.equal(screen.artifact.mimeType, 'image/png')
  assert.equal(screen.artifact.width, 800)
  const layout = await f.call('layout.dump')
  assert.equal(layout.artifact.mimeType, 'application/json')
  assert.deepEqual(JSON.parse(layout.bytes), { screenWidth: 400, screenHeight: 800, elements })
  const projected = await f.call('layout.dump', { withDisplay: true })
  assert.deepEqual(JSON.parse(projected.bytes), { screenWidth: 400, screenHeight: 800, elements, rotation: 180 })
  assert.deepEqual(panels, ['screenshot', 'layout', 'layout'])
})

test('iOS mutation reserves across GUI and automation, stages only a local IPA and releases after completion', async t => {
  const file = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-cli-install-'))
  t.after(() => fs.rm(file, { recursive: true, force: true }))
  const source = path.join(file, 'App.IPA')
  await fs.writeFile(source, Buffer.from([0x50, 0x4b, 3, 4]))
  const choosing = Promise.withResolvers(), started = Promise.withResolvers(), completing = Promise.withResolvers()
  let staged
  const f = fixture({ choose: () => choosing.promise, helper: async (req, _signal, _row, root) => {
    assert.equal(req.op, 'install')
    assert.equal(root, path.join('/profile', 'ios-ipa-staging'))
    staged = req.path
    assert.notEqual(staged, source)
    assert.equal(path.basename(staged), 'package.ipa')
    assert.deepEqual(await fs.readFile(staged), await fs.readFile(source))
    started.resolve()
    await completing.promise
  } })
  const gui = f.gui({ op: 'install' })
  await assert.rejects(f.call('apps.install', { path: source }), { code: 'BUSY', outcome: 'not-started' })
  choosing.resolve({ canceled: true })
  await assert.rejects(gui, /cancelled/)
  const cli = f.call('apps.install', { path: source })
  await started.promise
  await assert.rejects(f.gui({ op: 'launch', bundleId: 'me.demo' }), /busy/)
  completing.resolve()
  assert.deepEqual(await cli, { completed: true, cleanupConfirmed: true })
  await assert.rejects(fs.access(staged), { code: 'ENOENT' })
  await assert.rejects(f.call('apps.install', { path: 'invalid.apk' }), { code: 'INVALID_ARGUMENT' })
  assert.equal(f.requests.length, 1)
})

test('stop rechecks a user PID + bundle and no write is replayed after disconnect', async () => {
  let changed = true
  const f = fixture({ helper: async (req, _signal, row) => {
    if (req.op === 'processes') row({ name: 'Demo', pid: 17, bundleId: 'me.demo' })
    if (req.op === 'terminate' && changed) throw Error('process-changed')
    if (req.op === 'launch') throw Error('disconnected')
  } })
  await assert.rejects(f.call('apps.stop', { bundle: 'me.demo' }), { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.deepEqual(f.requests, [{ op: 'processes' }, { op: 'terminate', bundleId: 'me.demo', pid: 17 }])
  changed = false
  assert.deepEqual(await f.call('processes.stop', { pid: 17, bundle: 'me.demo' }), { completed: true })
  await assert.rejects(f.call('processes.stop', { pid: 1, bundle: 'me.demo' }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.call('apps.start', { bundle: 'me.demo', ability: 'ignored' }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.call('apps.start', { bundle: 'me.demo' }), { code: 'OUTCOME_UNKNOWN', outcome: 'unknown' })
  assert.equal(f.requests.filter(req => req.op === 'launch').length, 1)
  assert.deepEqual(await f.call('apps.uninstall', { bundle: 'me.demo' }), { completed: true })
})

test('developer trust errors keep app-specific guidance without replaying a dispatched launch', async () => {
  const f = fixture({ helper: async () => { throw Error('developer-trust') } })
  await assert.rejects(f.call('apps.start', { bundle: 'me.demo' }), {
    code: 'OUTCOME_UNKNOWN', outcome: 'unknown', message: /developer trust/,
  })
  assert.equal(f.requests.length, 1)
})

test('bounded logs stop the helper on duration, byte cap, cancellation and deadline', async () => {
  let output, ready
  const f = fixture({ helper: async (_req, signal, row, _root, logReady) => {
    logReady()
    if (output) row({ pid: 17, timestamp: 'now', level: 'info', process: 'demo', message: 'available' })
    ready?.resolve()
    signal.throwIfAborted()
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  } })
  const silent = await f.call('logs.capture', { durationMs: 5 })
  assert.equal(silent.artifact.truncated, false)
  assert.equal(silent.bytes.length, 0)
  output = true
  const capped = await f.call('logs.capture', { maxBytes: 12 })
  assert.equal(capped.bytes.toString(), 'now demo[17]')
  assert.equal(capped.artifact.truncated, true)
  ready = Promise.withResolvers()
  const controller = new AbortController()
  const pending = f.call('logs.capture', {}, controller)
  await ready.promise
  controller.abort()
  await assert.rejects(pending, { code: 'CANCELLED' })
  await assert.rejects(f.call('logs.capture', {}, undefined, 30), { code: 'TIMEOUT' })
})

test('iOS log capture waits for device confirmation and distinguishes startup failure from a quiet stream', async () => {
  const subscribed = Promise.withResolvers(), cleanup = Promise.withResolvers(), stopped = Promise.withResolvers()
  const opened = Promise.withResolvers()
  const f = fixture({ helper: async (_req, signal, _row, _root, logReady) => {
    opened.resolve(signal)
    await subscribed.promise
    logReady()
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    stopped.resolve()
    await cleanup.promise
    signal.throwIfAborted()
  } })
  const capture = f.call('logs.capture', { durationMs: 5 })
  const signal = await opened.promise
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(signal.aborted, false)
  subscribed.resolve()
  await stopped.promise
  const drainStarted = Date.now()
  await new Promise(resolve => setTimeout(resolve, 30))
  cleanup.resolve()
  const result = await capture
  assert.equal(result.bytes.length, 0)
  assert.ok(result.artifact.durationMs < Date.now() - drainStarted)

  const denied = fixture({ helper: async () => {
    await new Promise(resolve => setTimeout(resolve, 12))
    throw Error('trust-computer')
  } })
  await assert.rejects(denied.call('logs.capture', { durationMs: 1 }), { code: 'UNAUTHORIZED' })
})

test('legacy iOS log helpers start at the first row and time out if readiness cannot be established', async () => {
  const legacy = fixture({ helper: async (_req, signal, row) => {
    await new Promise(resolve => setTimeout(resolve, 15))
    signal.throwIfAborted()
    row({ pid: 1, timestamp: 'now', process: 'app', level: 'info', message: 'live' })
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  } })
  const result = await legacy.call('logs.capture', { durationMs: 5 })
  assert.match(result.bytes.toString(), /live/)
  const quiet = fixture({ helper: async (_req, signal) => {
    await new Promise(resolve => setTimeout(resolve, 40))
    signal.throwIfAborted()
  } })
  await assert.rejects(quiet.call('logs.capture', { durationMs: 1 }, undefined, 20), { code: 'TIMEOUT' })
})

test('cancelling a slow helper verification prevents dispatch of the waiting write', async () => {
  const later = Promise.withResolvers()
  const f = fixture({ executable: () => later.promise })
  const abort = new AbortController()
  const pending = f.call('apps.start', { bundle: 'me.demo' }, abort)
  abort.abort()
  await assert.rejects(pending, { code: 'CANCELLED', outcome: 'not-started' })
  later.resolve('verified')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.requests.length, 0)
})

test('a successful discovery that loses the iPhone cancels an unstarted write across reconnect', async () => {
  const verification = Promise.withResolvers()
  const f = fixture({ executable: () => verification.promise })
  const pending = f.call('apps.uninstall', { bundle: 'me.demo' })
  f.lifecycle.reconcile([])
  f.lifecycle.reconcile([target])
  verification.resolve('verified')
  await assert.rejects(pending, { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.deepEqual(f.requests, [])
  assert.deepEqual(await f.call('apps.uninstall', { bundle: 'me.demo' }), { completed: true })
})

test('iOS automation shutdown drains the helper and staged IPA cleanup before completing', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-shutdown-source-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const source = path.join(directory, 'App.ipa')
  await fs.writeFile(source, Buffer.from([0x50, 0x4b, 3, 4]))
  const started = Promise.withResolvers(), cleaned = Promise.withResolvers()
  const f = fixture({ helper: async (req, signal) => {
    started.resolve({ staged: req.path, signal })
    await cleaned.promise
    signal.throwIfAborted()
  } })
  const pending = f.call('apps.install', { path: source })
  const { staged, signal } = await started.promise
  let stopped = false
  const stopping = f.lifecycle.dispose().then(() => { stopped = true })
  assert.equal(signal.aborted, true)
  await assert.rejects(f.call('apps.list'), { code: 'UNAVAILABLE' })
  await fs.access(staged)
  assert.equal(stopped, false)
  const cancelled = assert.rejects(pending, { code: 'CANCELLED', outcome: 'unknown' })
  cleaned.resolve()
  await stopping
  await assert.rejects(fs.access(staged), { code: 'ENOENT' })
  await cancelled
})
