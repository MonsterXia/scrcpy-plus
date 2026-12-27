const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync, buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')
const { act } = React
const { observable, runInAction } = require('mobx')
const { load } = require('./helpers/workspace-renderer.cjs')
const dom = new JSDOM('<!doctype html><html><body></body></html>')
global.window = dom.window
global.document = dom.window.document
global.getComputedStyle = dom.window.getComputedStyle
window.matchMedia = () => ({
  matches: false,
  addListener() {},
  removeListener() {},
})
window.ResizeObserver = class {
  observe() {}
  unobserve() {}
}
global.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = require('react-dom/client')
const { observer } = require('mobx-react-lite')
// Bundle the installed ESM wrapper (its extensionless imports need a bundler,
// just as in Vite). Keep React shared with the actual component under test.
const gridContext = vm.createContext({
  require,
  window,
  document,
  console,
  navigator: window.navigator,
  getComputedStyle,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
})
vm.runInContext(
  buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/ui-data-grid/react')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'GridWrapper',
    write: false,
    external: ['react', 'react/jsx-runtime'],
  }).outputFiles[0].text,
  gridContext,
)
const UiDataGrid = gridContext.GridWrapper.default
const filename = path.resolve(
  __dirname,
  '../src/renderer/main/components/webview/Webview.tsx',
)
const source = transformSync(readFileSync(filename, 'utf8'), {
  loader: 'tsx',
  format: 'cjs',
  jsx: 'automatic',
}).code

const bundle = { name: 'fixture.bundle', pid: 123 }
const page = (id = 'page', port = 1234) => ({
  id,
  title: id,
  url: `https://example.test/${id}`,
  type: 'page',
  webSocketDebuggerUrl: `ws://localhost:${port}/devtools/page/${id}`,
  desktopWebSocketDebuggerUrl: `ws://localhost:${port}/devtools/page/${id}`,
})

