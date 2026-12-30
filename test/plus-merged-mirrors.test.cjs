const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  let id = 0,
    host, handleFrame
  const owners = new Map()
  const screen = Object.assign(new EventEmitter(), {
    area: { x: 0, y: 0, width: 1280, height: 800 },
    getDisplayMatching: () => ({ workArea: screen.area }),
  })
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
    let minimum = [320, 200]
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
      setMinimumSize(w, h) { minimum = [w, h] },
      getMinimumSize: () => minimum,
      getTitle: () => 'mirror',
      setMenu() {},
      setOpacity(value) { this.opacity = value },
      getOpacity() { return this.opacity ?? 1 },
      destroy() { win.destroyed = true; win.emit('closed') },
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
    electron: { screen },
    'share/main/lib/window': { create: () => (host = makeWindow()) },
  })
  load('src/main/window/mirrorFrame.ts', {
    electron: { screen, BrowserWindow: function () { return makeWindow() },
      ipcMain: { handle(name, callback) {
        assert.equal(name, 'mirrorFrame')
        handleFrame = callback
      } },
    },
    'share/main/lib/window': {
      mirrorOwner: sender => owners.get(sender),
      pageContents: owner => owner.mirrorView.webContents,
      mirrorsIn: host => [...owners.values()].filter(w => !w.isDestroyed() && (w.mirrorHost ?? w) === host),
    },
  }).initMirrorFrame()
  function source(platform) {
    const window = makeWindow(),
      webContents = Object.assign(new EventEmitter(), {
        mainFrame: {},
        getZoomFactor: () => 1,
        isDestroyed: () => false,
        isFocused() { return !!this.focused },
        focus() { this.focused = true },
        send(_event, value, inset, _height, position, count, revision, layout, role, live) {
          if (_event === 'mirrorFrameChanged') { this.frame = value; return }
          if (_event === 'mergedMirrorLabel') Object.assign(this, { position, count, revision, layout, role, live })
          this.label = value
          this.toolInset = inset
        },
      })
    const view = {
      webContents,
      getBounds() { return this.rect },
      setBounds(rect) {
        this.rect = rect
      },
      setVisible(value) {
        this.visible = value
      },
    }
    window.mirrorView = view
    owners.set(webContents, window)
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
    pane(s, request, senderFrame) {
      const sender = s.view.webContents
      return api.requestMergedPane({ sender, senderFrame: senderFrame ?? sender.mainFrame },
        { revision: sender.revision, ...request })
    },
    source,
    screen,
    frame(s, action, extra, senderFrame) {
      const sender = s.view.webContents
      return handleFrame({ sender, senderFrame: senderFrame ?? sender.mainFrame }, action && {
        windowId: (s.window.mirrorHost ?? s.window).id, action, ...extra,
      })
    },
    get host() {
      return host
    },
  }
}

test('Android USB waiting and recovery retain the original merged view, column and active peer', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const host = fixture()
  const views = []
  const native = require('./helpers/native-mirror-window.cjs')({
    createWindow() {
      const source = host.source('android')
      views.push(source.view)
      return source.window
    },
  }, Date, contents => {
    contents.mainFrame = {}
    contents.emit('did-navigate')
    contents.emit('did-finish-load')
  })
  const mirrors = native.nativeMirrors
  const phone = { platform: 'android', name: 'Twins', model: 'Phone', key: 'android:A', connectionId: 'A',
    state: 'ready', transport: 'usb', androidUsbSource: 'direct', androidAttachment: 1 }
  for (const target of [phone, { ...phone, key: 'android:B', connectionId: 'B', androidAttachment: 2 }]) {
    await mirrors.start(target)
    await native.invoke('nativeMirrorOpen', native.windows.at(-1))
  }
  host.showMergedMirrors(() => mirrors.getSources())
  const group = host.host
  const columns = views.map(view => ({ ...view.rect }))
  const id = mirrors.list()[0].id
  const read = target => mirrors.reconcileAndroid(id, { target, complete: true, confirmed: true })
  const fresh = { ...phone, androidAttachment: 3 }
  for (const [index, target] of [undefined, fresh, fresh].entries()) {
    await read(target)
    t.mock.timers.tick(250)
    assert.equal(host.host, group)
    assert.equal(mirrors.list()[0].state, index === 2 ? 'starting' : 'waiting')
    assert.equal(views.length, 2)
    assert.deepEqual(views.map(view => view.rect), columns)
    for (const view of views) assert.equal(view.parent, group.contentView)
    assert.equal(native.backends[1].closed, false)
    await native.invoke('nativeMirrorInput', native.windows[1], { type: 'key', keyCode: 4,
      display: { width: 720, height: 1280, rotation: 0, geometryEpoch: 1 } })
  }
  await native.invoke('nativeMirrorOpen', native.windows[0])
  assert.equal(native.backends[2].target.androidAttachment, 3)
  assert.equal(native.backends[1].inputs.length, 3)
  await mirrors.dispose()
})

