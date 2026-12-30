const assert = require('node:assert/strict')
const { load: loadRenderer } = require('./helpers/workspace-renderer.cjs')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const React = require('react')
const { act } = React
const { observable, runInAction } = require('mobx')

const dom = new JSDOM('<!doctype html><html><body></body></html>')
global.window = dom.window
global.document = dom.window.document
global.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = require('react-dom/client')

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const sources = new Map()
function source(relative) {
  if (!sources.has(relative)) {
    const filename = path.resolve(__dirname, '..', relative)
    sources.set(
      relative,
      transformSync(readFileSync(filename, 'utf8'), {
        loader: filename.endsWith('tsx') ? 'tsx' : 'ts',
        format: 'cjs',
        jsx: 'automatic',
      }).code,
    )
  }
  return sources.get(relative)
}

function info(bundleName) {
  return {
    bundleName,
    label: bundleName,
    icon: '',
    system: false,
    versionName: '1',
    apiTargetVersion: 1,
    vendor: '',
    installTime: 0,
    releaseType: 'Release',
    launchEntry: 'EntryAbility',
  }
}

// Real React hooks, MobX observer, Application and installBundles. Only native
// UI widgets, Electron IPC and notification/dialog boundaries are substituted.
// Every IPC completion is controlled explicitly; no devices or timing sleeps.
async function fixture(
  t,
  { strict = false, delayInfos = false, hapPaths = ['fixture.hap'], platform = 'harmony',
    settings = new Map(), user = '12' } = {},
) {
  const calls = { lists: [], infos: [], installs: [], uninstalls: [] }
  const launches = []
  const details = []
  const notifications = []
  const listeners = new Map()
  const emitListChanged = (key) => listeners.get('applicationListChanged')?.(key)
  let menu, iconProps, gridProps
  let confirmation = null
  const store = observable({
    toolDevice: { key: platform === 'android' ? 'android:fixture-a' : 'fixture-a', platform, connectionGeneration: 1 },
    get targets() { return this.toolDevice ? [this.toolDevice] : [] },
    panel: 'application',
    application: {
      sysBundle: false,
      listView: false,
      itemSize: 64,
      set(name, value) {
        this[name] = value
      },
    },
  })
  function request(kind, args) {
    const pending = { args, ...deferred() }
    calls[kind].push(pending)
    return pending.promise
  }
  const main = {
    getMainStore: async key => settings.get(key),
    setMainStore: async (key, value) => settings.set(key, structuredClone(value)),
    getBundles: async (...args) => ({ names: await request('lists', args), scope: platform === 'android' ? { platform, connectionGeneration: 7, androidUserId: user } : { platform, ...args[2] } }),
    getBundleInfos: (...args) =>
      delayInfos ? request('infos', args) : Promise.resolve(args[1].map(info)),
    showOpenDialog: async () => ({ filePaths: hapPaths }),
    installBundle: (...args) => request('installs', args).then(() => emitListChanged(args[0])),
    on: (name, fn) => { listeners.set(name, fn); return () => listeners.delete(name) },
    uninstallBundle: (...args) => request('uninstalls', args),
    startBundle: async (...args) => { launches.push(args) },
  }
  const h = React.createElement
  const Container = ({ children }) => h('div', null, children)
  const Empty = () => null
  const mocks = {
    '../../store': store,
    'common/util': { t: (key) => key },
    'share/renderer/lib/util': {
      isFileDrop: () => true,
      notify: (...args) => notifications.push(args),
    },
    'share/renderer/lib/hooks': { useWindowResize() {} },
    'share/renderer/lib/contextMenu': (_event, template) => {
      menu = template
    },
    '@scrcpy-plus/utilities/toEl': (html) => html,
    '@scrcpy-plus/ui-toolbar/react': {
      __esModule: true,
      default: Container,
      UiToolbarCheckbox: ({ onChange, disabled }) =>
        h('button', {
          'data-action': 'system',
          disabled,
          onClick: () => onChange(true),
        }),
      UiToolbarInput: Empty,
      UiToolbarSeparator: Empty,
      UiToolbarSpace: Empty,
      UiToolbarText: Empty,
    },
    'share/renderer/components/ToolbarIcon': ({ icon, onClick, disabled }) =>
      h('button', { 'data-action': icon, onClick, disabled }),
    '@scrcpy-plus/ui-icon-list/react': (props) => {
      iconProps = props
      return h(
        'div',
        null,
        props.icons.map(({ info }) =>
          h(
            'span',
            { key: info.bundleName, 'data-bundle': info.bundleName },
            info.label,
          ),
        ),
      )
    },
    '@scrcpy-plus/ui-data-grid/react': (props) => {
      gridProps = props
      return null
    },
    '../common/loading': {
      PanelLoading: () => h('div', { 'data-loading': true }),
    },
    './BundleInfoModal': (props) => { details.push(props.bundleInfo.bundleName); return null },
    './Application.module.scss': {},
    '../../../assets/default-icon.svg': 'default-icon.svg',
  }
  function load(relative) {
    const context = vm.createContext({
      module: { exports: {} },
      console,
      main,
      document,
      window,
      require(id) {
        if (id.startsWith('share/renderer/dialog/')) {
          return loadRenderer('src/' + id + '.tsx', { '../../common/i18n': { t: key => key } })
        }
        if (id in mocks) return mocks[id]
        if (id === 'common/deviceIdentity') return load('src/common/deviceIdentity.ts')
        if (id === 'common/appLinks') return load('src/common/appLinks.ts')
        if (id === '../devices/deviceProfiles') return load('src/renderer/main/components/devices/deviceProfiles.ts')
        if (id === '../../../lib/usePackageDrop') return load('src/renderer/lib/usePackageDrop.ts')
        if (id === '../../../lib/util') return load('src/renderer/lib/util.ts')
        if (id === '../workspace/ConfirmDialog') return load('src/renderer/main/components/workspace/ConfirmDialog.tsx')
        if (id.startsWith('./')) {
          const local = path.join(path.dirname(relative), id)
          for (const ext of ['.ts', '.tsx']) {
            if (require('node:fs').existsSync(path.resolve(__dirname, '..', local + ext))) return load(local + ext)
          }
        }
        if (id.endsWith('.scss')) return {}
        return require(id)
      },
    })
    vm.runInContext(source(relative), context, { filename: relative })
    return context.module.exports
  }
  const Application = load(
    'src/renderer/main/components/application/Application.tsx',
  ).default
  // App.tsx keys its panels by target; let the parent and child rerender in the
  // same React update instead of changing the store and remounting separately.
  const PanelTree = require('mobx-react-lite').observer(() =>
    h(Application, { key: store.toolDevice?.key || '' }),
  )
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let mounted = true
  async function render() {
    await act(async () =>
      root.render(
        h(strict ? React.StrictMode : React.Fragment, null, h(PanelTree)),
      ),
    )
  }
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
  await render()
  return {
    calls,
    main,
    changeUser: value => { user = value },
    launches,
    details,
    store,
    notifications,
    externalInstall: key => act(async () => emitListChanged(key)),
    render,
    unmount,
    names: () =>
      [...container.querySelectorAll('[data-bundle]')].map(
        (el) => el.dataset.bundle,
      ),
    loading: () => container.querySelector('[data-action="refresh"]').disabled,
    click: async (action) =>
      act(async () =>
        container.querySelector(`[data-action="${action}"]`).click(),
      ),
    settle: async (request, value, fail = false) =>
      act(async () => {
        request[fail ? 'reject' : 'resolve'](value)
      }),
    uninstall: async (name) => {
      await act(async () => {
        iconProps.onContextMenu({}, { data: { info: info(name) } })
        // Do not await an operation whose IPC completion is controlled by test.
        menu.find((item) => item.label === 'uninstall').click()
      })
      if (confirmation) confirmation.promise.then(accepted => container.querySelector(accepted ? '[data-confirm-accept]' : '[data-confirm-cancel]')?.click())
      else await act(async () => container.querySelector('[data-confirm-accept]')?.click())
    },
    gridNames: () => gridProps.data.map((row) => row.bundleName),
    async clickApp(name, list, kind) {
      const element = document.createElement(list ? 'tr' : 'button')
      const node = { data: { info: info(name) }, container: element }
      const widget = list ? gridProps : iconProps
      await act(async () => kind === 'onClick'
        ? (widget.onSelect?.(node), widget.onClick?.(new window.MouseEvent('click'), node))
        : widget[kind]?.(new window.MouseEvent('dblclick'), node))
    },
    filterMatches: value => iconProps.filter({ data: { info: value } }),
    setFilter: async value => act(async () => {
      const input = container.querySelector('input[type="search"]')
      assert.ok(input, 'semantic application search field exists')
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    }),
    holdConfirmation: () => { confirmation = deferred(); return confirmation },
    captureMenu: name => { iconProps.onContextMenu({}, { data: { info: info(name) } }); return menu },
    host: container,
  }
}