// Execute the real component with React hooks, MobX and Ui's actual grid.
// IPC, toolbar widgets, layout APIs and the poll clock are substituted; tests drive registered
// callbacks and explicitly settle promises, without copying polling logic.
async function fixture(
  t,
  { strict = false, toolDevice = { key: 'device-a', platform: 'harmony' }, workspace = false, delayedInspection = false } = {},
) {
  const calls = { top: [], pages: [], opened: [], inspection: [] }
  const timers = new Map()
  let nextTimer = 0,
    grid
  const store = observable({
    toolDevice,
    overviewTarget: toolDevice,
    panel: workspace ? 'overview' : 'webview',
    ready: true,
    theme: 'light',
    selectPanel(id) { this.panel = id },
  })
  function request(kind, args) {
    let resolve, reject
    const promise = new Promise((yes, no) => {
      resolve = yes
      reject = no
    })
    calls[kind].push({ args, resolve, reject })
    return promise
  }
  const main = {
    getTopBundle: (...args) => request('top', args),
    getHarmonyWebviewBundle: (...args) => request('top', args).then(bundle => ({ generation: 1, ...bundle })),
    getWebviews: (...args) => request('pages', args),
    inspectHarmonyWebview: (...args) => calls.opened.push(args),
    inspectAndroidWebview: (...args) => {
      calls.opened.push(args)
      if (delayedInspection) return request('inspection', args)
    },
    openExternal: (...args) => calls.opened.push(args),
    selectAndroidTools: async () => {},
  }
  const h = React.createElement
  const Empty = () => null
  const mocks = {
    '../../store': store,
    './Webview.module.scss': {},
    'common/util': { t: (key) => key },
    'share/renderer/lib/util': { notify() {} },
    'share/renderer/lib/hooks': { useWindowResize() {} },
    '@scrcpy-plus/ui-toolbar/react': {
      __esModule: true,
      default: ({ children }) => h('div', null, children),
      UiToolbarInput: Empty,
      UiToolbarSpace: Empty,
      UiToolbarText: ({ text }) => h('span', { 'data-bundle': true }, text),
    },
    'share/renderer/components/ToolbarIcon': ({ icon, onClick, disabled }) =>
      h('button', { 'data-action': icon, onClick, disabled }),
    '@scrcpy-plus/ui-data-grid/react': (props) => {
      return h(UiDataGrid, {
        ...props,
        onCreate(instance) {
          grid = instance
          props.onCreate(instance)
        },
      })
    },
  }
  const context = vm.createContext({
    module: { exports: {} },
    console,
    main,
    document,
    window,
    setTimeout(callback, ms) {
      const id = ++nextTimer
      timers.set(id, { callback, ms })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    require(id) {
      return id in mocks ? mocks[id] : require(id)
    },
  })
  vm.runInContext(source, context, { filename })
  const Webview = context.module.exports.default
  // Same device-key remount boundary as App.tsx; panel changes keep it mounted.
  const Panels = observer(() => h(Webview, { key: store.toolDevice?.key || '' }))
  let Entry = Panels
  if (workspace) {
    const appMocks = {
      ...mocks,
      './store': store,
      'share/renderer/lib/util': { notify() {} },
      '../lib/usePackageDrop': Empty,
      './components/common/loading': { PanelLoading: Empty },
      './components/webview/Webview': Webview,
    }
    for (const panel of [
      'devices/Devices', 'overview/Overview', 'screenshot/Screenshot',
      'application/Application', 'process/Process', 'shell/Shell', 'layout/Layout',
      'deviceLogs/DeviceLogs', 'settings/SettingsContent', 'ios/IosDeviceTools',
      'ios/IosWdaTools', 'ios/IosWebTools',
    ]) appMocks[`./components/${panel}`] = Empty
    Entry = load('src/renderer/main/App.tsx', appMocks, { main }).default
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let mounted = true
  async function unmount() {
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
    root.render(h(strict ? React.StrictMode : React.Fragment, null, h(Entry))),
  )
  if (workspace) {
    await act(async () => container.querySelector('[data-navigation="webview"]').click())
  }
  return {
    calls,
    container,
    timers,
    unmount,
    rows: () => Array.from(grid.nodes, (node) => node.data.id),
    name: () => container.querySelector('[data-bundle]').textContent,
    disabled: (action) =>
      container.querySelector(`[data-action="${action}"]`).disabled,
    select: async (index = 0) => act(async () => grid.selectSingle(grid.nodes[index])),
    click: async (action) =>
      act(async () =>
        container.querySelector(`[data-action="${action}"]`).click(),
      ),
    settle: async (pending, value, fail = false) =>
      act(async () => pending[fail ? 'reject' : 'resolve'](value)),
    change: async (values) =>
      act(async () => runInAction(() => Object.assign(store, values))),
    tick: async () => {
      assert.equal(timers.size, 1, 'one pending poll')
      const [id, timer] = timers.entries().next().value
      assert.equal(timer.ms, 2000)
      timers.delete(id)
      // Do not await a callback whose IPC promise is controlled by the test.
      await act(async () => {
        timer.callback()
      })
    },
  }
}

async function complete(f, topIndex, pages = [page()]) {
  await f.settle(f.calls.top[topIndex], bundle)
  await f.settle(f.calls.pages.at(-1), pages)
}

test('polling waits for both IPC stages before scheduling the next pass', async (t) => {
  const f = await fixture(t)
  assert.equal(f.timers.size, 0)
  await f.settle(f.calls.top[0], bundle)
  assert.equal(f.timers.size, 0)
  await f.settle(f.calls.pages[0], [page()])
  assert.deepEqual(f.rows(), ['page'])
  await f.tick()
  assert.equal(f.calls.top.length, 2)
  assert.equal(f.calls.pages.length, 1)
  assert.equal(f.timers.size, 0)
})

test('unmount cancels a scheduled poll', async (t) => {
  const f = await fixture(t)
  await complete(f, 0)
  await f.unmount()
  assert.equal(f.timers.size, 0)
})

test('unmount during top-bundle query prevents a late WebView IPC', async (t) => {
  const f = await fixture(t)
  await f.unmount()
  await f.settle(f.calls.top[0], bundle)
  assert.equal(f.calls.pages.length, 0)
  assert.equal(f.timers.size, 0)
})

test('unmount during WebView query never schedules another pass', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.top[0], bundle)
  await f.unmount()
  await f.settle(f.calls.pages[0], [page('late')])
  assert.equal(f.timers.size, 0)
})

