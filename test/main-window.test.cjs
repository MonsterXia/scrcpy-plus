// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()

test('workspace routes both mirror backends and keeps its process bindings across window destruction', () => {
  const ipc = new Map()
  const store = Object.assign(new EventEmitter(), { get: () => ({ key: 'stored' }) })
  const app = Object.assign(new EventEmitter(), { quit() { app.emit('before-quit') } })
  const area = { x: -1000, y: 0, width: 1000, height: 800 }
  const starts = [], arrangements = [], windows = []
  const native = { list: () => ['a'], getWindows: () => ['android'], getSources: () => ['native source'] }
  const capture = { hasWindows: () => false, getWindows: () => ['harmony'], getSources: () => ['capture source'] }
  let headerHook
  const updateQuit = load('src/main/lib/updateQuit.ts')
  let recoveringFromUpdate = false
  const api = load('src/main/window/main.ts', {
    '../lib/updateQuit': {
      get closingForUpdate() { return updateQuit.closingForUpdate },
      get recoveringFromUpdate() { return recoveringFromUpdate },
    },
    electron: { app, screen: { getDisplayMatching: () => ({ workArea: area }) },
      session: { defaultSession: { webRequest: { onBeforeSendHeaders: (filter, fn) => { headerHook = { filter, fn } } } } } },
    '../lib/store': { getMainStore: () => store, getSettingsStore: () => new EventEmitter() },
    '../lib/devices': { mirrorSessions: native, startSelected: key => starts.push(key) },
    './screencast': capture,
    './arrangeMirrors': { arrangeMirrors: (...args) => arrangements.push(args) },
    './mergedMirrors': { showMergedMirrors: provider => provider() },
    './mirrorLayout': { getMirrorLayout: provider => provider(), focusMirror: (key, provider) => [key, ...provider()],
      applyMirrorLayout: (request, provider, area) => arrangements.push([request, provider(), area]) },
    'share/main/lib/util': { handleEvent(key, fn) { assert.ok(!ipc.has(key)); ipc.set(key, fn) } },
    'share/main/lib/window': { create() {
      const win = Object.assign(new EventEmitter(), {
        isDestroyed: () => false, getBounds: () => area, hide() { this.hidden = true },
        isVisible() { return !this.hidden }, show() { this.hidden = false },
        isMinimized() { return !!this.minimized }, restore() { this.minimized = false }, focus() {},
      })
      windows.push(win)
      return win
    }, loadPage() {} },
    'share/common/log': () => ({ info() {} }),
  })
  api.showWin()
  ipc.get('showScreencast')('requested')
  ipc.get('showScreencast')()
  assert.deepEqual(starts, ['requested', 'stored'])
  assert.equal(headerHook.filter.urls.join(), 'ws://*/*')
  headerHook.fn({ requestHeaders: { Origin: 'local', Accept: 'text/plain' } }, result => {
    assert.deepEqual({ ...result.requestHeaders }, { Accept: 'text/plain' })
  })
  ipc.get('arrangeMirrors')()
  assert.deepEqual(Array.from(arrangements[0][0]), ['harmony', 'android'])
  assert.equal(arrangements[0][1], area)
  assert.deepEqual(Array.from(ipc.get('showMergedMirrors')()), ['capture source', 'native source'])
  assert.deepEqual(Array.from(ipc.get('focusMirror')('k')), ['k', 'capture source', 'native source'])
  ipc.get('applyMirrorLayout')({ layout: 'merged' })
  assert.equal(arrangements[1][2], area)
  let prevented = 0
  const event = { preventDefault() { prevented++ } }
  windows[0].emit('close', event)
  assert.equal(prevented, 1)
  assert.equal(windows[0].hidden, true)
  app.emit('activate')
  assert.equal(windows[0].hidden, false)
  windows[0].minimized = true
  app.emit('second-instance')
  assert.equal(windows[0].minimized, false)
  assert.equal(windows.length, 1)
  windows[0].emit('closed')
  assert.throws(() => api.setWorkspaceLayout({ layout: 'independent' }), /Main window unavailable/)
  api.showWin()
  assert.equal(windows.length, 2)
  assert.equal(store.listenerCount('change'), 1)
  updateQuit.setClosingForUpdate(true)
  windows[1].emit('close', event)
  assert.equal(prevented, 1, 'native update must be able to close the workspace before before-quit')
  updateQuit.setClosingForUpdate(false)
  windows[1].emit('closed')
  recoveringFromUpdate = true
  app.emit('activate')
  app.emit('second-instance')
  assert.equal(windows.length, 2, 'activation must not recreate the workspace before recovery relaunch')
  app.emit('before-quit')
  windows[1].emit('close', event)
  assert.equal(prevented, 1)
})
