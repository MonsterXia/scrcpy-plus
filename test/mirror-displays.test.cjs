// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createDisplayAssignments } = require('./helpers/load-automation.cjs')('src/main/window/displayAssignments.ts')

function setup(store = new Map()) {
  const primary = { id: 1, label: 'Panel', workArea: { x: 10, y: 20, width: 1520, height: 960 }, scaleFactor: 1 }
  const left = { id: 2, label: 'Panel', workArea: { x: -1300, y: -150, width: 1280, height: 850 }, scaleFactor: 1.5 }
  const screen = Object.assign(new EventEmitter(), {
    list: [primary, left], getAllDisplays: () => screen.list, getPrimaryDisplay: () => primary,
    getDisplayMatching: box => box.x < 0 && screen.list[1] || primary,
  })
  const members = new Map()
  const owner = {}
  const app = createDisplayAssignments(screen, win => members.get(win) ?? [], store)
  const request = (value, document = owner) => app.request(document, value)
  const read = () => request({ action: 'read' })
  const move = (window, { token } = read(), display = 2, remember = true) =>
    request({ action: 'move', window: window.id, token, display, remember })
  let id = 0
  function make(identity, merged = false) {
    const win = Object.assign(new EventEmitter(), {
      id: ++id, box: { x: 100, y: 40, width: 480, height: 800 }, min: [320, 400], writes: [],
      getTitle: () => 'Same', getMinimumSize: () => win.min, setMinimumSize: (...args) => { win.min = args },
      isDestroyed: () => !!win.closed, isFullScreen: () => !!win.full, isMaximized: () => !!win.max, isMinimized: () => !!win.minimized,
      getBounds: () => ({ ...win.box }), setBounds: box => { win.writes.push(box); win.box = { ...box } },
      mirrorIdentity: () => identity, close() { win.closed = true; win.emit('closed') },
    })
    if (!merged) members.set(win, [win])
    app.watch(win, merged)
    return win
  }
  function merge(host, ...list) {
    for (const old of members.get(host) ?? []) old.mirrorHost = undefined
    members.set(host, list)
    for (const child of list) child.mirrorHost = host
    host.syncMirrorDisplay('regroup')
  }
  function disconnect() { screen.list = [primary]; screen.emit('display-removed') }
  function connect() { screen.list = [primary, left]; screen.emit('display-added') }
  return { make, merge, read, move, request, screen, primary, left, disconnect, connect, store }
}

test('preview uses negative DIP origins and targets only the chosen same-title mirror after a restart', () => {
  const f = setup()
  const first = f.make('a'), second = f.make('b')
  const snap = f.read()
  assert.deepEqual(snap.windows.map(w => w.names), [['Same'], ['Same']])
  assert.equal(snap.displays[1].scale, 1.5)
  const expected = { x: -900, y: -125, width: 480, height: 800 }
  assert.deepEqual(snap.windows[1].previews[1], expected)
  assert.equal(f.move(second, snap).result, 'saved')
  assert.deepEqual(first.writes, [])
  assert.deepEqual(second.box, expected)
  assert.deepEqual([...f.store.values()], [{ id: 2, label: 'Panel' }])
  second.close()
  assert.equal(f.read().windows.length, 1)
  const next = setup(f.store)
  assert.deepEqual(next.make('b').box, expected)
  assert.deepEqual(next.make('a').writes, [])
})

test('removal falls back inside a work area and retains the assignment until explicit reset', () => {
  const f = setup(), win = f.make('a')
  f.move(win)
  f.disconnect()
  assert.equal(win.box.x, 10)
  assert.equal(win.box.y, 20)
  assert.equal(f.read().windows[0].saved.id, 2)
  f.left.workArea = { x: -290, y: -10, width: 285, height: 300 }
  f.connect()
  assert.deepEqual(win.box, f.left.workArea)
  assert.deepEqual(win.min, [285, 300])
  f.left.workArea = { x: -270, y: 60, width: 250, height: 220 }
  f.screen.emit('display-metrics-changed')
  assert.deepEqual(win.box, f.left.workArea)
  f.disconnect()
  assert.equal(f.request({ action: 'clear', token: f.read().token, window: win.id }).result, 'cleared')
  f.connect()
  assert.equal(win.box.x, 10)
  assert.deepEqual(setup(f.store).make('a').writes, [])
})

test('merged assignment belongs only to its exact membership, independent settings survive splitting and a different grouping', () => {
  const f = setup(), a = f.make('a'), b = f.make('b'), c = f.make('c')
  f.move(a, undefined, 1)
  const host = f.make(null, true)
  const before = host.getBounds()
  f.merge(host, a, b)
  const snap = f.read()
  assert.deepEqual(snap.windows.map(w => w.id), [c.id, host.id])
  assert.equal(f.move(host, snap).result, 'saved')
  assert.equal(host.box.x, -900)
  assert.equal(host.skipSharedPosition, true)
  assert.equal(a.box.x, 100)
  f.merge(host, b, c)
  assert.deepEqual(host.box, before)
  f.merge(host, b, a)
  assert.equal(host.box.x, -900)
  f.disconnect()
  assert.equal(host.box.x, 10)
  f.connect()
  assert.equal(host.box.x, -900)
  f.merge(host)
  host.close()
  a.syncMirrorDisplay()
  assert.equal(f.read().windows[0].saved.id, 1)
  assert.equal(f.read().windows[1].saved, undefined)
  assert.equal(f.store.size, 2)
})

