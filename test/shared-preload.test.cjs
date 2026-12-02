// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs/promises')
const path = require('node:path')
const { mock, test } = require('node:test')
const { setup, load } = require('./helpers/workspace-renderer.cjs')

async function checkInvoke(transport, request, channel, args) {
  transport.mock.resetCalls()
  assert.deepEqual(await request(...args), [channel, ...args])
  assert.deepEqual(transport.mock.calls.map(call => [...call.arguments]), [[channel, ...args]])
}

test('desktop entry publishes exactly its three public objects during initialization', () => {
  setup()
  const publish = mock.fn()
  const main = { getDevices() {} }
  const node = { tmpdir() {} }
  const preload = { setTitle() {} }
  load('src/preload/index.ts', {
    electron: { contextBridge: { exposeInMainWorld: publish } },
    './main': main,
    'share/preload/node': node,
    'share/preload/preload': preload,
  })
  assert.deepEqual(publish.mock.calls.map(call => [...call.arguments]), [
    ['preload', preload], ['main', main], ['node', node],
  ])
})

test('main bridge forwards requests and independently disposes payload-only subscriptions', async () => {
  setup()
  const ipcRenderer = new EventEmitter()
  ipcRenderer.invoke = mock.fn(async (...args) => args)
  const bridge = load('src/share/preload/main.ts', { electron: { ipcRenderer } }).default
  const shared = `clearLogs debugMainProcess getCpuAndMem getFileIcon getLanguage
    getLogs getMemStore getOpenFile getProcessData getTheme isCustomTitlebar killProcess
    openDevtools openExternal openPath openWindow relaunch resolveResources sendToWindow
    setMemStore showContextMenu showItemInFolder showOpenDialog showProcess showSaveDialog
    showTerminal showVideo toggleDevTools`.split(/\s+/)
  assert.deepEqual(Object.keys(bridge).sort(), [...shared, 'on'].sort())
  for (const channel of shared) {
    await checkInvoke(ipcRenderer.invoke, bridge[channel], channel, [41, 'arg'])
  }
  ipcRenderer.invoke = async () => { throw new Error('dialog unavailable') }
  await assert.rejects(bridge.showOpenDialog({}), /dialog unavailable/)
  const received = []
  const listener = (...payload) => received.push(payload)
  const first = bridge.on('change', listener)
  const second = bridge.on('change', listener)
  first()
  ipcRenderer.emit('change', { sender: ipcRenderer }, 'device', 7)
  second()
  ipcRenderer.emit('change', {}, 'unused')
  assert.deepEqual(received, [['device', 7]])
})

