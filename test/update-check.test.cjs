const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')

// Keep the simulated release order stable when the real package version changes.
const installedVersion = '1.0.5-dev.7'
function fixture(check, { platform = 'win32', arch = 'x64', packaged = true, version = installedVersion, download, installWindows } = {}) {
  const states = [], opened = [], channels = []
  const autoUpdater = new EventEmitter()
  let checks = 0, action, closes = 0, cancellations = 0, focused = 0
  let windowOpen = false, windows = 0
  autoUpdater.setFeedURL = () => {}
  autoUpdater.checkForUpdates = () => { checks++; return check(autoUpdater) }
  autoUpdater.downloadUpdate = token => download(token)
  const installs = []
  autoUpdater.quitAndInstall = (...options) => installs.push(options)
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync('src/share/main/lib/updater.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports, process: { platform, arch }, console, URL,
    require(id) {
      if (id === 'electron') return { app: { isPackaged: packaged }, shell: { openExternal: async url => { opened.push(url) } } }
      if (id === 'electron-updater') return { autoUpdater }
      if (id.endsWith('/window/update')) return {
        showUpdateWindow: (state, callback) => { states.push(state); action = callback; windowOpen = true; windows++ },
        setUpdateState: state => {
          if (!windowOpen) return false
          states.push(state)
          return true
        },
        closeUpdateWindow: () => { closes++; action('close') },
        focusUpdateWindow: () => focused++,
      }
      if (id.endsWith('/installWindowsUpdate')) return {
        installWindowsUpdate: async (...args) => { installs.push(args); await installWindows?.() },
      }
      if (id.endsWith('/updateDownload')) return { downloadInstaller: (updater, executor, installer, token) => updater.downloadUpdate(token) }
      if (id.endsWith('/ReleaseProvider')) return { getReleaseExecutor: () => ({}), beginReleaseCheck: beta => { channels.push(beta); return () => {} }, cancelReleaseChecks: () => cancellations++ }
      if (id === 'semver' || id === 'builder-util-runtime') return require(id)
      if (id === '@scrcpy-plus/utilities/isMac') return true
      if (id.endsWith('package.json')) return { ...require('../package.json'), version }
      throw new Error(`Unexpected import ${id}`)
    },
  })
  module.exports.init()
  return { api: module.exports, states, opened, installs, channels, autoUpdater, action: value => action(value),
    destroyWindow: () => { windowOpen = false; return action('close') }, windows: () => windows,
    checks: () => checks, closes: () => closes, cancellations: () => cancellations, focused: () => focused }
}
const flush = () => new Promise(resolve => setImmediate(resolve))
function result(available = false) {
  const version = available ? '1.0.5-rc.1' : installedVersion
  return { isUpdateAvailable: available, updateInfo: { version, tag: 'v' + version } }
}
const asset = url => ({ url, sha512: createHash('sha512').update('fixture').digest('base64'), size: 7 })
const installable = (...files) => ({ ...result(true), updateInfo: { ...result(true).updateInfo, files } })
const windowsInstaller = asset('Scrcpy-Plus-1.0.5-rc.1-win-x64.exe')

for (const [available, status] of [[false, 'upToDate'], [true, 'available']]) {
  test(`immediate progress is replaced by ${status} in the same presentation`, async () => {
    let resolve
    const f = fixture(() => new Promise(yes => { resolve = yes }))
    const task = f.api.checkUpdate()
    assert.equal(f.states[0].status, 'checking', 'progress must appear before the network completes')
    resolve(result(available)); await flush()
    assert.equal(f.states.at(-1).status, status)
    assert.equal(f.states.at(-1).latestVersion, available ? '1.0.5-rc.1' : installedVersion)
    f.action('close'); await task
    assert.equal(f.closes(), 1)
  })
}

test('cancel terminates the request and suppresses late results', async () => {
  let resolve
  const f = fixture(() => new Promise(yes => { resolve = yes }))
  const task = f.api.checkUpdate()
  f.action('cancel')
  assert.equal(f.cancellations(), 1)
  assert.equal(f.closes(), 1)
  resolve(result()); await task
  assert.deepEqual(f.states.map(s => s.status), ['checking'])
})