test('device-key remount prevents old-device IPC continuation', async (t) => {
  const f = await fixture(t)
  await f.change({ toolDevice: { key: 'device-b', platform: 'harmony' } })
  await complete(f, 1, [page('current')])
  await f.settle(f.calls.top[0], bundle)
  assert.equal(f.calls.pages.length, 1)
  assert.deepEqual(Array.from(f.calls.pages[0].args), ['device-b', 123, 1])
  assert.deepEqual(f.rows(), ['current'])
})

test('a platform change with the same key invalidates WebView rows and their actions', async (t) => {
  const f = await fixture(t, { toolDevice: { key: 'same-key', platform: 'harmony' } })
  await complete(f, 0, [page('old-page')])
  await f.select()
  assert.equal(f.disabled('debug'), false)
  await f.change({ toolDevice: { key: 'same-key', platform: 'android', state: 'ready' } })
  assert.equal(f.disabled('debug'), true)
  assert.deepEqual(f.rows(), [])
  assert.equal(f.calls.top.length, 2)
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [])
  await complete(f, 1, [page('current-page')])
  await f.select()
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [['same-key', 123, 'current-page']])
})

test('an unavailable device cannot inspect stale rows or continue polling with the same key', async (t) => {
  const f = await fixture(t, { toolDevice: { key: 'same-key', platform: 'harmony', state: 'ready' } })
  await complete(f, 0)
  await f.select()
  await f.change({ toolDevice: { key: 'same-key', platform: 'harmony', state: 'unavailable' } })
  assert.deepEqual(f.rows(), [])
  assert.equal(f.timers.size, 0)
  assert.equal(f.disabled('refresh'), true)
  assert.equal(f.disabled('browser'), true)
  await f.click('browser')
  assert.deepEqual(f.calls.opened, [])
  await f.change({ toolDevice: { key: 'same-key', platform: 'harmony', state: 'ready' } })
  await complete(f, 1, [page('reconnected')])
  assert.deepEqual(f.rows(), ['reconnected'])
})

test('Harmony only offers to open HTTP and HTTPS pages in the browser', async t => {
  const f = await fixture(t, { toolDevice: { key: 'same-key', platform: 'harmony' } })
  await complete(f, 0, [{ ...page('local'), url: 'file:///device/index.html' }])
  await f.select()
  assert.equal(f.disabled('browser'), true)
  await f.click('browser')
  assert.deepEqual(f.calls.opened, [])
  assert.equal(f.disabled('debug'), false)
})

test('a fresh Harmony generation never inherits selection from a reused PID and page ID', async (t) => {
  const f = await fixture(t, { toolDevice: { key: 'same-key', platform: 'harmony' } })
  await complete(f, 0, [page('same-page')])
  await f.select()
  assert.equal(f.disabled('debug'), false)
  await f.tick()
  await f.settle(f.calls.top[1], { ...bundle, generation: 2 })
  assert.deepEqual(f.calls.pages[1].args, ['same-key', 123, 2])
  await f.settle(f.calls.pages[1], [page('same-page')])
  assert.deepEqual(f.rows(), ['same-page'])
  assert.equal(f.disabled('debug'), true)
  await f.select()
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [['same-key', 123, 'same-page', 2]])
})

for (const transition of ['panel', 'availability']) {
  test(`late Android inspection errors cannot change the new ${transition} session`, async (t) => {
    const ready = { key: 'android:fixture', platform: 'android', state: 'ready' }
    const f = await fixture(t, { toolDevice: ready, delayedInspection: true })
    await complete(f, 0, [page('prior')])
    await f.select()
    await f.click('debug')
    assert.equal(f.calls.inspection.length, 1)
    if (transition === 'panel') {
      await f.change({ panel: 'overview' })
      await f.change({ panel: 'webview' })
    } else {
      await f.change({ toolDevice: { ...ready, state: 'unavailable' } })
      await f.change({ toolDevice: ready })
    }
    await complete(f, 1, [page('new')])
    await f.settle(f.calls.inspection[0], new Error('old inspector failed'), true)
    assert.equal(f.container.querySelector('[role="alert"]'), null)
    assert.deepEqual(f.rows(), ['new'])
  })
}

