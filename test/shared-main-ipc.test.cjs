// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const fs = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('./helpers/load-ios.cjs')

const root = path.resolve(__dirname, '..')
const icon = readFileSync(path.join(root, 'src/renderer/icon/file.svg'), 'utf8')
const fallback = 'data:image/svg+xml;base64,' + Buffer.from(icon).toString('base64')
const channels = [
  'getCpuAndMem', 'getFileIcon', 'getMemStore', 'getOpenFile', 'isCustomTitlebar',
  'openExternal', 'openPath', 'openWindow', 'relaunch', 'resolveResources', 'sendToWindow',
  'setMemStore', 'showContextMenu', 'showItemInFolder', 'showOpenDialog', 'showProcess',
  'showSaveDialog', 'showTerminal', 'showVideo', 'toggleDevTools',
]

async function fixture(t, { platform = 'win32', development = true, argv = [], iconLookup, writeProbe } = {}) {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'scrcpy-shared-ipc-test-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const routes = new Map()
  const calls = []
  const staged = []
  const windows = new Map()
  const mirrors = new Map()
  const listeners = new Map()
  const menu = () => {}
  const register = (channel, run) => {
    assert.equal(routes.has(channel), false, channel + ' already registered')
    routes.set(channel, run)
  }
  const record = (action, result) => (...args) => {
    calls.push([action, ...args])
    return result
  }
  const openResult = { canceled: true, filePaths: [] }
  const saveResult = { canceled: false, filePath: 'chosen.png' }
  const resources = suffix => 'resources/' + suffix
  function inside(file) {
    const relative = path.relative(directory, file)
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative))
  }

  const api = load(path.join(root, 'src/share/main/lib/ipc.ts'), {
    electron: {
      app: {
        on(event, receive) { listeners.set(event, receive) },
        relaunch: record('relaunch'),
        quit: record('quit'),
        async getFileIcon(file, settings) {
          inside(file)
          assert.equal((await fs.stat(file)).size, 0)
          calls.push(['icon', file, settings.size])
          return iconLookup ? iconLookup(file) : { isEmpty: () => false, toDataURL: () => 'native-icon' }
        },
      },
      ipcMain: { handle: register },
      BrowserWindow: { fromWebContents: sender => windows.get(sender) },
      dialog: {
        showOpenDialog: record('open dialog', Promise.resolve(openResult)),
        showSaveDialog: record('save dialog', Promise.resolve(saveResult)),
      },
      shell: {
        openExternal: record('external', Promise.resolve()),
        openPath: record('path', Promise.resolve('')),
        showItemInFolder: record('reveal'),
      },
    },
    './util': {
      getUserDataPath: suffix => path.join(directory, suffix),
      resolveResources: resources,
      getOpenFileFromArgv: (args, ext) => args.find(arg => arg.endsWith(ext)) ?? '',
      handleEvent: (channel, action) => register(channel, (_, ...args) => action(...args)),
    },
    './window': {
      mirrorOwner: sender => mirrors.get(sender),
      pageContents: window => window.mirrorView?.webContents ?? window.webContents,
      create(options) {
        calls.push(['create', { ...options }])
        return { loadURL: record('load', Promise.resolve()) }
      },
      sendTo: record('send'),
      sendAll: record('broadcast'),
    },
    './contextMenu': { showContextMenu: menu },
    '../../common/util': { isDev: () => development },
    '../../common/log': () => ({ info() {}, warn() {} }),
    '../window/terminal': { showWin: record('terminal') },
    '../window/process': { showWin: record('process'), getCpuAndMem: () => ({ cpu: 5, memory: 10 }) },
    '../window/video': { showWin: record('video') },
    '../../../renderer/icon/file.svg?raw': icon,
    'node:os': { tmpdir: () => directory },
    'node:process': { platform, argv },
    'node:fs/promises': {
      ...fs,
      async mkdtemp(prefix) {
        inside(prefix)
        const probe = await fs.mkdtemp(prefix)
        staged.push(probe)
        return probe
      },
      writeFile(file, value, options) {
        inside(file)
        return writeProbe ? writeProbe(file, value, options) : fs.writeFile(file, value, options)
      },
    },
  })
  api.init()
  return {
    routes, calls, staged, directory, windows, mirrors, listeners, menu, openResult, saveResult,
    invoke: (name, ...args) => routes.get(name)({}, ...args),
    from: (sender, frame = sender.mainFrame) => ({ sender, senderFrame: frame }),
  }
}

