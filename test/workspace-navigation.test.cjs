const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

async function fixture(t, picker = false, liveStore) {
  const selected = [], pending = [], notices = [], opened = []
  const store = liveStore ?? observable({
    theme: 'light', panel: 'application', ready: true,
    homePreferences: { layout: 'daily', start: 'last' },
    targets: [], toolDevice: null, overviewTarget: null, targetsError: false, discoveryErrors: [],
    selectPanel(id) { this.panel = id; selected.push(id) },
    selectOverviewTarget(key) { this.overviewTarget = this.targets.find(d => d.key === key) },
    refreshTargets() { return new Promise((resolve, reject) => pending.push({ resolve, reject })) },
  })
  const Workspace = load(picker ? 'src/renderer/main/components/workspace/DeviceSwitcher.tsx' : 'src/renderer/main/components/workspace/Workspace.tsx', {
    '../../store': store,
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: (...args) => notices.push(args) },
  }, { main: { showScreencast: () => opened.push('screencast'),
    getMainStore: async () => undefined, setMainStore: async () => {}, getHomeFavorites: async () => [] } }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(Workspace,
    { onOpenSettings: () => opened.push('settings'), onShortcut: shortcut => opened.push(shortcut.destination) },
    React.createElement('div', null, 'page content'))))
  return { store, host, selected, pending, notices, opened, unmount: () => root.unmount() }
}

test('workspace includes the files entry, allows settings without a device and disables mirroring', async t => {
  const f = await fixture(t)
  const buttons = [...f.host.querySelectorAll('button[data-navigation]')]
  assert.equal(buttons.length, 15)
  assert.equal(f.host.querySelector('[data-action="screencast"]').disabled, true)
  await act(async () => f.host.querySelector('[data-action="settings"]').click())
  assert.deepEqual(f.opened, ['settings'])
  await act(async () => buttons.find(b => b.dataset.navigation === 'shell').click())
  assert.equal(f.store.panel, 'shell')
  assert.ok(f.host.querySelector('header').textContent.startsWith('workspaceDebugging'))
  assert.equal(f.host.querySelector('[aria-current="page"]').dataset.navigation, 'shell')
})

test('Projects opens without a device and stays outside the collapsible tools group', async t => {
  const { host, store, selected, opened } = await fixture(t)
  const entry = host.querySelector('[data-navigation="projects"]')
  await act(async () => host.querySelector('[data-action="toggle-tools"]').click())
  assert.equal(entry.closest('[hidden]'), null)
  assert.equal(entry.getAttribute('aria-label'), 'workspaceProjects')
  assert.equal(entry.getAttribute('aria-controls'), 'panel-devices')
  await act(async () => entry.click())
  assert.equal(entry.getAttribute('aria-controls'), 'panel-projects')
  assert.equal(store.panel, 'projects')
  assert.deepEqual(selected, ['projects'])
  assert.deepEqual([...host.querySelectorAll('[aria-current="page"]')], [entry])
  assert.ok(host.querySelector('header').textContent.includes('workspaceProjects'))
  assert.equal(host.querySelector('[data-action="screencast"]'), null)
  assert.deepEqual(opened, [])
})

test('workspace forwards the restored Home layout shortcut without starting a mirror', async t => {
  const f = await fixture(t)
  for (const [layout, destination] of [['daily', 'mirror'], ['testing', 'workflow']]) {
    await act(async () => {
      runInAction(() => { f.store.homePreferences.layout = layout })
      f.host.querySelector('[data-navigation="home"]').click()
    })
    const shortcut = f.host.querySelector('[data-home-shortcut]')
    assert.equal(shortcut.dataset.homeShortcut, destination)
    await act(async () => shortcut.click())
    assert.equal(f.store.panel, 'devices')
  }
  assert.deepEqual(f.opened, ['mirror', 'workflow'])
})