test('closing while checking suppresses late error events and permits another check', async () => {
  let reject
  const f = fixture(updater => new Promise((_resolve, no) => { reject = () => { updater.emit('error', new Error('late')); no(new Error('late')) } }))
  const task = f.api.checkUpdate()
  f.action('close'); reject(); await task
  assert.deepEqual(f.states.map(s => s.status), ['checking'])
  const next = f.api.checkUpdate()
  assert.equal(f.checks(), 2)
  f.action('cancel'); reject(); await next
})

test('repeated checks share one request and focus the existing window', async () => {
  const f = fixture(async () => result())
  const first = f.api.checkUpdate(), second = f.api.checkUpdate()
  assert.equal(f.checks(), 1)
  assert.equal(f.focused(), 1)
  await flush(); f.action('close'); await Promise.all([first, second])
})

for (const check of [() => { throw new Error('setup') }, async () => null, async updater => { const e = new Error('network'); updater.emit('error', e); throw e }]) {
  test('skipped or failed check becomes one inline error rather than a delayed native dialog', async () => {
    const f = fixture(check)
    const task = f.api.checkUpdate()
    await flush()
    assert.deepEqual(f.states.map(s => s.status), ['checking', 'error'])
    f.action('close'); await task
  })
}

test('only the available action opens the exact selected release', async () => {
  let resolve
  const f = fixture(() => new Promise(yes => { resolve = yes }))
  const task = f.api.checkUpdate()
  await f.action('openRelease')
  assert.deepEqual(f.opened, [])
  resolve(result(true)); await flush()
  await f.action('openRelease'); await task
  assert.deepEqual(f.opened, ['https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-rc.1'])
})


test('cancel resolves the UI immediately while a slow initialization drains before the next check', async () => {
  const resolves = []
  const f = fixture(() => new Promise(resolve => resolves.push(resolve)))
  const first = f.api.checkUpdate()
  f.action('cancel')
  await first
  const second = f.api.checkUpdate()
  assert.equal(f.states.at(-1).status, 'checking')
  assert.equal(f.checks(), 1)
  resolves[0](result()); await flush()
  assert.equal(f.checks(), 2)
  resolves[1](result()); await flush()
  f.action('close'); await second
})

test('a newer but incompatible or staged-out release is not described as no newer version', async () => {
  const f = fixture(async () => ({ ...result(true), isUpdateAvailable: false }))
  const task = f.api.checkUpdate(); await flush()
  assert.equal(f.states.at(-1).status, 'unavailable')
  f.action('close'); await task
})

test('an older release candidate leaves the installed stable version up to date', async () => {
  const f = fixture(async () => ({ ...result(true), isUpdateAvailable: false }), { version: '1.0.5' })
  const task = f.api.checkUpdate(); await flush()
  assert.equal(f.states.at(-1).status, 'upToDate')
  assert.equal(f.states.at(-1).currentVersion, '1.0.5')
  assert.equal(f.states.at(-1).latestVersion, '1.0.5-rc.1')
  f.action('close'); await task
})

test('a supported installer downloads once, reports progress, and installs only on confirmation', async () => {
  let finish
  let downloads = 0
  const f = fixture(async () => installable(windowsInstaller), {
    download: () => { downloads++; return new Promise(resolve => { finish = resolve }) },
    installWindows: async () => { throw new Error('installer unavailable') },
  })
  const task = f.api.checkUpdate(); await flush()
  assert.equal(f.states.at(-1).canDownload, true)
  await f.action('install')
  await f.action('download')
  await f.action('download')
  assert.equal(downloads, 1)
  assert.equal(f.states.at(-1).status, 'downloading')
  f.autoUpdater.emit('download-progress', { percent: 41.8 })
  assert.equal(f.states.at(-1).progress, 41)
  f.autoUpdater.emit('download-progress', { percent: 41.9, transferred: 419, total: 1000, bytesPerSecond: 14, phase: 'downloading' })
  assert.equal(f.states.at(-1).download.transferred, 419)
  assert.equal(f.states.at(-1).download.bytesPerSecond, 14)
  await f.action('install')
  finish(['/cache/installer.exe']); await flush()
  assert.equal(f.states.at(-1).status, 'ready')
  assert.deepEqual(f.installs, [])
  const install = f.action('install')
  assert.equal(f.states.at(-1).status, 'installing')
  await f.action('install')
  await install
  assert.deepEqual(f.installs, [['/cache/installer.exe', windowsInstaller]])
  assert.equal(f.states.at(-1).status, 'installFailed')
  f.action('close'); await task
})