test('shared IPC keeps bridge names, native result shapes and detached external windows', async t => {
  const f = await fixture(t)
  assert.deepEqual([...f.routes.keys()].sort(), channels)
  assert.equal(f.routes.get('showContextMenu'), f.menu)
  const openOptions = { properties: ['openDirectory'] }, saveOptions = { defaultPath: 'chosen.png' }
  assert.equal(await f.invoke('showOpenDialog', openOptions), f.openResult)
  assert.equal(await f.invoke('showSaveDialog', saveOptions), f.saveResult)
  assert.equal(f.invoke('openExternal', 'https://example.test/'), undefined)
  assert.equal(f.invoke('openPath', 'profile'), undefined)
  f.invoke('showItemInFolder', 'notes.txt')
  f.invoke('openWindow', 'devtools://devtools/bundled/inspector.html', 'devtools', {
    width: 740, minHeight: 480, preload: true, customTitlebar: true, menu: true,
  })
  f.invoke('sendToWindow', 'main', 'sample', 5, 'six')
  f.invoke('showTerminal')
  f.invoke('showVideo', 'file:///fixture.mp4')
  f.invoke('showProcess')
  f.invoke('relaunch')
  assert.deepEqual({ ...f.invoke('getCpuAndMem') }, { cpu: 5, memory: 10 })
  assert.equal(f.invoke('resolveResources', 'hdc/hdc.exe'), 'resources/hdc/hdc.exe')
  assert.deepEqual(f.calls.slice(0, 5), [
    ['open dialog', openOptions], ['save dialog', saveOptions], ['external', 'https://example.test/'],
    ['path', 'profile'], ['reveal', 'notes.txt'],
  ])
  const [[operation, options], ...rest] = f.calls.slice(5)
  assert.equal(operation, 'create')
  assert.equal(options.name, 'devtools')
  assert.equal(options.width, 740)
  assert.equal(options.minHeight, 480)
  for (const option of ['preload', 'customTitlebar', 'menu']) assert.equal(options[option], false)
  assert.deepEqual(rest, [
    ['load', 'devtools://devtools/bundled/inspector.html'], ['send', 'main', 'sample', 5, 'six'],
    ['terminal'], ['video', 'file:///fixture.mp4'], ['process'], ['relaunch'], ['quit'],
  ])
  f.invoke('openWindow', 'https://example.test/')
  assert.equal(f.calls.at(-2)[1].name, 'https://example.test/')
})

test('shared IPC limits browser URLs and confines resource names on both path conventions', async t => {
  const f = await fixture(t)
  for (const target of ['file:///fixture', 'fixture:open', '/relative', 'https://', 5]) {
    assert.equal(f.invoke('openExternal', target), undefined)
  }
  f.invoke('openExternal', 'http://example.test')
  f.invoke('openExternal', 'HTTPS://example.test/path')
  assert.deepEqual(f.calls, [
    ['external', 'http://example.test/'], ['external', 'https://example.test/path'],
  ])
  for (const name of ['/outside', '../outside', 'hdc/../outside', '..\\outside', 'C:outside',
    '\\\\server\\file', 'hdc/.. /outside', 'hdc/agent:stream', 'bad\u0000name', undefined]) {
    assert.throws(() => f.invoke('resolveResources', name), /Invalid resource path/)
  }
  assert.equal(f.invoke('resolveResources', 'hdc/hdc.exe'), 'resources/hdc/hdc.exe')
})

test('DevTools targets only a live main frame of a window during development', async t => {
  const f = await fixture(t)
  let toggles = 0
  const sender = { mainFrame: {}, isDestroyed: () => false, toggleDevTools: () => { toggles++ } }
  const owner = { webContents: sender, customTitlebar: false, isDestroyed: () => false }
  const toggle = f.routes.get('toggleDevTools')
  const titlebar = f.routes.get('isCustomTitlebar')
  toggle(f.from(sender))
  assert.equal(toggles, 0)
  f.windows.set(sender, owner)
  toggle(f.from(sender, {}))
  toggle(f.from(sender, null))
  assert.equal(toggles, 0)
  toggle(f.from(sender))
  assert.equal(toggles, 1)
  assert.equal(titlebar(f.from(sender)), false)
  assert.equal(titlebar(f.from(sender, {})), true)
  f.windows.delete(sender)
  f.mirrors.set(sender, { ...owner, customTitlebar: false, mirrorView: { webContents: sender } })
  toggle(f.from(sender))
  assert.equal(toggles, 2)
  assert.equal(titlebar(f.from(sender)), false)
  sender.isDestroyed = () => true
  toggle(f.from(sender))
  assert.equal(toggles, 2)
  assert.equal(titlebar(f.from(sender)), true)

  const production = await fixture(t, { development: false })
  sender.isDestroyed = () => false
  production.windows.set(sender, owner)
  production.routes.get('toggleDevTools')(production.from(sender))
  assert.equal(toggles, 2)
})