test('StrictMode cleanup prevents its abandoned query from starting the next stage', async (t) => {
  const f = await fixture(t, { strict: true })
  assert.equal(f.calls.top.length, 2)
  await complete(f, 1, [page('current')])
  await f.settle(f.calls.top[0], bundle)
  assert.equal(f.calls.pages.length, 1)
  assert.deepEqual(f.rows(), ['current'])
  assert.equal(f.timers.size, 1)
})

test('hidden panel discards late pages and resumes with a fresh query', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.top[0], bundle)
  await f.change({ panel: 'overview' })
  await f.settle(f.calls.pages[0], [page('hidden')])
  assert.deepEqual(f.rows(), [])
  assert.equal(f.name(), '')
  assert.equal(f.timers.size, 0)
  await f.change({ panel: 'webview' })
  assert.equal(f.calls.top.length, 2)
  await complete(f, 1, [page('resumed')])
  assert.deepEqual(f.rows(), ['resumed'])
})

test('late rejection from a hidden pass cannot clear a newer result', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.top[0], bundle)
  await f.change({ panel: 'overview' })
  await f.change({ panel: 'webview' })
  assert.equal(f.calls.top.length, 2)
  await complete(f, 1, [page('current')])
  await f.settle(f.calls.pages[0], new Error('obsolete'), true)
  assert.deepEqual(f.rows(), ['current'])
  assert.equal(f.timers.size, 1)
})

for (const stage of ['top', 'pages']) {
  test(`${stage} failure clears stale rows and actions, then polling recovers`, async (t) => {
    const f = await fixture(t)
    await complete(f, 0)
    await f.select()
    assert.equal(f.disabled('debug'), false)
    await f.tick()
    if (stage === 'pages') await f.settle(f.calls.top[1], bundle)
    await f.settle(f.calls[stage].at(-1), new Error('fixture failure'), true)
    assert.deepEqual(f.rows(), [])
    assert.equal(f.name(), '')
    assert.equal(f.disabled('debug'), true)
    assert.equal(f.disabled('browser'), true)
    await f.tick()
    await complete(f, 2, [page('recovered')])
    assert.deepEqual(f.rows(), ['recovered'])
  })
}

for (const empty of ['no-pid', 'no-pages']) {
  test(`${empty} clears stale selection and can recover`, async (t) => {
    const f = await fixture(t)
    await complete(f, 0)
    await f.select()
    await f.tick()
    if (empty === 'no-pid') await f.settle(f.calls.top[1], { name: '', pid: 0 })
    else await complete(f, 1, [])
    assert.deepEqual(f.rows(), [])
    assert.equal(f.disabled('debug'), true)
    assert.equal(f.disabled('browser'), true)
    await f.tick()
    await complete(f, 2)
    assert.deepEqual(f.rows(), ['page'])
  })
}

test('no target does not schedule polling or IPC', async (t) => {
  const f = await fixture(t, { toolDevice: null })
  assert.equal(f.calls.top.length, 0)
  assert.equal(f.timers.size, 0)
})

test('a selected target uses refreshed URLs for the same id', async (t) => {
  const f = await fixture(t)
  await complete(f, 0)
  await f.select()
  await f.tick()
  const url = 'https://example.test/current?one=1&two=2'
  await complete(f, 1, [{ ...page('page', 5678), url }])
  assert.equal(f.container.querySelector('[data-selected-url]').textContent, url)
  await f.click('browser')
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [
    [url],
    ['device-a', bundle.pid, 'page', 1],
  ])
})

