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
    openDevtools openExternal openPath openWindow relaunch resolveResources saveApplicationLogs sendToWindow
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
  const fixedRequests = require('./fixtures/desktop-preload-requests.cjs')
  const tools = `screencap getBundles getBundleInfos installBundle startBundle stopBundle
    cleanBundleData cleanBundleCache uninstallBundle getProcesses createShell activateShell writeShell
    killShell dumpLayout getTopBundle getWebviews openDeviceLogs closeDeviceLogs pauseDeviceLogs resumeDeviceLogs`.split(/\s+/)
  assert.deepEqual(Object.keys(bridge).sort(), [...fixedRequests.map(request => request.name), ...tools,
    'analyzePackage', 'nativeMirrorSelection', 'androidDisplayPower', 'runMirrorMedia', 'confirmMirrorMedia'].sort())
  for (const { name, channel, args } of fixedRequests) {
    await checkInvoke(invoke, bridge[name], channel, args)
    await checkInvoke(invoke, bridge[name], channel, ['example', 23, { test: true }])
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
  await assert.rejects(bridge.closeDeviceLogs('android:session'), error => error === failure)
  assert.deepEqual(invoke.mock.calls.map(call => [...call.arguments]), [['android:closeDeviceLogs', 'android:session']])
})

test('file drops resolve native File objects in preload and never trust a renderer path', async () => {
  setup()
  const native = { name: 'test.apk' }
  const electron = {
    ipcRenderer: { invoke: async (...args) => args },
    webUtils: { getPathForFile(file) { if (file === native) return '/picked/test.apk'; throw Error('not a file') } },
  }
  const bridge = load('src/preload/main.ts', {
    electron, 'share/preload/main': { default: {}, __esModule: true },
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }).default
  const request = { op: 'batchUpload', path: '/documents' }
  const sent = await bridge.runDeviceFiles('phone', request, 'id', 4, [native, '/private/path', { path: '/private/path' }])
  assert.deepEqual(Array.from(sent[5]), ['/picked/test.apk', '', ''])
  assert.deepEqual(await bridge.analyzePackage('id', native), ['analyzePackage', 'id', '/picked/test.apk'])
  assert.equal((await bridge.analyzePackage('id', '/private/path.apk')).error, 'invalid')
  assert.equal((await bridge.analyzePackage('id', { path: '/private/path.apk' })).error, 'invalid')
})

test('display power consumes only a live, trusted click for that direction', async () => {
  setup()
  const invoke = mock.fn(async (...args) => args)
  const electron = { ipcRenderer: { invoke } }
  const capture = [], bubble = []
  const bridge = load('src/preload/main.ts', {
    electron, 'share/preload/main': { default: {}, __esModule: true },
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }, { window: {
    HTMLButtonElement: window.HTMLButtonElement,
    addEventListener(name, listener, first) { if (name === 'click') (first ? capture : bubble).push(listener) },
  } }).default
  const button = document.createElement('button')
  const click = (options = {}) => {
    const event = { target: button, isTrusted: true, eventPhase: 2, ...options }
    capture.forEach(listener => listener(event))
    return event
  }
  const off = () => bridge.androidDisplayPower('off', 7)
  click()
  assert.equal(await off(), false)
  button.dataset.displayPower = 'on'
  click()
  button.dataset.displayPower = 'off'
  assert.equal(await off(), false)
  click({ eventPhase: 0 })
  assert.equal(await off(), false)
  click({ isTrusted: false })
  assert.equal(await off(), false)
  button.disabled = true
  click()
  assert.equal(await off(), false)
  button.disabled = false
  button.setAttribute('aria-disabled', 'true')
  click()
  assert.equal(await off(), false)
  assert.equal(invoke.mock.callCount(), 0)
  button.removeAttribute('aria-disabled')
  const dispatched = click()
  dispatched.eventPhase = 3
  bubble.forEach(listener => listener(dispatched))
  // A later window listener still runs in the bubble phase. The activation
  // must already have expired even before eventPhase drops back to zero.
  const stale = off()
  dispatched.eventPhase = 0
  assert.equal(await stale, false)
  assert.equal(await off(), false)
  assert.equal(invoke.mock.callCount(), 0)
  click()
  assert.deepEqual(await off(), ['androidDisplayPower', 'off', 7])
  assert.equal(await off(), false)
  button.dataset.displayPower = 'on'
  click()
  assert.deepEqual(await bridge.androidDisplayPower('on', 7), ['androidDisplayPower', 'on', 7])
})