for (const list of [false, true]) {
  test(`a first ${list ? 'row' : 'icon'} click selects without intercepting a later double-click`, async t => {
    const f = await fixture(t)
    if (list) await act(async () => runInAction(() => { f.store.application.listView = true }))
    await f.settle(f.calls.lists[0], ['demo'])
    await f.clickApp('demo', list, 'onClick')
    assert.deepEqual(f.details, [])
    await f.clickApp('demo', list, 'onDoubleClick')
    assert.deepEqual(JSON.parse(JSON.stringify(f.launches)), [['fixture-a', 'demo', 'EntryAbility', { platform: 'harmony', connectionGeneration: 1 }]])
    await f.click('info')
    assert.deepEqual(f.details, ['demo'])
  })
}

test('installation during an in-flight refresh schedules a fresh query after it', async (t) => {
  const f = await fixture(t)
  await f.click('add')
  await f.settle(f.calls.installs[0])
  assert.equal(f.calls.lists.length, 1, 'must not query concurrently')
  await f.settle(f.calls.lists[0], ['old'])
  assert.equal(
    f.calls.lists.length,
    2,
    'installation refresh must not be dropped',
  )
  assert.equal(f.loading(), true)
  await f.settle(f.calls.lists[1], ['old', 'installed'])
  assert.deepEqual(f.names(), ['old', 'installed'])
  assert.equal(f.loading(), false)
  assert.equal(f.calls.lists.length, 2, 'no automatic retry loop')
})

