const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  let id = 0,
    host
  const children = () => {
    const all = new Set()
    return {
      all,
      addChildView(view) {
        assert.equal(view.parent, undefined)
        view.parent = this
        all.add(view)
      },
      removeChildView(view) {
        assert.ok(all.delete(view))
        view.parent = undefined
      },
    }
  }
  function makeWindow() {
    const win = new EventEmitter()
    let bounds = { x: 0, y: 0, width: 735, height: 750 }
    return Object.assign(win, {
      id: ++id,
      contentView: children(),
      visible: true,
      isDestroyed: () => !!win.destroyed,
      getBounds: () => bounds,
      getContentBounds: () => ({
        width: bounds.width,
        height: bounds.height - 32,
      }),
      getContentSize: () => [bounds.width, bounds.height - 32],
      setBounds(b) {
        bounds = b
        win.emit('resize')
      },
      setMinimumSize() {},
      isAlwaysOnTop: () => !!win.pinned,
      setAlwaysOnTop: (value) => {
        win.pinned = value
        win.emit('always-on-top-changed')
      },
      setTitle() {},
      isMinimized: () => false,
      isMaximized: () => false,
      isFullScreen: () => false,
      hide() {
        win.visible = false
      },
      showInactive() {
        win.visible = true
        win.emit('show')
      },
      show() {
        win.visible = true
        win.activations = (win.activations || 0) + 1
        win.emit('show')
      },
      focus() { win.focused = true },
      close() {
        win.emit('close')
        win.destroyed = true
        win.emit('closed')
      },
    })
  }
  const api = load('src/main/window/mergedMirrors.ts', {
    electron: {
      screen: {
        getDisplayMatching: () => ({
          workArea: { x: 0, y: 0, width: 1280, height: 800 },
        }),
      },
    },
    'share/main/lib/window': { create: () => (host = makeWindow()) },
  })
  function source(platform) {
    const window = makeWindow(),
      webContents = Object.assign(new EventEmitter(), {
        isDestroyed: () => false,
        focus() { this.focused = true },
        send(_event, value, inset) {
          this.label = value
          this.toolInset = inset
        },
      })
    const view = {
      webContents,
      setBounds(rect) {
        this.rect = rect
      },
      setVisible(value) {
        this.visible = value
      },
    }
    window.mirrorView = view
    window.syncMirrorPin = () => {
      const current = window.mirrorHost ?? window
      webContents.pin = { windowId: current.id, pinned: current.isAlwaysOnTop() }
    }
    window.syncMirrorTitlebar = () => {
      assert.equal(view.parent, window.contentView)
      assert.equal(window.mirrorHost, undefined)
      window.syncedTitlebar = true
    }
    window.mirrorRatio = 0.5
    window.contentView.addChildView(view)
    return { window, view, platform, heading: { name: 'device ' + window.id, detail: platform }, deviceKey: platform + window.id }
  }
  return {
    ...api,
    source,
    get host() {
      return host
    },
  }
}

