const assert = require('node:assert/strict')
const { test } = require('node:test')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')
const { isObservable, observable, runInAction } = require('mobx')
const dom = new JSDOM('<body></body>')
global.window = dom.window; global.document = dom.window.document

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
      installBundle: async (...args) => { installs.push(args) },
      showOpenDialog: async options => {
        dialogs.push(structuredClone(options))
        return { canceled: true, filePaths: [] }
      },
      ...overrides,
    },
    require: name => name === 'common/util' ? { t: (key, args) => key + (args?.path || '') }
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
  assert.equal(await util.installDroppedBundles('device', new Set(files)), true)
  assert.deepEqual(resolvedFiles, files)
  assert.deepEqual(installs, [['device', '/tmp/a b.HAP'], ['device', '/tmp/upgrade.hap']])
  assert.deepEqual(dialogs, [])
})

test('unreadable files do not prevent a later APK from installing', async () => {
  const { util, installs, resolvedFiles, notifications } = fixture()
  const files = [{ unreadable: true }, { nativePath: '/tmp/ignore.hap' }, { nativePath: '/tmp/good.APK' }, { unreadable: true }]
  assert.equal(await util.installDroppedBundles('android:usb', files), true)
  assert.deepEqual(resolvedFiles, files)
  assert.deepEqual(installs, [['android:usb', '/tmp/good.APK']])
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
  assert.equal(await util.installBundles('device'), false)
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

  const result = util.installBundles('device')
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
  assert.deepEqual(attempted, paths.map(path => ['android:usb', path]))
  assert.deepEqual(notifications.map(([message]) => message), [
    'bundleInstalling/tmp/first.apk', 'installBundleErr',
    'bundleInstalling/tmp/second.apk', 'installBundleErr',
  ])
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
    require: name => name === 'luna-notification' ? Notification : require(name),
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
  await util.installDroppedBundles('device', [{ nativePath: path }])
  assert.deepEqual(installs, [['device', path]])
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
  vm.runInNewContext(transformSync(fs.readFileSync('src/renderer/lib/useHapDrop.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module: box, exports: box.exports, document,
    require: name => name === 'react' ? { useEffect: fn => { cleanup = fn() } }
      : name === './util' ? { installDroppedBundles: (...args) => calls.push(args) } : require(name),
  })
  box.exports.default('first-device')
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
  box.exports.default('second-device'); fire('drop')
  assert.equal(calls[1][0], 'second-device')
  cleanup(); child.remove()
})