test('Workspace shows ID-less rows without selecting them or enabling either action', async (t) => {
  const f = await fixture(t, { workspace: true, toolDevice: { key: 'device-a', platform: 'harmony' } })
  const idless = { ...page('unidentified'), id: undefined }
  await complete(f, 0, [idless, { ...idless, title: 'Second unidentified page' }, page()])
  const assertNoSelection = () => {
    assert.equal(f.disabled('debug'), true)
    assert.equal(f.disabled('browser'), true)
    assert.equal(f.container.querySelector('[data-selected-url]'), null)
    assert.equal(f.container.querySelector('.ui-data-grid-selected'), null)
  }
  assert.equal(f.container.querySelector('#panel-webview').getAttribute('aria-hidden'), 'false')
  assertNoSelection()
  const visibleRows = () => Array.from(f.container.querySelectorAll('#panel-webview .ui-data-grid-node'))
  const initialRows = visibleRows()
  assert.equal(initialRows.length, 3)
  assert.equal(initialRows[0].tabIndex, -1)
  assert.equal(initialRows[1].tabIndex, -1)
  await act(async () => initialRows[0].click())
  assertNoSelection()
  await f.tick()
  await complete(f, 1, [idless, { ...idless, title: 'Second unidentified page' }, page()])
  assert.deepEqual(visibleRows(), initialRows)
  assertNoSelection()
  await act(async () => visibleRows()[2].click())
  assert.equal(f.container.querySelector('.ui-data-grid-selected'), visibleRows()[2])
  assert.equal(f.disabled('debug'), false)
  assert.equal(f.disabled('browser'), false)
  await f.tick()
  await complete(f, 2, [idless])
  assertNoSelection()
  assert.deepEqual(f.calls.opened, [])
})

for (const platform of ['harmony', 'android']) {
  test(`Workspace disables ambiguous ${platform} rows until an unambiguous page is selected`, async (t) => {
    const key = platform === 'android' ? 'android:fixture' : 'device-a'
    const id = platform === 'android' ? '123:page' : 'page'
    const f = await fixture(t, { workspace: true, toolDevice: { key, platform } })
    const rows = () => Array.from(f.container.querySelectorAll('#panel-webview .ui-data-grid-node'))
    const highlighted = () => f.container.querySelector('.ui-data-grid-selected')
    const assertNoSelection = () => {
      assert.equal(f.disabled('debug'), true, 'Inspect requires an unambiguous selection')
      assert.equal(f.disabled('browser'), true, 'Browser requires an unambiguous selection')
      assert.ok(!f.container.querySelector('[data-selected-url]'))
      assert.ok(!highlighted(), 'ambiguous rows cannot retain a highlight')
    }
    await complete(f, 0, [page(id)])
    await act(async () => rows()[0].click())
    assert.ok(highlighted() === rows()[0])
    assert.equal(f.disabled('debug'), false)

    await f.tick()
    const first = { ...page(id), title: 'First listing', url: 'https://example.test/first' }
    const second = { ...page(id), title: 'Second listing', url: 'https://example.test/second' }
    await complete(f, 1, [first, second, page('independent')])
    assertNoSelection()
    for (const [index, title] of ['First listing', 'Second listing'].entries()) {
      const row = rows()[index]
      assert.match(row.textContent, new RegExp(title))
      assert.equal(row.tabIndex, -1)
      await act(async () => row.click())
      assertNoSelection()
      await f.click('debug')
      await f.click('browser')
    }
    assert.equal(rows()[2].tabIndex, 0)
    assert.deepEqual(f.calls.opened, [])

    const search = f.container.querySelector('input[type="search"]')
    const setSearch = (value) => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, value)
      search.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    await setSearch('Second listing')
    assert.equal(rows().length, 1)
    await act(async () => rows()[0].click())
    assertNoSelection()
    await setSearch('')

    await f.tick()
    await complete(f, 2, [page(id)])
    assertNoSelection()
    await act(async () => rows()[0].click())
    await f.tick()
    const refreshed = { ...page(id, 5678), url: 'https://example.test/refreshed' }
    await complete(f, 3, [refreshed])
    assert.ok(highlighted() === rows()[0])
    assert.equal(f.container.querySelector('[data-selected-url]').textContent, refreshed.url)
    await f.click('debug')
    await f.click('browser')
    assert.deepEqual(f.calls.opened, [
      platform === 'android'
        ? [key, bundle.pid, id]
        : [key, bundle.pid, id, 1],
      [refreshed.url],
    ])
  })
}

