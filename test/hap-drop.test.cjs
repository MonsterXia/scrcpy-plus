const assert = require('node:assert/strict')
const { test } = require('node:test')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')
const { isObservable, observable, runInAction } = require('mobx')
const dom = new JSDOM('<body></body>')
global.window = dom.window; global.document = dom.window.document
global.IS_REACT_ACT_ENVIRONMENT = true
const { load, React } = require('./helpers/workspace-renderer.cjs')
const { createRoot } = require('react-dom/client')
const { act } = React
const harmonyScope = { platform: 'harmony', connectionGeneration: 3 }

const utilSource = transformSync(fs.readFileSync('src/renderer/lib/util.ts', 'utf8'), {
  loader: 'ts',
  format: 'cjs',
}).code

function fixture(overrides = {}) {
  const notifications = [], installs = [], resolvedFiles = [], dialogs = []
  const box = { exports: {} }
  vm.runInNewContext(utilSource, {
    module: box, exports: box.exports, document, window,
    preload: {
      getPathForFile(file) {
        resolvedFiles.push(file)
        if (file.unreadable) throw Error('unreadable')
        return file.nativePath
      },
    },
    main: {
      installBundle: async (...args) => { installs.push(structuredClone(args)) },
      beginAndroidInstall: async () => ({ platform: 'android', batch: 1, androidUserId: '12', connectionGeneration: 7 }),
      endAndroidInstall: async () => {},
      showOpenDialog: async options => {
        dialogs.push(structuredClone(options))
        return { canceled: true, filePaths: [] }
      },
      ...overrides,
    },
    require: name => name === 'common/util' ? { t: (key, args) => key + (args?.path || args?.name || '') }
      : name === 'share/renderer/lib/util' ? { notify: (...args) => notifications.push(structuredClone(args)) } : require(name),
  })
  return { util: box.exports, notifications, installs, resolvedFiles, dialogs }
}

test('dropped HAPs use only native paths and accept mixed-case extensions and spaces', async () => {
  const { util, installs, resolvedFiles, dialogs } = fixture()
  const files = [
    { nativePath: '/tmp/a b.HAP', path: '/tmp/decoy.hap' },
    { nativePath: '/tmp/readme.txt', name: 'decoy.hap' },
    { nativePath: '', path: '/tmp/decoy.hap' },
    { nativePath: '/tmp/upgrade.hap' },
  ]
  assert.equal(await util.installDroppedBundles('device', new Set(files), harmonyScope), true)
  assert.deepEqual(resolvedFiles, files)
  assert.deepEqual(installs, [['device', '/tmp/a b.HAP', harmonyScope], ['device', '/tmp/upgrade.hap', harmonyScope]])
  assert.deepEqual(dialogs, [])
})

test('a drop without a valid Harmony connection cannot reach the install bridge', async () => {
  const { util, installs, notifications } = fixture()
  assert.equal(await util.installDroppedBundles('device', [{ nativePath: 'sample.hap' }]), false)
  assert.deepEqual(installs, [])
  assert.deepEqual(notifications, [['installBundleErr', { icon: 'error' }]])
})

test('unreadable files do not prevent a later APK from installing', async () => {
  const { util, installs, resolvedFiles, notifications } = fixture()
  const files = [{ unreadable: true }, { nativePath: '/tmp/ignore.hap' }, { nativePath: '/tmp/good.APK' }, { unreadable: true }]
  assert.equal(await util.installDroppedBundles('android:usb', files), true)
  assert.deepEqual(resolvedFiles, files)
  assert.deepEqual(installs, [['android:usb', '/tmp/good.APK', { platform: 'android', androidUserId: '12', connectionGeneration: 7 }]])
  assert.deepEqual(notifications, [
    ['installDropReadFailed', { icon: 'error' }],
    ['bundleInstalling/tmp/good.APK', { icon: 'info' }],
    ['bundleInstalled/tmp/good.APK', { icon: 'success' }],
  ])
})

test('missing targets, unsupported formats and unreadable drops have distinct feedback', async () => {
  const { util, installs, resolvedFiles, notifications } = fixture()
  const unsupported = { nativePath: '/tmp/a.txt' }
  const unreadable = { unreadable: true }
  assert.equal(await util.installDroppedBundles(undefined, [{ nativePath: '/tmp/a.hap' }]), false)
  assert.deepEqual(resolvedFiles, [])
  assert.equal(await util.installDroppedBundles('device', [unsupported]), false)
  assert.equal(await util.installDroppedBundles('android:usb', [unsupported]), false)
  assert.equal(await util.installDroppedBundles('device', [unreadable]), false)
  assert.deepEqual(installs, [])
  assert.deepEqual(notifications, [
    ['installDropNoDevice', { icon: 'error' }],
    ['installDropUnsupported', { icon: 'error' }],
    ['apkDropUnsupported', { icon: 'error' }],
    ['installDropReadFailed', { icon: 'error' }],
  ])
})

