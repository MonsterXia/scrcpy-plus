const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')

function load(file, deps = {}, globals = {}) {
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports, process, URL, setTimeout, clearTimeout, ...globals,
    require: id => Object.hasOwn(deps, id) ? deps[id] : id.endsWith('package.json') ? require('../package.json') : require(id),
  })
  return module.exports
}
const { ReleaseProvider } = load('src/main/lib/ReleaseProvider.ts', { './releasePage': load('src/main/lib/releasePage.ts') })
function configure(updater, mac, arch, beta = false, runtime = {}) {
  const store = new EventEmitter()
  store.get = () => beta
  const nativeUpdater = new EventEmitter()
  const app = new EventEmitter()
  let quitting = 0, relaunches = 0
  app.quit = () => { quitting++ }
  app.relaunch = () => { relaunches++ }
  app.on('window-all-closed', () => {
    if (app.listenerCount('window-all-closed') === 1) app.quit()
  })
  const updateQuit = load('src/main/lib/updateQuit.ts')
  load('src/main/lib/updater.ts', {
    'electron-updater': { autoUpdater: updater },
    electron: { app, autoUpdater: nativeUpdater },
    '@scrcpy-plus/utilities/isMac': mac,
    './ReleaseProvider': { ReleaseProvider },
    './store': { getSettingsStore: () => store },
    './updateQuit': updateQuit,
  }, { process: { arch } }).init()
  Object.assign(runtime, { app, nativeUpdater, updateQuit, quitting: () => quitting, relaunches: () => relaunches })
  return store
}

test('updater lazy reads reuse the original promise, including rejection, until explicitly replaced', async () => {
  const { Lazy } = load('src/main/lib/updaterLazy.ts')
  let calls = 0
  const cached = new Lazy(() => {
    if (++calls === 1) throw new Error('synchronous failure')
    return Promise.reject(new Error('asynchronous failure'))
  })
  assert.equal(calls, 0)
  assert.throws(() => cached.value, /synchronous failure/)
  assert.equal(cached.hasValue, false)
  const pending = cached.value
  assert.equal(cached.hasValue, true)
  assert.equal(cached.value, pending)
  await assert.rejects(pending, /asynchronous failure/)
  assert.equal(cached.value, pending)
  const replacement = Promise.resolve('override')
  cached.value = replacement
  assert.equal(cached.value, replacement)
  assert.equal(calls, 2)
  const preset = new Lazy(() => assert.fail('unexpected initialization'))
  preset.value = replacement
  assert.equal(preset.hasValue, true)
  assert.equal(preset.value, replacement)
})

test('macOS preserves the process during native window teardown and schedules an app relaunch on a late error', () => {
  const runtime = {}
  configure({ setFeedURL() {} }, true, 'arm64', false, runtime)
  const { app, nativeUpdater, updateQuit, quitting, relaunches } = runtime
  app.emit('window-all-closed')
  assert.equal(quitting(), 1)
  nativeUpdater.emit('error', new Error('early native check error'))
  assert.equal(relaunches(), 0)
  nativeUpdater.emit('before-quit-for-update')
  assert.equal(updateQuit.closingForUpdate, true)
  app.emit('window-all-closed')
  assert.equal(quitting(), 1, 'the native installer owns quit after all windows close')
  nativeUpdater.emit('error', new Error('relaunch preparation failed'))
  assert.equal(updateQuit.closingForUpdate, false)
  assert.equal(relaunches(), 1)
  nativeUpdater.emit('before-quit-for-update')
  nativeUpdater.emit('error', new Error('repeated relaunch preparation error'))
  assert.equal(relaunches(), 1)
  app.emit('window-all-closed')
  assert.equal(quitting(), 2)
})

