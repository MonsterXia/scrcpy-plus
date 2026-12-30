// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { transformSync } = require('esbuild')

const entry = path.resolve(__dirname, '../src/main/index.ts')
const code = transformSync(readFileSync(entry, 'utf8'), { loader: 'ts', format: 'cjs' }).code

function load(cleanup = {}, windowAvailable = true) {
  const events = []
  const listeners = new Map()
  const contents = {}
  const targets = [{ key: 'synthetic-first' }, { key: 'synthetic-second' }]
  const instanceId = 'synthetic-instance'
  const version = '0.0.0-fixture'
  const profilePath = '/synthetic-profile'
  const server = {}
  const dispatch = () => {}
  const startupStore = {}, groups = {}
  const startup = { request: value => value }
  let profile
  let start, report, shutdown, discovery
  const emit = name => () => events.push(name)
  const app = {
    on(event, callback) {
      assert.equal(this, app)
      assert.equal(event, 'ready')
      assert.equal(listeners.has(event), false)
      listeners.set(event, callback)
    },
    getVersion: () => version,
  }
  const devices = {
    sampleHarmonyProcess() {},
    openTemporaryAndroidMirror() {},
    initIdentityHistory() {},
    getCurrentDevice: () => undefined,
    getMirrorPreferenceDevice: () => undefined,
    init(stop, reconcile, controller) {
      assert.equal(controller, startup)
      shutdown = stop
      discovery = reconcile
      events.push('devices')
    },
  }
  function reconcile(owner, name) {
    return function (current) {
      assert.equal(this, owner)
      assert.equal(current, targets)
      events.push(name)
    }
  }
  function dispose(owner, name) {
    return function () {
      assert.equal(this, owner)
      events.push(name)
      return cleanup[name]?.()
    }
  }
  const iosWorkspace = {}
  iosWorkspace.stopAll = dispose(iosWorkspace, 'stop GUI workspace')
  iosWorkspace.reconcile = reconcile(iosWorkspace, 'reconcile GUI workspace')
  const runtime = { dispatch, activity: [], controller: { sessions: {} }, iosWorkspace: {}, usbPorts: {} }
  runtime.iosWorkspace.reconcile = reconcile(runtime.iosWorkspace, 'reconcile automation workspace')
  runtime.iosWorkspace.dispose = dispose(runtime.iosWorkspace, 'dispose automation workspace')
  runtime.usbPorts.reconcileIos = reconcile(runtime.usbPorts, 'reconcile USB ports')
  runtime.usbPorts.dispose = dispose(runtime.usbPorts, 'dispose USB ports')
  const mocks = {
    './automation/profile': () => {
      profile = profilePath
      events.push('profile')
    },
    'share/main': () => {
      assert.equal(profile, profilePath)
      events.push('shared desktop setup')
    },
    './window/problemReport': () => ({ registerProblemReports() {} }),
    './lib/qualityExports': () => ({ getQualityExports: dispatch }),
    './window/mirrorPin': () => ({ initMirrorPin() {} }),
    './window/mirrorMedia': () => ({ mirrorMediaSource: dispatch }),
    './window/workspaceShortcuts': () => ({ registerWorkspaceShortcuts: emit('shortcuts') }),
    './window/mirrorOpacity': () => ({ initMirrorOpacity() {} }),
    './window/mirrorFrame': () => ({ initMirrorFrame() {} }),
    './window/mirrorDisplays': () => ({ initMirrorDisplays() {} }),
    './window/mirrorStartup': () => ({ createMirrorStartup(ops) {
      assert.equal(ops.groups, groups)
      assert.equal(ops.store, startupStore)
      assert.equal(ops.start, dispatch)
      return startup
    } }),
    './window/mergedMirrors': () => ({ requestMergedPane: dispatch }),
    './window/androidPlaybackPreferences': () => ({ initAndroidPlaybackPreferences() {} }),
    './window/mirrorPreferences': () => ({ initMirrorPreferences(find) { assert.equal(find, devices.getMirrorPreferenceDevice) } }),
    electron: () => ({ app, ipcMain: { handle(name, handler) {
      assert.equal(name, 'mergedPane')
      assert.equal(handler, dispatch)
    } } }),
    'node:crypto': () => ({ randomUUID() {
      events.push('create UUID')
      return instanceId
    } }),
    './lib/store': () => ({ getMainStore: () => groups, getMirrorStartupStore: () => startupStore }),
    'share/common/log': () => name => {
      assert.equal(name, 'main')
      return {
        info: message => events.push(['info', message]),
        error: code => events.push(['error', code]),
      }
    },
    './lib/updater': () => ({ init: emit('updater') }),
    'share/main/window/terminal': () => ({ init: emit('terminal') }),
    './lib/hdc': () => ({ init: async () => emit('HDC')() }),
    './lib/devices/androidWireless': () => ({ registerAndroidWireless: emit('android wireless') }),
    './lib/devices/appLinks': () => ({ registerAppLinks() {} }),
    './lib/hdc/processSampler': () => ({ createHarmonyProcessSampler(find) {
      assert.equal(find, devices.getCurrentDevice)
      return devices.sampleHarmonyProcess
    } }),
    './lib/hdc/toolDocument': () => ({
      initHarmonyToolDocument(sender) { assert.equal(sender, contents) },
      registerHarmonyToolHandler(channel, handler) {
        if (channel === 'getQualityExports') {
          assert.equal(handler, dispatch)
          events.push(channel)
          return
        }
        if (channel === 'mirrorStartup') {
          const request = { action: 'read' }
          assert.equal(handler({}, request), request)
          events.push(channel)
          return
        }
        assert.ok(['openTemporaryAndroidMirror', 'sampleHarmonyProcess'].includes(channel))
        assert.equal(handler, devices[channel])
        events.push(channel)
      },
    }),
    './automation/mcpDesktop': () => ({ initMcpDesktop(sender, id, activity, controller) {
      assert.equal(sender, contents)
      assert.equal(id, instanceId)
      assert.equal(activity, runtime.activity)
      assert.equal(controller, runtime.controller)
      return () => {}
    } }),
    './automation/runtime': () => ({ createAutomationRuntime(id, appVersion) {
      assert.equal(id, instanceId)
      assert.equal(appVersion, version)
      events.push('create automation runtime')
      return runtime
    } }),
    './automation/lifecycle': () => ({ attachAutomationLifecycle(owner, startServer, diagnostic) {
      assert.equal(owner, app)
      start = startServer
      report = diagnostic
      events.push('attach automation lifecycle')
    } }),
    'share/main/lib/util': () => ({ getUserDataPath(suffix) {
      assert.equal(suffix, '')
      return profile
    } }),
    './automation/server': () => ({ startAutomationServer(options) {
      assert.equal(options.profilePath, profilePath)
      assert.equal(options.instanceId, instanceId)
      assert.equal(options.dispatch, dispatch)
      assert.equal(options.recoverStaleLock, true)
      events.push('start server')
      return Promise.resolve(server)
    } }),
    './lib/screencastPreparation': () => ({ init: emit('prepare screencast') }),
    './window/main': () => ({ showWin: emit('show window'), workspaceMirrors: { start: dispatch } }),
    'share/main/lib/window': () => ({ setDefaultOptions() {}, getWin(name) {
      assert.equal(name, 'main')
      return windowAvailable ? { webContents: contents } : undefined
    } }),
    './lib/devices': () => devices,
    './lib/devices/ios-workspace': () => ({ initIosWorkspace(sender, find) {
      assert.equal(sender, contents)
      assert.equal(find, devices.getCurrentDevice)
      events.push('GUI workspace')
      return iosWorkspace
    } }),
    './lib/devices/phoneNotificationsIpc': () => ({ initPhoneNotifications(sender, find) {
      assert.equal(sender, contents)
      assert.equal(find, devices.getCurrentDevice)
      return () => {}
    } }),
    './lib/devices/deviceFiles': () => ({ initDeviceFiles(sender, find, _refresh, mediaSource) {
      assert.equal(mediaSource, dispatch)
      assert.equal(sender, contents)
      assert.equal(find, devices.getCurrentDevice)
      events.push('Android and Harmony files')
      return () => {
        events.push('dispose device files')
        return cleanup['dispose device files']?.()
      }
    } }),
    './lib/devices/ios-wda-tools-ipc': () => ({ initIosWdaTools(find) {
      assert.equal(find, devices.getCurrentDevice)
      events.push('WDA tools')
      return current => {
        assert.equal(current, targets)
        events.push('reconcile WDA tools')
      }
    } }),
    './lib/devices/androidTools': () => ({
      initAndroidTools(sender) {
        assert.equal(sender, contents)
        events.push('Android tools')
      },
      disposeAndroidTools() {
        events.push('dispose Android tools')
        return cleanup['dispose Android tools']?.()
      },
    }),
    './lib/screenshotOcr': () => ({ initScreenshotOcr(sender) {
      assert.equal(sender, contents)
      events.push('screenshot OCR')
      return () => {
        events.push('dispose OCR')
        return cleanup['dispose OCR']?.()
      }
    } }),
    './lib/packageAnalysis/ipc': () => ({ initPackageAnalysis(sender) {
      assert.equal(sender, contents)
      events.push('package analysis')
      return emit('dispose package analysis')
    } }),
    './lib/menu': () => ({ init: emit('menu') }),
  }
  runInNewContext(code, {
    require(id) {
      assert.ok(Object.hasOwn(mocks, id), 'Unexpected import ' + id)
      if (id.startsWith('share/')) assert.equal(profile, profilePath)
      return mocks[id]()
    },
  }, { filename: entry })

  return {
    events, targets, server,
    ready: () => listeners.get('ready')(),
    start: () => start(),
    report: code => report(code),
    discover: () => discovery(targets),
    shutdown: () => shutdown(),
  }
}

