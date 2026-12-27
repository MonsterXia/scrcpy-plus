const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')

function fixture({ store = new Map(), platform = 'darwin', development = false, theme = 'light' } = {}) {
  const display = { workArea: { x: 0, y: 0, width: 1600, height: 1000 } }
  const screen = { getDisplayMatching: () => display, getPrimaryDisplay: () => display, getAllDisplays: () => [display] }
  class Contents extends EventEmitter {
    messages = []
    send(...args) { this.messages.push(args) }
    loadURL(url) { this.navigation = url }
    loadFile(file, { query } = {}) { this.navigation = { file, query } }
    focus() { this.focusRequests = (this.focusRequests || 0) + 1 }
    isDestroyed() { return !!this.closed }
    close() { this.closed = true }
  }
  class View {
    webContents = new Contents()
    constructor(options) { this.options = options }
    setBounds(bounds) { this.bounds = bounds }
  }
  class Window extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      this.destroyed = false
      this.shows = 0
      this.webContents = new Contents()
    }
    getBounds() { return this.bounds || { x: 20, y: 50, width: 900, height: 700 } }
    maximize() { this.maximized = true }
    setTitle(title) { this.title = title }
    contentView = { addChildView() {} }
    getContentSize() { return [400, 600] }
    setMinimumSize(width, height) { this.minimumSize = [width, height] }
    isDestroyed() { return this.destroyed }
    isMaximized() { return !!this.maximized }
    isFocused() { return !!this.focused }
    isFullScreen() { if (this.destroyed) throw Error('Object has been destroyed'); return !!this.fullscreen }
    show() { if (this.destroyed) throw Error('Object has been destroyed'); this.shows++ }
    setMenu() {}
    destroy() { this.destroyed = true; this.emit('closed') }
  }
  const mocks = {
    electron: { BrowserWindow: Window, WebContentsView: View, screen },
    '@scrcpy-plus/utilities/isWindows': platform === 'win32',
    'node:process': { platform },
    'custom-electron-titlebar/main': { attachTitlebarToWindow: win => { win.attachedTitlebar = true } },
    'common/theme': { colorBgContainer: '#fff', colorBgContainerDark: '#000' },
    './util': { getTheme: () => theme },
    '../../common/util': { isDev: () => development },
    '../../common/log': () => ({ debug() {}, info() {} }),
    './store': { getWindowStore: () => store },
  }
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync('src/share/main/lib/window.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code,
    { module, exports: module.exports, __dirname, setTimeout, clearTimeout, URL, URLSearchParams, process: { platform },
      require: id => Object.hasOwn(mocks, id) ? mocks[id] : require(id) })
  return module.exports
}

test('a queued window position save does not access a destroyed native window', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture(); let saved = 0
  const win = api.create({ name: 'test', titlebar: false, preload: false, onSavePos: () => saved++ })
  win.emit('ready-to-show'); win.emit('resize'); win.destroy()
  assert.doesNotThrow(() => t.mock.timers.tick(1001))
  assert.equal(saved, 0)
  assert.equal(api.getWin('test'), undefined)
})

test('closing before ready prevents the fallback from showing a destroyed window', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture()
  const win = api.create({ name: 'early-close', titlebar: false, preload: false, onSavePos() {} })
  win.destroy()
  assert.doesNotThrow(() => t.mock.timers.tick(1001))
  assert.equal(win.shows, 0)
})

test('closing or destroying a shown window persists the last move without waiting for the timer', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new Map()
  const api = fixture({ store })
  for (const name of ['close', 'destroy']) {
    const win = api.create({ name })
    win.emit('ready-to-show')
    win.bounds = { x: 45, y: 65, width: 700, height: 600 }
    win.emit('move')
    if (name === 'close') win.emit('close')
    win.destroy()
    assert.deepEqual(store.get(name)?.bounds, win.bounds)
  }
})

test('a normal frame is saved when a window enters full screen or maximizes before closing', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [platform, mode] of [['darwin', 'fullscreen'], ['win32', 'maximized']]) {
    const store = new Map([['mode', { bounds: { x: 0, y: 0, width: 700, height: 500 } }]])
    const win = fixture({ store, platform }).create({ name: 'mode' })
    win.emit('ready-to-show')
    const normal = { x: 45, y: 65, width: 880, height: 620 }
    win.bounds = normal
    win.emit('resize')
    win[mode] = true
    win.bounds = { x: 0, y: 0, width: 1600, height: 1000 }
    win.emit('resize')
    win.emit('close')
    win.destroy()
    assert.deepEqual(store.get('mode').bounds, normal, mode)
    if (mode === 'maximized') assert.equal(store.get('mode').maximized, true)
  }
})