test('the chooser keeps the native multi-file options and cancellation result for both platforms', async () => {
  const { util, dialogs, installs, notifications } = fixture()
  assert.equal(await util.installBundles('device', undefined, harmonyScope), false)
  assert.equal(await util.installBundles('android:usb'), false)
  assert.equal(await util.installBundles('device', []), false)
  assert.deepEqual(dialogs, [
    { properties: ['openFile', 'multiSelections'], filters: [{ name: 'hapFile', extensions: ['hap'] }] },
    { properties: ['openFile', 'multiSelections'], filters: [{ name: 'apkFile', extensions: ['apk'] }] },
  ])
  assert.deepEqual(installs, [])
  assert.deepEqual(notifications, [])
})

test('the chooser sends exact paths in sequence and reports a partially successful batch', async () => {
  const paths = ['C:\\Install Files\\broken.HAP', 'C:\\Install Files\\good.hap', 'C:\\Install Files\\broken again.HAP']
  const transfers = []
  const { util, notifications } = fixture({
    showOpenDialog: async () => ({ canceled: false, filePaths: paths }),
    installBundle: (key, path) => {
      const settlement = Promise.withResolvers()
      transfers.push({ key, path, ...settlement })
      return settlement.promise
    },
  })

  const result = util.installBundles('device', undefined, harmonyScope)
  await new Promise(setImmediate)
  assert.deepEqual(transfers.map(({ path }) => path), paths.slice(0, 1))
  transfers[0].reject(new Error('installation failed'))
  await new Promise(setImmediate)
  assert.deepEqual(transfers.map(({ path }) => path), paths.slice(0, 2))
  transfers[1].resolve()
  await new Promise(setImmediate)
  assert.deepEqual(transfers.map(({ path }) => path), paths)
  transfers[2].reject(new Error('installation failed again'))
  assert.equal(await result, true)
  assert.deepEqual(transfers.map(({ key }) => key), ['device', 'device', 'device'])
  assert.deepEqual(notifications.map(([, { icon }]) => icon), ['info', 'error', 'info', 'success', 'info', 'error'])
})

test('explicit paths skip the chooser and a wholly failed batch returns false', async () => {
  const attempted = []
  const { util, dialogs, notifications } = fixture({
    installBundle: async (...args) => {
      attempted.push(args)
      throw Error('bridge rejected')
    },
  })
  const paths = ['/tmp/first.apk', '/tmp/second.apk']
  assert.equal(await util.installBundles('android:usb', paths), false)
  assert.deepEqual(dialogs, [])
  assert.deepEqual(structuredClone(attempted), paths.map(path => ['android:usb', path, { platform: 'android', androidUserId: '12', connectionGeneration: 7 }]))
  assert.deepEqual(notifications.map(([message]) => message), [
    'bundleInstalling/tmp/first.apk', 'apkInstallFailed/tmp/first.apk',
    'bundleInstalling/tmp/second.apk', 'apkInstallFailed/tmp/second.apk',
  ])
})

for (const source of ['drop', 'chooser', 'catalog']) {
  test(`APK ${source} binds one Android user and stops the batch on a switch`, async () => {
    const paths = ['one.apk', 'two.apk', '<three>.apk']
    const sent = [], attempts = []
    let user = '12', reads = 0
    const { util, notifications } = fixture({
      beginAndroidInstall: async () => { reads++; return { platform: 'android', batch: 1, androidUserId: user, connectionGeneration: 7 } },
      showOpenDialog: async () => {
        if (source === 'chooser') user = '24'
        return { filePaths: paths }
      },
      installBundle: async (_, path, scope) => {
        attempts.push(scope.androidUserId)
        if (user !== scope.androidUserId) return 'user-changed'
        sent.push(user)
        user = '24'
      },
    })
    const result = source === 'drop'
      ? await util.installDroppedBundles('android:usb', paths.map(nativePath => ({ nativePath })))
      : await util.installBundles('android:usb', undefined, source === 'catalog' ? { platform: 'android', connectionGeneration: 7, androidUserId: user } : undefined)
    assert.equal(reads, source === 'catalog' ? 0 : 1)
    assert.equal(result, source !== 'chooser')
    assert.deepEqual(attempts, source === 'chooser' ? ['12'] : ['12', '12'])
    assert.deepEqual(sent, source === 'chooser' ? [] : ['12'])
    assert.equal(notifications.at(-1)[0], 'apkUserChanged' + (source === 'chooser' ? 'one.apk, ' : '') + 'two.apk, &lt;three&gt;.apk')
  })
}

