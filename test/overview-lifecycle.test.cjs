const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync, buildSync } = require('esbuild')
const { JSDOM } = require('jsdom')
const { load } = require('./helpers/workspace-renderer.cjs')
const React = require('react')
const { act } = React
const { observable, runInAction } = require('mobx')
const dom = new JSDOM('<!doctype html><html><body></body></html>')
global.window = dom.window
global.document = dom.window.document
global.getComputedStyle = dom.window.getComputedStyle
global.IS_REACT_ACT_ENVIRONMENT = true
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} })
const { createRoot } = require('react-dom/client')
const widgetContext = vm.createContext({
  require, window, document, navigator: window.navigator, console, setTimeout, clearTimeout,
})
vm.runInContext(buildSync({
  entryPoints: [require.resolve('@scrcpy-plus/ui-toolbar/react')], bundle: true,
  platform: 'browser', format: 'iife', globalName: 'Widgets', write: false,
  external: ['react', 'react/jsx-runtime'],
}).outputFiles[0].text, widgetContext)
const widgets = widgetContext.Widgets
const target = key => ({ key, platform: 'harmony', ohosVersion: '6.0', sdkVersion: '20' })
const details = name => ({
  name, brand: `${name}-brand`, model: `${name}-model`, serialNum: `${name}-serial`,
  kernelVersion: `${name}-kernel`, processor: `${name}-processor`, abi: 'arm64',
  physicalResolution: '1080x1920', memTotal: 1073741824,
})

// Real Overview, React hooks, MobX observer and UI widgets. Only external
// IPC/notifications and unrelated modals are controlled. ToolbarIcon's thin
// presentation adapter keeps this runnable in CI without src/share.
async function fixture(t, { strict = false } = {}) {
  const store = observable({ panel: 'overview', overviewTarget: target('synthetic-a'), toolDevice: target('other-workspace-device') })
  const panelClipboard = load('src/renderer/main/lib/util.ts')
  const requests = [], notifications = []
  const toolVisibility = []
  const h = React.createElement
  let onClick
  const mocks = {
    '../home/recents': { rememberDevice() {} },
    '../devices/DeviceIcon': load('src/renderer/main/components/devices/DeviceIcon.tsx'),
    './Overview.module.scss': {}, '../../lib/util': panelClipboard, '../workspace/DeviceSwitcher': () => null, '../workspace/StartMirrorIcon': () => null, '../../store': store,
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: (...args) => notifications.push(args) },
    'share/renderer/components/ToolbarIcon': props => {
      if (props.icon === 'refresh') onClick = props.onClick
      return h(widgets.UiToolbarButton,
        { onClick: props.onClick, disabled: props.disabled },
        h('span', { className: `icon-${props.icon}` }))
    },
    '@scrcpy-plus/ui-toolbar/react': widgets,
    '../common/loading': { PanelLoading: () => h('div', { 'data-loading': true }) },
    './PortMappingModal': ({ visible, deviceKey, isCurrentDevice }) => {
      toolVisibility.push(['port', store.overviewTarget?.key, visible, deviceKey, isCurrentDevice?.(deviceKey)])
      return null
    },
    './RemoteControllerModal': ({ visible, deviceKey, isCurrentDevice }) => {
      toolVisibility.push(['remote', store.overviewTarget?.key, visible, deviceKey, isCurrentDevice?.(deviceKey)])
      return null
    },
  }
  const filename = path.resolve(__dirname, '../src/renderer/main/components/overview/Overview.tsx')
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync(filename, 'utf8'), {
    loader: 'tsx', format: 'cjs', jsx: 'automatic',
  }).code, {
    module, exports: module.exports, setTimeout,
    main: { getDeviceOverview(key) {
      return new Promise((resolve, reject) => requests.push({ key, resolve, reject }))
    } },
    require(id) {
      if (Object.hasOwn(mocks, id)) return mocks[id]
      if (id.startsWith('@scrcpy-plus/utilities/') || ['react', 'react/jsx-runtime', 'mobx-react-lite'].includes(id)) return require(id)
      throw new Error(`Unexpected import: ${id}`)
    },
  }, { filename })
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
  t.after(async () => { await unmount(); container.remove() })
  await act(async () => root.render(h(strict ? React.StrictMode : React.Fragment,
    null, h(module.exports.default))))
  return {
    requests, notifications, unmount, store, toolVisibility, panelClipboard,
    container,
    text: () => container.textContent,
    loading: () => !!container.querySelector('[data-loading]'),
    busy: () => container.querySelector('[data-action="refresh"]')?.disabled ?? false,
    click: () => container.querySelector('[data-action="refresh"]').click(),
    invoke: () => container.querySelector('[data-action="refresh"]').click(),
    change: next => act(async () => runInAction(() => { store.overviewTarget = next })),
    openTool: label => act(async () => {
      const heading = [...container.querySelectorAll('button strong')].find(node => node.textContent === label)
      assert.ok(heading)
      heading.closest('button').click()
    }),
  }
}