test('a live window still appears and persists its position after resize', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture(); let saved = 0
  const win = api.create({ name: 'live', titlebar: false, preload: false, onSavePos: () => saved++ })
  t.mock.timers.tick(1001); win.emit('resize'); t.mock.timers.tick(1001)
  assert.equal(win.shows, 1); assert.equal(saved, 1)
  win.destroy()
})

test('mirror window updates only reach documents in the same physical host', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture()
  const host = api.create({ name: 'host' })
  const mirrors = ['first', 'second', 'other'].map(name => api.create({ name, detachable: true }))
  const messages = () => mirrors.map(m => m.mirrorView.webContents.messages.length)
  mirrors[0].mirrorHost = mirrors[1].mirrorHost = host
  api.sendToMirrors(host, 'mirrorOpacityChanged', { percent: 50 })
  assert.deepEqual(messages(), [1, 1, 0])
  mirrors[0].mirrorHost = undefined
  api.sendToMirrors(mirrors[0], 'mirrorOpacityChanged', { percent: 100 })
  assert.deepEqual(messages(), [2, 1, 0])
  assert.deepEqual(host.webContents.messages, [])
})

test('detachable custom titlebars receive independent window events and restore state from their own window', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture()
  const win = api.create({ name: 'mirror', detachable: true })
  const contents = win.mirrorView.webContents
  for (const event of ['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize', 'focus', 'blur']) win.emit(event)
  assert.equal(contents.focusRequests ?? 0, 0, 'a focus notification must not activate the window again')
  assert.deepEqual(contents.messages.filter(([name]) => name.startsWith('window-')), [
    ['window-fullscreen', true], ['window-fullscreen', false], ['window-maximize', true],
    ['window-maximize', false], ['window-focus', true], ['window-focus', false],
  ])
  assert.deepEqual(win.webContents.messages, [])
  contents.messages.length = 0
  win.mirrorHost = {}
  win.emit('enter-full-screen'); win.emit('maximize'); win.emit('blur')
  contents.emit('did-finish-load')
  assert.deepEqual(contents.messages, [])
  win.mirrorHost = undefined
  win.fullscreen = false; win.maximized = true; win.focused = true
  win.syncMirrorTitlebar()
  assert.deepEqual(contents.messages, [
    ['window-fullscreen', false], ['window-maximize', true], ['window-focus', true],
  ])
  win.destroy()
  assert.doesNotThrow(() => contents.emit('did-finish-load'))
  assert.equal(api.create({ name: 'ordinary' }).attachedTitlebar, true)
})

test('named replacement survives an old close and broadcasts go to the live page once', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture()
  const first = api.create({ name: 'about' })
  const latest = api.create({ name: 'about' })
  const mirror = api.create({ name: 'mirror', detachable: true, webSecurity: true })
  first.destroy()
  assert.equal(api.getWin('about'), latest)
  assert.equal(api.mirrorOwner(mirror.mirrorView.webContents), mirror)
  assert.equal(api.pageContents(latest), latest.webContents)
  api.sendAll('updateLanguage', 'zh-CN')
  api.sendTo('mirror', 'change', 1, 2)
  assert.deepEqual(first.webContents.messages, [])
  assert.deepEqual(latest.webContents.messages, [['updateLanguage', 'zh-CN']])
  assert.deepEqual(mirror.mirrorView.webContents.messages, [['updateLanguage', 'zh-CN'], ['change', 1, 2]])
  assert.deepEqual(mirror.webContents.messages, [])
  mirror.destroy()
  assert.equal(mirror.mirrorView.webContents.isDestroyed(), true)
  assert.equal(api.mirrorOwner(mirror.mirrorView.webContents), undefined)
  api.sendTo('mirror', 'stale')
  latest.destroy()
})

test('placement at the display origin and Windows maximization round-trip in legacy settings', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const bounds = { x: 0, y: 0, width: 750, height: 520 }
  const store = new Map([['tool', { bounds, maximized: true, retained: 'value' }]])
  const api = fixture({ store, platform: 'win32' })
  const win = api.create({ name: 'tool', width: 640, height: 480, minWidth: 400, minHeight: 300 })
  for (const [key, value] of Object.entries(bounds)) assert.equal(win.options[key], value, key)
  win.emit('ready-to-show')
  assert.equal(win.isMaximized(), true)
  win.emit('resize')
  t.mock.timers.tick(1100)
  assert.deepEqual(store.get('tool').bounds, bounds)
  win.maximized = false
  win.emit('moved')
  t.mock.timers.tick(1100)
  assert.deepEqual(store.get('tool').bounds, win.getBounds())
  assert.equal(store.get('tool').maximized, false)
  assert.equal(store.get('tool').retained, 'value')
  win.destroy()
})