test('chooser cancellation, failure and a stale transport all end the Android batch', async () => {
  for (const result of ['cancel', 'failure', 'replaced']) {
    const ended = [], attempted = []
    const f = fixture({
      async showOpenDialog() {
        if (result === 'failure') throw Error('chooser failed')
        return { filePaths: result === 'cancel' ? [] : ['one.apk', 'two.apk'] }
      },
      async installBundle(_, path) { attempted.push(path); return 'connection-changed' },
      async endAndroidInstall(batch) { ended.push(batch) },
    })
    assert.equal(await f.util.installBundles('android:usb'), false)
    assert.deepEqual(ended, [1])
    assert.deepEqual(attempted, result === 'replaced' ? ['one.apk'] : [])
    if (result === 'replaced') assert.equal(f.notifications.at(-1)[0], 'targetNotConnected')
  }
})

test('an unavailable APK user prevents opening the chooser or installing', async () => {
  const f = fixture({ beginAndroidInstall: async () => { throw Error('unavailable') } })
  assert.equal(await f.util.installBundles('android:usb'), false)
  assert.deepEqual(f.dialogs, [])
  assert.deepEqual(f.installs, [])
  assert.deepEqual(f.notifications, [['installBundleErr', { icon: 'error' }]])
})

// Exercise the document listener with the real workspace and cached Applications panel.
async function androidWorkspace(t, withFiles = false) {
  const target = { key: 'android:a', platform: 'android', connectionGeneration: 1 }
  const store = observable({
    get targets() { return [this.toolDevice] },
    toolDevice: target, overviewTarget: target, ready: true, panel: 'application', application: { sysBundle: false },
    selectPanel(id) { this.panel = id },
  })
  const lists = [], reads = [], attempts = [], sent = [], notices = []
  const fileCalls = []
  let user = '12', workspaceGeneration = 82
  const main = {
    selectAndroidTools: async key => key ? workspaceGeneration : undefined,
    async runDeviceFiles(key, request, _id, generation, files) {
      if (request.op === 'list') return { status: 'listed', entries: [], connectionGeneration: 81 }
      fileCalls.push({ key, request, generation, files })
      return { status: 'cancelled' }
    },
    async cancelDeviceFiles() {},
    getBundles: () => {
      const pending = Promise.withResolvers()
      lists.push(pending)
      return pending.promise
    },
    getBundleInfos: async (_, names) => names.map(bundleName => ({ bundleName, label: bundleName })),
    beginAndroidInstall: async key => { reads.push(key); return { platform: 'android', batch: 1, androidUserId: user, connectionGeneration: 7 } },
    endAndroidInstall: async () => {},
    installBundle: async (key, path, scope) => {
      attempts.push([key, path, scope.androidUserId, scope.connectionGeneration])
      if (scope.androidUserId !== user) return 'user-changed'
      sent.push(user)
    },
  }
  const empty = () => null
  const mocks = {
    './store': store, '../../store': store,
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: key => notices.push(key) },
    'share/renderer/lib/contextMenu': empty,
    './components/files/DeviceFiles': { __esModule: true, default: empty, DeviceFileRecoveryNotices: empty },
    './components/workspace/DeviceSwitcher': empty,
    '../workspace/DeviceSwitcher': { __esModule: true, default: empty, deviceName: target => target.key },
    './ApplicationCollection': ({ entries }) => entries.map(info => info.label).join(' '),
    './BundleInfoModal': empty,
  }
  for (const name of [
    'devices/Devices', 'overview/Overview', 'process/Process', 'shell/Shell', 'layout/Layout',
    'screenshot/Screenshot', 'webview/Webview', 'deviceLogs/DeviceLogs', 'settings/SettingsContent',
    'ios/IosDeviceTools', 'ios/IosWdaTools', 'ios/IosWebTools',
  ]) mocks['./components/' + name] = empty
  if (withFiles) delete mocks['./components/files/DeviceFiles']
  const App = load('src/renderer/main/App.tsx', mocks, {
    main, TextEncoder, preload: { getPathForFile: file => file.name },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(App)))
  return {
    host, attempts, sent, reads, notices, fileCalls,
    replace: () => { workspaceGeneration++ },
    switchUser: id => { user = id },
    catalog: (index, androidUserId, names = [], connectionGeneration = store.toolDevice.connectionGeneration) => act(async () => {
      lists[index].resolve({ names, scope: { platform: 'android', androidUserId, connectionGeneration } })
    }),
    go: panel => act(async () => host.querySelector('[data-navigation="' + panel + '"]').click()),
    select: (key, connectionGeneration) => act(async () => runInAction(() => {
      store.toolDevice = store.overviewTarget = { ...target, key, connectionGeneration }
    })),
    drop: (selector = 'main > header') => act(async () => {
      const event = new window.Event('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files: [{ name: 'one.apk' }, { name: 'two.apk' }] } })
      host.querySelector(selector).dispatchEvent(event)
      assert.equal(event.defaultPrevented, true)
    }),
  }
}