test('an install callback from an idle render cannot overlap a newer refresh', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  await f.click('add')
  await f.click('refresh')
  await f.settle(f.calls.installs[0])
  assert.equal(
    f.calls.lists.length,
    2,
    'old closure must use current request state',
  )
  await f.settle(f.calls.lists[1], ['old'])
  assert.equal(f.calls.lists.length, 3)
  await f.settle(f.calls.lists[2], ['installed'])
  assert.deepEqual(f.names(), ['installed'])
})

test('multiple install completions coalesce, and a request in the trailing pass runs once more', async (t) => {
  const f = await fixture(t)
  for (let i = 0; i < 3; i++) await f.click('add')
  for (const operation of f.calls.installs) await f.settle(operation)
  assert.equal(f.calls.lists.length, 1)
  await f.settle(f.calls.lists[0], [])
  assert.equal(f.calls.lists.length, 2)
  await f.click('add')
  await f.settle(f.calls.installs[3])
  await f.settle(f.calls.lists[1], [])
  assert.equal(f.calls.lists.length, 3)
  await f.settle(f.calls.lists[2], ['latest'])
  assert.deepEqual(f.names(), ['latest'])
  assert.equal(f.calls.lists.length, 3)
  assert.equal(f.loading(), false)
})

test('uninstall during a later metadata batch refreshes the final list and icon view', async (t) => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], [
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
  ])
  await f.settle(
    f.calls.infos[0],
    ['one', 'two', 'three', 'four', 'five'].map(info),
  )
  assert.deepEqual(f.names(), ['one', 'two', 'three', 'four', 'five'])
  await f.uninstall('one')
  await f.settle(f.calls.uninstalls[0])
  assert.equal(f.calls.lists.length, 1)
  await f.settle(f.calls.infos[1], [info('six')])
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], [])
  assert.deepEqual(
    f.names(),
    [],
    'empty refresh must clear old icons as well as rows',
  )
  await act(async () => {
    f.store.application.set('listView', true)
  })
  assert.deepEqual(Array.from(f.gridNames()), [])
  assert.equal(f.loading(), false)
})