test('borderless keeps the same live view, bounds dragging to a display and restores via keyboard', async () => {
  const f = fixture()
  const s = f.source('harmony'), original = s.window, contents = s.view.webContents
  let restored = 0
  original.syncMirrorDisplay = change => {
    assert.equal(change, undefined)
    assert.equal(original.mirrorHost, undefined)
    assert.equal(original.presentation, undefined)
    restored++
  }
  const before = original.getBounds()
  original.setAlwaysOnTop(true)
  original.setOpacity(0.8)
  assert.throws(() => f.frame(s, 'enter', {}, {}), /Invalid mirror document/)
  f.frame(s, 'enter', { windowId: -1 })
  assert.deepEqual(contents.frame, { windowId: original.id, borderless: false })
  f.frame(s, 'enter')
  const frame = original.mirrorHost
  assert.equal(original.visible, false)
  assert.equal(s.view.parent, frame.contentView)
  assert.equal(frame.isAlwaysOnTop(), true)
  assert.equal(frame.getOpacity(), 0.8)
  assert.deepEqual(contents.frame, { windowId: frame.id, borderless: true })
  await original.focusMirrorTile()
  assert.equal(contents.focused, true)
  assert.throws(() => f.frame(s, 'move', { x: Infinity, y: 10 }), /Invalid pointer/)
  f.frame(s, 'move', { x: 15, y: 10 })
  f.frame(s, 'drag', { x: 145, y: 3000 })
  const moved = { ...before, x: 130, y: 50 }
  assert.deepEqual(frame.getBounds(), moved)
  frame.emit('blur')
  f.frame(s, 'drag', { x: 40, y: 30 })
  assert.deepEqual(frame.getBounds(), moved)
  f.frame(s, 'resize', { x: 15, y: 10 })
  f.frame(s, 'drag', { x: 65, y: -50 })
  assert.deepEqual(frame.getBounds(), { ...moved, width: 785, height: 690 })
  f.frame(s, 'end')
  f.screen.area = { x: -640, y: 0, width: 640, height: 480 }
  f.screen.emit('display-removed')
  assert.deepEqual(frame.getBounds(), f.screen.area)
  frame.setOpacity(0.6)
  frame.setAlwaysOnTop(false)
  const exit = { code: 'KeyB', control: true, shift: true, type: 'keyDown' }
  contents.emit('before-input-event', {}, { ...exit, shift: false })
  assert.equal(original.visible, false)
  let stopped = false
  contents.emit('before-input-event', { preventDefault() { stopped = true } }, exit)
  assert.equal(stopped, true)
  assert.equal(restored, 1)
  assert.equal(frame.isDestroyed(), true)
  assert.equal(original.visible, true)
  assert.equal(original.getOpacity(), 0.6)
  assert.equal(original.isAlwaysOnTop(), false)
  assert.equal(s.view.parent, original.contentView)
  assert.deepEqual(original.getBounds(), f.screen.area)
  assert.equal(f.screen.listenerCount('display-removed'), 0)
  assert.equal(f.screen.listenerCount('display-metrics-changed'), 0)
  assert.deepEqual(contents.frame, { windowId: original.id, borderless: false })
  f.frame(s, 'enter')
  const second = original.mirrorHost
  original.close()
  assert.equal(second.isDestroyed(), true)
  assert.equal(original.visible, false)
})