test('Workspace inspector consumes the bound desktop IPC endpoint for portless and mismatched advertisements', async (t) => {
  const f = await fixture(t, { workspace: true, toolDevice: { key: 'device-a', platform: 'harmony' } })
  const port = 45123
  const raw = [
    { ...page('portless'), webSocketDebuggerUrl: 'ws://localhost/devtools/page/portless' },
    { ...page('different-port', 1234), desktopWebSocketDebuggerUrl: 'ws://localhost:1234/devtools/page/different-port' },
    { ...page('wrong-path'), webSocketDebuggerUrl: 'ws://localhost/devtools/page/portless' },
  ]
  let desktopLookup
  const lifetime = new AbortController()
  const { init } = load('src/main/lib/hdc/webview.ts', {
    './base': {
      bindHdcRoute: () => ({
        generation: 1, signal: lifetime.signal, assertCurrent() {},
        shell: async () => '0000000000000000: 00000002 00000000 00010000 0001 01 12345 @webview_devtools_remote_123',
        forward: async () => ({ port, release: async () => {} }),
      }),
    },
    './foregroundBundle': {},
    'share/main/lib/window': {},
    'share/main/lib/util': {
      handleEvent(name, handler) {
        if (name === 'getWebviews') desktopLookup = handler
      },
    },
    axios: {
      async get(url) {
        assert.equal(url, `http://127.0.0.1:${port}/json`)
        return { data: raw }
      },
    },
  }, { AbortController, AbortSignal })
  init()
  await f.settle(f.calls.top[0], bundle)
  const request = f.calls.pages[0]
  await f.settle(request, await desktopLookup(...request.args))
  for (const index of [0, 1]) {
    await f.select(index)
    assert.equal(f.disabled('debug'), false)
    await f.click('debug')
  }
  await f.select(2)
  assert.equal(f.disabled('debug'), true)
  assert.equal(f.disabled('browser'), false)
  await f.click('debug')
  assert.deepEqual(f.calls.opened, raw.slice(0, 2).map(({ id }) => [
    'device-a', bundle.pid, id, 1,
  ]))
})

test('Harmony inspection accepts only a local page socket without extra inspector parameters', async (t) => {
  const f = await fixture(t, { toolDevice: { key: 'device-a', platform: 'harmony' } })
  const endpoints = [
    undefined,
    'ws://example.test:1234/devtools/page/page',
    'ws://localhost:1234/other',
    'ws://127.0.0.1:1234/devtools/page/page?token=sample&extra=1',
    'ws://127.0.0.1:1234/devtools/page/different-page',
  ]
  for (const [index, desktopWebSocketDebuggerUrl] of endpoints.entries()) {
    if (index) await f.tick()
    await complete(f, index, [{ ...page(), desktopWebSocketDebuggerUrl }])
    await f.select()
    assert.equal(f.disabled('debug'), true)
    await f.click('debug')
  }
  assert.deepEqual(f.calls.opened, [])
  await f.tick()
  await complete(f, endpoints.length, [{
    ...page(),
    desktopWebSocketDebuggerUrl: 'ws://127.0.0.1:1234/devtools/page/page',
  }])
  assert.equal(f.disabled('debug'), false)
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [
    ['device-a', bundle.pid, 'page', 1],
  ])
})

test('a new foreground PID does not inherit selection from an identical page id', async (t) => {
  const f = await fixture(t)
  await complete(f, 0)
  await f.select()
  await f.tick()
  await f.settle(f.calls.top[1], { name: 'fixture.other', pid: 456 })
  await f.settle(f.calls.pages[1], [page()])
  assert.equal(f.disabled('debug'), true)
})

test('a successful obsolete pass cannot overwrite a new visible result', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.top[0], bundle)
  await f.change({ panel: 'overview' })
  await f.change({ panel: 'webview' })
  assert.equal(f.calls.top.length, 2)
  await complete(f, 1, [page('current')])
  await f.settle(f.calls.pages[0], [page('obsolete')])
  assert.deepEqual(f.rows(), ['current'])
  assert.equal(f.timers.size, 1)
})