test('macOS remembers the latest native open-file event and otherwise uses the first exact argv suffix', async t => {
  const argv = ['executable', 'report.TXT', 'first.txt', 'second.txt']
  const mac = await fixture(t, { platform: 'darwin', argv })
  assert.equal(mac.invoke('getOpenFile', '.txt'), 'first.txt')
  mac.listeners.get('open-file')({}, '/fixture/sample.txt')
  assert.equal(mac.invoke('getOpenFile', '.txt'), '/fixture/sample.txt')
  mac.listeners.get('open-file')({}, '/fixture/latest.png')
  assert.equal(mac.invoke('getOpenFile', '.png'), '/fixture/latest.png')
  assert.equal(mac.invoke('getOpenFile', '.txt'), 'first.txt')
  assert.equal(mac.invoke('getOpenFile', '.csv'), '')
  const other = await fixture(t, { argv })
  assert.equal(other.listeners.has('open-file'), false)
  assert.equal(other.invoke('getOpenFile', '.txt'), 'first.txt')
})

test('memory IPC broadcasts one update per set and treats keys as isolated strings', async t => {
  const f = await fixture(t)
  assert.equal(f.invoke('getMemStore', 'constructor'), undefined)
  for (const value of [1, 1, undefined]) f.invoke('setMemStore', 'scale', value)
  assert.equal(f.invoke('getMemStore', 'scale'), undefined)
  assert.deepEqual(f.calls, [1, 1, undefined].map(value => ['broadcast', 'changeMemStore', 'scale', value]))
})

test('invalid and missing icon extensions return the app document glyph without staging', async t => {
  const f = await fixture(t)
  for (const invalid of ['', 'txt', '.a b', '.a\n', '.a/b', '.a\\b', '.a:b', '.a.', '.' + 'a'.repeat(32), null]) {
    assert.equal(await f.invoke('getFileIcon', invalid), fallback)
  }
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.staged, [])
  assert.deepEqual(await fs.readdir(f.directory), [])
})

test('simultaneous native icon requests own separate probes and cache the successful result after cleanup', async t => {
  const f = await fixture(t)
  assert.deepEqual(await Promise.all([
    f.invoke('getFileIcon', '.tar.gz'), f.invoke('getFileIcon', '.tar.gz'),
  ]), ['native-icon', 'native-icon'])
  assert.equal(f.calls.length, 2)
  assert.notEqual(path.dirname(f.calls[0][1]), path.dirname(f.calls[1][1]))
  for (const [, probe, size] of f.calls) {
    assert.equal(size, 'large')
    assert.ok(probe.endsWith('.tar.gz'))
  }
  assert.deepEqual(await fs.readdir(f.directory), [])
  assert.equal(await f.invoke('getFileIcon', '.tar.gz'), 'native-icon')
  assert.equal(f.calls.length, 2)
})

test('native icon failure or empty output releases its staging directory and can recover', async t => {
  let attempts = 0
  const f = await fixture(t, { platform: 'darwin', iconLookup() {
    if (++attempts === 1) throw new Error('native lookup failed')
    if (attempts === 2) return { isEmpty: () => true, toDataURL: () => assert.fail('empty icon encoded') }
    return { isEmpty: () => false, toDataURL: () => 'native-icon' }
  } })
  assert.equal(await f.invoke('getFileIcon', '.png'), fallback)
  assert.deepEqual(await fs.readdir(f.directory), [])
  assert.equal(await f.invoke('getFileIcon', '.png'), fallback)
  assert.deepEqual(await fs.readdir(f.directory), [])
  assert.equal(await f.invoke('getFileIcon', '.png'), 'native-icon')
  assert.deepEqual(await fs.readdir(f.directory), [])
  assert.deepEqual(f.calls.map(call => call[2]), ['normal', 'normal', 'normal'])
})