const shutdownOrder = [
  'stop GUI workspace', 'dispose Android tools', 'dispose device files', 'dispose USB ports', 'dispose automation workspace',
  'dispose OCR', 'dispose package analysis',
]

test('desktop entry consumes the profile before shared imports and wires startup on ready', async () => {
  const desktop = load()
  assert.deepEqual(desktop.events.slice(0, 2), ['profile', 'shared desktop setup'])
  assert.equal(desktop.events.length, 3)
  assert.equal(desktop.events[2][0], 'info')
  assert.match(desktop.events[2][1], /start/i)

  desktop.events.length = 0
  await desktop.ready()
  assert.equal(desktop.events[0][0], 'info')
  assert.equal(desktop.events[0][1], 'app ready')
  assert.deepEqual(desktop.events.slice(1), [
    'updater', 'terminal', 'HDC', 'create UUID', 'create automation runtime',
    'attach automation lifecycle', 'prepare screencast', 'show window', 'android wireless', 'sampleHarmonyProcess',
    'openTemporaryAndroidMirror', 'mirrorStartup', 'shortcuts', 'getQualityExports', 'GUI workspace',
    'Android and Harmony files', 'WDA tools', 'screenshot OCR', 'package analysis', 'devices', 'Android tools', 'menu',
  ])
  assert.equal(await desktop.start(), desktop.server)
  desktop.report('AUTOMATION_START_FAILED')
  assert.deepEqual(desktop.events.slice(-2), ['start server', ['error', 'AUTOMATION_START_FAILED']])
})

