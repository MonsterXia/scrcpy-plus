const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const { observable, runInAction } = require('mobx')
const createRoot = setup()
const { act } = React
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

test('device metadata prefers the reported manufacturer and recognizes model families without matching arbitrary text', () => {
  const { deviceBrand } = load('src/renderer/main/components/devices/DeviceIcon.tsx')
  assert.equal(deviceBrand({ platform: 'ios', name: 'Work phone' }), 'apple')
  assert.equal(deviceBrand({ brand: 'SAMSUNG Electronics', name: 'Pixel 8' }), 'samsung')
  assert.equal(deviceBrand({ brand: 'Unlisted maker', name: 'Pixel 8' }), undefined)
  assert.equal(deviceBrand({ model: 'SM-G998B', name: 'Pixel 8' }), 'samsung')
  assert.equal(deviceBrand({ model: 'Unknown model', name: 'Xiaomi 14' }), undefined)
  for (const [name, expected] of [
    ['Mi 10 Ultra', 'xiaomi'], ['Redmi Note 13', 'xiaomi'], ['POCO F6', 'xiaomi'],
    ['SM-G998B', 'samsung'], ['Pixel 9', 'google'], ['nova 15', 'huawei'],
    ['Galaxy S24 Ultra', 'samsung'], ['Galaxy Z Fold6', 'samsung'], ['Pixel Fold', 'google'],
    ['荣耀 Magic 7', 'honor'], ['iQOO 13', 'vivo'], ['OPPO Find X8', 'oppo'],
    ['OnePlus 12', 'oneplus'], ['moto g54', 'motorola'], ['Xperia 1 VI', 'sony'],
    ['ROG Phone 8', 'asus'], ['Milan', undefined], ['Mixing desk', undefined],
    ['Office Pixel Counter', undefined], ['Pixel Counter', undefined], ['Galaxy Watcher', undefined], ['Unknown', undefined],
  ]) assert.equal(deviceBrand({ platform: 'android', name }), expected, name)
})

test('all 12 manufacturers use plain names alongside the project phone icon', async t => {
  const DeviceIcon = load('src/renderer/main/components/devices/DeviceIcon.tsx').default
  const brands = ['Apple', 'ASUS', 'Google', 'HONOR', 'HUAWEI', 'Motorola', 'OnePlus', 'OPPO', 'Samsung', 'Sony', 'vivo', 'Xiaomi']
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(brands.map(brand => React.createElement(DeviceIcon, {
    key: brand,
    device: { brand, platform: brand === 'Apple' ? 'ios' : 'android', name: '测试设备' },
  }))))
  assert.deepEqual(Array.from(container.children, icon => icon.dataset.brand), brands.map(brand => brand.toLowerCase()))
  assert.deepEqual(Array.from(container.children, icon => icon.textContent), brands)
  for (const icon of container.children) {
    assert.ok(icon.querySelector('span.icon-phone[aria-hidden="true"]:empty'), icon.dataset.brand)
    assert.equal(icon.querySelector('svg, img, [style]'), null)
    assert.equal(icon.closest('[aria-hidden="true"]'), null)
  }
})

test('a brand label requires a ready device and a running session when mirroring', async t => {
  const store = observable({ panel: 'devices', discoveryErrors: [], targets: [
    { key: 'a', platform: 'android', name: 'Work phone', brand: 'SAMSUNG Electronics', state: 'ready' },
    { key: 'b', platform: 'android', name: 'Pixel 8', state: 'offline' },
    { key: 'c', platform: 'ios', name: 'iPhone', state: 'unauthorized' },
    { key: 'd', platform: 'android', name: 'Redmi Note 13', state: 'ready' },
    { key: 'e', platform: 'android', name: 'Unknown', state: 'ready' },
  ] })
  const sessions = [
    { id: '1', deviceKey: 'a', state: 'running', name: 'Work phone', platform: 'android' },
    { id: '2', deviceKey: 'd', state: 'disconnected', name: 'Redmi Note 13', platform: 'android' },
    { id: '3', deviceKey: 'gone', state: 'running', name: 'iPhone', platform: 'ios' },
  ]
  const main = { getMirrorSessions: async () => sessions, getMirrorLayout: async () => 'independent' }
  const Devices = load('src/renderer/main/components/devices/Devices.tsx', {
    '../../store': store, 'common/util': { t: key => key },
  }, { main }).default
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => { root.render(React.createElement(Devices)); await tick() })
  const labels = () => Array.from(container.querySelectorAll('[data-brand]'), icon => icon.textContent)
  assert.equal(container.querySelectorAll('.icon-phone').length, 6)
  assert.deepEqual(labels(), ['Samsung'])
  await act(async () => runInAction(() => {
    store.targets[0].state = 'offline'
    store.targets[1].state = 'ready'
  }))
  assert.deepEqual(labels(), ['Google'])
})