test('device picker preserves network keys, refresh is single-flight and failure stays distinct from empty', async t => {
  const f = await fixture(t, true)
  await act(async () => runInAction(() => {
    f.store.targets = [
      { key: '127.0.0.1:45678', name: 'A long device name', platform: 'harmony', transport: 'network' },
      { key: 'usb-key', name: 'Second', platform: 'harmony', transport: 'usb' },
    ]
    f.store.overviewTarget = f.store.targets[0]
  }))
  const select = f.host.querySelector('select')
  assert.equal(select.value, '127.0.0.1:45678')
  await act(async () => { select.value = 'usb-key'; select.dispatchEvent(new window.Event('change', { bubbles: true })) })
  assert.equal(f.store.overviewTarget.key, 'usb-key')
  const refresh = f.host.querySelector('[data-action="refresh-devices"]')
  await act(async () => { refresh.click(); refresh.click() })
  assert.equal(f.pending.length, 1)
  assert.equal(refresh.disabled, true)
  await act(async () => { runInAction(() => { f.store.targets = []; f.store.overviewTarget = null; f.store.targetsError = true }); f.pending[0].resolve(false) })
  assert.equal(refresh.disabled, false)
  assert.ok(f.host.textContent.includes('targetRefreshFailed'))
  assert.equal(f.notices[0][1].icon, 'error')
  await act(async () => runInAction(() => { f.store.targetsError = false }))
  assert.ok(f.host.textContent.includes('targetNotConnected'))
})

test('device selector consumes a rejected refresh and permits retry', async t => {
  const f = await fixture(t, true)
  const refresh = f.host.querySelector('[data-action="refresh-devices"]')
  await act(async () => refresh.click())
  await act(async () => f.pending[0].reject(new Error('IPC disconnected')))
  assert.equal(refresh.disabled, false)
  assert.equal(f.notices[0][1].icon, 'error')
  await act(async () => refresh.click())
  assert.equal(f.pending.length, 2)
  await act(async () => f.pending[1].resolve(true))
})

for (const result of ['resolve', 'reject']) {
  test(`unmounted device selector ignores late refresh ${result}`, async t => {
    const f = await fixture(t, true)
    await act(async () => f.host.querySelector('[data-action="refresh-devices"]').click())
    await act(async () => f.unmount())
    await act(async () => f.pending[0][result](result === 'resolve' ? true : new Error('late IPC')))
    assert.deepEqual(f.notices, [])
    assert.equal(f.host.childElementCount, 0)
  })
}

test('settings footer has current navigation and header without device mirroring action', async t => {
  const f = await fixture(t)
  await act(async () => runInAction(() => { f.store.panel = 'settings' }))
  assert.equal(f.host.querySelector('[data-action="settings"]').getAttribute('aria-current'), 'page')
  assert.ok(f.host.querySelector('header').textContent.includes('settings'))
  assert.equal(f.host.querySelector('[data-action="screencast"]'), null)
})

test('main feedback scope follows the workspace theme and is released on unmount', async t => {
  const f = await fixture(t)
  assert.equal(document.documentElement.dataset.workspaceWindow, 'true')
  assert.equal(document.documentElement.dataset.theme, 'light')
  await act(async () => runInAction(() => { f.store.theme = 'dark' }))
  assert.equal(document.documentElement.dataset.theme, 'dark')
  await act(async () => f.unmount())
  assert.equal(document.documentElement.hasAttribute('data-workspace-window'), false)
  assert.equal(document.documentElement.hasAttribute('data-theme'), false)
})

test('multi-device mirroring has a dedicated icon entry and preserves all Harmony tool destinations', async t => {
  const f = await fixture(t)
  const entry = f.host.querySelector('[data-navigation="devices"]')
  assert.ok(entry.querySelector('svg'))
  assert.ok(entry.textContent.includes('plusPlatforms'))
  assert.equal(entry.closest('nav'), null)
  const ids = [...f.host.querySelectorAll('nav [data-navigation]')].map(button => button.dataset.navigation)
  assert.deepEqual(ids, ['home','projects','quality','assistant','tools','overview','application','files','screenshot','shell','hilog','process','layout','webview'])
  await act(async () => { runInAction(() => { f.store.toolDevice = { key:'android:a', platform:'android' } }); entry.click() })
  assert.equal(entry.disabled, false)
  assert.equal(entry.getAttribute('aria-current'), 'page')
  assert.equal(f.store.panel, 'devices')
  assert.equal(f.host.querySelector('[data-action="screencast"]'), null)
  assert.ok(f.host.querySelector('header').textContent.includes('plusDevices'))
  await act(async () => runInAction(() => { f.store.toolDevice = { key:'harmony:a', platform:'harmony' } }))
  assert.ok([...f.host.querySelectorAll('nav [data-navigation]')].every(button => !button.disabled))
  for (const id of ids) await act(async () => f.host.querySelector(`[data-navigation="${id}"]`).click())
  assert.deepEqual(f.selected.slice(-ids.length), ids)
})