test('a retained lease hides the borderless window and reopens the same document', async () => {
  const f = fixture(), s = f.source('android')
  const { AutomationController } = load('src/main/automation/controller.ts')
  const target = { key: s.deviceKey, platform: s.platform, name: 'mirror' }
  const controller = new AutomationController({ instanceId: 'frame', ipc: { handle() {} },
    discover: async () => ({ targets: [target], errors: [] }), open: async () => assert.fail('already open') })
  const hook = controller.attach({ target, window: s.window, contents: s.view.webContents, gui: true,
    close: async () => { s.window.close(); hook.closed() } })
  const ctx = { clientId: 'borrower', deadline: Date.now() + 1000, signal: new AbortController().signal }
  const lease = await controller.start(target.key, ctx)
  f.frame(s, 'enter')
  const frame = s.window.mirrorHost
  assert.equal(frame.visible, true)
  assert.equal(hook.closeRequested(), true)
  assert.equal(frame.isDestroyed(), true)
  assert.equal(s.window.visible, false)
  assert.equal(s.view.parent, s.window.contentView)
  assert.equal(s.view.webContents.isDestroyed(), false)
  hook.guiOpened()
  assert.equal(s.window.visible, true)
  assert.equal(s.view.webContents.frame.borderless, false)
  await controller.sessions.release(lease.sessionId, lease.leaseId, ctx)
  assert.equal(s.window.isDestroyed(), false)
})

test('a borderless group returns all views before membership changes, close or split', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const sources = ['android', 'harmony', 'ios'].map(f.source)
  const [a, b, c] = sources
  for (const source of sources) f.frame(source)
  f.frame(b, 'enter')
  const independent = b.window.mirrorHost
  f.showMergedMirrors(() => sources)
  assert.equal(independent.isDestroyed(), true)
  const host = f.host
  const valid = f.pinMergedTile(a.deviceKey)
  const recording = f.pinMergedTile(a.deviceKey, 'video')
  const removedRecording = f.pinMergedTile(c.deviceKey, 'video')
  f.frame(a, 'enter')
  const frame = f.getMergedMirrorWindow(a.deviceKey)
  assert.equal(valid(), false)
  assert.equal(recording(), true)
  const during = f.pinMergedTile(a.deviceKey, 'video')
  for (const s of sources) {
    assert.equal(s.view.parent, frame.contentView)
    assert.deepEqual(s.view.webContents.frame, { windowId: frame.id, borderless: true })
    assert.equal(Math.abs(s.view.rect.y), 0)
  }
  const before = frame.getBounds()
  f.frame(b, 'resize', { x: 10, y: 10 })
  f.frame(a, 'drag', { x: 120, y: 120 })
  assert.deepEqual(frame.getBounds(), before)
  f.frame(b, 'shrink')
  assert.ok(frame.getBounds().width < before.width)
  assert.equal(c.view.rect.x + c.view.rect.width, frame.getBounds().width)
  a.window.mirrorRatio = 2
  t.mock.timers.tick(250)
  assert.ok(b.view.rect.width >= 184 && c.view.rect.width >= 184)
  assert.equal(c.view.rect.x + c.view.rect.width, frame.getBounds().width)
  f.frame(c, 'exit', { windowId: host.id })
  assert.equal(f.getMergedMirrorWindow(), frame)
  sources.pop()
  t.mock.timers.tick(250)
  assert.equal(frame.isDestroyed(), true)
  assert.equal(f.getMergedMirrorWindow(), host)
  assert.equal(c.view.parent, c.window.contentView)
  assert.equal(removedRecording(), false)
  assert.equal(recording(), true)
  assert.equal(during(), true)
  assert.equal(host.contentView.all.size, 2)
  f.frame(a, 'enter')
  f.getMergedMirrorWindow().close()
  assert.equal(f.getMergedMirrorWindow(), host)
  assert.equal(host.visible, true)
  f.frame(b, 'enter')
  b.view.webContents.focused = false
  a.view.webContents.focused = false
  f.frame(a, 'exit')
  assert.equal(a.view.webContents.focused, true)
  assert.equal(b.view.webContents.focused, false)
  f.frame(b, 'enter')
  const last = f.getMergedMirrorWindow()
  f.closeMergedMirrors()
  assert.equal(last.isDestroyed(), true)
  assert.equal(recording(), false)
  assert.equal(during(), false)
  for (const s of sources) {
    assert.equal(s.view.parent, s.window.contentView)
    assert.deepEqual(s.view.webContents.frame, { windowId: s.window.id, borderless: false })
  }
})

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