test('reverse copy consumes one trusted click during dispatch and permits cancellation without a click', async () => {
  setup()
  const invoke = mock.fn(async (...args) => args)
  const electron = { ipcRenderer: { invoke } }
  let capture
  const bridge = load('src/preload/main.ts', {
    electron, 'share/preload/main': { default: {}, __esModule: true },
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }, { window: {
    HTMLButtonElement: window.HTMLButtonElement,
    addEventListener(name, listener, first) { if (name === 'click' && first) capture = listener },
  } }).default
  const button = document.createElement('button')
  const click = { target: button, isTrusted: true, eventPhase: 2 }
  const copy = () => bridge.nativeMirrorSelection('copy')
  assert.equal(await copy(), 'unavailable')
  capture(click)
  assert.equal(await copy(), 'unavailable')
  button.dataset.copySelection = 'cancel'
  capture(click)
  assert.equal(await copy(), 'unavailable')
  button.dataset.copySelection = 'copy'
  button.disabled = true
  capture(click)
  assert.equal(await copy(), 'unavailable')
  button.disabled = false
  capture({ ...click, isTrusted: false })
  assert.equal(await copy(), 'unavailable')
  capture({ ...click, eventPhase: 0 })
  assert.equal(await copy(), 'unavailable')
  assert.equal(invoke.mock.callCount(), 0)
  capture(click)
  assert.deepEqual(await copy(), ['nativeMirrorSelection', 'copy'])
  assert.equal(await copy(), 'unavailable')
  assert.equal(invoke.mock.callCount(), 1)
  assert.deepEqual(await bridge.nativeMirrorSelection('cancel'), ['nativeMirrorSelection', 'cancel'])
})

test('mirror drops consume native files once during a trusted event and require a separate confirmation click', async () => {
  setup()
  const photo = { name: 'a.JPG' }
  const invoke = mock.fn(async (...args) => args)
  const captured = { drop: [], click: [] }
  const electron = {
    ipcRenderer: { invoke },
    webUtils: { getPathForFile(file) { if (file !== photo) throw Error('Missing file'); return '/native/a.JPG' } },
  }
  const bridge = load('src/preload/main.ts', {
    electron, 'share/preload/main': { default: {}, __esModule: true },
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }, { window: {
    HTMLButtonElement: window.HTMLButtonElement,
    addEventListener(name, listener, first) { if (first) captured[name]?.push(listener) },
  } }).default
  const drop = { isTrusted: true, eventPhase: 1, dataTransfer: { files: [photo, { name: 'pkg.apk' }] } }
  const run = () => bridge.runMirrorMedia('id', ['/other/photo.jpg'])
  for (const change of [{ isTrusted: false }, { eventPhase: 0 }, { dataTransfer: { files: [{ name: 'fake.jpg' }] } }]) {
    captured.drop.forEach(receive => receive({ ...drop, ...change }))
    assert.equal((await run()).error, 'invalid')
  }
  assert.equal(invoke.mock.callCount(), 0)
  captured.drop.forEach(receive => receive(drop))
  const [channel, id, paths] = await run()
  assert.deepEqual([channel, id, Array.from(paths)], ['runMirrorMedia', 'id', ['/native/a.JPG']])
  assert.equal((await run()).error, 'invalid')
  const button = document.createElement('button')
  const click = { target: button, isTrusted: true, eventPhase: 1 }
  const confirm = async (changes = {}) => {
    captured.click.forEach(receive => receive({ ...click, ...changes }))
    return bridge.confirmMirrorMedia('id')
  }
  await confirm()
  button.dataset.mediaUpload = 'confirm'
  await confirm({ isTrusted: false })
  await confirm({ eventPhase: 0 })
  button.disabled = true
  await confirm()
  assert.equal(invoke.mock.callCount(), 1)
  button.disabled = false
  assert.deepEqual(await confirm(), ['confirmMirrorMedia', 'id'])
  await bridge.confirmMirrorMedia('id')
  assert.equal(invoke.mock.callCount(), 2)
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
  await assert.rejects(files.writeFileAtomically(file, null))
  assert.equal(await files.readFile(file, 'utf8'), 'Hello')
  await files.writeFileAtomically(file, Uint8Array.of(1, 2, 3))
  assert.deepEqual([...await files.readFile(file)], [1, 2, 3])
  assert.deepEqual(await fs.readdir(child), ['sample'])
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
