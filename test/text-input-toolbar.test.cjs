const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync, buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')
const { act } = React
const { observable } = require('mobx')
const dom = new JSDOM('<!doctype html><html><body></body></html>')
global.window = dom.window
global.document = dom.window.document
global.getComputedStyle = dom.window.getComputedStyle
global.IS_REACT_ACT_ENVIRONMENT = true
window.matchMedia = () => ({
  matches: false,
  addListener() {},
  removeListener() {},
})
const { createRoot } = require('react-dom/client')
const widgetContext = vm.createContext({
  require,
  window,
  document,
  navigator: window.navigator,
  console,
  setTimeout,
  clearTimeout,
})
vm.runInContext(
  buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/ui-toolbar/react')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'Widgets',
    write: false,
    external: ['react', 'react/jsx-runtime'],
  }).outputFiles[0].text,
  widgetContext,
)
const widgets = widgetContext.Widgets

function load(file, mocks, globals = {}, allExports = false) {
  const module = { exports: {} }
  vm.runInNewContext(
    transformSync(
      fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'),
      {
        loader: 'tsx',
        format: 'cjs',
        jsx: 'automatic',
      },
    ).code,
    {
      module,
      exports: module.exports,
      require: (id) => (id in mocks ? mocks[id] : require(id)),
      ...globals,
    },
  )
  return allExports ? module.exports : module.exports.default
}
// Actual Toolbar, React hooks, MobX observer and installed UI widgets.
// Timers and capture stats are controlled.
async function fixture(
  t,
  { strict = false, target = { key: 'synthetic-a' }, captureClient } = {},
) {
  const store = observable({ session: { target, client: captureClient }, scale: 1 })
  let receivePin
  const pins = []
  const timers = new Map()
  let clock = 0, nextTimer = 0
  const Toolbar = load(
    'src/renderer/screencast/components/Toolbar.tsx',
    {
      '../store': store,
      './MappedKeys': () => null,
      '../../components/ReportTools': () => null,
      '../../components/MirrorPin': load('src/renderer/components/MirrorPin.tsx', {
        'common/util': { t: key => key },
        'share/renderer/components/ToolbarIcon': load('src/share/renderer/components/ToolbarIcon.tsx', {}),
      }, { main: {
        on(channel, receive) {
          assert.equal(channel, 'mirrorPinChanged')
          receivePin = receive
          return () => { receivePin = undefined }
        },
        async mirrorPin(id) {
          if (id === undefined) receivePin({ windowId: 3, pinned: false })
          else pins.push(id)
        },
      } }),
      './ToolbarToggle': load('src/renderer/screencast/components/ToolbarToggle.tsx', {
        './Toolbar.module.scss': {}, 'common/util': { t: key => key },
      }),
      './MirrorToolsPanel': load('src/renderer/screencast/components/MirrorToolsPanel.tsx', {
        'common/util': { t: key => key },
        './MirrorOpacityControl': () => null,
        './MirrorFrameControl': () => null,
        './MirrorCrop': () => null,
        './Toolbar.module.scss': {}, '@scrcpy-plus/ui-toolbar/react': widgets,
      }, { document, MutationObserver: window.MutationObserver }, true),
      './Toolbar.module.scss': {},
      'common/util': { t: (key) => key },
      '@scrcpy-plus/ui-toolbar/react': widgets,
      'share/renderer/components/ToolbarIcon': load('src/share/renderer/components/ToolbarIcon.tsx', {}),
      '@scrcpy-plus/utilities/fullscreen': {},
      '@scrcpy-plus/utilities/download': {},
    },
    {
      document,
      performance: { now: () => clock },
      setInterval: (fn, delay) => {
        const id = ++nextTimer
        timers.set(id, { fn, at: clock + delay, interval: delay })
        return id
      },
      clearInterval: (id) => timers.delete(id),
      setTimeout: (fn, delay) => {
        const id = ++nextTimer
        timers.set(id, { fn, at: clock + delay })
        return id
      },
      clearTimeout: (id) => timers.delete(id),
    },
  )
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let mounted = true
  const unmount = async () => {
    if (mounted) {
      await act(async () => root.unmount())
      mounted = false
    }
  }
  t.after(async () => {
    await unmount()
    container.remove()
  })
  await act(async () =>
    root.render(
      React.createElement(
        strict ? React.StrictMode : React.Fragment,
        null,
        React.createElement(Toolbar),
      ),
    ),
  )
  return {
    container: document.body,
    pins,
    get receivePin() { return receivePin },
    timers,
    tick: async (ms) => {
      clock += ms
      await act(async () => {
        for (const [id, timer] of timers) {
          if (timer.at <= clock) {
            if (timer.interval) timer.at = clock + timer.interval
            else timers.delete(id)
            timer.fn()
          }
        }
      })
    },
    unmount,
    button: () => document.body.querySelector('.icon-power').closest('button'),
  }
}

test('the pin button waits for the window state and follows reparenting without remounting', async t => {
  const f = await fixture(t, { strict: true })
  const button = f.container.querySelector('[aria-label="alwaysOnTop"]')
  await act(async () => button.click())
  assert.equal(button.getAttribute('aria-pressed'), 'false')
  await act(async () => f.receivePin({ windowId: 4, pinned: true }))
  assert.equal(button.getAttribute('aria-pressed'), 'true')
  await act(async () => button.click())
  assert.deepEqual(f.pins, [3, 4])
  await f.unmount()
  assert.equal(f.receivePin, undefined)
})