test('grid, column and row keep independent documents and pins during resize, rotation and borderless restore', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const sources = ['android', 'android', 'harmony', 'ios'].map(f.source)
  const [a, b, h, i] = sources
  f.showMergedMirrors(() => sources)
  const host = f.host
  const pins = sources.map(s => f.pinMergedTile(s.deviceKey, 'video'))
  const original = f.pinMergedTile(i.deviceKey)
  const select = layout => f.pane(b, { action: 'layout', layout })
  select('invalid')
  f.pane(h, { action: 'layout', layout: 'column' }, {})
  assert.equal(b.view.webContents.layout, 'row')
  select('grid')
  const grid = () => {
    assert.equal(a.view.rect.x, h.view.rect.x)
    assert.equal(a.view.rect.y, b.view.rect.y)
    assert.ok(h.view.rect.y >= a.view.rect.y + a.view.rect.height + 12)
    assert.equal(b.view.rect.x, i.view.rect.x)
    assert.equal(h.view.rect.y, i.view.rect.y)
    assert.equal(b.view.rect.x + b.view.rect.width, host.getContentSize()[0])
    assert.equal(i.view.rect.y + i.view.rect.height, host.getContentSize()[1])
  }
  grid()
  host.setBounds({ x: 0, y: 0, width: 793, height: 633 })
  i.window.mirrorRatio = 2
  t.mock.timers.tick(250)
  grid()
  assert.ok(original())
  f.frame(h, 'enter')
  select('column')
  const frame = f.getMergedMirrorWindow()
  assert.notEqual(frame, host)
  for (let j = 0; j < 8; j++) f.frame(h, 'shrink')
  assert.ok(sources.every(s => s.view.rect.x === 0 && s.view.rect.height >= 132))
  assert.ok(i.view.rect.y > h.view.rect.y)
  f.frame(h, 'exit')
  assert.equal(f.getMergedMirrorWindow(), host)
  assert.ok(sources.every(s => s.view.webContents.layout === 'column'))
  select('row')
  assert.ok(sources.every(s => s.view.rect.width >= 184 && s.view.parent === host.contentView))
  assert.ok(pins.every(current => current()))
  select('grid')
  sources.pop()
  t.mock.timers.tick(250)
  assert.equal(a.view.rect.x, h.view.rect.x)
  assert.ok(h.view.rect.y > b.view.rect.y)
  f.pane(h, { action: 'drop', x: b.view.rect.x + 15, y: 40 - h.view.rect.y })
  assert.deepEqual(f.mergedTapChoices().map(c => c.key), [a, h, b].map(s => s.deviceKey))
  f.closeMergedMirrors()
  f.showMergedMirrors(() => sources)
  assert.equal(b.view.webContents.layout, 'row')
  f.closeMergedMirrors()
})

