// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()

test('workspace routes both mirror backends and keeps its process bindings across window destruction', async () => {
  const ipc = new Map()
  const store = Object.assign(new EventEmitter(), { get: () => ({ key: 'stored' }) })
  const app = Object.assign(new EventEmitter(), { quit() { app.emit('before-quit') } })
  const area = { x: -1000, y: 0, width: 1000, height: 800 }
  const starts = [], arrangements = [], windows = []
  const native = { list: () => ['a'], getWindows: () => ['android'], getSources: () => ['native source'] }
  const capture = { listSessions: () => [], hasWindows: () => false, getWindows: () => ['harmony'], getSources: () => ['capture source'] }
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
    '../lib/devices': {
      mirrorSessions: native, startSelected: key => starts.push(key),
      getCurrentDevice: key => ({ key, platform: 'android', transport: 'usb', state: 'ready' }),
    },
    './screencast': capture,
    './arrangeMirrors': { arrangeMirrors: (...args) => arrangements.push(args) },
    './mergedMirrors': { showMergedMirrors: provider => provider(), getMergedArrangement: () => 'arrangement',
      getMergedMirrorWindow: () => undefined },
    './mirrorLayout': { getMirrorLayout: provider => provider(), focusMirror: (key, provider) => [key, ...provider()],
      applyMirrorLayout: (request, provider, area, paneLayout) => arrangements.push([request, provider(), area, provider, paneLayout]) },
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
  assert.equal(ipc.get('getMergedArrangement')(), 'arrangement')
  assert.deepEqual(Array.from(ipc.get('focusMirror')('k')), ['k', 'capture source', 'native source'])
  ipc.get('applyMirrorLayout')({ layout: 'merged' })
  assert.equal(arrangements[1][2], area)
  const existing = { id: 'window-1', deviceKey: 'android:a', platform: 'android', state: 'running' }
  const claimed = []
  const source = { deviceKey: existing.deviceKey, window: { id: 1 }, claimGui: () => claimed.push('a') }
  native.list = () => [existing]
  native.getSources = () => [source, { deviceKey: 'android:b', window: { id: 2 }, claimGui: () => claimed.push('b') }]
  const result = await ipc.get('restoreMirrorGroup')({
    layout: 'merged', members: [{ id: 'android/android:a', sessionId: existing.id }],
  })
  assert.equal(result.failed.length, 0)
  assert.deepEqual(starts, ['requested', 'stored'])
  assert.deepEqual(Array.from(arrangements[2][0].deviceKeys), ['android:a'])
  assert.deepEqual(claimed, ['a'], 'only selected windows survive the last automation lease')
  assert.deepEqual(Array.from(arrangements[2][3]()), [source])
  assert.equal(arrangements[2][4], 'row')
  await ipc.get('restoreMirrorGroup')({
    layout: 'merged', paneLayout: 'grid', members: [{ id: 'android/android:a', sessionId: existing.id }],
  })
  assert.equal(arrangements[3][4], 'grid')
  assert.equal(api.workspaceMirrors.hasMerged(), false)
  api.workspaceMirrors.layout('merged', [existing.deviceKey])
  assert.equal(arrangements[4][4], 'row')
  assert.deepEqual(Array.from(arrangements[4][3]()), [source])
  native.getSources = () => [{ deviceKey: existing.deviceKey, window: { id: 4 } }]
  assert.deepEqual(Array.from(arrangements[2][3]()), [], 'do not absorb later windows with the same key')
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