test('desktop methods keep their IPC channels and Android tool routing', async () => {
  setup()
  const invoke = mock.fn(async (...args) => args)
  const electron = { ipcRenderer: { invoke } }
  const bridge = load('src/preload/main.ts', {
    electron,
    'share/preload/main': { default: {}, __esModule: true },
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }).default
  const sameChannel = `automationFrameState automationFrameResult iosSetup nativeMirrorInfo
    nativeMirrorOpen nativeMirrorInstallApk nativeMirrorVideo nativeMirrorInput nativeMirrorAck
    nativeMirrorFit getDevices getMirrorSessions arrangeMirrors getMirrorLayout focusMirror
    applyMirrorLayout showMergedMirrors stopMirrorSession getScreencastTarget getUpdateState
    updateAction getMainStore setMainStore getTargets getDeviceOverview getOverview
    getSettingsStore setSettingsStore inputKey listForwards listReverses forward reverse
    removeForward removeReverse showScreencast closeScreencast fitScreencast setScreencastAlwaysOnTop
    getScreencastStore setScreencastStore startCaptureScreen retryCaptureVideo finishCaptureVideo
    createCaptureSession getDisplaySize stopCaptureScreen touchDown touchMove touchUp
    screencastInput openHdcCli`.split(/\s+/)
  const aliases = {
    iosWdaSnapshot: 'ios:wdaSnapshot', cancelIosWdaSnapshot: 'ios:cancelWdaSnapshot',
    runIosWorkspace: 'ios:workspace', cancelIosWorkspace: 'ios:cancelWorkspace',
    selectAndroidTools: 'android:selectTools', inspectAndroidWebview: 'android:inspectWebview',
    resizeAndroidShell: 'android:resizeShell',
  }
  const tools = `screencap getBundles getBundleInfos installBundle startBundle stopBundle
    cleanBundleData cleanBundleCache uninstallBundle getProcesses createShell writeShell
    killShell dumpLayout getTopBundle getWebviews openHilog closeHilog pauseHilog resumeHilog`.split(/\s+/)
  assert.deepEqual(Object.keys(bridge).sort(), [...sameChannel, ...Object.keys(aliases), ...tools].sort())
  for (const name of [...sameChannel, ...Object.keys(aliases)]) {
    const args = ['example', 23, { test: true }]
    await checkInvoke(invoke, bridge[name], aliases[name] || name, args)
  }
  for (const name of tools) {
    const channel = name === 'dumpLayout' ? 'dumpWindowHierarchy' : name
    for (const prefix of ['', 'android:']) {
      const args = [prefix + 'fixture', 'payload', 7]
      await checkInvoke(invoke, bridge[name], prefix + channel, args)
    }
  }
  await checkInvoke(invoke, bridge.getBundles, 'getBundles', ['Android:fixture'])
  await checkInvoke(invoke, bridge.writeShell, 'android:writeShell', ['android:', Uint8Array.of(0, 255)])
  invoke.mock.resetCalls()
  assert.throws(() => bridge.screencap(null), /startsWith/)
  assert.equal(invoke.mock.callCount(), 0)
  const failure = new Error('session closed')
  invoke.mock.mockImplementation(async () => { throw failure })
  await assert.rejects(bridge.closeHilog('android:session'), error => error === failure)
  assert.deepEqual(invoke.mock.calls.map(call => [...call.arguments]), [['android:closeHilog', 'android:session']])
})

test('TCP bridge exposes only the supported server and socket operations', () => {
  setup()
  const calls = []
  const socket = new EventEmitter()
  socket.write = (data, done) => { calls.push(data); done(); return false }
  const server = { listen: port => calls.push(port), close: () => calls.push('closed') }
  let accept
  const api = load('src/share/preload/node.ts', {
    'node:net': { createServer: callback => { accept = callback; return server } },
  }).default
  const endpoint = api.createServer(client => {
    assert.deepEqual(Object.keys(client).sort(), ['on', 'write'])
    assert.equal(client.on('data', data => calls.push(data)), undefined)
    assert.equal(client.write('reply', () => calls.push('sent')), false)
  })
  assert.deepEqual(Object.keys(endpoint).sort(), ['close', 'listen'])
  assert.equal(endpoint.listen(0), undefined)
  accept(socket)
  socket.emit('data', 'input')
  assert.equal(endpoint.close(), undefined)
  assert.deepEqual(calls, [0, 'reply', 'sent', 'input', 'closed'])
})