test('probe creation failure still cleans the directory before returning the fallback', async t => {
  const f = await fixture(t, { async writeProbe() { throw new Error('probe write failed') } })
  assert.equal(await f.invoke('getFileIcon', '.txt'), fallback)
  assert.deepEqual(f.calls, [])
  assert.deepEqual(await fs.readdir(f.directory), [])
})

test('window storage reuses the legacy JSON path and preserves its debounced format', async t => {
  const profile = await fs.mkdtemp(path.join(tmpdir(), 'scrcpy-shared-window-test-'))
  t.after(() => fs.rm(profile, { recursive: true, force: true }))
  const data = path.join(profile, 'data')
  const file = path.join(data, 'window.json')
  await fs.mkdir(data)
  await fs.writeFile(file, JSON.stringify({
    main: { bounds: { x: 0, y: 0, width: 960, height: 640 }, maximized: true },
    extra: 'old field',
  }))
  const open = () => load(path.join(root, 'src/share/main/lib/store.ts'), {
    './util': { getUserDataPath: suffix => path.join(profile, suffix) },
  })
  const stores = open()
  const store = stores.getWindowStore()
  assert.equal(stores.getWindowStore(), store)
  assert.equal(stores.getMemStore(), stores.getMemStore())
  assert.equal(store.get('main').maximized, true)
  const geometry = { bounds: { x: 20, y: 10, width: 1024, height: 720 } }
  store.set('main', geometry)
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).main.maximized, true)
  const expires = performance.now() + 4000
  let saved
  do {
    try {
      saved = JSON.parse(await fs.readFile(file, 'utf8'))
      if (saved.main.bounds.x === 20) break
    } catch (error) {
      // FileStore's asynchronous write may briefly expose an incomplete file.
      if (!(error instanceof SyntaxError)) throw error
    }
    await delay(25)
  } while (performance.now() < expires)
  assert.deepEqual(saved, { main: geometry, extra: 'old field' })
  assert.deepEqual(await fs.readdir(data), ['window.json'])
})

test('shared utility retains unpacked, ASAR and development roots and first literal argv match', () => {
  const registrations = new Map()
  function util(development, isolated, packed) {
    const bundle = path.join(root, packed ? 'resources/app.asar/main' : 'dist/main', 'index.js')
    return load(path.join(root, 'src/share/main/lib/util.ts'), {
      'node:url': { fileURLToPath: () => bundle },
      'node:process': { env: isolated ? { SCRCPY_PLUS_PROFILE: 'yes' } : {}, resourcesPath: path.join(root, 'resources') },
      electron: {
        app: {
          getAppPath: () => packed ? path.join(root, 'resources/app.asar') : root,
          getPath: name => path.join(root, name),
        },
        ipcMain: { handle: (channel, handler) => registrations.set(channel, handler) },
      },
      '../../common/util': { isDev: () => development },
      '../../common/log': () => ({ debug() {} }),
    })
  }
  const dev = util(true, false, false), isolated = util(true, true, false)
  const standalone = util(false, false, false), asar = util(false, false, true)
  assert.equal(dev.resolveResources('hdc'), path.join(root, 'resources/hdc'))
  assert.equal(standalone.resolveResources('hdc'), path.join(root, 'dist/resources/hdc'))
  const resource = 'metadata/app.asar.manifest'
  assert.equal(standalone.resolveResources(resource), path.join(root, 'dist/resources', resource))
  assert.equal(asar.resolveResources(resource), path.join(root, 'resources', resource))
  assert.equal(asar.resolveResources('hdc'), path.join(root, 'resources/hdc'))
  assert.equal(asar.resolveUnpack('bundle'), path.join(root, 'resources/app.asar.unpacked/bundle'))
  assert.equal(dev.getUserDataPath('data'), path.join(root, 'appData', require('../package.json').productName, 'data'))
  assert.equal(isolated.getUserDataPath('data'), path.join(root, 'userData/data'))
  assert.equal(standalone.getUserDataPath('data'), path.join(root, 'userData/data'))
  assert.equal(dev.getOpenFileFromArgv(['FILE.LOG', 'first.log', 'next.log'], '.log'), 'first.log')
  assert.equal(dev.getOpenFileFromArgv(['FILE.LOG'], '.log'), '')
  dev.handleEvent('echo', async (...args) => args.join(' '))
  return registrations.get('echo')({ sender: 'native event' }, 'one', 'two').then(value => {
    assert.equal(value, 'one two')
  })
})