test('hiding during top-bundle lookup prevents the next IPC stage', async (t) => {
  const f = await fixture(t)
  await f.change({ panel: 'overview' })
  await f.settle(f.calls.top[0], bundle)
  assert.equal(f.calls.pages.length, 0)
  assert.equal(f.timers.size, 0)
})

test('read failure is visible and manual retry replaces a pending poll without overlap', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.top[0], new Error('offline'), true)
  assert.ok(f.container.querySelector('[role="alert"]'))
  await f.click('refresh')
  assert.equal(f.calls.top.length, 2)
  assert.equal(f.timers.size, 0)
  await f.click('refresh')
  assert.equal(f.calls.top.length, 2)
  await complete(f, 1)
  assert.equal(f.container.querySelector('[role="alert"]'), null)
})

test('WebView empty and search no-result states remain distinct and title text is literal', async (t) => {
  const f = await fixture(t)
  await complete(f, 0, [])
  assert.match(f.container.textContent, /webviewEmpty/)
  await f.tick()
  await complete(f, 1, [{ ...page(), title: '<img src=x onerror=evil()>' }])
  assert.equal(f.container.querySelector('img[onerror]'), null)
  const search = f.container.querySelector('input[type="search"]')
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    ).set.call(search, 'missing')
    search.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.match(f.container.textContent, /webviewNoResults/)
})

test('WebView arrows cross virtual windows of ambiguous pages and refresh the accessible title', async t => {
  const f = await fixture(t)
  const pages = [page('first'), ...Array.from({ length: 60 }, () => page('duplicate')), page('last')]
  await complete(f, 0, pages)
  const find = id => f.container.querySelector('[data-webview-id="' + id + '"]')
  const press = key => act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
  })
  find('first').focus()
  await press('ArrowDown')
  const last = find('last')
  assert.ok(last)
  assert.equal(document.activeElement, last)
  assert.equal(last.classList.contains('ui-data-grid-selected'), true)
  assert.equal(find('duplicate'), null)
  await f.tick()
  const changed = { ...page('last'), title: 'Now playing' }
  await complete(f, 1, [...pages.slice(0, -1), changed])
  assert.equal(document.activeElement, last)
  assert.equal(last.getAttribute('aria-label'), 'Now playing, ' + changed.url)
  await press('ArrowUp')
  assert.equal(document.activeElement, find('first'))
  assert.equal(find('first').classList.contains('ui-data-grid-selected'), true)
})

test('real WebView grid rows are keyboard reachable and keep focus on selection renders', async (t) => {
  const f = await fixture(t)
  await complete(f, 0)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
  const row = f.container.querySelector('.ui-data-grid-node')
  assert.equal(row.tabIndex, 0)
  row.focus()
  await act(async () =>
    row.dispatchEvent(
      new window.KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    ),
  )
  assert.equal(f.disabled('debug'), false)
  assert.equal(
    f.container.querySelector('[data-selected-url]').textContent,
    page().url,
  )
  assert.equal(document.activeElement, row)
})

test('Android inspection opens only the selected enumerated page and disables external device URLs', async (t) => {
  const f = await fixture(t, { toolDevice: { key: 'android:fixture', platform: 'android' } })
  await complete(f, 0, [{ id: '123:abcd', type: 'page', title: 'Fixture', url: 'file:///android_asset/view.html' }])
  assert.deepEqual(f.calls.opened, [])
  await f.select()
  assert.equal(f.disabled('browser'), true)
  await f.click('browser')
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [['android:fixture', 123, '123:abcd']])
  await f.tick()
  const url = 'https://example.test/android'
  await complete(f, 1, [{ ...page('123:abcd'), url }])
  assert.equal(f.disabled('browser'), false)
  await f.click('browser')
  await f.click('debug')
  assert.deepEqual(f.calls.opened, [
    ['android:fixture', 123, '123:abcd'],
    [url],
    ['android:fixture', 123, '123:abcd'],
  ])
})