test('overview prefers current hardware details and resets the brand on device change and disconnect', async t => {
  const f = await fixture(t)
  await f.change({ ...target('android:a'), platform: 'android', name: 'Work', brand: 'Xiaomi' })
  const brand = () => f.container.querySelector('[data-brand]')?.dataset.brand
  assert.equal(brand(), 'xiaomi')
  await act(async () => f.requests[1].resolve({ name: 'Tablet', brand: 'Redmi', model: '23073RPBFG' }))
  assert.equal(brand(), 'redmi')
  await f.change({ ...target('ios:b'), platform: 'ios', name: 'Phone' })
  assert.equal(brand(), 'apple')
  await act(async () => f.requests[0].resolve({ name: 'Stale', brand: 'Samsung' }))
  assert.equal(brand(), 'apple')
  await f.change({ ...target('ios:b'), platform: 'ios', name: 'Phone', state: 'offline' })
  assert.equal(brand(), undefined)
})

test('placeholder overview values cannot hide a known USB brand or model', async t => {
  const f = await fixture(t)
  await f.change({ ...target('android:a'), platform: 'android', name: 'Work', brand: 'Xiaomi', model: 'Redmi_Note_14' })
  await act(async () => f.requests[1].resolve({ brand: ' Android ', model: 'unknown' }))
  assert.equal(f.container.querySelector('[data-brand]')?.dataset.brand, 'redmi')
  assert.match(f.container.textContent, /Redmi · Redmi Note 14/)
  assert.equal(f.container.querySelector('[data-overview-field="brand"]')?.textContent, 'Redmi')
  assert.equal(f.container.querySelector('[data-overview-field="model"]')?.textContent, 'Redmi_Note_14')
})

test('Harmony tool dialogs never become visible for a replacement device', async t => {
  const f = await fixture(t)
  await f.openTool('portMapping')
  assert.deepEqual(f.toolVisibility.find(([tool, , visible]) => tool === 'port' && visible),
    ['port', 'synthetic-a', true, 'synthetic-a', true])
  const android = { key: 'android:synthetic', platform: 'android', state: 'ready' }
  await f.change(android)
  assert.equal(f.toolVisibility.some(([, key, visible]) => key === android.key && visible), false)

  await f.change(target('synthetic-b'))
  await f.openTool('remoteController')
  assert.deepEqual(f.toolVisibility.find(([tool, , visible]) => tool === 'remote' && visible),
    ['remote', 'synthetic-b', true, 'synthetic-b', true])
  await f.change(target('synthetic-c'))
  assert.equal(f.toolVisibility.some(([, key, visible]) => key === 'synthetic-c' && visible), false)
})

test('a same-key Harmony replacement discards the old overview and remote dialog', async t => {
  const f = await fixture(t)
  await f.change({ ...target('synthetic-a'), connectionGeneration: 10 })
  const previous = f.requests.at(-1)
  await f.openTool('remoteController')
  await f.change({ ...target('synthetic-a'), connectionGeneration: 11 })
  assert.notEqual(f.requests.at(-1), previous)
  assert.equal(f.toolVisibility.filter(([tool]) => tool === 'remote').at(-1)[2], false)
  await act(async () => previous.resolve(details('obsolete device')))
  assert.equal(f.text().includes('obsolete device'), false)
  await act(async () => f.requests.at(-1).resolve(details('replacement device')))
  assert.ok(f.text().includes('replacement device'))
})

for (const strict of [false, true]) {
  test(`same-tick refresh callbacks issue only one request (strict=${strict})`, async t => {
    const f = await fixture(t, { strict })
    await act(async () => f.requests.at(-1).resolve(details('initial')))
    const count = f.requests.length
    await act(async () => { f.invoke(); f.invoke() })
    assert.equal(f.requests.length, count + 1)
    assert.equal(f.busy(), true)
    await act(async () => f.requests.at(-1).resolve(details('fresh')))
    assert.ok(f.text().includes('fresh'))
    assert.equal(f.busy(), false)
  })
}