test('the trailing pass reads the latest system-app option', async (t) => {
  const f = await fixture(t)
  await f.click('add')
  await act(async () => f.store.application.set('sysBundle', true))
  await f.settle(f.calls.installs[0])
  await f.settle(f.calls.lists[0], [])
  assert.equal(f.calls.lists.length, 2)
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.lists[1].args)), ['fixture-a', true, { connectionGeneration: 1 }])
  await f.settle(f.calls.lists[1], ['system'])
  assert.deepEqual(f.names(), ['system'])
})

for (const stage of ['lists', 'infos']) {
  test(`${stage} failure releases loading and a manual refresh recovers`, async (t) => {
    const f = await fixture(t, { delayInfos: true })
    if (stage === 'infos') await f.settle(f.calls.lists[0], ['old'])
    await f.settle(f.calls[stage][0], new Error('fixture query failed'), true)
    assert.equal(f.loading(), false)
    assert.equal(f.calls.lists.length, 1, 'failure must not retry by itself')
    assert.equal(
      f.notifications.some(([text]) => text === 'commonErr'),
      true,
    )
    await f.click('refresh')
    await f.settle(f.calls.lists[1], ['recovered'])
    await f.settle(f.calls.infos.at(-1), [info('recovered')])
    assert.deepEqual(f.names(), ['recovered'])
    assert.equal(f.loading(), false)
  })
}

test('a failed active query still drains a queued installation refresh', async (t) => {
  const f = await fixture(t)
  await f.click('add')
  await f.settle(f.calls.installs[0])
  await f.settle(f.calls.lists[0], new Error('fixture failure'), true)
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], ['installed'])
  assert.deepEqual(f.names(), ['installed'])
  assert.equal(f.loading(), false)
})

test('a failed installation does not request a refresh', async (t) => {
  const f = await fixture(t)
  await f.click('add')
  await f.settle(
    f.calls.installs[0],
    new Error('fixture install failure'),
    true,
  )
  await f.settle(f.calls.lists[0], ['old'])
  assert.equal(f.calls.lists.length, 1)
  assert.deepEqual(f.names(), ['old'])
})

test('unmount discards queued refreshes and late metadata without starting another batch', async (t) => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], [
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
  ])
  await f.click('add')
  await f.settle(f.calls.installs[0])
  await f.unmount()
  await f.settle(f.calls.infos[0], [info('one')])
  assert.equal(f.calls.infos.length, 1)
  assert.equal(f.calls.lists.length, 1)
})

test('device remount ignores old enumeration and installation completions', async (t) => {
  const f = await fixture(t, { delayInfos: true })
  await f.click('add')
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'fixture-b', platform: 'harmony', connectionGeneration: 5 }
    }),
  )
  await f.settle(f.calls.lists[1], ['new-device-app'])
  await f.settle(f.calls.infos[0], [info('new-device-app')])
  await f.settle(f.calls.installs[0])
  await f.settle(f.calls.lists[0], ['old-device-app'])
  assert.deepEqual(f.names(), ['new-device-app'])
  assert.equal(f.calls.lists.length, 2)
  assert.equal(
    f.calls.infos.length,
    1,
    'old enumeration must not start metadata queries',
  )
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.infos[0].args)), [
    'fixture-b',
    ['new-device-app'],
    { platform: 'harmony', connectionGeneration: 5 },
  ])
})

test('StrictMode cleanup does not allow its abandoned refresh to overwrite the active effect', async (t) => {
  const f = await fixture(t, { strict: true, delayInfos: true })
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], ['current'])
  await f.settle(f.calls.infos[0], [info('current')])
  await f.settle(f.calls.lists[0], ['abandoned'])
  assert.deepEqual(f.names(), ['current'])
  assert.equal(f.calls.infos.length, 1)
  assert.equal(f.loading(), false)
})

test('a later metadata batch failure still drains a queued installation refresh', async (t) => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], [
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
  ])
  await f.settle(
    f.calls.infos[0],
    ['one', 'two', 'three', 'four', 'five'].map(info),
  )
  await f.click('add')
  await f.settle(f.calls.installs[0])
  await f.settle(f.calls.infos[1], new Error('fixture metadata failure'), true)
  assert.equal(f.calls.lists.length, 2)
  assert.equal(f.loading(), true)
  await f.settle(f.calls.lists[1], ['installed'])
  await f.settle(f.calls.infos[2], [info('installed')])
  assert.deepEqual(f.names(), ['installed'])
  assert.equal(f.loading(), false)
})

