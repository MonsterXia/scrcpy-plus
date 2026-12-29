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
    ['Mi 10 Ultra', 'xiaomi'], ['Redmi Note 13', 'redmi'], ['POCO F6', 'poco'],
    ['SM-G998B', 'samsung'], ['Pixel 9', 'google'], ['nova 15', 'huawei'],
    ['Galaxy S24 Ultra', 'samsung'], ['Galaxy Z Fold6', 'samsung'], ['Pixel Fold', 'google'],
    ['荣耀 Magic 7', 'honor'], ['iQOO 13', 'iqoo'], ['OPPO Find X8', 'oppo'],
    ['OnePlus 12', 'oneplus'], ['moto g54', 'motorola'], ['Xperia 1 VI', 'sony'],
    ['ROG Phone 8', 'asus'], ['ＭＥＩＺＵ_21', 'meizu'], ['RMX3851', 'realme'],
    ['Reno12 Pro', 'oppo'], ['红魔 10 Pro', 'redmagic'], ['中兴 Axon 60', 'zte'],
    ['Nothing Phone (2)', 'nothing'], ['CMF Phone 1', 'cmf'], ['魅蓝 Note', 'meizu'],
    ['LG-H870', 'lg'], ['HMD Skyline', 'hmd'], ['Nokia 8', 'nokia'], ['联想 K12', 'lenovo'],
    ['Milan', undefined], ['Mixing desk', undefined], ['Nothing to see', undefined],
    ['RealMedia', undefined], ['Smartphone', undefined], ['Renovation', undefined],
    ['Office Pixel Counter', undefined], ['Pixel Counter', undefined], ['Galaxy Watcher', undefined], ['Unknown', undefined],
  ]) assert.equal(deviceBrand({ platform: 'android', name }), expected, name)
  for (const [device, expected] of [
    [{ brand: 'Xiaomi Communications Co., Ltd.', model: 'Redmi_Note_14_Pro' }, 'redmi'],
    [{ brand: 'vivo', name: 'iQOO Neo10' }, 'iqoo'],
    [{ brand: 'Guangdong OPPO Mobile Telecommunications Corp., Ltd.' }, 'oppo'],
    [{ brand: 'ASUSTeK Computer Inc.' }, 'asus'],
    [{ brand: 'LGE' }, 'lg'],
    [{ brand: 'HMD Global', model: 'Nokia_7_plus' }, 'nokia'],
    [{ brand: 'Android', model: 'Pixel_8_Pro' }, 'google'],
    [{ brand: 'Unknown', model: 'SM-S928B' }, 'samsung'],
    [{ brand: 'Generic', model: 'CPH2581' }, undefined],
    [{ brand: 'Unlisted maker', model: 'SM-G998B' }, 'samsung'],
    [{ name: 'Pixel-9', connectionId: 'Pixel-9' }, undefined],
    [{ name: 'Xiaomi-14', key: 'Xiaomi-14' }, undefined],
  ]) assert.equal(deviceBrand({ name: 'Fixture', ...device }), expected, JSON.stringify(device))
})

test('recognized devices render the corresponding offline logo or brand wordmark with an accessible name', async t => {
  const DeviceIcon = load('src/renderer/main/components/devices/DeviceIcon.tsx').default
  const icons = Object.values(require('simple-icons'))
  const brands = ['Apple', 'ASUS', 'Google', 'HONOR', 'HUAWEI', 'Motorola', 'OnePlus', 'OPPO', 'Samsung', 'Sony', 'vivo', 'Xiaomi',
    'Meizu', 'Lenovo', 'LG', 'Nokia', 'BlackBerry', 'HTC', 'Fairphone', 'Acer', 'Panasonic', 'Fujitsu', 'Kyocera', 'Razer']
  const words = ['Redmi', 'POCO', 'iQOO', 'realme', 'ZTE', 'nubia', 'REDMAGIC', 'Nothing', 'TCL', 'SHARP',
    'Black Shark', 'HMD', 'CMF', 'Alcatel', 'Infinix', 'TECNO', 'itel', 'Smartisan', 'Coolpad', 'LeEco',
    'Gionee', 'Hisense', 'Ulefone', 'Blackview', 'Unihertz', 'DOOGEE', 'OUKITEL']
  const all = [...brands, ...words]
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(all.map(brand => React.createElement(DeviceIcon, {
    key: brand,
    device: { brand, platform: brand === 'Apple' ? 'ios' : 'android', name: '测试设备' },
  }))))
  assert.deepEqual(Array.from(container.children, icon => icon.dataset.brand), all.map(brand => brand.toLowerCase().replaceAll(' ', '')))
  for (const [index, icon] of Array.from(container.children).entries()) {
    const brand = all[index]
    assert.equal(icon.getAttribute('aria-label'), brand)
    assert.equal(icon.getAttribute('role'), 'img')
    assert.equal(icon.querySelector('.icon-phone, img'), null)
    if (words.includes(brand)) {
      assert.equal(icon.textContent, brand)
      assert.equal(icon.querySelector('svg'), null)
    } else {
      assert.equal(icon.querySelector('svg path').getAttribute('d'), icons.find(i => i.slug === icon.dataset.brand).path, brand)
    }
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
  const labels = () => Array.from(container.querySelectorAll('[data-brand]'), icon => icon.getAttribute('aria-label'))
  assert.equal(container.querySelectorAll('.icon-phone').length, 5)
  assert.deepEqual(labels(), ['Samsung'])
  await act(async () => runInAction(() => {
    store.targets[0].state = 'offline'
    store.targets[1].state = 'ready'
  }))
  assert.deepEqual(labels(), ['Google'])
})