test('an unavailable main window stops device tool registration', () => {
  const desktop = load({}, false)
  assert.throws(() => desktop.ready(), /Main window unavailable after startup/)
  assert.equal(desktop.events.includes('GUI workspace'), false)
  assert.equal(desktop.events.includes('Android tools'), false)
})

test('desktop entry forwards the same discovery result to each iOS consumer in order', async () => {
  const desktop = load()
  await desktop.ready()
  desktop.events.length = 0
  desktop.discover()
  assert.deepEqual(desktop.events, [
    'reconcile GUI workspace', 'reconcile automation workspace', 'reconcile WDA tools', 'reconcile USB ports',
  ])
})

test('desktop shutdown waits for all cleanups to succeed', async () => {
  const outstanding = Promise.withResolvers()
  const desktop = load({ 'stop GUI workspace': () => outstanding.promise })
  await desktop.ready()
  desktop.events.length = 0
  let finished = false
  const stopping = desktop.shutdown().then(() => { finished = true })
  await new Promise(setImmediate)
  assert.deepEqual(desktop.events, shutdownOrder)
  assert.equal(finished, false)
  outstanding.resolve()
  await stopping
  assert.equal(finished, true)
})

test('desktop shutdown waits for every cleanup and rejects with the first failure in call order', async () => {
  const outstanding = Promise.withResolvers()
  const first = 'synthetic first failure'
  const desktop = load({
    'stop GUI workspace': () => outstanding.promise,
    'dispose Android tools': () => Promise.reject(new Error('synthetic second failure')),
    'dispose USB ports': () => { throw new Error('synthetic third failure') },
  })
  await desktop.ready()
  desktop.events.length = 0
  let finished = false
  const stopping = assert.rejects(desktop.shutdown(), reason => reason === first)
    .then(() => { finished = true })
  await new Promise(setImmediate)
  assert.deepEqual(desktop.events, shutdownOrder)
  assert.equal(finished, false)
  outstanding.reject(first)
  await stopping
  assert.equal(finished, true)
})