test('a late old-device rejection cannot notify or release the new device loading state', async (t) => {
  const f = await fixture(t)
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'fixture-b', platform: 'harmony', connectionGeneration: 5 }
    }),
  )
  await f.settle(f.calls.lists[0], new Error('old device failure'), true)
  assert.equal(f.notifications.length, 0)
  assert.equal(f.loading(), true)
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], ['current'])
  assert.deepEqual(f.names(), ['current'])
  assert.equal(f.loading(), false)
})

test('even an empty Android application catalog retains its user for the file chooser', async t => {
  const f = await fixture(t, { platform: 'android', hapPaths: ['first.apk'] })
  await f.click('add')
  assert.equal(f.calls.installs.length, 0)
  await f.settle(f.calls.lists[0], [])
  await f.click('add')
  assert.equal(f.calls.installs[0].args[2].androidUserId, '12')
  await f.settle(f.calls.installs[0])
})

test('a partially successful multi-file installation requests one trailing refresh', async (t) => {
  const f = await fixture(t, { hapPaths: ['first.hap', 'second.hap'] })
  await f.click('add')
  await f.settle(f.calls.installs[0])
  await f.settle(
    f.calls.installs[1],
    new Error('fixture install failure'),
    true,
  )
  assert.equal(f.calls.lists.length, 1)
  await f.settle(f.calls.lists[0], [])
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], ['installed'])
  assert.deepEqual(f.names(), ['installed'])
  assert.equal(f.loading(), false)
})

test('installation notifies success only after each completed HAP and keeps failure distinct', async (t) => {
  const f = await fixture(t, { hapPaths: ['first.hap', 'second.hap'] })
  await f.click('add')
  assert.equal(f.notifications.some(([, options]) => options.icon === 'success'), false)
  await f.settle(f.calls.installs[0])
  assert.deepEqual(f.notifications.filter(([, options]) => options.icon === 'success').map(([text]) => text), ['bundleInstalled'])
  await f.settle(f.calls.installs[1], new Error('signature mismatch'), true)
  assert.equal(f.notifications.filter(([, options]) => options.icon === 'success').length, 1)
  assert.equal(f.notifications.filter(([text]) => text === 'installBundleErr').length, 1)
})


test('installation in another window refreshes only the matching device and unsubscribes on unmount', async (t) => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['before'])
  await f.externalInstall('different-device')
  assert.equal(f.calls.lists.length, 1)
  await f.externalInstall('fixture-a')
  assert.equal(f.calls.lists.length, 2)
  await f.settle(f.calls.lists[1], ['before', 'installed'])
  assert.deepEqual(f.names(), ['before', 'installed'])
  await f.unmount()
  await f.externalInstall('fixture-a')
  assert.equal(f.calls.lists.length, 2)
})

test('application search matches package names as well as display names', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['com.example.notes'])
  await f.setFilter('COM.EXAMPLE')
  assert.equal(f.filterMatches({ label: 'Notes', bundleName: 'com.example.notes' }), true)
  assert.equal(f.filterMatches({ label: 'Browser', bundleName: 'org.browser' }), false)
})

test('a destructive confirmation opened before refresh cannot dispatch afterwards', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  const confirmation = f.holdConfirmation()
  await f.uninstall('old')
  await f.click('refresh')
  await f.settle(confirmation, true)
  assert.equal(f.calls.uninstalls.length, 0)
  await f.settle(f.calls.lists[1], ['current'])
})

test('an old native context-menu action cannot operate on refreshed data', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  const menu = f.captureMenu('old')
  await f.click('refresh')
  await act(async () => { menu.find(item => item.label === 'uninstall').click() })
  assert.equal(f.host.querySelector('[role="alertdialog"]'), null)
  assert.equal(f.calls.uninstalls.length, 0)
  await f.settle(f.calls.lists[1], ['current'])
})