test('closing during download cancels it and a new check waits for stale progress and completion to drain', async () => {
  let token, finish
  const f = fixture(async () => installable(windowsInstaller), {
    download: value => { token = value; return new Promise(resolve => { finish = resolve }) },
  })
  const first = f.api.checkUpdate(); await flush()
  await f.action('download')
  f.action('close'); await first
  assert.equal(token.cancelled, true)
  f.autoUpdater.allowPrerelease = true
  const second = f.api.checkUpdate()
  f.autoUpdater.allowPrerelease = false
  f.autoUpdater.emit('download-progress', { percent: 100 })
  assert.equal(f.checks(), 1)
  assert.equal(f.states.at(-1).status, 'checking')
  finish([]); await flush()
  assert.equal(f.channels[1], true)
  assert.equal(f.states.at(-1).status, 'available')
  assert.equal(f.autoUpdater.listenerCount('download-progress'), 0)
  f.action('close'); await second
})

test('failed downloads can be retried and native installation errors leave the release-page action available', async () => {
  let attempts = 0
  const f = fixture(async () => installable(windowsInstaller), {
    download: async () => { if (++attempts === 1) throw new Error('checksum mismatch'); return ['/cache/installer.exe'] },
    installWindows: async () => { throw new Error('installer could not launch') },
  })
  const task = f.api.checkUpdate(); await flush()
  await f.action('download'); await flush()
  assert.equal(f.states.at(-1).status, 'downloadFailed')
  await f.action('download'); await flush()
  assert.equal(f.states.at(-1).status, 'ready')
  await f.action('install')
  assert.equal(f.states.at(-1).status, 'installFailed')
  await f.action('openRelease'); await task
  assert.deepEqual(f.opened, ['https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-rc.1'])
})

test('source builds, DMG-only releases, wrong architectures and unsafe asset names use the release page', async () => {
  for (const [options, files] of [
    [{ packaged: false }, [windowsInstaller]],
    [{ platform: 'darwin', arch: 'arm64' }, [asset('Scrcpy-Plus-1.0.5-rc.1-mac-arm64.dmg')]],
    [{ platform: 'darwin', arch: 'arm64' }, [asset('Scrcpy-Plus-1.0.5-rc.1-mac-x64.zip')]],
    [{}, [asset('../Scrcpy-Plus-1.0.5-rc.1-win-x64.exe')]],
    [{}, [{ ...windowsInstaller, sha512: 'invalid' }]],
    [{}, [asset('other-win-x64.exe'), windowsInstaller]],
  ]) {
    const f = fixture(async () => installable(...files), options)
    const task = f.api.checkUpdate(); await flush()
    assert.equal(f.states.at(-1).canDownload, false)
    await f.action('download')
    assert.equal(f.states.at(-1).status, 'available')
    await f.action('openRelease'); await task
    assert.equal(f.opened.length, 1)
  }
})

test('a macOS update uses its architecture ZIP and a failed native handoff is left to the release page', async () => {
  const f = fixture(async () => installable(
    asset('Scrcpy Plus-1.0.5-rc.1-mac-arm64.zip'), asset('Scrcpy-Plus-1.0.5-rc.1-mac-arm64.dmg')
  ), { platform: 'darwin', arch: 'arm64', download: async () => [] })
  const task = f.api.checkUpdate(); await flush()
  assert.equal(f.states.at(-1).canDownload, true)
  await f.action('download'); await flush()
  await f.action('install')
  await f.destroyWindow()
  assert.strictEqual(f.api.checkUpdate(), task, 'a closed window cannot release the native installation in progress')
  f.autoUpdater.emit('error', new Error('signature rejected by macOS'))
  assert.equal(f.windows(), 2, 'show the fallback even if native installation already closed its window')
  assert.equal(f.states.at(-1).status, 'installFailed')
  await f.action('openRelease'); await task
  const reopened = f.api.checkUpdate(); await flush()
  assert.equal(f.states.at(-1).canDownload, false)
  f.action('close'); await reopened
})