const tools = ['application', 'files', 'screenshot', 'shell', 'hilog', 'process', 'layout', 'webview']

function checkTools(host, enabled) {
  const panel = host.querySelector('#panel-tools[aria-hidden="false"]')
  const links = [...panel.querySelectorAll('[data-tool-link]')]
  assert.deepEqual(links.map(button => button.dataset.toolLink).sort(), [...tools, 'overview'].sort())
  for (const button of links) {
    const id = button.dataset.toolLink
    assert.equal(button.disabled, id !== 'overview' && !enabled.includes(id), id)
    if (id !== 'shell' && id !== 'files') {
      assert.equal(host.querySelector('[data-navigation="' + id + '"]').disabled, button.disabled)
    }
  }
}

test('the tools group folds independently of navigation and keeps overview usable without devices', async t => {
  const { host, store } = await fixture(t)
  const nav = id => host.querySelector('[data-navigation="' + id + '"]')
  await act(async () => nav('devices').click())
  const toggle = host.querySelector('button[data-action="toggle-tools"]')
  const application = nav('application')
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(application.closest('[hidden]'), null)
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(nav('application'), application)
  assert.ok(application.closest('[hidden]'))
  assert.equal(nav('tools').closest('[hidden]'), null)
  assert.equal(store.panel, 'devices')
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(application.closest('[hidden]'), null)
  await act(async () => nav('tools').click())
  assert.equal(store.panel, 'tools')
  assert.equal(nav('tools').getAttribute('aria-controls'), 'panel-tools')
  assert.equal(nav('tools').getAttribute('aria-current'), 'page')
  assert.equal(host.querySelectorAll('[aria-current="page"]').length, 1)
  assert.equal(host.querySelector('#panel-tools h1').textContent, 'workspaceDeviceTools')
  assert.ok(host.querySelector('#panel-tools select#tools-device').disabled)
  checkTools(host, [])
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  await act(async () => host.querySelector('[data-tool-link="overview"]').click())
  assert.equal(store.panel, 'overview')
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(nav('overview').closest('[hidden]'), null)
  assert.equal(nav('overview').getAttribute('aria-current'), 'page')
})