test('leaving and returning to Applications revokes deferred and already-presented menus', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  const menu = f.captureMenu('old')
  await act(async () => runInAction(() => { f.store.panel = 'overview' }))
  await act(async () => menu.find(item => item.label === 'open').click())
  await act(async () => runInAction(() => { f.store.panel = 'application' }))
  await act(async () => menu.find(item => item.label === 'open').click())
  assert.equal(f.launches.length, 0)
  const currentMenu = f.captureMenu('old')
  await act(async () => currentMenu.find(item => item.label === 'open').click())
  assert.equal(f.launches.length, 1)
})

test('rejected application actions show an error and release the operation lock', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  await f.uninstall('old')
  await f.settle(f.calls.uninstalls[0], new Error('device failure'), true)
  assert.equal(f.notifications.filter(([text]) => text === 'commonErr').length, 1)
  await f.uninstall('old')
  assert.equal(f.calls.uninstalls.length, 2)
  await f.settle(f.calls.uninstalls[1])
  await f.settle(f.calls.lists[1], [])
})

test('a destructive confirmation cannot cross a device switch', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['old'])
  const confirmation = f.holdConfirmation()
  await f.uninstall('old')
  await act(async () => runInAction(() => { f.store.toolDevice = { key: 'fixture-b', platform: 'harmony', connectionGeneration: 5 } }))
  await f.settle(confirmation, true)
  assert.equal(f.calls.uninstalls.length, 0)
  await f.settle(f.calls.lists[1], ['current'])
})

// getBundleInfos resolves only successful per-bundle reads in production.
test('shortened metadata success retains good rows across batches and retries the omitted names', async t => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], ['one', 'two', 'three', 'four', 'five', 'six'])
  await f.settle(f.calls.infos[0], [info('one')])
  assert.deepEqual(f.names(), ['one'])
  await f.settle(f.calls.infos[1], [info('six')])
  assert.deepEqual(f.names(), ['one', 'six'])
  assert.match(f.host.querySelector('[role="alert"]')?.textContent || '', /applicationPartialError/)
  assert.equal(f.loading(), false)
  assert.equal(f.calls.lists.length, 1, 'an incomplete response must not loop automatically')
  await act(async () => f.host.querySelector('[role="alert"] button').click())
  await f.settle(f.calls.lists[1], ['one', 'two'])
  await f.settle(f.calls.infos[2], [info('one'), info('two')])
  assert.deepEqual(f.names(), ['one', 'two'])
  assert.equal(f.host.querySelector('[role="alert"]'), null)
})

test('empty metadata success for discovered apps shows load error rather than install empty state', async t => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], ['unreadable'])
  await f.settle(f.calls.infos[0], [])
  assert.deepEqual(f.names(), [])
  assert.match(f.host.querySelector('[role="alert"]')?.textContent || '', /applicationLoadError/)
  assert.equal(f.host.textContent.includes('applicationInstallHint'), false)
  assert.equal(f.loading(), false)
  await act(async () => f.host.querySelector('[role="alert"] button').click())
  await f.settle(f.calls.lists[1], ['unreadable'])
  await f.settle(f.calls.infos[1], [info('unreadable')])
  assert.deepEqual(f.names(), ['unreadable'])
  assert.equal(f.host.querySelector('[role="alert"]'), null)
})

test('a genuine empty enumeration keeps the normal install empty state', async t => {
  const f = await fixture(t, { delayInfos: true })
  await f.settle(f.calls.lists[0], [])
  assert.equal(f.calls.infos.length, 0)
  assert.equal(f.host.querySelector('[role="alert"]'), null)
  assert.equal(f.host.textContent.includes('applicationInstallHint'), true)
})


test('Android reads 64 packages per metadata batch and keeps the old list preference', async t => {
  const f = await fixture(t, { platform: 'android', delayInfos: true })
  const names = Array.from({ length: 65 }, (_, i) => 'org.example.app' + i)
  await f.settle(f.calls.lists[0], names)
  assert.deepEqual(Array.from(f.calls.infos[0].args[1]), names.slice(0, 64))
  await f.settle(f.calls.infos[0], names.slice(0, 64).map(info))
  await act(async () => runInAction(() => { f.store.application.listView = true }))
  assert.deepEqual(Array.from(f.gridNames()), names.slice(0, 64))
  assert.deepEqual(Array.from(f.calls.infos[1].args[1]), names.slice(64))
  await f.settle(f.calls.infos[1], names.slice(64).map(info))
  assert.deepEqual(Array.from(f.gridNames()), names)
})

