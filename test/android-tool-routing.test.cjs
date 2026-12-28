const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')

function connectedWorkspace(t) {
  const f = require('./helpers/android-selection.cjs')()
  const load = require('./helpers/load-automation.cjs')
  const handlers = new Map()
  const sender = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const tools = load('src/main/lib/devices/androidTools.ts', {
    electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
    'share/common/util': { isDev: () => true }, 'share/main/lib/util': {}, 'share/main/lib/window': {},
    './android': f.android, './androidShell': f.shell, './androidAppMetadata': {},
    '@xmldom/xmldom': require('@xmldom/xmldom'),
    './androidInspection': {}, './androidWebviews': {}, './androidStreams': { closeAndroidStreams: async () => {} },
    '../../window/nativeMirror': {}, './androidPerformance': {}, './androidFrameProbe': {},
  })
  tools.initAndroidTools(sender)
  t.after(() => tools.disposeAndroidTools())
  const call = (name, ...args) => handlers.get('android:' + name)({ sender, senderFrame: sender.mainFrame }, ...args)
  return { ...f, sender, call, tool: (name, ...args) => call(name, f.key, ...args) }
}

test('catalog and process actions cannot follow the same key and user onto a replacement transport', async t => {
  const f = connectedWorkspace(t)
  const selected = await f.tool('selectTools')
  const { rows, scope } = await f.tool('getProcesses')
  const catalog = await f.tool('getBundles')
  assert.equal(selected, scope.connectionGeneration)
  assert.equal(selected, catalog.scope.connectionGeneration)
  const app = catalog.names[0]
  assert.equal(rows[0].bundleName, app)
  await f.replace()
  await assert.rejects(f.tool('stopBundle', app, scope), /connection changed/)
  assert.deepEqual(f.opens, ['A'], 'a stale action cannot open the new connection')
  const fresh = await f.tool('getBundles')
  assert.notEqual(fresh.scope.connectionGeneration, catalog.scope.connectionGeneration)
  await assert.rejects(f.tool('measureApplication', 'stale', {
    name: app, activity: app + '/.Main', scope: catalog.scope, field: 'text', value: 'Home',
  }), /connection changed/)
  for (const [op, ...args] of [
    ['startBundle', app, app + '/.Main'], ['cleanBundleData', app], ['cleanBundleCache', app],
    ['uninstallBundle', app], ['getBundleInfos', [app]], ['stopBundle', app],
  ]) await assert.rejects(f.tool(op, ...args, catalog.scope), /connection changed/)
  assert.deepEqual(f.writes, [])
  await f.tool('cleanBundleData', app, fresh.scope)
  f.switchUser('12')
  await assert.rejects(f.tool('stopBundle', app, fresh.scope), /user changed/)
  assert.deepEqual(f.writes, [['B', 'clear']])
})

test('a chooser pins its transport until completion and cannot rebind the same key after loss', async t => {
  const f = connectedWorkspace(t)
  const first = await f.tool('beginInstall')
  assert.equal(first.androidUserId, '0')
  assert.deepEqual(f.closes, [])
  await f.replace()
  assert.equal(await f.tool('installBundle', 'one.apk', first), 'connection-changed')
  assert.deepEqual(f.opens, ['A'])
  const next = await f.tool('beginInstall')
  assert.notEqual(next.connectionGeneration, first.connectionGeneration)
  assert.equal(await f.tool('installBundle', 'two.apk', first), 'connection-changed')
  await assert.rejects(f.tool('installBundle', 'two.apk', { androidUserId: '0' }), /scope/)
  await f.call('endInstall', first.batch)
  assert.deepEqual(f.closes, ['A'])
  await f.call('endInstall', next.batch)
  await f.call('endInstall', next.batch)
  assert.deepEqual(f.closes, ['A', 'B'])
  assert.deepEqual(f.writes, [])
})

test('a failed Android user read or renderer reload releases pending APK batches', async t => {
  const f = connectedWorkspace(t)
  f.switchUser('invalid')
  await assert.rejects(f.tool('beginInstall'), /determine active Android user/)
  assert.deepEqual(f.closes, ['A'])
  f.switchUser('12')
  const first = await f.tool('beginInstall')
  const second = await f.tool('beginInstall')
  assert.equal(first.connectionGeneration, second.connectionGeneration)
  await f.call('endInstall', first.batch)
  assert.deepEqual(f.closes, ['A'])
  f.sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  await new Promise(setImmediate)
  assert.deepEqual(f.closes, ['A', 'A'])
  assert.equal(await f.tool('installBundle', 'two.apk', second), 'connection-changed')
  assert.deepEqual(f.writes, [])
})