test('tools restore real panel preferences, route by device and never change the mirror selection', async t => {
  const android = { platform: 'android', key: 'android:one', name: 'Pixel', transport: 'usb', state: 'ready' }
  const harmony = { platform: 'harmony', key: 'work', name: 'Mate', transport: 'usb', state: 'ready' }
  const iphone = { platform: 'ios', key: 'ios:one', name: 'iPhone', transport: 'usb', state: 'ready' }
  const targets = [android, { ...android, key: 'android:two' }, harmony, iphone,
    { ...iphone, key: 'ios:locked', state: 'unauthorized' }, { ...iphone, key: 'receiver', transport: 'receiver' }]
  const saved = { panel: 'hilog', target: harmony, mirrorTarget: harmony, overviewTarget: android }
  const writes = []
  let errors = []
  const store = load('src/renderer/main/store/index.ts', {
    '../../lib/util': { setMainStore(key, value) { writes.push([key, value]) } },
    'share/renderer/store/BaseStore': class {},
    'share/renderer/lib/util': { setMemStore() {} },
    './settings': { Settings: class {} },
    './application': { Application: class {} },
    './process': { Process: class {} },
    './layout': { Layout: class {} },
  }, {
    setTimeout: () => 0,
    main: { getMainStore: async key => saved[key], getDevices: async () => ({ targets, errors }) },
  }).default
  await new Promise(setImmediate)
  assert.equal(store.ready, true)
  assert.equal(store.panel, 'hilog')
  const { host, opened } = await fixture(t, false, store)
  const nav = id => host.querySelector('[data-navigation="' + id + '"]')
  const open = () => act(async () => nav('tools').click())
  const enter = id => act(async () => host.querySelector('[data-tool-link="' + id + '"]').click())
  const pick = key => act(async () => {
    const picker = host.querySelector('#tools-device')
    picker.value = key
    picker.dispatchEvent(new window.Event('change', { bubbles: true }))
    assert.equal(store.overviewTarget.key, key)
    assert.equal(store.mirrorTarget.key, harmony.key)
  })
  assert.equal(nav('hilog').getAttribute('aria-current'), 'page')
  await open()
  const picker = host.querySelector('select#tools-device')
  assert.equal(picker.value, android.key)
  assert.deepEqual([...picker.options].map(option => option.value), [android.key, 'android:two', harmony.key, iphone.key, 'ios:locked'])
  assert.notEqual(picker.options[0].textContent, picker.options[1].textContent)
  await pick('android:two')
  assert.equal(store.toolDevice.key, 'android:two')
  checkTools(host, tools)
  await enter('hilog')
  assert.equal(store.panel, 'hilog')
  await open()
  await pick(harmony.key)
  assert.equal(store.harmonyTarget.key, harmony.key)
  checkTools(host, tools)
  await enter('files')
  assert.equal(store.panel, 'files')
  await open()
  await pick(iphone.key)
  checkTools(host, tools.filter(id => id !== 'shell'))
  await enter('shell')
  assert.equal(store.panel, 'tools')
  await enter('files')
  assert.equal(store.panel, 'shell')
  assert.equal(nav('shell').getAttribute('aria-current'), 'page')
  await open()
  await pick('ios:locked')
  checkTools(host, [])
  await pick(android.key)
  errors = ['android']
  await act(async () => { await store.refreshTargets() })
  checkTools(host, [])
  errors = []
  await act(async () => { await store.refreshTargets() })
  checkTools(host, tools)
  await act(async () => runInAction(() => { store.overviewTarget.ambiguousIdentity = true }))
  checkTools(host, [])
  assert.equal(store.mirrorTarget.key, harmony.key)
  assert.equal(writes.some(([key]) => key === 'mirrorTarget'), false)
  assert.deepEqual(opened, [])
})