test('completed uninstall requests fresh inventory after an intervening refresh', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['installed'])
  await f.uninstall('installed')
  await f.click('refresh')
  await f.settle(f.calls.lists[1], ['installed'])
  await f.settle(f.calls.uninstalls[0])
  assert.equal(f.calls.lists.length, 3)
  await f.settle(f.calls.lists[2], [])
  assert.deepEqual(f.names(), [])
})

test('application favorites persist only ids, disambiguate labels and launch a freshly resolved entry', async t => {
  const settings = new Map()
  const f = await fixture(t, { settings, delayInfos: true })
  const one = { ...info('org.one'), label: 'Notes' }
  const two = { ...info('org.two'), label: 'Notes' }
  await f.settle(f.calls.lists[0], [one.bundleName, two.bundleName])
  await f.settle(f.calls.infos[0], [one, two])
  await f.clickApp(two.bundleName, false, 'onClick')
  await f.click('pin')
  assert.deepEqual([...settings.values()], [['org.two']])
  const button = f.host.querySelector('[data-favorite-launch]')
  assert.match(button.textContent, /Notesorg.two/)
  await act(async () => button.click())
  assert.equal(f.launches.length, 0)
  assert.deepEqual(Array.from(f.calls.infos[1].args[1]), ['org.two'])
  await f.settle(f.calls.infos[1], [{ ...two, launchEntry: 'AfterReinstall' }])
  assert.deepEqual(f.launches[0].slice(0, 3), ['fixture-a', 'org.two', 'AfterReinstall'])
  await f.unmount()

  const restored = await fixture(t, { settings, delayInfos: true })
  await restored.settle(restored.calls.lists[0], [])
  assert.equal(restored.host.querySelector('[data-favorite-launch]').disabled, true)
  assert.match(restored.host.textContent, /appFavoriteMissing/)
  await restored.click('refresh')
  await restored.settle(restored.calls.lists[1], [two.bundleName])
  await restored.settle(restored.calls.infos[0], [{ ...two, launchEntry: undefined }])
  assert.match(restored.host.textContent, /appFavoriteNoEntry/)
  assert.equal(restored.host.querySelector('[data-favorite-launch]').disabled, true)
  await act(async () => restored.host.querySelector('[data-favorite-remove]').click())
  assert.equal(restored.host.querySelectorAll('[data-app-favorites]').length, 0)
  assert.deepEqual([...settings.values()], [[]])
})

test('Android favorites stay with the catalog user, platform and device even for the same package', async t => {
  const settings = new Map()
  const f = await fixture(t, { settings, platform: 'android' })
  await f.settle(f.calls.lists[0], ['org.shared'])
  await act(async () => f.captureMenu('org.shared').find(item => item.label === 'appFavoriteAdd').click())
  const saved = () => f.host.querySelectorAll('[data-favorite-launch]').length
  assert.equal(saved(), 1)
  await act(async () => f.host.querySelector('[data-favorite-launch]').click())
  assert.equal(f.launches[0][3].androidUserId, '12')
  f.changeUser('0')
  await f.click('refresh')
  await f.settle(f.calls.lists[1], ['org.shared'])
  assert.equal(saved(), 0)
  f.changeUser('12')
  await f.click('refresh')
  await f.settle(f.calls.lists[2], ['org.shared'])
  assert.equal(saved(), 1)
  await act(async () => runInAction(() => { f.store.toolDevice = { key: 'android:fixture-b', platform: 'android' } }))
  await f.settle(f.calls.lists[3], ['org.shared'])
  assert.equal(saved(), 0)
  const other = await fixture(t, { settings, platform: 'harmony' })
  await other.settle(other.calls.lists[0], ['org.shared'])
  assert.equal(other.host.querySelectorAll('[data-favorite-launch]').length, 0)
})

