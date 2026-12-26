const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')

test('Android workspace IPC is restricted to the main workspace document and retires a pending lease on reload', async () => {
  const workspace = path.resolve('workspace')
  const url = pathToFileURL(path.join(workspace, 'renderer/index.html')).href
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url } })
  const handlers = {}, released = [], calls = []
  let finish
  const mocks = {
    electron: { ipcMain: { handle(name, fn) { handlers[name] = fn } } },
    'share/common/util': { isDev: () => false },
    'share/main/lib/util': { resolve: p => path.join(workspace, p) },
    'share/main/lib/window': { sendAll() {} },
    './android': { acquireAndroidAdb: () => new Promise(resolve => { finish = resolve }) },
    './androidApps': { androidGetBundleCatalog: async key => { calls.push(key); return { names: ['sample'], scope: { androidUserId: '12' } } } },
    './androidStreams': { closeAndroidStreams: async () => {} },
    '../../window/nativeMirror': { nativeMirrors: { androidDraws: async () => undefined } },
    './androidPerformance': { readProcessSample: async (adb, target, signal) => {
      if (adb.pending) {
        adb.signal = signal
        await new Promise(resolve => signal.addEventListener('abort', resolve))
      }
      return { state: 'ok', start: '12', ticks: 50 }
    } },
    './androidInspection': {}, './androidWebviews': {},
  }
  const module = { exports: {} }
  const script = transformSync(fs.readFileSync('src/main/lib/devices/androidTools.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code
  vm.runInNewContext(script, { module, exports: module.exports, AbortController, console, require: id => mocks[id] ?? require(id) })
  module.exports.initAndroidTools(contents)
  const read = handlers['android:getBundles']
  const ev = { sender: contents, senderFrame: contents.mainFrame }
  assert.throws(() => read({ ...ev, sender: {} }, 'android:a'), /unavailable/)
  assert.throws(() => read({ ...ev, senderFrame: { url } }, 'android:a'), /unavailable/)
  contents.mainFrame.url = 'https://example.org/'
  assert.throws(() => read(ev, 'android:a'), /unavailable/)
  contents.mainFrame.url = url
  assert.deepEqual(await read(ev, 'android:a'), { names: ['sample'], scope: { androidUserId: '12' } })
  assert.deepEqual(calls, ['android:a'])
  const opening = handlers['android:selectTools'](ev, 'android:a')
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  finish({ release: async () => released.push('a') })
  await opening
  await new Promise(setImmediate)
  assert.deepEqual(released, ['a'])

  const select = key => handlers['android:selectTools'](ev, key)
  const sample = handlers['android:sampleProcess']
  const target = { generation: 1 }
  assert.throws(() => sample({ ...ev, sender: {} }, 'android:a', 'request', target), /unavailable/)
  const lost = Promise.withResolvers()
  const old = { disconnected: lost.promise, generation: 1 }
  mocks['./androidApps'].androidProcessGeneration = adb => adb.generation
  mocks['./androidApps'].androidGetProcessCatalog = async () => ({ rows: [] })
  const next = select('android:a')
  finish({ adb: old, release: async () => released.push('old') })
  await next
  assert.equal((await sample(ev, 'android:b', 'other', target)).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'first', target)).state, 'ok')
  old.pending = true
  const active = sample(ev, 'android:a', 'active', target)
  await new Promise(setImmediate)
  await sample(ev, 'android:a', 'stale')
  assert.equal(old.signal.aborted, false)
  await sample(ev, 'android:a', 'active')
  assert.equal(old.signal.aborted, true)
  assert.equal((await active).state, 'changed')
  const duringLoss = sample(ev, 'android:a', 'loss', target)
  await new Promise(setImmediate)
  lost.resolve()
  assert.equal((await duringLoss).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'lost', target)).state, 'changed')
  const refresh = handlers['android:getProcesses'](ev, 'android:a')
  finish({ adb: { generation: 2 }, release: async () => released.push('new') })
  await refresh
  assert.equal((await sample(ev, 'android:a', 'old', target)).state, 'changed')
  assert.equal((await sample(ev, 'android:a', 'new', { generation: 2 })).state, 'ok')
  await select(null)
  assert.deepEqual(released, ['a', 'old', 'new'])
})