test('spotlight skips offline tiles, preserves input and video ownership, and never promotes a replacement', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const sources = ['android', 'harmony', 'ios'].map(f.source)
  const [a, h, i] = sources
  let connected = false
  h.live = () => connected
  for (const s of sources) s.claimGui = () => assert.fail('Unexpected input claim')
  f.showMergedMirrors(() => sources)
  const order = f.mergedTapChoices()
  const pins = sources.flatMap(s => [f.pinMergedTile(s.deviceKey), f.pinMergedTile(s.deviceKey, 'video')])
  const initialCopy = f.pinMergedTile(a.deviceKey, 'selection')
  assert.ok(initialCopy())
  const roles = primary => {
    for (const s of sources) {
      assert.equal(s.view.webContents.role, primary ? s === primary ? 'primary' : 'thumbnail' : undefined)
      assert.ok(s.view.visible)
      if (primary && s !== primary) assert.ok(s.view.rect.x > primary.view.rect.width)
    }
  }
  const enlarge = { action: 'spotlight' }
  f.pane(h, enlarge)
  f.pane(a, enlarge, {})
  roles()
  const revision = a.view.webContents.revision
  f.pane(i, enlarge)
  assert.equal(initialCopy(), false)
  assert.equal(f.pinMergedTile(a.deviceKey, 'selection')(), false)
  const paneCopy = f.pinMergedTile(i.deviceKey, 'selection')
  assert.ok(paneCopy())
  f.pane(a, { ...enlarge, revision })
  f.pane(a, { action: 'restore' })
  f.pane(a, { action: 'layout', layout: 'column' })
  f.pane(i, { action: 'cycle', delta: 2 })
  roles(i)
  f.pane(i, { action: 'cycle', delta: -1 })
  assert.equal(paneCopy(), false)
  roles(a)
  connected = true
  t.mock.timers.tick(250)
  roles(a)
  await h.window.focusMirrorTile()
  roles(h)
  h.window.mirrorRatio = 2
  t.mock.timers.tick(250)
  roles(h)
  assert.ok(h.view.webContents.focused)
  assert.ok(pins.every(valid => valid()))
  assert.deepEqual(f.mergedTapChoices(), order)
  connected = false
  t.mock.timers.tick(250)
  roles()
  f.pane(a, enlarge)
  roles(a)
  sources.shift()
  t.mock.timers.tick(250)
  roles()
  assert.equal(a.view.webContents.role, undefined)
  assert.ok(!pins[0]() && !pins[1]() && pins.slice(2).every(valid => valid()))
  f.pane(i, enlarge)
  roles(i)
  assert.ok(h.view.rect.height < i.view.rect.height)
  sources.shift()
  t.mock.timers.tick(250)
  f.pane(i, enlarge)
  roles()
  f.closeMergedMirrors()
})

test('presets follow keys across reverse connection order and repeated switches on the same host', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const [a, b, h, other] = ['android', 'android', 'harmony', 'android'].map(f.source)
  a.heading = b.heading = { name: 'Twins' }
  const active = [h, b, a]
  const members = [a, h, b]
  const grid = { layout: 'grid', deviceKeys: members.map(s => s.deviceKey) }
  assert.equal(f.getMergedArrangement(), undefined)
  f.showMergedMirrors(() => [...active, other])
  const host = f.host
  f.pane(other, { action: 'spotlight' })
  f.showMergedMirrors(() => active, grid)
  assert.ok(other.view.parent === other.window.contentView && !other.window.isDestroyed())
  assert.deepEqual(f.getMergedArrangement(), grid)
  assert.ok(a.view.rect.x === 0 && h.view.rect.x > 0 && b.view.rect.y > a.view.rect.y)
  assert.ok(members.every(s => !s.view.webContents.role && s.view.parent === host.contentView))
  assert.throws(() => f.showMergedMirrors(() => [a, b, b], grid))
  assert.throws(() => f.showMergedMirrors(() => [a, b, other], grid))
  assert.deepEqual(f.getMergedArrangement(), grid)
  active.reverse()
  const column = { layout: 'column', deviceKeys: grid.deviceKeys.toReversed() }
  f.showMergedMirrors(() => active, column)
  assert.deepEqual(f.getMergedArrangement(), column)
  assert.ok(b.view.rect.y < h.view.rect.y && h.view.rect.y < a.view.rect.y)
  assert.equal(f.host, host)
  active.pop()
  assert.equal(f.getMergedArrangement(), undefined)
  t.mock.timers.tick(250)
  assert.deepEqual(f.getMergedArrangement(), { layout: 'column', deviceKeys: [b.deviceKey, a.deviceKey] })
  f.closeMergedMirrors()
})

test('a mixed row resizes continuously across the minimum toolbar width', () => {
  const { paneGeometry } = load('src/main/window/paneGeometry.ts')
  const row = paneGeometry('row', [0.5, 0.75, 1.5, 2], 0)
  let previous = row.rectangles(row.minimumWidth, 600)
  for (let width = row.minimumWidth + 1; width <= 1900; width++) {
    const next = row.rectangles(width, 600)
    assert.ok(next.every((r, j) => r.width >= 184 && Math.abs(r.x - previous[j].x) <= 1))
    assert.equal(next.at(-1).x + next.at(-1).width, width)
    previous = next
  }
})