test('untrusted, duplicate or transient identities can move but cannot create a durable mapping', () => {
  const f = setup(), a = f.make('a'), b = f.make('a'), guest = f.make()
  assert.equal(f.move(guest).result, 'changed')
  assert.equal(f.move(guest, undefined, 2, false).result, 'moved')
  const host = f.make(null, true)
  for (const member of [b, guest]) {
    f.merge(host, a, member)
    assert.equal(f.move(host).result, 'changed')
    assert.equal(f.move(host, undefined, 2, false).result, 'moved')
  }
  assert.equal(f.store.size, 0)
})

test('a preview is document-bound, single-use and invalidated by topology, identity, bounds or member changes', () => {
  const f = setup(), a = f.make('a'), b = f.make('b')
  const snap = f.read()
  assert.equal(f.request({ action: 'move', token: snap.token, window: a.id, display: 2, remember: true }, {}).result, 'changed')
  f.disconnect(); f.connect()
  assert.equal(f.move(a, snap).result, 'changed')
  const prior = f.read()
  a.box.height--
  assert.equal(f.move(a, prior).result, 'changed')
  const verified = f.read()
  a.mirrorIdentity = () => undefined
  assert.equal(f.move(a, verified).result, 'changed')
  const host = f.make(null, true)
  f.merge(host, a)
  const group = f.read()
  f.merge(host, b)
  assert.equal(f.move(host, group).result, 'changed')
  assert.equal(f.store.size, 0)
  const fresh = f.read()
  assert.equal(f.move(host, fresh).result, 'saved')
  assert.equal(f.move(host, fresh).result, 'changed')
})

test('unavailable IDs, fullscreen, damaged settings, rejected moves and read-only stores never report success', () => {
  const store = new Map([['display/single/["a"]', { id: 2, label: 'Different monitor' }]])
  const f = setup(store), win = f.make('a')
  assert.equal(win.writes.length, 0)
  for (const mode of ['full', 'max', 'minimized']) {
    win[mode] = true
    assert.equal(f.move(win).result, 'changed')
    win[mode] = false
  }
  assert.equal(f.move(win, undefined, 4).result, 'changed')
  const original = win.setBounds
  win.setBounds = () => {}
  assert.equal(f.move(win).result, 'moveFailed')
  win.setBounds = original
  store.set = () => { throw Error('denied') }
  assert.equal(f.move(win).result, 'saveFailed')
  assert.equal(f.request({ action: 'clear', token: f.read().token, window: win.id }).result, 'saveFailed')
  assert.equal(f.read().windows[0].saved.label, 'Different monitor')
})

test('single-screen defaults and a manually placed unassigned window are not reset by discovery', () => {
  const f = setup()
  f.disconnect()
  const a = f.make('a')
  f.screen.emit('display-metrics-changed')
  a.emit('restore')
  f.connect()
  assert.deepEqual(a.writes, [])
  assert.equal(f.store.size, 0)
})

test('a membership change while maximized or fullscreen is applied on restore, including normal position tracking', () => {
  for (const [flag, event] of [['max', 'unmaximize'], ['full', 'leave-full-screen'], ['minimized', 'restore']]) {
    const f = setup(), a = f.make('a'), b = f.make('b'), c = f.make('c'), host = f.make(null, true)
    f.merge(host, a, b)
    assert.equal(f.move(host).result, 'saved')
    host[flag] = true
    f.merge(host, b, c)
    assert.equal(host.box.x, -900)
    host[flag] = false
    host.emit(event)
    assert.equal(host.box.x, 100)
    assert.equal(host.skipSharedPosition, false)
    host.box.x = 250
    f.merge(host, a, b)
    assert.equal(host.box.x, -900)
    f.merge(host, b, c)
    assert.equal(host.box.x, 250)
  }
})

test('a display reconnected during borderless presentation is restored on exit without losing the group origin', () => {
  const f = setup(), a = f.make('a'), b = f.make('b'), host = f.make(null, true)
  f.merge(host, a, b)
  f.move(host)
  f.disconnect()
  host.presentation = {}
  f.connect()
  assert.equal(host.box.x, 10)
  host.presentation = undefined
  host.syncMirrorDisplay()
  assert.equal(host.box.x, -900)
  f.merge(host, b)
  assert.equal(host.box.x, 100)
})

test('a refused same-screen correction cannot save an off-screen position even when the screen ID matches', () => {
  const f = setup(), a = f.make('a')
  a.box.x = 1320
  a.setBounds = () => {}
  assert.equal(f.move(a, undefined, 1).result, 'moveFailed')
  assert.equal(f.store.size, 0)
  a.setBounds = next => { a.box = { ...next, x: next.x - 1 } }
  assert.equal(f.move(a, undefined, 1).result, 'saved')
})

test('a one-time move does not leak through the automatic window position store', () => {
  const f = setup(), a = f.make('a')
  assert.equal(f.move(a, undefined, 2, false).result, 'moved')
  assert.equal(a.skipSharedPosition, true)
  a.emit('will-move')
  assert.equal(a.skipSharedPosition, false)
  assert.equal(f.store.size, 0)
})

test('forgetting a merged assignment resumes shared tracking without saving an assigned group as the default', () => {
  const f = setup(), a = f.make('a'), b = f.make('b'), c = f.make('c'), host = f.make(null, true)
  f.merge(host, a, b)
  const saved = f.move(host)
  host.emit('will-move')
  assert.equal(host.skipSharedPosition, true)
  const cleared = f.request({ action: 'clear', token: saved.token, window: host.id })
  assert.equal(cleared.result, 'cleared')
  assert.equal(host.skipSharedPosition, false)
  assert.equal(host.box.x, -900)
  host.emit('will-move')
  host.box.x = 280
  f.merge(host, b, c)
  assert.equal(host.box.x, 280)
})