test('device picker keeps device names in platform groups and describes duplicate labels', async t => {
  const f = await fixture(t, true)
  await act(async () => runInAction(() => {
    f.store.targets = [
      { key: 'remote-1', connectionId: 'id-1', platform: 'harmony', name: 'nova 15' },
      { key: 'remote-2', connectionId: 'id-2', platform: 'harmony', name: 'Mate 80' },
      { key: 'android:3', connectionId: 'id-3', platform: 'android', name: 'id-3', model: 'Pixel 9' },
      { key: 'android:4', connectionId: 'id-4', platform: 'android', name: 'id-4' },
      { key: 'android:usb:18d1x4ee7:2:4', connectionId: 'usb:18d1x4ee7:2:4', platform: 'android', name: '18d1x4ee7' },
      { key: 'android:5', connectionId: 'id-5', platform: 'android', name: 'Pixel 9' },
    ]
    f.store.overviewTarget = f.store.targets[0]
  }))
  const selector = f.host.querySelector('select')
  assert.deepEqual([...selector.options].map(option => option.textContent),
    ['nova 15', 'Mate 80', 'Pixel 9 · 1', 'workspaceUnnamedDevice · 1', 'workspaceUnnamedDevice · 2', 'Pixel 9 · 2'])
  assert.deepEqual([...selector.querySelectorAll('optgroup')].map(group => group.label), ['HarmonyOS', 'Android'])
  assert.equal(f.host.querySelector(`#${selector.getAttribute('aria-describedby')}`)?.textContent, 'workspaceDeviceNamesAmbiguous')
  await act(async () => {
    selector.value = 'remote-2'
    selector.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(f.store.overviewTarget.name, 'Mate 80')
  assert.equal(selector.title, 'Mate 80')
  await act(async () => runInAction(() => { f.store.targets = f.store.targets.slice(0, 3) }))
  assert.equal(selector.hasAttribute('aria-describedby'), false)
})

test('overview picker supports USB iOS, excludes AirPlay, and disables unsupported sidebar tools', async t => {
  const f = await fixture(t, true)
  await act(async () => runInAction(() => {
    f.store.targets = [{key:'h',platform:'harmony',name:'Harmony'}, {key:'a',platform:'android',name:'Android'}, {key:'i',platform:'ios',transport:'usb',name:'iPhone'}, {key:'airplay',platform:'ios',transport:'receiver',name:'AirPlay'}]
    f.store.overviewTarget = f.store.targets[0]
  }))
  assert.deepEqual([...f.host.querySelector('#workspace-device').options].map(option => option.value), ['h', 'a', 'i'])
  const nav = await fixture(t)
  assert.equal(nav.host.querySelector('#workspace-device'), null)
  await act(async () => runInAction(() => { nav.store.overviewTarget = {key:'i',platform:'ios',transport:'usb'} }))
  assert.equal(nav.host.querySelector('[data-navigation="overview"]').disabled, false)
  assert.equal(nav.host.querySelector('[data-navigation="shell"]').disabled, true)
})

test('overview picker includes USB iPhone but excludes AirPlay, and ready iOS uses the files panel',async t=>{
  const f=await fixture(t,true)
  await act(async()=>runInAction(()=>{f.store.targets=[{key:'ios:phone',name:'Phone',platform:'ios',transport:'usb'},{key:'ios:airplay-receiver',platform:'ios',transport:'receiver'}];f.store.overviewTarget=f.store.targets[0]}))
  const options=[...f.host.querySelectorAll('option')]
  assert.deepEqual(options.map(x=>x.value),['ios:phone']);assert.equal(options[0].textContent,'Phone')
  const nav=await fixture(t)
  await act(async()=>runInAction(()=>{nav.store.overviewTarget={key:'ios:phone',platform:'ios',transport:'usb',state:'ready'}}))
  assert.equal(nav.host.querySelector('[data-navigation="shell"]').disabled,false)
  assert.equal(nav.host.querySelector('[data-navigation="shell"]').textContent,'iosDeviceFiles')
  assert.equal(nav.host.querySelector('[data-navigation="files"]'), null)
  assert.equal(nav.host.querySelector('[data-navigation="overview"]').disabled,false)
})

test('Workspace retains the captured screenshot and its viewer when switching tabs or language', async (t) => {
  const target = { key: 'harmony:A', platform: 'harmony' }
  const store = observable({
    theme: 'light',
    ready: true,
    panel: 'overview',
    toolDevice: target,
    overviewTarget: target,
    selectPanel(id) { this.panel = id },
  })
  const language = observable({ current: 'en-US' })
  const translations = {
    'en-US': require('../src/common/langs/en-US.json'),
    'zh-CN': require('../src/common/langs/zh-CN.json'),
  }
  const captures = [], commands = []
  const viewer = Object.fromEntries(
    ['rotate', 'zoom', 'zoomTo', 'reset'].map(method => [
      method, (...args) => commands.push([method, ...args]),
    ]),
  )
  const mocks = {
    './store': store,
    '../../store': store,
    '../lib/usePackageDrop': () => {},
    './components/common/loading': { PanelLoading: () => null },
    'common/util': { t: key => translations[language.current][key] },
    'share/renderer/lib/util': { notify: () => {} },
    '@scrcpy-plus/utilities/loadImg': (_, callback) => callback(null, { width: 360, height: 720 }),
    '@scrcpy-plus/ui-image-viewer/react': ({ image, onCreate }) => {
      React.useEffect(() => onCreate(viewer), [])
      return React.createElement('img', { 'data-viewer': true, src: image })
    },
  }
  for (const path of [
    'devices/Devices', 'overview/Overview', 'application/Application',
    'process/Process', 'shell/Shell', 'layout/Layout', 'webview/Webview',
    'deviceLogs/DeviceLogs', 'settings/SettingsContent', 'ios/IosDeviceTools',
    'ios/IosWdaTools', 'ios/IosWebTools',
  ]) mocks[`./components/${path}`] = () => null

  const App = load('src/renderer/main/App.tsx', mocks, {
    main: { screencap: async key => { captures.push(key); return '/9j/2Q==' } },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(App)))
  const go = id => act(async () => host.querySelector(`[data-navigation="${id}"]`).click())
  assert.deepEqual(captures, [])

  await go('screenshot')
  const panel = host.querySelector('#panel-screenshot')
  const preview = panel.querySelector('[data-viewer]')
  assert.equal(preview.getAttribute('src'), 'data:image/jpeg;base64,/9j/2Q==')
  assert.equal(panel.querySelector('h1').textContent, translations['en-US'].screenshot)

  await go('overview')
  assert.equal(panel.getAttribute('aria-hidden'), 'true')
  await act(async () => runInAction(() => { language.current = 'zh-CN' }))
  await go('screenshot')
  assert.equal(panel.getAttribute('aria-hidden'), 'false')
  assert.equal(panel.querySelector('h1').textContent, translations['zh-CN'].screenshot)
  assert.equal(panel.querySelector('[data-viewer]'), preview)
  assert.deepEqual(captures, ['harmony:A'])

  for (const key of ['rotateLeft', 'rotateRight', 'zoomIn', 'zoomOut', 'actualSize', 'reset']) {
    const label = translations['zh-CN'][key]
    const button = [...panel.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label)
    assert.ok(button && !button.disabled, label)
    await act(async () => button.click())
  }
  assert.deepEqual(commands, [
    ['rotate', -90], ['rotate', 90], ['zoom', 0.1],
    ['zoom', -0.1], ['zoomTo', 1], ['reset'],
  ])
})

test('App routes iPhone tools and releases Android tools only when leaving their workspace', async t => {
  const android = { key: 'android:phone', platform: 'android', state: 'ready' }
  const iphone = { key: 'ios:phone', platform: 'ios', transport: 'usb', state: 'ready' }
  const store = observable({
    theme: 'dark',
    ready: true,
    panel: 'overview',
    toolDevice: android,
    overviewTarget: android,
    targets: [android, iphone],
    selectPanel(id) { this.panel = id },
  })
  const calls = []
  const iPhoneTool = (name) => ({ deviceKey, panel }) =>
    React.createElement('div', { 'data-tool': name }, [deviceKey, panel].filter(Boolean).join('/'))
  const mocks = {
    './store': store,
    '../../store': store,
    '../lib/usePackageDrop': () => {},
    './components/common/loading': { PanelLoading: () => null },
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: () => {} },
    './components/ios/IosDeviceTools': iPhoneTool('device'),
    './components/ios/IosWdaTools': iPhoneTool('wda'),
    './components/ios/IosWebTools': iPhoneTool('web'),
  }
  for (const name of [
    'devices/Devices', 'overview/Overview', 'application/Application',
    'process/Process', 'shell/Shell', 'layout/Layout', 'webview/Webview',
    'screenshot/Screenshot', 'deviceLogs/DeviceLogs', 'settings/SettingsContent',
  ]) mocks['./components/' + name] = () => null

  const App = load('src/renderer/main/App.tsx', mocks, {
    main: { selectAndroidTools: async key => { calls.push(key) },
      getMainStore: async () => undefined, setMainStore: async () => {} },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(App)))

  const go = id => act(async () => host.querySelector('[data-navigation="' + id + '"]').click())
  assert.deepEqual(calls, [])
  await go('shell')
  await go('webview')
  assert.deepEqual(calls, [android.key])
  await go('overview')
  assert.deepEqual(calls, [android.key, null])

  await act(async () => runInAction(() => {
    store.toolDevice = null
    store.overviewTarget = iphone
  }))
  await go('webview')
  const pane = host.querySelector('#panel-webview')
  assert.equal(pane.querySelector('[data-tool="web"]').textContent, iphone.key)
  await go('screenshot')
  assert.equal(host.querySelector('#panel-screenshot [data-tool="wda"]').textContent, iphone.key + '/screenshot')
  assert.equal(pane.isConnected, false)
  await go('shell')
  assert.equal(host.querySelector('#panel-shell [data-tool="device"]').textContent, iphone.key + '/shell')

  await act(async () => runInAction(() => { store.overviewTarget.state = 'unauthorized' }))
  assert.equal(host.querySelector('#panel-shell [role="status"]').textContent, 'iosToolsTrust')
  assert.equal(host.querySelector('[data-navigation="shell"]').disabled, true)
  assert.equal(host.querySelector('[data-action="screencast"]').disabled, true)
  assert.deepEqual(calls, [android.key, null])
})
