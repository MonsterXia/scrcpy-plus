// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { join, sep } = require('node:path')
const { test } = require('node:test')
const { productName } = require('../package.json')
const load = require('./helpers/load-ios.cjs')

const shared = join(__dirname, '../src/share/main')

function start(platform, ownsLock, name = 'Electron') {
  const calls = []
  const record = label => (...args) => calls.push([label, ...args])
  const app = Object.assign(new EventEmitter(), {
    name,
    setName: record('name'),
    disableHardwareAcceleration: record('disable acceleration'),
    requestSingleInstanceLock() {
      calls.push(['lock'])
      return ownsLock
    },
    quit: record('quit'),
  })
  load(join(shared, 'index.ts'), {
    electron: {
      app,
      session: {
        defaultSession: {
          setSpellCheckerLanguages: languages => calls.push(['spellcheck', ...languages]),
        },
      },
    },
    'node:process': { platform, exit: record('exit') },
    'custom-electron-titlebar/main': { setupTitlebar: record('titlebar') },
    './lib/language': { init: record('language') },
    './lib/theme': { init: record('theme') },
    './lib/ipc': { init: record('ipc') },
    './lib/updater': { init: record('updater') },
  })
  return { app, calls }
}

test('a second instance quits without attaching any ready work', () => {
  const { app, calls } = start('win32', false)
  assert.deepEqual(calls, [['lock'], ['quit'], ['exit', 0]])
  assert.equal(app.listenerCount('ready'), 0)
})

for (const platform of ['win32', 'darwin', 'linux']) {
  test(platform + ' initializes shared services synchronously before desktop windows', () => {
    const { app, calls } = start(platform, true)
    const beforeReady = [['lock'], ['name', productName]]
    if (platform !== 'darwin') beforeReady.push(['disable acceleration'])
    assert.deepEqual(calls, beforeReady)
    calls.length = 0
    app.on('ready', () => calls.push(['desktop']))
    app.emit('ready')
    const expected = [['titlebar'], ['language'], ['theme'], ['ipc'], ['updater'], ['desktop']]
    if (platform === 'linux') expected.unshift(['spellcheck'])
    assert.deepEqual(calls, expected)
  })
}

test('startup preserves the product name already applied by the profile entry', () => {
  const { calls } = start('darwin', true, productName)
  assert.deepEqual(calls, [['lock']])
})

function utilities({ root = __dirname, development = false, nativeTheme, onRequest, onDebug } = {}) {
  return load(join(shared, 'lib/util.ts'), {
    electron: {
      app: {
        getAppPath: () => root,
        getPath: name => join(__dirname, name) + sep,
      },
      nativeTheme,
      ipcMain: { handle: onRequest },
    },
    'node:url': { fileURLToPath: () => join(root, 'main/index.js') },
    'node:process': { env: {}, resourcesPath: join(__dirname, 'external') + sep },
    '../../common/util': { isDev: () => development },
    '../../common/log': name => ({ debug: (...args) => onDebug(name, ...args) }),
  })
}

test('only the bundle root can select unpacked files, even with ASAR text in other paths', () => {
  const parent = join(__dirname, 'app.asar.backup')
  const archive = join(parent, 'app.asar')
  const nested = 'data/app.asar/index.json'
  const packed = utilities({ root: archive })
  assert.equal(packed.resolve('renderer/index.html'), join(archive, 'renderer/index.html'))
  assert.equal(packed.resolveUnpack(nested), join(archive + '.unpacked', nested))
  assert.equal(packed.resolveResources(nested), join(__dirname, 'external', nested))

  const loose = utilities({ root: parent })
  assert.equal(loose.resolveUnpack(nested), join(parent, nested))
  assert.equal(loose.resolveResources(nested), join(parent, 'resources', nested))
  const dev = utilities({ root: join(archive, 'dist'), development: true })
  assert.equal(dev.resolve(nested), join(archive, nested))
  assert.equal(dev.resolveUnpack(nested), dev.resolve(nested))
})

test('path helpers preserve absolute inputs and normalize trailing separators', () => {
  const packed = utilities({ root: join(__dirname, 'app.asar') })
  const dev = utilities({ development: true })
  const target = join(__dirname, 'already resolved', '文件')
  for (const { resolve, resolveUnpack, resolveResources, getUserDataPath } of [packed, dev]) {
    for (const locate of [resolve, resolveUnpack, resolveResources, getUserDataPath]) {
      assert.equal(locate(target + sep), target)
      assert.equal(locate('nested' + sep), locate('nested'))
    }
  }
  assert.equal(packed.getUserDataPath(''), join(__dirname, 'userData'))
  assert.equal(packed.resolveResources(''), join(__dirname, 'external'))
  assert.equal(dev.getUserDataPath(''), join(__dirname, 'appData', productName))
})

test('explicit theme wins over system colors and automatic mode tracks live changes', () => {
  const nativeTheme = { themeSource: 'light', shouldUseDarkColors: true }
  const { getTheme } = utilities({ nativeTheme })
  assert.equal(getTheme(), 'light')
  nativeTheme.themeSource = 'system'
  assert.equal(getTheme(), 'dark')
  nativeTheme.shouldUseDarkColors = false
  assert.equal(getTheme(), 'light')
  nativeTheme.themeSource = 'dark'
  assert.equal(getTheme(), 'dark')
})

test('shared IPC omits Electron events, logs only channel names and preserves failures', async () => {
  const routes = new Map()
  const logs = []
  const { handleEvent } = utilities({
    onRequest: (channel, callback) => routes.set(channel, callback),
    onDebug: (...args) => logs.push(args),
  })
  const event = { sender: {} }
  const failure = new Error('fixture')
  handleEvent('echo', (...args) => args)
  handleEvent('throw', () => { throw failure })
  handleEvent('reject', async () => { throw failure })
  assert.deepEqual(routes.get('echo')(event, 0, null, 'private'), [0, null, 'private'])
  assert.deepEqual(routes.get('echo')(event), [])
  assert.throws(() => routes.get('throw')(event), error => error === failure)
  await assert.rejects(routes.get('reject')(event), error => error === failure)
  assert.deepEqual(logs, ['echo', 'echo', 'throw', 'reject'].map(name => ['handleEvent', name]))
})