test('a batch start preserves a blocked selection through refresh and only starts it on explicit retry', async t => {
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  const targets = ['free', 'busy', 'running'].map(key => ({ key, platform: 'android', name: key, state: 'ready' }))
  const store = observable({ targets, discoveryErrors: [], panel: 'devices', refreshTargets: async () => {} })
  const started = []
  let sessions = []
  const main = {
    getMirrorSessions: async () => sessions.slice(),
    getMirrorLayout: async () => 'independent',
    showScreencast: async key => started.push(key),
  }
  const Devices = load('src/renderer/main/components/devices/Devices.tsx', {
    '../../store': store, 'common/util': language,
  }, { main }).default
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  const query = selector => container.querySelector(selector)
  const click = selector => act(async () => { query(selector).click(); await tick() })
  await act(async () => root.render(React.createElement(Devices)))
  for (const { key } of targets) await click(`[data-device-row="${key}"] input`)
  sessions = [
    { id: 'b', deviceKey: 'busy', name: 'busy', platform: 'android', state: 'stopping' },
    { id: 'r', deviceKey: 'running', name: 'running', platform: 'android', state: 'running' },
  ]
  await click('[data-action="start-selected"]')
  assert.deepEqual(started, ['free'])
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    assert.equal(query('[data-session-row="busy"] [role="alert"]')?.textContent, language.t('plusDeviceStartBlocked'))
    assert.ok(container.textContent.includes(language.t('plusLayoutScope', { count: 1 })))
    assert.equal(query('[data-layout="merged"]').disabled, false)
  }
  sessions = [{ ...sessions[0], state: 'error', cleanupOnly: true }]
  await click('[data-action="refresh-devices"]')
  assert.equal(query('[data-session-row="busy"] [data-action="retry"]'), null)
  assert.equal(query('[data-session-row="busy"] [data-action="focus"]').disabled, true)
  assert.equal(query('[data-session-row="busy"] [data-action="stop"]').disabled, false)
  assert.equal(query('[data-layout="merged"]').disabled, true)
  assert.ok(container.textContent.includes(language.t('plusLayoutScope', { count: 0 })))
  sessions = []
  await click('[data-action="refresh-devices"]')
  assert.equal(query('[data-device-row="free"] input').checked, false)
  assert.equal(query('[data-device-row="running"] input').checked, false)
  assert.equal(query('[data-device-row="busy"] input').checked, true)
  assert.equal(query('[data-device-row="busy"] [role="alert"]').textContent, language.t('plusDeviceStartBlocked'))
  assert.deepEqual(started, ['free'])
  await click('[data-action="start-selected"]')
  assert.deepEqual(started, ['free', 'busy'])
  assert.equal(query('[data-device-row="busy"] input').checked, false)
  assert.equal(query('[data-device-row="busy"] [role="alert"]'), null)
})