test('dropping APKs in Files only requests a transfer and leaving Files removes that listener', async t => {
  const f = await androidWorkspace(t, true)
  await f.catalog(0, '12', ['example.app'])
  await f.go('files')
  await f.drop('#panel-files')
  assert.deepEqual(f.attempts, [])
  assert.deepEqual(f.reads, [])
  assert.equal(f.fileCalls.length, 1)
  assert.equal(f.fileCalls[0].request.op, 'batchUpload')
  assert.equal(f.fileCalls[0].request.path, '/sdcard')
  assert.equal(f.fileCalls[0].generation, 81)
  assert.deepEqual(Array.from(f.fileCalls[0].files, file => file.name), ['one.apk', 'two.apk'])
  await f.go('overview')
  await f.drop()
  assert.equal(f.fileCalls.length, 1)
  assert.deepEqual(f.sent, ['12', '12'])
})

test('window drops use the visible Android catalog user, even outside its panel, until navigation', async t => {
  const f = await androidWorkspace(t)
  await f.catalog(0, '12', ['example.app'], 82)
  assert.match(f.host.querySelector('[data-application]').textContent, /example\.app/)
  f.switchUser('24')
  await f.drop()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.attempts, [['android:a', 'one.apk', '12', 82]])
  assert.equal(f.notices.at(-1), 'apkUserChanged')
  assert.deepEqual(f.reads, [])

  await f.go('overview')
  await f.drop()
  assert.deepEqual(f.reads, ['android:a'])
  assert.deepEqual(f.sent, ['24', '24'])
  await f.go('application')
  await f.drop('[data-application]')
  assert.deepEqual(f.reads, ['android:a'])
  assert.deepEqual(f.sent, ['24', '24'])
  assert.equal(f.attempts.at(-1)[2], '12')
})

test('returning to a workspace with a different ADB connection requires a new app list', async t => {
  const f = await androidWorkspace(t)
  await f.catalog(0, '12', ['old.app'], 82)
  await f.go('overview')
  f.replace()
  await f.go('application')
  await f.drop()
  assert.deepEqual(f.attempts, [])
  await f.catalog(1, '12', ['new.app'], 83)
  await f.drop()
  assert.deepEqual(f.attempts, [['android:a', 'one.apk', '12', 83], ['android:a', 'two.apk', '12', 83]])
})

test('APK drops require a matching catalog across device changes, reconnection and empty lists', async t => {
  const f = await androidWorkspace(t)
  await f.drop()
  assert.deepEqual(f.attempts, [])
  assert.deepEqual(f.notices, ['installBundleErr'])
  await f.catalog(0, '12')
  await f.drop()
  assert.deepEqual(f.sent, ['12', '12'])
  f.switchUser('24')
  await f.select('android:b', 1)
  await f.drop()
  await f.select('android:b', 2)
  await f.catalog(1, '12')
  await f.drop()
  assert.equal(f.attempts.length, 2)
  await f.catalog(2, '24')
  await f.drop()
  assert.deepEqual(f.attempts.slice(2), [
    ['android:b', 'one.apk', '24', 2],
    ['android:b', 'two.apk', '24', 2],
  ])
  assert.deepEqual(f.reads, [])
})

test('refreshing Applications clears the old APK user until the new catalog arrives', async t => {
  const f = await androidWorkspace(t)
  await f.catalog(0, '12')
  f.switchUser('24')
  await f.drop()
  assert.deepEqual(f.attempts, [['android:a', 'one.apk', '12', 1]])
  await act(async () => f.host.querySelector('[data-action="refresh"]').click())
  await f.drop()
  assert.equal(f.attempts.length, 1)
  assert.equal(f.notices.at(-1), 'installBundleErr')
  await f.catalog(1, '24')
  await f.drop()
  assert.deepEqual(f.sent, ['24', '24'])
  assert.deepEqual(f.reads, [])
})