for (const replacement of ['synthetic-b']) {
  for (const outcome of ['resolve', 'reject']) {
    test(`target replacement ${replacement} ignores old ${outcome} and preserves new loading`, async t => {
      const f = await fixture(t)
      const old = f.requests[0]
      await f.change(target(replacement))
      assert.equal(f.requests.length, 2, 'replacement must start its own read')
      assert.equal(f.requests[1].key, replacement)
      await act(async () => old[outcome](outcome === 'resolve' ? details('obsolete') : new Error('obsolete')))
      assert.equal(f.loading(), true)
      assert.equal(f.busy(), true)
      assert.equal(f.notifications.length, 0)
      await act(async () => f.requests[1].resolve(details('current')))
      assert.ok(f.text().includes('current'))
      assert.equal(f.text().includes('obsolete'), false)
      assert.equal(f.busy(), false)
    })
  }
}

test('disconnect clears details, suppresses late failure, and reconnect can read again', async t => {
  const f = await fixture(t)
  await act(async () => f.requests[0].resolve(details('previous')))
  await act(async () => f.click())
  const old = f.requests[1]
  await f.change(null)
  assert.ok(f.text().includes('targetNotConnected'))
  await act(async () => old.reject(new Error('disconnected')))
  assert.equal(f.notifications.length, 0)
  await f.change(target('synthetic-a'))
  assert.equal(f.requests.length, 3)
  await act(async () => f.requests[2].reject(new Error('current failure')))
  assert.equal(f.text().includes('previous'), false)
  assert.equal(f.notifications.length, 1)
  assert.equal(f.busy(), false)
  await act(async () => f.click())
  await act(async () => f.requests[3].resolve(details('recovered')))
  assert.ok(f.text().includes('recovered'))
})

test('unmounted overview consumes late rejection without a notification', async t => {
  const f = await fixture(t)
  await f.unmount()
  await act(async () => f.requests[0].reject(new Error('late failure')))
  assert.equal(f.notifications.length, 0)
})

test('StrictMode discarded initial read cannot overwrite the active read', async t => {
  const f = await fixture(t, { strict: true })
  assert.equal(f.requests.length, 2)
  await act(async () => f.requests[1].resolve(details('current')))
  await act(async () => f.requests[0].resolve(details('obsolete')))
  assert.ok(f.text().includes('current'))
  assert.equal(f.text().includes('obsolete'), false)
})

for (const pending of [false, true]) {
  test(`same device polling preserves content and in-flight read (pending=${pending})`, async t => {
    const f = await fixture(t)
    if (!pending) await act(async () => f.requests[0].resolve(details('stable')))
    await f.change(target('synthetic-a'))
    assert.equal(f.requests.length, 1, 'same key must not restart overview reads')
    if (pending) await act(async () => f.requests[0].resolve(details('stable')))
    assert.ok(f.text().includes('stable'))
    assert.equal(f.loading(), false)
    await act(async () => f.click())
    assert.equal(f.requests.length, 2, 'manual refresh must remain available')
    await act(async () => f.requests[1].resolve(details('manual')))
    assert.ok(f.text().includes('manual'))
  })
}

test('iPhone overview renders iOS fields, hides Harmony tools and clears old device details',async t=>{
  const f=await fixture(t)
  await act(async()=>f.requests[0].resolve(details('harmony')))
  await f.change({key:'ios:phone',name:'iPhone',platform:'ios',transport:'usb',state:'ready'})
  await act(async()=>f.requests[1].resolve({name:'Phone',brand:'Apple',model:'iPhone18,1',osVersion:'iOS 27.2.1',buildVersion:'24B156',hardwareModel:'V53AP',abi:'arm64e',udid:'fixture-udid'}))
  assert.ok(f.text().includes('iOS 27.2.1'));assert.ok(f.text().includes('24B156'));assert.ok(f.text().includes('V53AP'))
  assert.equal(f.text().includes('harmony'),false);assert.equal(f.text().includes('workspaceDeviceTools'),false)
  assert.equal(f.text().includes('plusIosOverviewHint'),true)
})