test('pane edges round once and leave the AppKit strip clear on every row', () => {
  const { paneGeometry } = load('src/main/window/paneGeometry.ts')
  for (const layout of ['grid', 'column', 'row']) for (const inset of [0, 28]) {
    for (const count of [1, 2, 3, 4, 5, 8]) {
      const shape = paneGeometry(layout, Array.from({ length: count }, (_, n) => n % 2 ? 2 : 0.4), inset)
      const width = shape.minimumWidth + 173, height = shape.minimumHeight + 41
      const rects = shape.rectangles(width, height)
      assert.equal(Math.max(...rects.map(r => r.x + r.width)), width)
      assert.equal(Math.max(...rects.map(r => r.y + r.height)), height)
      for (const [j, r] of rects.entries()) {
        assert.ok(r.width >= 184 && r.height >= 132 + inset)
        assert.ok(rects.slice(0, j).every(prev =>
          r.x >= prev.x + prev.width + 12 || r.y >= prev.y + prev.height + 12))
      }
    }
  }
})

test('drag and keyboard move only original views, preserving focus, video and input ownership', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const [a, b, h, i] = ['android', 'android', 'harmony', 'ios'].map(f.source)
  const sources = [a, b, h, i]
  for (const s of sources) {
    s.heading.name = 'Twins'
    s.claimGui = () => assert.fail('must not claim GUI or automation permissions')
  }
  f.showMergedMirrors(() => sources)
  const video = [a, i, b].map(s => f.pinMergedTile(s.deviceKey, 'video'))
  const input = f.pinMergedTile(h.deviceKey)
  function check(...order) {
    assert.deepEqual(f.mergedTapChoices().map(row => row.key), order.map(s => s.deviceKey))
    order.forEach(({ view, deviceKey }, index) => {
      assert.equal(view.parent, f.host.contentView)
      assert.equal(f.mergedDeviceKey(view.webContents), deviceKey)
      assert.equal(view.webContents.position, index + 1)
      assert.equal(view.webContents.count, order.length)
      if (index) assert.ok(order[index - 1].view.rect.x < view.rect.x)
    })
  }
  check(a, b, h, i)
  const rect = f.host.getBounds()
  f.pane(a, { action: 'drop', x: h.view.rect.x + 10, y: 27 })
  check(b, h, a, i)
  assert.equal(a.view.webContents.focused, true)
  assert.deepEqual(f.host.getBounds(), rect)
  f.pane(a, { action: 'move', delta: -1 })
  check(b, a, h, i)
  a.window.mirrorRatio = 1.9
  t.mock.timers.tick(250)
  check(b, a, h, i)
  assert.equal(input(), true)
  assert.deepEqual(video.map(current => current()), [true, true, true])
  sources.splice(sources.indexOf(a), 1)
  t.mock.timers.tick(250)
  check(b, h, i)
  assert.deepEqual(video.map(current => current()), [false, true, true])
  assert.equal(input(), true)
  assert.equal(a.view.parent, a.window.contentView)
  sources.push(a)
  t.mock.timers.tick(250)
  check(b, h, i, a)
  assert.equal(video[0](), false)
  f.closeMergedMirrors()
  f.showMergedMirrors(() => sources)
  check(b, a, h, i)
  f.closeMergedMirrors()
})

test('stale documents, fullscreen, invalid moves, gaps and outdated drops cannot reorder', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture()
  const [a, h, i] = ['android', 'harmony', 'ios'].map(f.source)
  f.showMergedMirrors(() => [a, h, i])
  const next = { action: 'move', delta: 1 }
  const revision = a.view.webContents.revision
  f.pane(a, next, {})
  f.pane(f.source('android'), { ...next, revision })
  for (const delta of [-1, 0, 2, '1', NaN]) f.pane(a, { action: 'move', delta })
  for (const x of [NaN, Infinity, -5, h.view.rect.x - 1, 99999]) f.pane(a, { action: 'drop', x, y: 30 })
  a.view.webContents.emit('enter-html-full-screen')
  f.pane(a, next)
  a.view.webContents.emit('leave-html-full-screen')
  assert.equal(a.view.webContents.position, 1)
  f.pane(a, next)
  f.pane(a, { ...next, revision })
  assert.equal(a.view.webContents.position, 2)
  f.closeMergedMirrors()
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