test('a replacement on the same USB path cannot inherit legacy application favorites', async t => {
  const key = 'android:usb:1234x5678:1:2'
  const settings = new Map([['appFavorites/' + JSON.stringify(['android', key, '12']), ['org.example']]])
  const f = await fixture(t, { settings, platform: 'android' })
  await act(async () => runInAction(() => { f.store.toolDevice = { platform: 'android', key } }))
  await f.settle(f.calls.lists.at(-1), ['org.example'])
  assert.equal(f.host.querySelector('[data-favorite-launch]'), null)
  assert.equal(f.captureMenu('org.example').find(item => item.label === 'appFavoriteAdd').enabled, false)
  assert.deepEqual([...settings.values()], [['org.example']])
})

test('conflicting Android identities hide application favorites and cancel an in-flight launch', async t => {
  const settings = new Map([['appFavorites/' + JSON.stringify(['android', 'android:fixture-a', '12']), ['org.one']]])
  const f = await fixture(t, { settings, platform: 'android', delayInfos: true })
  await f.settle(f.calls.lists[0], ['org.one'])
  await f.settle(f.calls.infos[0], [info('org.one')])
  await act(async () => f.host.querySelector('[data-favorite-launch]').click())
  await act(async () => runInAction(() => { f.store.toolDevice.ambiguousIdentity = true }))
  assert.equal(f.host.querySelector('[data-favorite-launch]'), null)
  await f.settle(f.calls.infos[1], [info('org.one')])
  assert.equal(f.launches.length, 0)
  await act(async () => runInAction(() => { f.store.toolDevice.ambiguousIdentity = false }))
  assert.ok(f.host.querySelector('[data-favorite-launch]'))
})

for (const transition of ['refresh', 'device', 'connection', 'leave']) {
  test('favorite metadata completing after ' + transition + ' cannot dispatch an old launch', async t => {
    const f = await fixture(t, { delayInfos: true })
    await f.settle(f.calls.lists[0], ['org.example'])
    await f.settle(f.calls.infos[0], [info('org.example')])
    await act(async () => f.captureMenu('org.example').find(item => item.label === 'appFavoriteAdd').click())
    await act(async () => f.host.querySelector('[data-favorite-launch]').click())
    if (transition === 'refresh') await f.click('refresh')
    else await act(async () => runInAction(() => {
      if (transition === 'device') f.store.toolDevice = { key: 'fixture-b', platform: 'harmony', connectionGeneration: 5 }
      if (transition === 'connection') f.store.toolDevice.connectionGeneration = 2
      if (transition === 'leave') f.store.panel = 'overview'
    }))
    await f.settle(f.calls.infos[1], [info('org.example')])
    assert.equal(f.launches.length, 0)
  })
}

test('a user switch discovered while checking an Android favorite cannot launch the old package', async t => {
  const f = await fixture(t, { platform: 'android', delayInfos: true })
  await f.settle(f.calls.lists[0], ['org.example'])
  await f.settle(f.calls.infos[0], [info('org.example')])
  await act(async () => f.captureMenu('org.example').find(item => item.label === 'appFavoriteAdd').click())
  await act(async () => f.host.querySelector('[data-favorite-launch]').click())
  assert.equal(f.calls.infos[1].args[2].androidUserId, '12')
  f.changeUser('0')
  await f.settle(f.calls.infos[1], Error('Android user changed'), true)
  await f.settle(f.calls.lists[1], ['org.example'])
  await f.settle(f.calls.infos[2], [info('org.example')])
  assert.equal(f.launches.length, 0)
  assert.equal(f.host.querySelectorAll('[data-favorite-launch]').length, 0)
})

test('failed preference write leaves the saved list intact and a failed launch is reported once', async t => {
  const f = await fixture(t)
  await f.settle(f.calls.lists[0], ['org.example'])
  await act(async () => f.captureMenu('org.example').find(item => item.label === 'appFavoriteAdd').click())
  f.main.setMainStore = async () => { throw Error('read only') }
  await act(async () => f.host.querySelector('[data-favorite-remove]').click())
  assert.match(f.host.textContent, /settingsSaveFailed/)
  let attempts = 0
  f.main.startBundle = async () => { attempts++; throw Error('permission denied') }
  await act(async () => f.host.querySelector('[data-favorite-launch]').click())
  assert.equal(attempts, 1)
  assert.equal(f.notifications.at(-1)[0], 'appFavoriteLaunchError')
  await f.settle(f.calls.lists[1], [])
  assert.equal(f.host.querySelectorAll('[data-favorite-remove]').length, 1)
})