test('Overview copies the exact displayed value and leaves missing fields disabled', async t => {
  const f = await fixture(t)
  const serialNum = '序列 <ABC> 💻'
  await act(async () => f.requests[0].resolve({ ...details('current'), serialNum, memTotal: 0 }))
  const copied = []
  const selected = []
  let refused = false
  let copiedFromSelection = true
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { async writeText(text) {
      if (refused) throw new Error('Clipboard access denied')
      copied.push(text)
    } },
  })
  document.execCommand = command => {
    assert.equal(command, 'copy')
    const field = document.querySelector('textarea')
    selected.push(field.value.slice(field.selectionStart, field.selectionEnd))
    return copiedFromSelection
  }
  t.after(() => {
    delete window.navigator.clipboard
    delete document.execCommand
  })
  const buttonFor = field => f.container.querySelector('[data-overview-field="' + field + '"]').closest('button')
  const serial = buttonFor('serialNum')
  const memory = buttonFor('memory')
  assert.equal(memory.querySelector('[data-overview-field]').textContent, 'unknown')
  assert.equal(memory.disabled, true)
  await act(async () => { memory.click(); serial.click() })
  assert.deepEqual(copied, [serialNum])
  assert.deepEqual(selected, [])
  refused = true
  await act(async () => serial.click())
  assert.deepEqual(selected, [serialNum])
  assert.deepEqual(f.notifications.map(([message, options]) => [message, options.icon]),
    [['copied', 'info'], ['copied', 'info']])
  copiedFromSelection = false
  await act(async () => serial.click())
  assert.equal(selected.length, 2)
  assert.equal(f.notifications.length, 2, 'a rejected selection copy must not report success')
})

test('a delayed clipboard rejection never falls back over a newer copy', async t => {
  const f = await fixture(t)
  await act(async () => f.requests[0].resolve(details('current')))
  let rejectFirst
  const saved = []
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
    async writeText(text) {
      if (text === 'current-serial') return new Promise((_resolve, reject) => { rejectFirst = reject })
      saved.push(text)
    },
  } })
  document.execCommand = () => {
    saved.push(document.querySelector('textarea').value)
    return true
  }
  t.after(() => {
    delete window.navigator.clipboard
    delete document.execCommand
  })
  await act(async () => f.container.querySelector('[data-overview-field=serialNum]').closest('button').click())
  await act(async () => f.container.querySelector('[data-overview-field=brand]').closest('button').click())
  await act(async () => rejectFirst(new Error('older request denied')))
  assert.deepEqual(saved, ['current-brand'])
  assert.deepEqual(f.notifications.map(([message]) => message), ['copied'])
})

test('Layout property copy supersedes a pending Overview fallback across pane changes', async t => {
  const f = await fixture(t)
  await act(async () => f.requests[0].resolve(details('current')))
  const { DOMParser } = require('@xmldom/xmldom')
  const detail = load('src/renderer/main/components/layout/Detail.tsx', {
    '../../lib/util': f.panelClipboard,
    'common/util': { t: key => key },
  }).default
  const props = { selected: new DOMParser().parseFromString('<node class="Property class"/>', 'text/xml').documentElement }
  const host = document.createElement('div')
  document.body.append(host)
  const detailRoot = createRoot(host)
  t.after(async () => {
    await act(async () => detailRoot.unmount())
    host.remove()
    delete window.navigator.clipboard
    delete document.execCommand
  })
  const copied = []
  let rejectEarlier
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
    async writeText(text) {
      if (text === 'current-serial') return new Promise((_resolve, reject) => { rejectEarlier = reject })
      copied.push(text)
    },
  } })
  document.execCommand = () => {
    copied.push(document.querySelector('textarea')?.value)
    return true
  }
  await act(async () => f.container.querySelector('[data-overview-field=serialNum]').closest('button').click())
  await act(async () => {
    runInAction(() => { f.store.panel = 'layout' })
    detailRoot.render(React.createElement(detail, props))
  })
  await act(async () => host.querySelector('button[title=copy]').click())
  await act(async () => rejectEarlier(new Error('old clipboard write denied')))
  assert.deepEqual(copied, ['Property class'])
  assert.deepEqual(f.notifications, [])
})

test('returning to Overview does not revive a previous pane visit’s clipboard fallback', async t => {
  const f = await fixture(t)
  await act(async () => f.requests[0].resolve(details('current')))
  const old = Promise.withResolvers()
  let fallback = 0
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true, value: { writeText: () => old.promise },
  })
  document.execCommand = () => { fallback++; return true }
  t.after(() => {
    delete window.navigator.clipboard
    delete document.execCommand
  })
  await act(async () => f.container.querySelector('[data-overview-field=serialNum]').closest('button').click())
  await act(async () => runInAction(() => { f.store.panel = 'layout' }))
  await act(async () => runInAction(() => { f.store.panel = 'overview' }))
  await act(async () => old.reject(new Error('previous pane visit')))
  assert.equal(fallback, 0)
  assert.deepEqual(f.notifications, [])
})