test('capture status measures elapsed paint rate, resets on restart, and stops sampling when hidden', async (t) => {
  let stats = { codec: null, frames: 0, generation: 1 }
  const f = await fixture(t, { strict: true, captureClient: { getCaptureStats: () => ({ ...stats }) } })
  const toggle = f.container.querySelector('[aria-controls]')
  const status = () => f.container.querySelector('[data-capture-status]').textContent
  const intervals = () => [...f.timers.values()].filter(timer => timer.interval).length
  assert.equal(intervals(), 0)
  await act(async () => { toggle.click(); toggle.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })) })
  assert.match(status(), /screencastWaiting/)
  assert.equal(intervals(), 1)
  stats = { codec: 'H.264', frames: 60, generation: 1 }
  await f.tick(1000)
  assert.match(status(), /H\.26460\.0 FPS/)
  stats.frames += 40
  await f.tick(2000)
  assert.match(status(), /20\.0 FPS/)
  await f.tick(1000)
  assert.match(status(), /0\.0 FPS/)
  stats = { codec: null, frames: 0, generation: 2 }
  await f.tick(1000)
  assert.match(status(), /screencastWaiting— FPS/)
  stats = { codec: 'JPEG', frames: 10, generation: 2 }
  await f.tick(1000)
  assert.match(status(), /JPEG10\.0 FPS/)
  await act(async () => toggle.click())
  assert.equal(intervals(), 0)
  stats.frames += 1000
  await act(async () => toggle.click())
  assert.match(status(), /JPEG— FPS/, 'reopening must not average time hidden')
  await f.unmount()
  assert.equal(f.timers.size, 0)
})

test('tools start hidden, reveal on demand and Escape restores focus', async (t) => {
  const f = await fixture(t)
  const toggle = f.container.querySelector('[aria-controls="screencast-tools"]')
  const panel = f.container.querySelector('#screencast-tools')
  assert.equal(toggle.querySelectorAll('svg circle').length, 2)
  assert.equal(panel.hasAttribute('inert'), true)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  await act(async () => toggle.click())
  assert.equal(panel.hasAttribute('inert'), false)
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  await act(async () => toggle.focus())
  await act(async () => toggle.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })))
  assert.equal(document.activeElement, f.button())
  assert.equal(panel.querySelector('button[aria-label="alwaysOnTop"]').getAttribute('aria-pressed'), 'false')
  await act(async () => f.button().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(panel.hasAttribute('inert'), true)
  assert.equal(document.activeElement, toggle)
  assert.equal(f.container.querySelector('.icon-text'), null)
  await act(async () => toggle.click())
  await act(async () => toggle.click())
  assert.equal(panel.hasAttribute('inert'), true)
})

for (const strict of [false, true]) {
  test(`idle titlebar button opens the panel on the first click (strict=${strict})`, async (t) => {
    const f = await fixture(t, { strict })
    const toggle = f.container.querySelector('[aria-controls]')
    const panel = f.container.querySelector('#screencast-tools')
    await f.tick(5000)
    assert.equal(f.timers.size, 0, 'a collapsed panel has no idle button timer')
    assert.notEqual(toggle.dataset.visible, 'false')
    await act(async () => toggle.click())
    assert.equal(panel.hasAttribute('inert'), false)
    await f.tick(5000)
    assert.equal(panel.hasAttribute('inert'), true)
    assert.notEqual(toggle.dataset.visible, 'false')
    await act(async () => toggle.click())
    assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  })

  test(`auto hides after leaving, cancels on return and cleans up timers (strict=${strict})`, async (t) => {
    const f = await fixture(t, { strict })
    const toggle = f.container.querySelector('[aria-controls="screencast-tools"]')
    const panel = f.container.querySelector('#screencast-tools')
    const enter = () => act(async () => toggle.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
    const leave = () => act(async () => toggle.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    await enter()
    await act(async () => toggle.click())
    await f.tick(3000)
    assert.equal(panel.hasAttribute('inert'), false, 'hovering keeps tools visible')
    await leave()
    await f.tick(1999)
    assert.equal(panel.hasAttribute('inert'), false)
    await enter()
    await f.tick(1000)
    assert.equal(panel.hasAttribute('inert'), false, 'return cancels the pending hide')
    await leave()
    await f.tick(2000)
    assert.equal(panel.hasAttribute('inert'), true)
    await act(async () => toggle.click())
    assert.equal(f.timers.size, 1)
    await f.unmount()
    assert.equal(f.timers.size, 0)
  })


}

test('select and keyboard focus protect editing; ordinary mouse button focus does not pin the toolbar', async (t) => {
  const f = await fixture(t)
  const toggle = f.container.querySelector('[aria-controls]')
  const panel = f.container.querySelector('#screencast-tools')
  await act(async () => { toggle.focus(); toggle.click() })
  await f.tick(2000)
  assert.equal(panel.hasAttribute('inert'), true, 'mouse focus on toggle must not defeat auto hide')
  await act(async () => toggle.click())
  const select = panel.querySelector('select')
  await act(async () => select.focus())
  await f.tick(5000)
  assert.equal(panel.hasAttribute('inert'), false)
  await act(async () => select.blur())
  await f.tick(2000)
  assert.equal(panel.hasAttribute('inert'), true)
  await act(async () => {
    toggle.focus()
    toggle.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    toggle.click()
  })
  await f.tick(5000)
  assert.equal(panel.hasAttribute('inert'), false)
  await act(async () => toggle.blur())
  await f.tick(2000)
  assert.equal(panel.hasAttribute('inert'), true)
})