test('page navigation uses the renderer entry and query in the actual document', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const path = require('node:path')
  const query = { page: 'about', title: 'A+B & 中文' }
  for (const development of [false, true]) {
    const api = fixture({ development })
    const win = api.create({ name: 'tool', detachable: true, webSecurity: true })
    assert.equal(win.options.webPreferences?.preload, undefined)
    assert.equal(win.mirrorView.options.webPreferences.webSecurity, true)
    assert.equal(path.basename(win.mirrorView.options.webPreferences.preload), 'index.js')
    api.loadPage(win, query)
    assert.equal(win.webContents.navigation, undefined)
    const nav = win.mirrorView.webContents.navigation
    if (development) {
      const url = new URL(nav)
      assert.equal(url.origin, 'http://localhost:8080')
      assert.deepEqual(Object.fromEntries(url.searchParams), query)
      assert.equal(require('@scrcpy-plus/utilities/getUrlParam')('title', nav), query.title)
    } else {
      assert.equal(path.basename(nav.file), 'index.html')
      assert.deepEqual({ ...nav.query }, query)
    }
    win.destroy()
  }
})

test('normal and detachable windows retain their minimum size and deliver focus to the document', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const detachable of [true, false]) {
    const api = fixture()
    const win = api.create({ name: 'focus', minWidth: 480, minHeight: 350, detachable })
    assert.deepEqual(win.minimumSize, [480, 350])
    win.emit('focus')
    assert.deepEqual(api.pageContents(win).messages.filter(([name]) => name === 'focusWin'), [['focusWin']])
    win.destroy()
  }
})

test('window position helper preserves platform-specific legacy writes and handles a missing window', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const platform of ['darwin', 'win32']) {
    const api = fixture({ platform })
    const win = api.create({ name: 'save' })
    for (const maximized of [true, false]) {
      win.maximized = maximized
      for (const recordState of [true, false]) {
        const store = new Map()
        api.savePos(null, store, recordState)
        assert.equal(store.size, 0)
        api.savePos(win, store, recordState)
        assert.equal(store.has('bounds'), platform !== 'win32' || !maximized)
        assert.equal(store.has('maximized'), platform === 'win32' && recordState)
        if (store.has('maximized')) assert.equal(store.get('maximized'), maximized)
      }
    }
    win.destroy()
  }
})

test('saved placement from another display reuses only sizes that still fit', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const width of [720, 2500]) {
    const store = new Map([['display', { bounds: { x: 1450, y: 40, width, height: 480 } }]])
    const api = fixture({ store })
    const win = api.create({ name: 'display', minWidth: 320, minHeight: 200 })
    assert.equal(win.options.x, undefined)
    assert.equal(win.options.y, undefined)
    if (width === 720) assert.equal(win.options.width, 720)
    else assert.notEqual(win.options.width, 2500)
    win.destroy()
  }
})

test('undefined optional fields use the configured window defaults', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const api = fixture()
  api.setDefaultOptions({ width: 640, height: 480, titlebar: false })
  const win = api.create({ name: 'defaults', width: undefined, titlebar: undefined })
  assert.equal(win.options.width, 640)
  assert.equal(win.options.height, 480)
  assert.equal(win.options.frame, false)
  win.destroy()
})

test('the About menu retains one window across focus, close, veto and reopen', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const factory = fixture()
  const module = { exports: {} }
  const file = 'src/share/main/window/about.ts'
  const compiled = transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' })
  vm.runInNewContext(compiled.code, {
    module, exports: module.exports, queueMicrotask,
    require(id) {
      if (id.endsWith('/lib/window')) return factory
      throw Error('Unexpected About dependency ' + id)
    },
  })
  const { showWin } = module.exports
  showWin()
  const first = factory.getWin('about')
  assert.equal(first.options.width, 360)
  assert.equal(first.options.height, 240)
  assert.equal(first.options.resizable, false)
  assert.equal(first.webContents.navigation.query.page, 'about')
  let minimized = true
  const calls = []
  first.isMinimized = () => minimized
  first.restore = () => { minimized = false; calls.push('restore') }
  first.focus = () => calls.push('focus')
  showWin()
  assert.deepEqual(calls, ['restore', 'focus'])
  assert.equal(factory.getWin('about'), first)
  first.emit('close', { defaultPrevented: false })
  showWin()
  showWin()
  first.destroy()
  const replacement = factory.getWin('about')
  assert.ok(replacement)
  assert.notEqual(replacement, first)
  replacement.isMinimized = () => false
  replacement.focus = () => {}
  const event = { defaultPrevented: false }
  replacement.emit('close', event)
  showWin()
  event.defaultPrevented = true
  replacement.destroy()
  assert.equal(factory.getWin('about'), undefined)
  showWin()
  factory.getWin('about').destroy()
  assert.equal(factory.getWin('about'), undefined)
})