test('merge moves each original interactive document, preserves separate same-platform tiles and restores ownership', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture(),
    sources = ['harmony', 'ios', 'android', 'android'].map(f.source)
  f.showMergedMirrors(() => sources)
  assert.equal(f.host.contentView.all.size, 4)
  assert.deepEqual(f.mergedTapChoices(), [2, 3, 0, 1].map(i => ({
    key: sources[i].deviceKey, name: sources[i].heading.name + ' · ' + sources[i].heading.detail,
  })))
  for (const s of sources) {
    assert.equal(s.window.visible, false)
    s.window.show()
    assert.equal(s.window.visible, false)
    assert.equal(s.view.parent, f.host.contentView)
    assert.equal(s.window.contentView.all.size, 0)
  }
  assert.deepEqual(
    sources.map((s) => s.view.webContents.label),
    sources.map(s => s.heading),
  )
  assert.ok(
    sources[2].view.rect.x < sources[3].view.rect.x &&
      sources[3].view.rect.x < sources[0].view.rect.x,
  )
  const rects = sources.map(s => s.view.rect).sort((a, b) => a.x - b.x)
  const [width, height] = f.host.getContentSize()
  assert.equal(height, Math.round((width - 3 * 12) / 2) + 44)
  for (const source of sources) assert.equal(source.view.rect.y + source.view.webContents.toolInset, 0)
  assert.equal(rects[0].x, 0)
  assert.equal(rects.at(-1).x + rects.at(-1).width, width)
  assert.ok(rects.every(rect => rect.y + rect.height === height))
  for (let i = 1; i < rects.length; i++) assert.equal(rects[i].x - rects[i-1].x - rects[i-1].width, 12)
  const removed = sources.pop()
  t.mock.timers.tick(250)
  assert.equal(removed.view.parent, removed.window.contentView)
  assert.equal(removed.window.visible, true)
  assert.equal(removed.window.syncedTitlebar, true)
  f.host.close()
  for (const s of sources) {
    // Only the explicit show() in the merged-state check above activated it.
    assert.equal(s.window.activations, 1)
    assert.equal(s.view.parent, s.window.contentView)
    assert.equal(s.view.webContents.label, null)
    assert.equal(s.window.visible, true)
    assert.equal(s.window.syncedTitlebar, true)
  }
})

for (const mode of ['display', 'control']) for (const change of ['reload', 'split', 'replace']) {
  test('a merged tap preview in ' + mode + ' mode never transfers on ' + change + ' or closes an unrelated mirror', async t => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    const f = fixture()
    const sources = ['android', 'harmony', 'ios', 'android'].map(f.source)
    const keys = sources.slice(0, 3).map(s => s.deviceKey)
    f.showMergedMirrors(() => sources)
    const { TapGroup } = load('src/main/automation/tapGroup.ts')
    const setup = require('./helpers/tap-fixture.cjs')(TapGroup, keys, f.pinMergedTile)
    await setup.start()
    const { observation } = await setup.send('refresh', { mode })
    const { token } = await setup.send('preview', { observation, point: { x: 180, y: 550 } })
    assert.ok(token)
    const block = Promise.withResolvers(), started = Promise.withResolvers()
    setup.screens.forEach(s => { s.before = () => { started.resolve(); return block.promise } })
    const sending = setup.confirm(token)
    await started.promise
    if (change === 'split') f.closeMergedMirrors()
    else if (change === 'reload') f.showMergedMirrors(() => sources.slice(0, 3))
    else {
      const replacement = f.source('android')
      replacement.deviceKey = sources[0].deviceKey
      sources[0] = replacement
      t.mock.timers.tick(250)
    }
    block.resolve()
    await sending
    await setup.confirm(token)
    assert.deepEqual(setup.writes, [])
    setup.service.reset()
    assert.equal(setup.released.length, 3)
    assert.equal(sources[3].window.isDestroyed(), false)
    f.closeMergedMirrors()
    assert.equal(sources[3].view.parent, sources[3].window.contentView)
    assert.equal(sources[3].window.visible, true)
  })
}