test('Node bridge supports screenshot writes, text and binary reads and directory queries', async (t) => {
  setup()
  const files = load('src/share/preload/node.ts').default
  const directory = await fs.mkdtemp(path.join(files.tmpdir(), 'scrcpy-preload-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const child = path.join(directory, 'photos')
  await files.mkdir(child)
  assert.equal(await files.isDir(child), true)
  assert.equal(await files.isEmptyDir(child), true)
  const file = path.join(child, 'sample')
  await files.writeFile(file, 'SGVsbG8=', 'base64')
  assert.equal(files.existsSync(file), true)
  assert.equal(await files.isDir(file), false)
  assert.equal(await files.isEmptyDir(child), false)
  assert.equal(await files.readFile(file, 'utf8'), 'Hello')
  assert.ok(Buffer.isBuffer(await files.readFile(file)))
  await assert.rejects(files.isEmptyDir(file), { code: 'ENOTDIR' })
  await fs.unlink(file)
  await files.rmdir(child)
  await assert.rejects(files.isDir(child), { code: 'ENOENT' })
})

test('custom window synchronizes its theme, title and titlebar menu', async () => {
  setup()
  const updates = new Map()
  const backgrounds = []
  const titles = []
  let refreshes = 0
  let dark = true
  class Titlebar {
    currentOptions = {}
    refreshMenu() { refreshes++ }
    updateTitle(value) { titles.push(value) }
    updateBackground(value) { backgrounds.push([value, this.currentOptions.menuBarBackgroundColor]) }
  }
  const main = {
    on: (key, fn) => updates.set(key, fn),
    getTheme: async () => dark ? 'dark' : 'light',
    isCustomTitlebar: async () => true,
  }
  const file = {}
  const ui = load('src/share/preload/preload.ts', {
    './main': main,
    electron: { webUtils: { getPathForFile: target => target === file ? 'device.hap' : '' } },
    'custom-electron-titlebar': { Titlebar, TitlebarColor: { fromHex: hex => hex } },
    'common/theme': { colorBgContainer: '#ffffff', colorBgContainerDark: '#111111' },
  }, { process, URL }).default
  window.dispatchEvent(new window.Event('DOMContentLoaded'))
  await new Promise(setImmediate)
  assert.ok(document.body.classList.contains('custom-titlebar'))
  assert.ok(document.body.classList.contains('-theme-with-dark-background'))
  dark = false
  await updates.get('updateTheme')()
  assert.equal(document.body.classList.contains('-theme-with-dark-background'), false)
  assert.deepEqual(backgrounds, [['#111111', '#111111'], ['#ffffff', '#ffffff']])
  ui.setTitle('Device console')
  assert.equal(document.title, 'Device console')
  assert.deepEqual(titles, ['Device console'])
  updates.get('refreshMenu')()
  assert.equal(refreshes, 1)
  assert.equal(ui.getPathForFile(file), 'device.hap')
})

test('custom titlebar hides the secondary-page menu only outside macOS', async () => {
  const { JSDOM } = require('jsdom')
  for (const [platform, query, custom, hideMenu] of [
    ['win32', '?page=terminal', true, true],
    ['win32', '', true, false],
    ['win32', '?page=about', false, false],
    ['darwin', '?page=terminal', true, false],
  ]) {
    const dom = new JSDOM('<body></body>', { url: 'https://example.test/' + query })
    try {
      load('src/share/preload/preload.ts', {
        './main': { on() {}, getTheme: async () => 'light', isCustomTitlebar: async () => custom },
        electron: {}, 'common/theme': {}, 'custom-electron-titlebar': {
          Titlebar: class { currentOptions = {}; updateBackground() {} },
          TitlebarColor: { fromHex: value => value },
        },
      }, { process: { platform }, window: dom.window, document: dom.window.document, URL })
      await new Promise(setImmediate)
      const classes = dom.window.document.body.classList
      assert.equal(classes.contains('custom-titlebar'), custom)
      assert.equal(classes.contains('hide-cet-menubar'), hideMenu)
    } finally { dom.window.close() }
  }
})

test('file dialog promises deliver native options, selection and cancellation', async () => {
  setup()
  for (const [method, options, selection] of [
    ['showOpenDialog', { properties: ['openFile', 'multiSelections'] }, { filePaths: ['a', 'b'] }],
    ['showSaveDialog', { defaultPath: 'snapshot.png' }, { filePath: 'snapshot.png' }],
  ]) {
    for (const canceled of [true, false]) {
      const empty = method === 'showOpenDialog' ? { filePaths: [] } : { filePath: '' }
      const result = { canceled, ...(canceled ? empty : selection) }
      const invoke = mock.fn(async () => result)
      const bridge = load('src/share/preload/main.ts', { electron: { ipcRenderer: { invoke } } }).default
      assert.equal(await bridge[method](options), result)
      assert.deepEqual(invoke.mock.calls.map(call => [...call.arguments]), [[method, options]])
    }
  }
})