test('recording cannot restart a cleanup-only window but can retry a connection error', async t => {
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  language.i18n.locale('en-US')
  const calls = []
  const main = {
    showScreencast: async key => calls.push(key),
    getMainStore: async () => [],
    phoneWorkflow: async request => { calls.push(request.command); return {} },
  }
  const Panel = load('src/renderer/main/components/devices/AutomationPanel.tsx', {
    'common/util': language,
  }, { main, getComputedStyle }).default
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  const device = { key: 'android:fixture', name: 'Fixture', platform: 'android', state: 'ready' }
  const record = async cleanupOnly => {
    await act(async () => root.render(React.createElement(Panel, {
      active: true, initial: [device.key], targets: [device], setBusy() {},
      sessions: [{ id: 'window', deviceKey: device.key, state: 'error', cleanupOnly }],
    })))
    await act(async () => container.querySelector('[data-action="flow-record"]').click())
  }
  await record(true)
  assert.equal(container.querySelector('[role="alert"]').textContent, language.t('plusDeviceStartBlocked'))
  await act(async () => language.i18n.locale('zh-CN'))
  assert.equal(container.querySelector('[role="alert"]').textContent, language.t('plusDeviceStartBlocked'))
  assert.deepEqual(calls, [])
  await record(undefined)
  assert.deepEqual(calls, [device.key, 'record'])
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
  const store = observable({ targets, toolDevice: { key: 'h' }, discoveryErrors: [], panel: 'devices', refreshTargets: async () => {} })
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
    if (name === 'Locked') {
      assert.ok(row.querySelector('.icon-phone[aria-hidden="true"]'), selector)
      assert.equal(row.querySelector('[data-brand]'), null)
    } else {
      assert.ok(row.querySelector('[data-brand] svg path'), selector)
      assert.equal(row.querySelector('.icon-phone'), null)
    }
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
    assert.equal(query('[data-device-row="a"] [data-brand]').getAttribute('aria-label'), 'Xiaomi')
    assert.equal(query('[data-device-row="iphone"] [data-brand]').getAttribute('aria-label'), 'Apple')
    checkIdentity('[data-device-row="locked"]', 'Locked', 'Android')
    assert.equal(query('[data-device-row="locked"] input').disabled, true)
    assert.equal(query('[data-device-row="iphone"] input').disabled, false)
    assert.equal(query('[data-action="start-selected"]').disabled, true)
    await click('[data-device-row="a"] input')
    await click('[data-device-row="h"] input')
    for (const locale of ['en-US', 'zh-CN']) {
      await act(async () => language.i18n.locale(locale))
      checkIdentity('[data-device-row="h"]', '华为 Mate 70', 'HarmonyOS · USB')
      assert.equal(query('[data-device-row="h"] [data-brand]').getAttribute('aria-label'), 'HUAWEI')
      const checkbox = query('[data-device-row="h"] input')
      assert.equal(checkbox.getAttribute('aria-label'), locale === 'zh-CN' ? '选择 华为 Mate 70' : 'Select 华为 Mate 70')
      assert.equal(checkbox.checked, true)
    }
    await click('[data-action="start-selected"]')
    assert.deepEqual(started, ['a', 'h'])
    assert.equal(store.toolDevice.key, 'h')
    checkIdentity('[data-session-row="a"]', 'Mi 10 Ultra', 'Android')
    assert.equal(query('[data-session-row="a"] [data-brand]').getAttribute('aria-label'), 'Xiaomi')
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

async function checkpointPlatforms(t, keys) {
  let columns
  const { CheckpointResults } = load('src/renderer/main/components/devices/CheckpointResults.tsx', {
    'common/util': { t: key => key },
    './CompareScreens': { Results: ({ selected }) => { columns = selected; return null } },
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  const frames = keys.map(device => ({ device, shot: { status: 'missed' } }))
  await act(async () => root.render(React.createElement(CheckpointResults, {
    result: { runId: 1, index: 1, frames }, targets: [], discard() {},
  })))
  await act(async () => container.querySelector('[data-action="flow-compare"]').click())
  assert.deepEqual(Array.from(columns, column => column.deviceKey), keys)
  return Array.from(columns, column => column.platform)
}

test('checkpoint comparisons retain platform labels when the devices leave discovery', async t => {
  const platforms = await checkpointPlatforms(t, ['android:phone', 'ios:01234567', '192.0.2.1:5555'])
  assert.deepEqual(platforms, ['android', 'ios', 'harmony'])
})

test('checkpoint comparisons treat bare android and ios keys as HarmonyOS devices', async t => {
  const platforms = await checkpointPlatforms(t, ['android', 'ios'])
  assert.deepEqual(platforms, ['harmony', 'harmony'])
})

test('checkpoint comparisons keep the selected devices in run order when switching steps', async t => {
  const keys = ['android:first', 'ios:second', 'third', 'android:fourth']
  const groups = [1, 3].map(index => ({
    runId: 17, index, frames: keys.map((device, i) => ({
      device, shot: { status: (index === 1 ? ['missed', 'failed', 'timeout', 'platform'] :
        ['timeout', 'platform', 'cancelled', 'unavailable'])[i] },
    })),
  }))
  let result
  const { CheckpointResults } = load('src/renderer/main/components/devices/CheckpointResults.tsx', {
    'common/util': { t: key => key },
    './CompareScreens': { Results: ({ selected, checkpoint }) => {
      result = {
        step: checkpoint.index,
        devices: Array.from(selected, column => column.deviceKey),
        states: Array.from(checkpoint.shots, shot => shot.status),
      }
      return null
    } },
  })
  function Harness() {
    const [index, choose] = React.useState(1)
    return React.createElement(CheckpointResults, {
      result: groups.find(group => group.index === index), navigation: { groups, choose },
      targets: [], discard: assert.fail,
    })
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(React.createElement(Harness)))
  const inputs = container.querySelectorAll('input[type="checkbox"]')
  assert.ok(inputs[3].disabled)
  await act(async () => inputs[1].click())
  await act(async () => inputs[3].click())
  await act(async () => container.querySelector('[data-action="flow-compare"]').click())
  const devices = [keys[0], keys[2], keys[3]]
  assert.deepEqual(result, { step: 1, devices, states: ['missed', 'timeout', 'platform'] })
  const picker = container.querySelector('[data-flow="checkpoint-group"]')
  await act(async () => {
    picker.value = '3'
    picker.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.deepEqual(result, { step: 3, devices, states: ['timeout', 'cancelled', 'unavailable'] })
})