test('only a new host inherits pins and every live tile follows the current window', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const sources = ['android', 'harmony', 'ios'].map(f.source)
  const [android, harmony, ios] = sources
  const store = new Map([['alwaysOnTop', true]])
  const owners = new Map(sources.map(s => [s.view.webContents, s.window]))
  let pin
  const api = load('src/main/window/mirrorPin.ts', {
    electron: { ipcMain: { handle(name, callback) {
      assert.equal(name, 'mirrorPin')
      pin = callback
    } } },
    'share/main/lib/window': { mirrorOwner: sender => owners.get(sender) },
    '../lib/store': { getScreencastStore: () => store },
  })
  api.initMirrorPin()
  api.restoreHarmonyPin(harmony.window)
  assert.equal(harmony.window.isAlwaysOnTop(), true)
  const event = source => {
    const sender = source.view.webContents
    sender.mainFrame ??= {}
    return { sender, senderFrame: sender.mainFrame }
  }
  assert.throws(() => pin({ ...event(android), senderFrame: {} }, android.window.id), /Invalid mirror/)
  assert.throws(() => pin({ sender: {} }, ios.window.id), /Invalid mirror/)
  pin(event(android))
  assert.deepEqual(android.view.webContents.pin, { windowId: android.window.id, pinned: false })
  pin(event(android), ios.window.id)
  assert.equal(ios.window.isAlwaysOnTop(), false)
  pin(event(android), android.window.id)
  assert.equal(android.window.isAlwaysOnTop(), true)
  f.showMergedMirrors(() => sources)
  const host = f.host
  assert.equal(host.isAlwaysOnTop(), true)
  pin(event(ios), ios.window.id)
  assert.equal(host.isAlwaysOnTop(), true)
  pin(event(harmony), host.id)
  t.mock.timers.tick(750)
  f.showMergedMirrors(() => sources)
  assert.equal(host.isAlwaysOnTop(), false)
  for (const source of sources)
    assert.deepEqual(source.view.webContents.pin, { windowId: host.id, pinned: false })
  assert.equal(store.get('alwaysOnTop'), true)
  host.setAlwaysOnTop(true)
  assert.ok(sources.every(s => s.view.webContents.pin.pinned))
  pin(event(ios), host.id)
  host.close()
  pin(event(harmony), host.id)
  for (const source of sources) {
    assert.equal(source.window.isAlwaysOnTop(), source !== ios)
    assert.deepEqual(source.view.webContents.pin, { windowId: source.window.id, pinned: source !== ios })
  }
  pin(event(harmony), harmony.window.id)
  assert.equal(store.get('alwaysOnTop'), false)
  f.showMergedMirrors(() => sources)
  assert.equal(f.host.isAlwaysOnTop(), true)
  pin(event(ios), host.id)
  assert.equal(f.host.isAlwaysOnTop(), true)
  assert.equal(store.get('alwaysOnTop'), false)
  f.closeMergedMirrors()
})

test('aspect changes refit the group and full-screen tools expand only their own view', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture(),
    a = f.source('ios'),
    b = f.source('harmony')
  b.window.setAlwaysOnTop(true)
  f.showMergedMirrors(() => [a, b])
  t.mock.timers.tick(250)
  assert.equal(f.host.isAlwaysOnTop(), true)
  const oldHeight = f.host.getBounds().height
  a.window.mirrorRatio = 2
  t.mock.timers.tick(250)
  assert.ok(f.host.getBounds().height < oldHeight)
  a.view.webContents.emit('enter-html-full-screen')
  assert.equal(b.view.visible, false)
  assert.equal(a.view.rect.width, f.host.getContentSize()[0])
  a.view.webContents.emit('leave-html-full-screen')
  assert.equal(b.view.visible, true)
  assert.ok(a.view.rect.width < f.host.getContentSize()[0])
  f.closeMergedMirrors()
})

test('opening another device focuses its live tile after leaving the previous tile fullscreen', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture(), first = f.source('harmony'), next = f.source('android')
  const sources = [first]
  f.showMergedMirrors(() => sources)
  first.view.webContents.emit('enter-html-full-screen')
  sources.push(next)
  assert.equal(f.getMergedMirrorWindow(next.deviceKey), f.host)
  assert.equal(next.view.visible, false)
  let finish
  first.view.webContents.executeJavaScript = () => new Promise(resolve => { finish = resolve })
  const focused = next.window.focusMirrorTile()
  assert.equal(f.host.focused, true)
  assert.equal(next.view.webContents.focused, undefined)
  first.view.webContents.emit('leave-html-full-screen')
  finish()
  await focused
  assert.equal(next.view.visible, true)
  assert.equal(next.view.webContents.focused, true)
  assert.equal(next.window.visible, false)
  f.closeMergedMirrors()
  assert.equal(next.window.focusMirrorTile, undefined)
})