test('Android workspace IPC is restricted to the main workspace document and retires a pending lease on reload', async () => {
  const workspace = path.resolve('workspace')
  const url = pathToFileURL(path.join(workspace, 'renderer/index.html')).href
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url } })
  const handlers = {}, released = [], calls = []
  const lab = []
  let finish
  const mocks = {
    electron: { ipcMain: { handle(name, fn) { handlers[name] = fn } } },
    'share/common/util': { isDev: () => false },
    'share/main/lib/util': { resolve: p => path.join(workspace, p) },
    'share/main/lib/window': { sendAll() {} },
    './android': { acquireAndroidAdb: () => new Promise(resolve => { finish = resolve }) },
    './androidLab': { AndroidLab: class {
      request(input) { lab.push(input.command) }
      close() { lab.push('close') }
    } },
    './androidApps': { androidGetBundleCatalog: async key => { calls.push(key); return { names: ['sample'], scope: { androidUserId: '12' } } } },
    './androidStreams': { closeAndroidStreams: async () => {} },
    '../../window/nativeMirror': { nativeMirrors: { androidDraws: async () => undefined } },
    './androidFrameProbe': { withFrameStats: async (_adb, _target, sample) => ({ ...sample, frames: { state: 'denied' } }) },
    './androidPerformance': { readProcessSample: async (adb, target, signal, network) => {
      if (adb.pending) {
        adb.signal = signal
        await new Promise(resolve => signal.addEventListener('abort', resolve))
      }
      return { state: 'ok', start: '12', ticks: 50, network: network ? { state: 'denied' } : undefined }
    } },
    './androidInspection': {}, './androidWebviews': {},
    './androidLaunch': { measureLaunch: async (_key, _request, signal) => {
      await new Promise(resolve => signal.addEventListener('abort', resolve))
      return 'cancelled'
    } },
  }
  const module = { exports: {} }
  const script = transformSync(fs.readFileSync('src/main/lib/devices/androidTools.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code
  vm.runInNewContext(script, { module, exports: module.exports, AbortController, console, require: id => mocks[id] ?? require(id) })
  module.exports.initAndroidTools(contents)
  const read = handlers['android:getBundles']
  const ev = { sender: contents, senderFrame: contents.mainFrame }
  assert.throws(() => read({ ...ev, sender: {} }, 'android:a'), /unavailable/)
  assert.throws(() => handlers['android:lab']({ ...ev, sender: {} }, { command: 'read' }), /unavailable/)
  handlers['android:lab'](ev, { command: 'read' })
  assert.throws(() => read({ ...ev, senderFrame: { url } }, 'android:a'), /unavailable/)
  contents.mainFrame.url = 'https://example.org/'
  assert.throws(() => read(ev, 'android:a'), /unavailable/)
  contents.mainFrame.url = url
  assert.deepEqual(await read(ev, 'android:a'), { names: ['sample'], scope: { androidUserId: '12' } })
  assert.deepEqual(calls, ['android:a'])
  const opening = handlers['android:selectTools'](ev, 'android:a')
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.deepEqual(lab, ['read', 'close'])
  finish({ release: async () => released.push('a') })
  await opening
  await new Promise(setImmediate)
  assert.deepEqual(released, ['a'])

  const select = key => handlers['android:selectTools'](ev, key)
  const sample = handlers['android:sampleProcess']
  const measure = handlers['android:measureApplication']
  const cancel = handlers['android:cancelLaunch']
  const launch = { scope: { platform: 'android', androidUserId: '12', connectionGeneration: 1 } }
  assert.throws(() => measure({ ...ev, sender: {} }, 'android:a', 'launch', launch), /unavailable/)
  const target = { generation: 1 }
  assert.throws(() => sample({ ...ev, sender: {} }, 'android:a', 'request', target), /unavailable/)
  const lost = Promise.withResolvers()
  const old = { disconnected: lost.promise, generation: 1 }
  mocks['./androidApps'].androidGetProcessCatalog = async () => ({ rows: [] })
  const next = select('android:a')
  finish({ adb: old, generation: 1, release: async () => released.push('old') })
  await next
  assert.equal((await sample(ev, 'android:b', 'other', target)).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'first', target)).state, 'ok')
  assert.equal((await sample(ev, 'android:a', 'plain', target)).frames, undefined)
  assert.equal((await sample(ev, 'android:a', 'default', target)).network, undefined)
  assert.equal((await sample(ev, 'android:a', 'invalid', { ...target, network: 'true' })).network, undefined)
  assert.equal((await sample(ev, 'android:a', 'network', { ...target, network: true })).network.state, 'denied')
  assert.equal((await sample(ev, 'android:a', 'frames', { ...target, bundle: 'app.example' })).frames.state, 'denied')
  const measuring = measure(ev, 'android:a', 'launch', launch)
  cancel(ev, 'stale')
  await Promise.resolve()
  assert.equal(await Promise.race([measuring, Promise.resolve('pending')]), 'pending')
  cancel(ev, 'launch')
  assert.equal(await measuring, 'cancelled')
  old.pending = true
  const active = sample(ev, 'android:a', 'active', target)
  await new Promise(setImmediate)
  await sample(ev, 'android:a', 'stale')
  assert.equal(old.signal.aborted, false)
  await sample(ev, 'android:a', 'active')
  assert.equal(old.signal.aborted, true)
  assert.equal((await active).state, 'changed')
  const duringLoss = sample(ev, 'android:a', 'loss', target)
  const lostLaunch = measure(ev, 'android:a', 'lost-launch', launch)
  await new Promise(setImmediate)
  lost.resolve()
  assert.equal((await duringLoss).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'lost', target)).state, 'changed')
  assert.equal(await lostLaunch, 'cancelled')
  const refresh = handlers['android:getProcesses'](ev, 'android:a')
  finish({ adb: {}, generation: 2, release: async () => released.push('new') })
  await refresh
  assert.equal((await sample(ev, 'android:a', 'old', target)).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'new', { generation: 2 })).state, 'ok')
  await select(null)
  assert.deepEqual(released, ['a', 'old', 'new'])
})