test('device selection, partial failure, focus, retry and layout have independent scopes', async () => {
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  const targets = [
    { key: 'a', name: 'Mi 10 Ultra', platform: 'android', state: 'ready', transport: 'usb' },
    { key: 'h', name: '华为 Mate 70', platform: 'harmony', state: 'ready', transport: 'usb' },
    { key: 'locked', name: 'Locked', platform: 'android', state: 'unauthorized' },
    { key: 'iphone', name: 'iPhone', platform: 'ios', state: 'ready', transport: 'usb' },
    { key: 'ios:airplay-receiver', name: 'AirPlay', platform: 'ios', transport: 'receiver', state: 'waiting' },
  ]
  const store = observable({ targets, target: { key: 'h' }, discoveryErrors: [], panel: 'devices', refreshTargets: async () => {} })
  let sessions = [], failure = true, layout = 'side-by-side'
  const started = [], focused = [], layouts = []
  const main = {
    getMirrorSessions: async () => sessions.map(s => ({ ...s })), getMirrorLayout: async () => layout,
    showScreencast: async key => {
      started.push(key)
      if (key === 'h' && failure) throw Error('failed')
      const { name, platform, transport } = targets.find(target => target.key === key)
      sessions.push({ id: key, deviceKey: key, name, brand: key === 'a' ? 'Xiaomi' : undefined, platform, state: transport === 'receiver' ? 'waiting' : 'running' })
    },
    focusMirror: async key => focused.push(key),
    applyMirrorLayout: async request => { layouts.push(request); layout = request.layout },
    stopMirrorSession: async id => { sessions = sessions.filter(s => s.id !== id) },
  }
  const Devices = load('src/renderer/main/components/devices/Devices.tsx', {
    '../../store': store, 'common/util': language,
  }, { main, setInterval, clearInterval }).default
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const query = s => container.querySelector(s)
  function checkIdentity(selector, name, platform) {
    const row = query(selector)
    assert.ok(row.querySelector('.icon-phone[aria-hidden="true"]'), selector)
    assert.equal(row.querySelector('svg, img'), null, selector)
    assert.equal(row.querySelector('strong').textContent, name)
    assert.equal(row.querySelector('small').textContent, platform)
  }
  const click = async s => { assert.ok(query(s), s); await act(async () => { query(s).click(); await tick() }) }
  try {
    await act(async () => { root.render(React.createElement(Devices)); await tick() })
    assert.deepEqual(Array.from(container.querySelectorAll('[data-layout]'), button => button.dataset.layout), ['independent', 'merged'])
    assert.equal(query('[data-layout="independent"]').getAttribute('aria-pressed'), 'true')
    assert.equal(container.querySelectorAll('[data-device-row]').length, 4)
    checkIdentity('[data-device-row="a"]', 'Mi 10 Ultra', 'Android · USB')
    checkIdentity('[data-device-row="iphone"]', 'iPhone', 'iOS · USB')
    assert.equal(query('[data-device-row="a"] [data-brand]').textContent, 'Xiaomi')
    assert.equal(query('[data-device-row="iphone"] [data-brand]').textContent, 'Apple')
    checkIdentity('[data-device-row="locked"]', 'Locked', 'Android')
    assert.equal(query('[data-device-row="locked"] input').disabled, true)
    assert.equal(query('[data-device-row="iphone"] input').disabled, false)
    assert.equal(query('[data-action="start-selected"]').disabled, true)
    await click('[data-device-row="a"] input')
    await click('[data-device-row="h"] input')
    for (const locale of ['en-US', 'zh-CN']) {
      await act(async () => language.i18n.locale(locale))
      checkIdentity('[data-device-row="h"]', '华为 Mate 70', 'HarmonyOS · USB')
      assert.equal(query('[data-device-row="h"] [data-brand]').textContent, 'HUAWEI')
      const checkbox = query('[data-device-row="h"] input')
      assert.equal(checkbox.getAttribute('aria-label'), locale === 'zh-CN' ? '选择 华为 Mate 70' : 'Select 华为 Mate 70')
      assert.equal(checkbox.checked, true)
    }
    await click('[data-action="start-selected"]')
    assert.deepEqual(started, ['a', 'h'])
    assert.equal(store.target.key, 'h')
    checkIdentity('[data-session-row="a"]', 'Mi 10 Ultra', 'Android')
    assert.equal(query('[data-session-row="a"] [data-brand]').textContent, 'Xiaomi')
    assert.ok(query('[data-device-row="h"] [role="alert"]'))
    assert.equal(query('[data-device-row="h"] input').checked, true)
    await click('[data-session-row="a"] [data-action="focus"]')
    assert.deepEqual(focused, ['a']); assert.deepEqual(started, ['a', 'h'])
    await click('[data-layout="merged"]')
    assert.equal(layouts[0].layout, 'merged'); assert.equal(layouts[0].deviceKeys, undefined)
    failure = false
    await click('[data-action="start-selected"]')
    assert.deepEqual(started, ['a', 'h', 'h']); assert.equal(sessions.length, 2)
    checkIdentity('[data-session-row="h"]', '华为 Mate 70', 'HarmonyOS')
    assert.equal(query('[data-action="start-receiver"]'), null)
    // USB cleanup can finish between a failed stop IPC and the next session read.
    const stop = main.stopMirrorSession
    main.stopMirrorSession = async () => { throw Error('cleanup pending') }
    await click('[data-session-row="a"] [data-action="stop"]')
    assert.equal(query('[role="alert"]').textContent, language.t('plusStopFailed'))
    assert.ok(query('[data-session-row="a"]'))
    await stop('a')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)) })
    assert.equal(query('[role="alert"]'), null)
    await click('[data-session-row="h"] [data-action="stop"]')
    assert.equal(query('[role="alert"]').textContent, language.t('plusStopFailed'))
    assert.equal(sessions.length, 1); assert.ok(query('[data-device-row="a"]'))
    await click('[data-device-row="a"] input')
    await act(async () => { runInAction(() => { store.targets = store.targets.filter(t => t.key !== 'a') }); await tick() })
    await act(async () => { runInAction(() => { store.targets.push(targets[0]) }); await tick() })
    assert.equal(query('[data-device-row="a"] input').checked, false)
  } finally { await act(async () => root.unmount()); container.remove() }
})