test('store writes snapshot MobX values and await the bridge', async () => {
  const writes = []
  const pending = Promise.withResolvers()
  const { util } = fixture({
    setMainStore: (...args) => {
      writes.push(args)
      return pending.promise
    },
  })
  const value = observable({ filters: [{ name: 'original' }] })
  let completed = false
  const saved = util.setMainStore('target', value).then(() => { completed = true })
  assert.equal(writes[0][0], 'target')
  const snapshot = writes[0][1]
  assert.equal(isObservable(snapshot), false)
  assert.equal(isObservable(snapshot.filters[0]), false)
  runInAction(() => { value.filters[0].name = 'changed' })
  assert.deepEqual(structuredClone(snapshot), { filters: [{ name: 'original' }] })
  await Promise.resolve()
  assert.equal(completed, false)
  pending.resolve()
  await saved
})

test('store writes forward plain values and propagate a bridge rejection', async () => {
  const writes = []
  const error = new Error('write failed')
  const { util } = fixture({
    setMainStore: async (...args) => {
      writes.push(args)
      if (args[0] === 'invalid') throw error
    },
  })
  const plain = { key: 'device' }
  await util.setMainStore('target', plain)
  await util.setMainStore('overviewTarget', null)
  await assert.rejects(util.setMainStore('invalid', false), error)
  assert.equal(writes[0][1], plain)
  assert.deepEqual(writes, [['target', plain], ['overviewTarget', null], ['invalid', false]])
})

test('notifications follow fullscreen entry and exit, including first notification while fullscreen', () => {
  const box = { exports: {} }
  let fullscreen = null
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen })
  const host = document.createElement('div'); document.body.append(host)
  class Notification {
    constructor(el) { this.el = el; el.className = 'test-notifications' }
    notify(text) { this.el.textContent = text }
  }
  vm.runInNewContext(transformSync(fs.readFileSync('src/share/renderer/lib/util.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module: box, exports: box.exports, document, window,
    require: name => name === '@scrcpy-plus/ui-notification' ? Notification : require(name),
  })
  fullscreen = host
  box.exports.notify('first')
  const el = document.querySelector('.test-notifications')
  assert.equal(el.parentElement, host)
  fullscreen = null; document.dispatchEvent(new dom.window.Event('fullscreenchange'))
  assert.equal(el.parentElement, document.body)
  fullscreen = host; document.dispatchEvent(new dom.window.Event('fullscreenchange'))
  assert.equal(el.parentElement, host)
  host.remove()
})

test('both install notifications render paths as text while the bridge receives the raw path', async () => {
  const { util, installs, notifications } = fixture()
  const path = `/tmp/<img src=x> & "'\` &lt;.HAP`
  await util.installDroppedBundles('device', [{ nativePath: path }], harmonyScope)
  assert.deepEqual(installs, [['device', path, harmonyScope]])
  const content = document.createElement('div')
  const escapedPath = '/tmp/&lt;img src=x&gt; &amp; &quot;&#x27;&#x60; &amp;lt;.HAP'
  assert.deepEqual(notifications, [
    [`bundleInstalling${escapedPath}`, { icon: 'info' }],
    [`bundleInstalled${escapedPath}`, { icon: 'success' }],
  ])
  for (const [message] of notifications) {
    content.innerHTML = message
    assert.equal(content.children.length, 0)
    assert.ok(content.textContent.endsWith(path))
  }
})

test('window drop listener handles toolbar/empty descendants once and releases listeners on cleanup', () => {
  const calls = []; let cleanup
  const box = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync('src/renderer/lib/usePackageDrop.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module: box, exports: box.exports, document,
    require: name => name === 'react' ? { useLayoutEffect: fn => { cleanup = fn() } }
      : name === './util' ? { installDroppedBundles: (...args) => calls.push(args) } : require(name),
  })
  box.exports.default({ key: 'first-device', ...harmonyScope })
  const child = document.createElement('div'); document.body.appendChild(child)
  const fire = (type, handled = false) => {
    const event = new dom.window.Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [{ name: 'a.hap' }] } })
    if (handled) event.preventDefault()
    child.dispatchEvent(event)
    return event
  }
  assert.ok(fire('dragover').defaultPrevented)
  assert.ok(fire('drop').defaultPrevented)
  assert.equal(calls.length, 1)
  fire('drop', true)
  assert.equal(calls.length, 1)
  cleanup(); fire('drop')
  assert.equal(calls.length, 1)
  box.exports.default({ key: 'second-device', ...harmonyScope }); fire('drop')
  assert.equal(calls[1][0], 'second-device')
  assert.deepEqual(structuredClone(calls[1][2]), harmonyScope)
  cleanup(); child.remove()
})