test('shared startup leaves the feed, channel and download policy to the application updater', () => {
  const updater = new EventEmitter()
  const feeds = []
  updater.setFeedURL = feed => feeds.push(feed)
  const shared = load('src/share/main/lib/updater.ts', {
    'electron-updater': { autoUpdater: updater },
    electron: {},
    '../../../main/lib/ReleaseProvider': {},
    '../../../main/lib/updateDownload': {},
    '../../../main/lib/installWindowsUpdate': {},
    '../../../main/window/update': {},
  })

  shared.init()
  assert.deepEqual(feeds, [])
  assert.equal(updater.channel, undefined)
  assert.equal(updater.autoDownload, undefined)
  assert.doesNotThrow(() => updater.emit('error', new Error('reported by check promise')))

  configure(updater, true, 'x64')
  assert.deepEqual(feeds.map(feed => feed.provider), ['custom'])
  assert.equal(feeds[0].updateProvider, ReleaseProvider)
  assert.equal(updater.channel, 'latest-x64')
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.equal(updater.allowDowngrade, false)
})

for (const [mac, arch, channel] of [[false, 'x64', 'latest'], [true, 'arm64', 'latest'], [true, 'x64', 'latest-x64']]) {
  test(`project update feed: mac=${mac}, arch=${arch}`, () => {
    let feed
    const updater = { channel: 'ECHO-latest', allowPrerelease: true, allowDowngrade: true, setFeedURL(value) { feed = value } }
    const settings = configure(updater, mac, arch)
    assert.equal(feed.provider, 'custom')
    assert.equal(feed.updateProvider, ReleaseProvider)
    assert.equal(updater.channel, channel)
    assert.equal(updater.forceDevUpdateConfig, true)
    assert.equal(updater.allowPrerelease, false)
    assert.equal(updater.allowDowngrade, false)
    assert.equal(updater.autoDownload, false)
    assert.equal(updater.autoInstallOnAppQuit, false)
    assert.equal(updater.disableWebInstaller, true)
    assert.equal(updater.disableDifferentialDownload, true)
    settings.emit('change', 'betaUpdate', true)
    assert.equal(updater.allowPrerelease, true)
    assert.equal(updater.allowDowngrade, false)
    settings.emit('change', 'betaUpdate', false)
    assert.equal(updater.allowPrerelease, false)
  })
}

test('real updater chooses stable or all prereleases from the saved preference without downgrading', async () => {
  const { AppUpdater } = require('electron-updater/out/AppUpdater')
  const updater = new AppUpdater(undefined, { version: '1.0.4-dev.0', isPackaged: false })
  updater.logger = { info() {}, warn() {}, error() {} }
  const requests = []
  updater.httpExecutor = { request: async options => {
    requests.push(options.path)
    if (options.hostname === 'api.github.com') return JSON.stringify([
      { tag_name: 'v1.0.5-rc.1', prerelease: true, draft: false },
      { tag_name: 'v1.0.3', prerelease: false, draft: false },
    ])
    const version = options.path.includes('/v1.0.3/') ? '1.0.3' : '1.0.5-rc.1'
    return `version: ${version}\nfiles:\n  - url: app.dmg\n    sha512: fixture\n`
  } }
  const settings = configure(updater, process.platform === 'darwin', process.arch, true)
  assert.equal(updater.isUpdaterActive(), true)
  const provider = await updater.clientPromise
  const preview = await provider.getLatestVersion()
  assert.equal(preview.version, '1.0.5-rc.1')
  assert.equal(await updater.isUpdateAvailable(preview), true)
  settings.emit('change', 'betaUpdate', false)
  const stable = await provider.getLatestVersion()
  assert.equal(stable.version, '1.0.3')
  assert.equal(await updater.isUpdateAvailable(stable), false)
  assert.ok(requests.at(-1).includes('/download/v1.0.3/latest'))
})


test('Beta Update is off in a fresh settings store and survives immediate write/reload', async () => {
  const os = require('node:os'), path = require('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-beta-settings-'))
  fs.mkdirSync(path.join(root, 'data'))
  const read = () => load('src/main/lib/store.ts', {
    './SettingsStore': load('src/main/lib/SettingsStore.ts'),
    'share/main/lib/util': { getUserDataPath: name => path.join(root, name) },
  }).getSettingsStore()
  try {
    let store = read()
    assert.equal(store.get('betaUpdate'), false)
    for (const value of [true, false]) {
      store.set('betaUpdate', value)
      assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'data/settings.json'), 'utf8')).betaUpdate, value)
      store = read()
      assert.equal(store.get('betaUpdate'), value)
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
