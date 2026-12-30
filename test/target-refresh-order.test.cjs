const assert = require('node:assert/strict')
const { test } = require('node:test')
const { autorun, observable, runInAction } = require('mobx')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

function load(file, imports, main) {
  const module = { exports: {} }
  const { code } = transformSync(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
    loader: file.endsWith('.tsx') ? 'tsx' : 'ts', format: 'cjs', jsx: 'automatic',
  })
  vm.runInNewContext(code, {
    module, exports: module.exports, main, setTimeout: () => 0,
    require(id) {
      if (Object.hasOwn(imports, id)) return imports[id]
      if (id === '../workspace') return load('src/renderer/main/workspace.ts', {})
      if (id.startsWith('@scrcpy-plus/utilities/') || ['mobx', 'react/jsx-runtime'].includes(id)) return require(id)
      throw new Error(`Unexpected import: ${id}`)
    },
  }, { filename: file })
  return module.exports
}

const target = (key) => ({ key, name: key, platform: 'harmony', ohosVersion: '6.0', sdkVersion: '20' })
const copy = (value) => JSON.parse(JSON.stringify(value))
const tick = () => new Promise(setImmediate)

// Real Store, MobX and toolbar click handler. Only IPC, persistence and UI
// widget boundaries are replaced; each request settles in an explicit order.
async function fixture({ initialize = true, saved = {}, readPanel, readHome, writeHome, failedRead } = {}) {
  const requests = [], writes = [], notifications = [], events = new Map()
  const main = {
    getDevices: () => new Promise((resolve, reject) => requests.push({ resolve: (targets, errors = []) => resolve({ targets, errors }), reject })),
    getMainStore: async key => {
      if (key === failedRead) throw Error('preference unavailable')
      if (key === 'homePreferences' && readHome) return readHome
      return key === 'panel' && readPanel ? readPanel : saved[key] || null
    },
    on: (name, handler) => events.set(name, handler),
  }
  const store = load('src/renderer/main/store/index.ts', {
    '../../lib/util': { setMainStore(name, value) {
      writes.push(['main', name, copy(value)])
      if (name === 'homePreferences') return writeHome?.()
    } },
    'share/renderer/store/BaseStore': class {},
    'share/renderer/lib/util': { setMemStore: (name, value) => writes.push(['mem', name, copy(value)]) },
    './settings': { Settings: class {} },
    './application': { Application: class {} },
    './process': { Process: class {} },
    './layout': { Layout: class {} },
  }, main).default
  await tick()
  assert.equal(requests.length, readPanel || readHome ? 0 : 1)
  if (initialize) {
    requests[0].resolve([target('initial')])
    await tick()
    assert.equal(store.ready, true)
    writes.length = 0
  }
  const manual = () => require('./helpers/target-picker.cjs')((file, imports) => load(file, imports, main), store, notifications).refresh()
  const event = () => events.get('changeTarget')()
  return { store, requests, writes, notifications, manual, event }
}

test('legacy, invalid and unreadable Home settings preserve a saved tool without writing defaults', async () => {
  for (const [value, failedRead] of [
    [undefined], ['home'], [{ layout: 'other', start: 'application' }],
    [{ layout: 'testing', start: 'home' }, 'homePreferences'],
  ]) {
    const saved = { panel: 'shell', homePreferences: value }
    const f = await fixture({ initialize: false, saved, failedRead })
    f.requests[0].resolve([target('available')])
    await tick()
    assert.equal(f.store.ready, true)
    assert.equal(f.store.panel, 'shell')
    assert.deepEqual(copy(f.store.homePreferences), { layout: 'daily', start: 'last' })
    assert.ok(!f.writes.some(([, key]) => key === 'homePreferences'))
  }
})

test('project and legacy mirror preferences restore independently and do not lease Android tools', async () => {
  const { isToolPage } = load('src/renderer/main/workspace.ts', {})
  for (const panel of ['projects', 'devices']) {
    const f = await fixture({ saved: { panel } })
    assert.equal(f.store.panel, panel)
    assert.equal(isToolPage(panel), false)
    f.store.selectPanel(panel === 'projects' ? 'devices' : 'projects')
    assert.deepEqual(f.writes, [['main', 'panel', panel === 'projects' ? 'devices' : 'projects']])
  }
})

test('startup applies the chosen page once and keeps the home layout independent of later navigation', async () => {
  for (const [start, expected] of [['home', 'home'], ['devices', 'devices'], ['last', 'application']]) {
    const homePreferences = { layout: 'testing', start }
    const f = await fixture({ initialize: false, saved: { panel: 'application', homePreferences } })
    f.requests[0].resolve([])
    await tick()
    assert.equal(f.store.panel, expected)
    assert.deepEqual(copy(f.store.homePreferences), homePreferences)
    assert.deepEqual(f.writes.filter(([, key]) => key === 'panel'), [['main', 'panel', expected]])
    f.store.selectPanel('settings')
    const refresh = f.event()
    f.requests[1].resolve([target('returning')])
    await refresh
    assert.equal(f.store.panel, 'settings')
    assert.ok(!f.writes.some(([, key]) => key === 'homePreferences'))
  }
})

test('a late Home preference read restores the layout without redirecting an early explicit navigation', async () => {
  const reply = Promise.withResolvers()
  const f = await fixture({ initialize: false, saved: { panel: 'shell' }, readHome: reply.promise })
  await f.store.saveHomePreferences({ layout: 'daily', start: 'devices' })
  assert.deepEqual(f.writes, [])
  f.store.selectPanel('settings')
  const preferences = { layout: 'testing', start: 'home' }
  reply.resolve(preferences)
  await tick()
  f.requests[0].resolve([])
  await tick()
  assert.equal(f.store.ready, true)
  assert.deepEqual(copy(f.store.homePreferences), preferences)
  assert.equal(f.store.panel, 'settings')
  assert.deepEqual(f.writes.filter(([, key]) => key === 'panel'), [['main', 'panel', 'settings']])
})

test('Home changes take effect only after a successful write and allow retry without leaving the current page', async () => {
  const reply = Promise.withResolvers()
  let attempts = 0
  const original = { layout: 'daily', start: 'last' }
  const next = { layout: 'testing', start: 'home' }
  const f = await fixture({ saved: { panel: 'files' }, writeHome: () => ++attempts === 1 ? reply.promise : undefined })
  assert.equal(f.store.homeSaving, false)
  assert.equal(f.store.homeSaveFailed, false)
  const pending = f.store.saveHomePreferences(next)
  assert.equal(f.store.homeSaving, true)
  assert.deepEqual(copy(f.store.homePreferences), original)
  await f.store.saveHomePreferences({ layout: 'testing', start: 'devices' })
  assert.equal(attempts, 1)
  reply.reject(Error('disk unavailable'))
  await pending
  assert.equal(f.store.homeSaving, false)
  assert.equal(f.store.homeSaveFailed, true)
  assert.deepEqual(copy(f.store.homePreferences), original)
  await f.store.saveHomePreferences(next)
  assert.equal(f.store.homeSaving, false)
  assert.equal(f.store.homeSaveFailed, false)
  assert.deepEqual(copy(f.store.homePreferences), next)
  assert.equal(f.store.panel, 'files')
  assert.deepEqual(f.writes, [['main', 'homePreferences', next], ['main', 'homePreferences', next]])
})

for (const failedRead of ['panel', 'target', 'overviewTarget', 'mirrorTarget']) {
  test(`an unavailable ${failedRead} does not block discovery or overwrite the unread preference`, async () => {
    const saved = { panel: 'settings', target: target('saved'), overviewTarget: target('saved'), mirrorTarget: target('saved') }
    const f = await fixture({ initialize: false, saved, failedRead })
    f.requests[0].resolve([target('first'), target('saved')])
    await tick()
    assert.equal(f.store.ready, true)
    assert.equal(f.store.panel, failedRead === 'panel' ? 'devices' : 'settings')
    const refresh = f.event()
    f.requests[1].resolve([target('new')])
    assert.equal(await refresh, true)
    assert.equal(f.store.targets[0].key, 'new')
    assert.ok(!f.writes.some(([, key]) => key === failedRead))
    f.store.selectPanel('overview')
    f.store.selectOverviewTarget('new')
    f.store.selectMirrorTarget('new')
    assert.ok(f.writes.some(([, key]) => key === failedRead))
  })
}

test('a failed mirror preference read cannot erase a legacy Android selection during migration', async () => {
  const saved = { target: { key: 'legacy', platform: 'android' } }
  const f = await fixture({ initialize: false, saved, failedRead: 'mirrorTarget' })
  f.requests[0].resolve([target('harmony'), saved.target])
  await tick()
  assert.equal(f.store.ready, true)
  assert.equal(f.store.mirrorTarget.key, 'legacy')
  assert.ok(!f.writes.some(([, key]) => key === 'target' || key === 'mirrorTarget'))
})

for (const staleFails of [false, true]) {
  for (const latestFails of [false, true]) {
    test(`late ${staleFails ? 'failure' : 'success'} cannot replace latest ${latestFails ? 'failure' : 'empty list'}`, async () => {
      const f = await fixture()
      const older = f.manual()
      const newer = f.event()
      if (latestFails) f.requests[2].reject(new Error('latest failed'))
      else f.requests[2].resolve([])
      await newer
      assert.equal(f.store.toolDevice, null)
      assert.equal(f.store.targetsError, latestFails)
      const writes = copy(f.writes)
      if (staleFails) f.requests[1].reject(new Error('obsolete failed'))
      else f.requests[1].resolve([target('obsolete')])
      await older
      assert.deepEqual(copy(f.store.targets), [])
      assert.equal(f.store.toolDevice, null)
      assert.equal(f.store.targetsError, latestFails)
      assert.deepEqual(f.writes, writes, 'obsolete results must not persist any state')
      assert.equal(f.notifications.length, 0, 'obsolete manual refresh must not notify')
    })
  }
}

test('older tracker failure cannot erase a newer successful manual refresh', async () => {
  const f = await fixture()
  const older = f.event()
  const newer = f.manual()
  f.requests[2].resolve([target('current')])
  await newer
  const writes = copy(f.writes)
  f.requests[1].reject(new Error('obsolete failed'))
  await older
  assert.deepEqual(copy(f.store.targets), [target('current')])
  assert.equal(f.store.toolDevice.key, 'current')
  assert.equal(f.store.targetsError, false)
  assert.deepEqual(f.writes, writes)
  assert.deepEqual(f.notifications.map(([, options]) => options.icon), ['success'])
})

test('superseded result is ignored even while the latest request is pending', async () => {
  const f = await fixture()
  const older = f.manual()
  const newer = f.manual()
  f.requests[1].resolve([target('obsolete')])
  await older
  assert.equal(f.store.toolDevice.key, 'initial')
  assert.equal(f.writes.length, 0)
  assert.equal(f.notifications.length, 0)
  f.requests[2].reject(new Error('latest failed'))
  await newer
  assert.equal(f.store.toolDevice, null)
  assert.equal(f.store.targetsError, true)
  assert.deepEqual(f.notifications.map(([, options]) => options.icon), ['error'])
  const retry = f.manual()
  f.requests[3].resolve([target('recovered')])
  await retry
  assert.equal(f.store.toolDevice.key, 'recovered')
  assert.equal(f.store.targetsError, false)
  assert.deepEqual(f.notifications.map(([, options]) => options.icon), ['error', 'success'])
})

test('an obsolete startup result cannot make a saved target routable while the tracker is pending', async () => {
  const saved = { key: 'saved', platform: 'android', state: 'ready' }
  const f = await fixture({ initialize: false, saved: { panel: 'shell', overviewTarget: saved } })
  const states = []
  const stop = autorun(() => states.push([f.store.ready, f.store.toolDevice?.key]))
  try {
    const tracker = f.event()
    f.requests[0].resolve([saved])
    await tick()
    assert.equal(f.store.ready, false)
    assert.equal(f.store.toolDevice, null)
    assert.equal(f.store.overviewTarget, null)
    assert.deepEqual(f.writes, [])

    const current = { key: 'current', platform: 'android', state: 'ready' }
    f.requests[1].resolve([current])
    assert.equal(await tracker, true)
    assert.deepEqual(states, [[false, undefined], [true, 'current']])
    assert.equal(f.store.panel, 'shell')
  } finally {
    stop()
  }
})

test('the latest tracker inventory finishes startup while the older request is unresolved', async () => {
  const saved = { key: 'saved', platform: 'android', state: 'ready' }
  const f = await fixture({ initialize: false, saved: { panel: 'shell', overviewTarget: saved } })
  const tracker = f.event()
  const updated = { ...saved, name: 'live device' }
  f.requests[1].resolve([target('first'), updated])
  assert.equal(await tracker, true)
  await tick()
  assert.equal(f.store.ready, true, 'obsolete startup IPC must not gate readiness')
  assert.deepEqual(copy(f.store.toolDevice), updated)
  const writes = copy(f.writes)

  f.requests[0].resolve([target('obsolete')])
  await tick()
  assert.deepEqual(copy(f.store.targets), [target('first'), updated])
  assert.deepEqual(f.writes, writes)
})

test('the latest startup failure shows an error and a retry can use the saved choices', async () => {
  const saved = { key: 'saved', platform: 'android', state: 'ready' }
  const harmony = target('harmony')
  const f = await fixture({
    initialize: false,
    saved: { panel: 'shell', target: harmony, mirrorTarget: saved, overviewTarget: saved },
  })
  const tracker = f.event()
  f.requests[1].reject(new Error('newest discovery failed'))
  assert.equal(await tracker, false)
  await tick()
  assert.equal(f.store.ready, true)
  assert.equal(f.store.targetsError, true)
  assert.equal(f.store.toolDevice, null)
  assert.equal(f.store.overviewTarget, null)
  assert.equal(f.store.mirrorTarget, null)
  assert.deepEqual(f.writes.filter(([, name]) => ['target', 'mirrorTarget', 'overviewTarget'].includes(name)), [])

  const retry = f.event()
  f.requests[2].resolve([target('first'), harmony, saved])
  assert.equal(await retry, true)
  assert.equal(f.store.targetsError, false)
  assert.equal(f.store.toolDevice.key, saved.key)
  assert.equal(f.store.mirrorTarget.key, saved.key)
  assert.equal(f.store.harmonyTarget.key, harmony.key)
  assert.equal(f.store.panel, 'shell')
})


test('a platformless saved HDC device is restored without conflating tools and mirror selection', async () => {
  const legacy = { key: 'old', name: 'Previous name', ohosVersion: '5.0', sdkVersion: '16' }
  const android = { key: 'android:phone', platform: 'android', name: 'Phone', state: 'ready' }
  const f = await fixture({ initialize: false, saved: { target: legacy, mirrorTarget: android } })
  f.requests[0].resolve([android, target('other'), target('old')])
  await tick()
  assert.equal(f.store.toolDevice.platform, 'harmony')
  assert.equal(f.store.toolDevice.name, 'old')
  assert.equal(f.store.toolDevice.ohosVersion, '6.0')
  f.store.selectOverviewTarget(android.key)
  assert.equal(f.store.toolDevice.key, android.key)
  assert.equal(f.store.harmonyTarget.key, 'old')
  f.store.selectHarmonyTarget('other')
  assert.equal(f.store.toolDevice.key, android.key)
  assert.equal(f.store.mirrorTarget.key, android.key)
  assert.ok(f.writes.some(([, key, value]) => key === 'target' && value.key === 'other'))
})

test('Harmony tools and mirroring keep independent selections and persist to separate keys', async () => {
  const f = await fixture({initialize:false})
  const devices=[{key:'a',platform:'android'}, {key:'h',platform:'harmony'}, {key:'h2',platform:'harmony'}, {key:'i',platform:'ios'}]
  f.requests[0].resolve(devices); await tick()
  assert.equal(f.store.harmonyTarget.key,'h'); assert.equal(f.store.toolDevice.key,'a'); assert.equal(f.store.mirrorTarget.key,'a')
  f.store.selectOverviewTarget('h'); f.store.selectPanel('shell'); f.store.selectMirrorTarget('i')
  assert.equal(f.store.toolDevice.key,'h'); assert.equal(f.store.panel,'shell')
  f.store.selectHarmonyTarget('h2'); assert.equal(f.store.mirrorTarget.key,'i')
  assert.ok(f.writes.some(([scope,key,value])=>scope==='main'&&key==='mirrorTarget'&&value?.key==='i'))
  assert.ok(f.writes.some(([scope,key,value])=>scope==='main'&&key==='target'&&value?.key==='h2'))
  const refresh=f.event(); f.requests[1].resolve(devices.map(d=>({...d,name:'updated'}))); await refresh
  assert.equal(f.store.toolDevice.key,'h2'); assert.equal(f.store.mirrorTarget.key,'i')
  const before=copy(f.writes); f.store.selectHarmonyTarget('a'); assert.equal(f.store.toolDevice.key,'h2'); assert.deepEqual(f.writes,before)
})
test('disconnecting the Harmony device never assigns an Android device to its tools', async () => {
  const f = await fixture({initialize:false})
  f.requests[0].resolve([{key:'a',platform:'android'},{key:'h',platform:'harmony'}]); await tick()
  const refresh=f.event();f.requests[1].resolve([{key:'a',platform:'android'}]);await refresh
  assert.equal(f.store.harmonyTarget,null);assert.equal(f.store.toolDevice.key,'a');assert.equal(f.store.mirrorTarget.key,'a')
  const next=f.event();f.requests[2].resolve([{key:'h',platform:'harmony'}]);await next
  assert.equal(f.store.toolDevice.key,'h');assert.equal(f.store.mirrorTarget.key,'h')
})
test('old shared Android selection migrates to mirroring and Harmony tools select an available Harmony device', async () => {
  const f = await fixture({initialize:false,saved:{target:{key:'a',platform:'android'}}})
  f.requests[0].resolve([{key:'h',platform:'harmony'},{key:'a',platform:'android'}]);await tick()
  assert.equal(f.store.toolDevice.key,'h');assert.equal(f.store.mirrorTarget.key,'a')
  assert.ok(f.writes.some(([scope,key,value])=>scope==='main'&&key==='mirrorTarget'&&value?.key==='a'))
  assert.ok(f.writes.some(([scope,key,value])=>scope==='main'&&key==='target'&&value===null))
})
test('saved independent choices are restored even when device discovery order changes', async () => {
  const f = await fixture({initialize:false,saved:{target:{key:'h2',platform:'harmony'},mirrorTarget:{key:'i',platform:'ios'}}})
  f.requests[0].resolve([{key:'h',platform:'harmony'},{key:'i',platform:'ios'},{key:'h2',platform:'harmony'}]);await tick()
  assert.equal(f.store.toolDevice.key,'h2');assert.equal(f.store.mirrorTarget.key,'i')
})

test('overview selects both platforms, routes tools to the selected device and preserves the Harmony setting', async () => {
  const f = await fixture({ initialize: false, saved: { panel: 'shell', overviewTarget: { key: 'a', platform: 'android' } } })
  const devices = [{key:'h',platform:'harmony'}, {key:'a',platform:'android'}, {key:'i',platform:'ios'}]
  f.requests[0].resolve(devices); await tick()
  assert.equal(f.store.overviewTarget.key, 'a')
  assert.equal(f.store.panel, 'shell')
  f.store.selectPanel('application'); assert.equal(f.store.panel, 'application'); assert.equal(f.store.toolDevice.key,'a')
  f.store.selectOverviewTarget('h'); f.store.selectPanel('shell')
  assert.equal(f.store.panel, 'shell'); assert.equal(f.store.toolDevice.key, 'h')
  f.store.selectOverviewTarget('a'); assert.equal(f.store.panel, 'shell')
  assert.equal(f.store.harmonyTarget.key, 'h')
  f.store.selectOverviewTarget('i'); assert.equal(f.store.overviewTarget.key, 'a')
  const request = f.store.refreshTargets(); f.requests[1].resolve(devices); await request
  assert.equal(f.store.overviewTarget.key, 'a')
})

test('USB iPhone overview selection survives restore and polling without changing the Harmony target',async()=>{
  const iphone={key:'ios:phone',platform:'ios',transport:'usb',state:'ready'}
  const f=await fixture({initialize:false,saved:{panel:'shell',overviewTarget:iphone,target:{key:'h',platform:'harmony'}}})
  const devices=[{key:'h',platform:'harmony'},iphone,{key:'ios:airplay-receiver',platform:'ios',transport:'receiver'}]
  f.requests[0].resolve(devices);await tick()
  assert.equal(f.store.overviewTarget.key,iphone.key);assert.equal(f.store.panel,'shell');assert.equal(f.store.toolDevice,null);assert.equal(f.store.harmonyTarget.key,'h')
  f.store.selectPanel('application');assert.equal(f.store.panel,'application')
  f.store.selectOverviewTarget('ios:airplay-receiver');assert.equal(f.store.overviewTarget.key,iphone.key)
  const request=f.store.refreshTargets();f.requests[1].resolve(devices.map(d=>({...d})));await request
  assert.equal(f.store.overviewTarget.key,iphone.key)
  const disconnected=f.store.refreshTargets();f.requests[2].resolve(devices.filter(d=>d!==iphone));await disconnected
  assert.equal(f.store.panel,'overview');assert.equal(f.store.overviewTarget.key,'h')
})

test('partial discovery preserves saved Android choices through fallback and refresh overlap', async () => {
  const android = { ...target('android:saved'), platform: 'android', transport: 'usb', state: 'ready' }
  const harmony = target('harmony-fallback')
  const f = await fixture({ initialize: false, saved: { target: harmony, overviewTarget: android, mirrorTarget: android } })
  const tracker = f.event()
  f.requests[1].resolve([harmony], ['android'])
  assert.equal(await tracker, true)
  assert.equal(f.store.ready, true)
  assert.equal(f.store.targetsError, false)
  assert.deepEqual(copy(f.store.discoveryErrors), ['android'])
  assert.equal(f.store.overviewTarget.key, harmony.key)
  assert.equal(f.store.mirrorTarget.key, harmony.key)
  assert.deepEqual(f.writes.filter(([, name]) => ['overviewTarget', 'mirrorTarget'].includes(name)), [])

  f.requests[0].resolve([harmony, android])
  await tick()
  assert.equal(f.store.overviewTarget.key, harmony.key)

  const failed = f.event()
  f.requests[2].reject(new Error('IPC unavailable'))
  assert.equal(await failed, false)
  assert.equal(f.store.targetsError, true)
  assert.equal(f.store.overviewTarget, null)
  assert.equal(f.store.mirrorTarget, null)
  assert.deepEqual(f.writes.filter(([, name]) => ['overviewTarget', 'mirrorTarget'].includes(name)), [])

  const refreshed = f.event()
  const live = { ...android, name: 'Live Android' }
  f.requests[3].resolve([harmony, live])
  assert.equal(await refreshed, true)
  assert.deepEqual(copy(f.store.overviewTarget), live)
  assert.deepEqual(copy(f.store.mirrorTarget), live)
  assert.deepEqual(copy(f.store.toolDevice), live)
})

test('runtime partial discovery preserves Harmony tools while healthy Android removal stays authoritative', async () => {
  const harmony = target('harmony-saved')
  const removed = { ...target('android:removed'), platform: 'android', state: 'ready' }
  const fallback = { ...target('android:fallback'), platform: 'android', state: 'ready' }
  const f = await fixture({ initialize: false, saved: { target: harmony, overviewTarget: removed, mirrorTarget: removed } })
  f.requests[0].resolve([harmony, removed, fallback])
  await tick()
  f.writes.length = 0

  const partial = f.event()
  f.requests[1].resolve([fallback], ['harmony'])
  assert.equal(await partial, true)
  assert.equal(f.store.harmonyTarget, null)
  assert.equal(f.store.overviewTarget.key, fallback.key)
  assert.equal(f.store.mirrorTarget.key, fallback.key)
  assert.deepEqual(f.writes.filter(([, name]) => name === 'target'), [])

  const retry = f.event()
  f.requests[2].resolve([harmony, removed, fallback], ['ios'])
  assert.equal(await retry, true)
  assert.equal(f.store.harmonyTarget.key, harmony.key)
  assert.equal(f.store.overviewTarget.key, fallback.key)
  assert.equal(f.store.mirrorTarget.key, fallback.key)
})

test('an explicit choice of the live fallback replaces pending overview and mirror preferences', async () => {
  const iphone = { ...target('ios:phone'), platform: 'ios', transport: 'usb', state: 'ready' }
  const fallback = target('harmony-fallback')
  const f = await fixture({ initialize: false, saved: { overviewTarget: iphone, mirrorTarget: iphone } })
  f.requests[0].resolve([fallback], ['ios'])
  await tick()
  assert.equal(f.store.overviewTarget.key, fallback.key)
  assert.equal(f.store.mirrorTarget.key, fallback.key)
  assert.deepEqual(f.writes.filter(([, name]) => ['overviewTarget', 'mirrorTarget'].includes(name)), [])

  f.store.selectOverviewTarget(fallback.key)
  f.store.selectMirrorTarget(fallback.key)
  const recovery = f.event()
  f.requests[1].resolve([iphone, fallback])
  assert.equal(await recovery, true)
  assert.equal(f.store.overviewTarget.key, fallback.key)
  assert.equal(f.store.mirrorTarget.key, fallback.key)
})

test('authoritative empty Android inventory retires a pending Android choice', async () => {
  const android = { ...target('android:saved'), platform: 'android', state: 'ready' }
  const fallback = target('harmony-fallback')
  const f = await fixture({ initialize: false, saved: { overviewTarget: android, mirrorTarget: android } })
  f.requests[0].resolve([fallback], ['android'])
  await tick()
  assert.deepEqual(f.writes.filter(([, name]) => ['overviewTarget', 'mirrorTarget'].includes(name)), [])

  const authority = f.event()
  f.requests[1].resolve([fallback], ['ios'])
  await authority
  assert.deepEqual(f.writes.filter(([, name]) => ['mirrorTarget', 'overviewTarget'].includes(name)), [
    ['main', 'mirrorTarget', fallback], ['main', 'overviewTarget', fallback],
  ])

  const reconnect = f.event()
  f.requests[2].resolve([android, fallback])
  await reconnect
  assert.equal(f.store.overviewTarget.key, fallback.key)
  assert.equal(f.store.mirrorTarget.key, fallback.key)
})

test('a legacy Android pick migrates to mirroring even when Android discovery fails', async () => {
  const android = { ...target('android:legacy'), platform: 'android', state: 'ready' }
  const fallback = target('harmony-fallback')
  const f = await fixture({ initialize: false, saved: { target: android } })
  f.requests[0].resolve([fallback], ['android'])
  await tick()
  assert.equal(f.store.mirrorTarget.key, fallback.key)
  assert.deepEqual(f.writes.filter(([, name]) => name === 'mirrorTarget'), [['main', 'mirrorTarget', android]])

  const recovery = f.event()
  f.requests[1].resolve([fallback, android])
  await recovery
  assert.equal(f.store.mirrorTarget.key, android.key)
  assert.equal(f.store.harmonyTarget.key, fallback.key)
})

test('polling keeps an active iPhone tool open while the same live fallback is still available', async () => {
  const android = { ...target('android:saved'), platform: 'android', state: 'ready' }
  const iphone = { ...target('ios:fallback'), platform: 'ios', transport: 'usb', state: 'ready' }
  const f = await fixture({ initialize: false, saved: { overviewTarget: android } })
  f.requests[0].resolve([iphone], ['android'])
  await tick()
  assert.equal(f.store.overviewTarget.key, iphone.key)
  f.store.selectPanel('shell')

  const next = f.event()
  f.requests[1].resolve([{ ...iphone, name: 'Updated phone' }], ['android'])
  await next
  assert.equal(f.store.overviewTarget.key, iphone.key)
  assert.equal(f.store.panel, 'shell')
})

test('the real picker can confirm its displayed fallback without a native select change', async (t) => {
  const android = { ...target('android:saved'), platform: 'android', state: 'ready' }
  const fallback = { ...target('harmony-fallback'), name: 'Backup Harmony phone' }
  const f = await fixture({ initialize: false, saved: { overviewTarget: android } })
  f.requests[0].resolve([fallback], ['android'])
  await tick()

  const { setup, load: loadRenderer, React } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const locale = observable.box('en-US')
  const Picker = loadRenderer('src/renderer/main/components/workspace/DeviceSwitcher.tsx', {
    '../../store': f.store,
    'common/util': { t: key => require('../src/common/langs/' + locale.get() + '.json')[key] },
    'share/renderer/lib/util': { notify() {} },
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const { act } = React
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(React.createElement(Picker)))
  const select = host.querySelector('select')
  assert.equal(select.value, fallback.key)
  assert.equal(select.selectedOptions[0].textContent, 'Backup Harmony phone')
  assert.equal(host.querySelector('label').htmlFor, select.id)

  const confirm = () => host.querySelector('[data-action="confirm-overview-device"]')
  assert.equal(confirm()?.textContent.trim(), 'Use selected device')
  await act(async () => runInAction(() => locale.set('zh-CN')))
  assert.equal(confirm().textContent.trim(), '使用所选设备')
  assert.equal(confirm().type, 'button')
  confirm().focus()
  await act(async () => confirm().click())
  assert.equal(confirm(), null)
  assert.equal(document.activeElement, select)
  assert.ok(f.writes.some(([, name, value]) => name === 'overviewTarget' && value.key === fallback.key))

  await act(async () => {
    const recovery = f.event()
    f.requests[1].resolve([android, fallback])
    await recovery
  })
  assert.equal(select.value, fallback.key)
  assert.equal(confirm(), null)
})

test('complete discovery rejection keeps resolved choices and the selected iPhone tool for retry', async () => {
  const harmony = target('harmony-saved')
  const iphone = { ...target('ios:phone'), platform: 'ios', transport: 'usb', state: 'ready' }
  const f = await fixture({
    initialize: false,
    saved: { panel: 'layout', target: harmony, overviewTarget: iphone, mirrorTarget: iphone },
  })
  f.requests[0].resolve([harmony, iphone])
  await tick()
  f.writes.length = 0

  const failure = f.event()
  f.requests[1].reject(new Error('IPC failed'))
  assert.equal(await failure, false)
  assert.equal(f.store.targetsError, true)
  assert.equal(f.store.toolDevice, null)
  assert.equal(f.store.overviewTarget, null)
  assert.equal(f.store.mirrorTarget, null)
  assert.equal(f.store.panel, 'layout')
  assert.deepEqual(f.writes.filter(([scope]) => scope === 'main'), [])

  const recovery = f.event()
  f.requests[2].resolve([target('fallback'), harmony, iphone])
  assert.equal(await recovery, true)
  assert.equal(f.store.overviewTarget.key, iphone.key)
  assert.equal(f.store.mirrorTarget.key, iphone.key)
  assert.equal(f.store.harmonyTarget.key, harmony.key)
  assert.equal(f.store.panel, 'layout')
})

for (const panel of ['settings', 'devices']) {
  test('startup keeps an explicit ' + panel + ' choice when the saved panel reply arrives late', async () => {
    let resolvePanel
    const readPanel = new Promise(resolve => { resolvePanel = resolve })
    const f = await fixture({ initialize: false, readPanel })
    f.store.selectPanel(panel)
    resolvePanel('shell')
    await tick()
    f.requests[0].resolve([])
    await tick()
    assert.equal(f.store.ready, true)
    assert.equal(f.store.panel, panel)
    assert.deepEqual(f.writes.filter(([, name]) => name === 'panel'), [['main', 'panel', panel]])
  })
}

for (const { description, startup, chosenPanel } of [
  { description: 'an active iPhone tool returns to Overview after confirmed removal' },
  { description: 'a restored iPhone tool returns to Overview after confirmed removal', startup: true },
  { description: 'a deliberate return to the same tool survives confirmed iPhone removal', chosenPanel: 'shell' },
  { description: 'a deliberate switch to another tool survives confirmed iPhone removal', chosenPanel: 'layout' },
]) {
  test('after an outage, ' + description, async () => {
    const harmony = target('harmony-phone')
    const iphone = { ...target('ios:phone'), platform: 'ios', transport: 'usb', state: 'ready' }
    const f = await fixture({
      initialize: false,
      saved: { panel: 'shell', target: harmony, overviewTarget: iphone },
    })
    if (startup) {
      f.requests[0].reject(new Error('Startup discovery unavailable'))
      await tick()
    } else {
      f.requests[0].resolve([harmony, iphone])
      await tick()
      const outage = f.event()
      f.requests.at(-1).reject(new Error('Discovery unavailable'))
      assert.equal(await outage, false)
    }
    assert.equal(f.store.panel, 'shell')
    assert.equal(f.store.overviewTarget, null)

    if (chosenPanel === 'shell') f.store.selectPanel(chosenPanel)
    if (!startup) {
      const partial = f.event()
      f.requests.at(-1).resolve([harmony], ['ios'])
      await partial
      assert.equal(f.store.overviewTarget.key, harmony.key)
      assert.equal(f.store.panel, 'shell')
    }

    if (chosenPanel === 'layout') f.store.selectPanel(chosenPanel)

    const definitive = f.event()
    f.requests.at(-1).resolve([harmony])
    assert.equal(await definitive, true)
    assert.equal(f.store.overviewTarget.key, harmony.key)
    assert.equal(f.store.panel, chosenPanel ?? 'overview')
    assert.deepEqual(f.writes.filter(([, key]) => key === 'panel').at(-1), [
      'main', 'panel', chosenPanel ?? 'overview',
    ])
  })
}

async function mountDeviceToolsApp(t, f) {
  const { setup, load: loadRenderer, React } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const { act } = React
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const desktopMounts = [], androidConnections = []
  const mocks = {
    './store': f.store,
    '../../store': f.store,
    '../lib/usePackageDrop': () => {},
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify() {} },
    './components/common/loading': { PanelLoading: () => null },
    './components/ios/IosDeviceTools': ({ deviceKey }) => React.createElement('div', { 'data-ios-tools': deviceKey }),
    './components/shell/Shell': () => {
      React.useEffect(() => { desktopMounts.push(f.store.toolDevice?.key) }, [])
      return React.createElement('div', { 'data-desktop-shell': true })
    },
  }
  for (const name of [
    'devices/Devices', 'application/Application',
    'process/Process', 'layout/Layout', 'webview/Webview', 'deviceLogs/DeviceLogs',
    'screenshot/Screenshot', 'settings/SettingsContent', 'ios/IosWdaTools', 'ios/IosWebTools',
  ]) mocks['./components/' + name] = () => null

  const DeviceSwitcher = loadRenderer(
    'src/renderer/main/components/workspace/DeviceSwitcher.tsx', mocks,
  ).default
  mocks['./components/overview/Overview'] = DeviceSwitcher
  const App = loadRenderer('src/renderer/main/App.tsx', mocks, {
    main: { selectAndroidTools: async key => { androidConnections.push(key) } },
  }).default
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(React.createElement(App)))

  return {
    host, desktopMounts, androidConnections,
    refresh: (targets, errors) => act(async () => {
      const refresh = f.event()
      f.requests.at(-1).resolve(targets, errors)
      await refresh
    }),
    fail: () => act(async () => {
      const refresh = f.event()
      f.requests.at(-1).reject(new Error('Discovery failed'))
      await refresh
    }),
    click: selector => act(async () => {
      const button = host.querySelector(selector)
      assert.ok(button, selector)
      button.click()
    }),
  }
}

const interruptedPhone = { ...target('ios:interrupted'), platform: 'ios', transport: 'usb', state: 'ready' }
const savedAndroid = { ...target('android:saved'), platform: 'android', state: 'ready' }
const alternateAndroid = { ...target('android:alternate'), platform: 'android', state: 'ready' }

test('the actual iPhone fallback owns Tools until discovery confirms its departure', async t => {
  const harmony = target('harmony-fallback')
  const f = await fixture({ initialize: false, saved: { panel: 'shell', target: harmony, overviewTarget: savedAndroid } })
  f.requests[0].resolve([interruptedPhone], ['android'])
  await tick()
  const view = await mountDeviceToolsApp(t, f)
  assert.ok(view.host.querySelector('[data-ios-tools]'))

  await view.fail()
  assert.equal(f.store.panel, 'shell')
  await view.refresh([savedAndroid, harmony], ['ios'])
  assert.equal(f.store.panel, 'shell')
  assert.equal(f.store.overviewTarget.key, savedAndroid.key)
  assert.deepEqual(view.desktopMounts, [])
  assert.deepEqual(view.androidConnections, [])
  assert.equal(f.requests.length, 3, 'the suspended view does not start discovery')

  await view.refresh([savedAndroid, harmony])
  assert.equal(f.store.panel, 'overview')
  assert.deepEqual(view.desktopMounts, [])
  assert.deepEqual(view.androidConnections, [])
})

for (const saved of [savedAndroid, interruptedPhone]) {
  test('an iOS backend outage restores the active iPhone when ' + saved.key + ' is saved', async t => {
    const f = await fixture({ initialize: false, saved: { panel: 'shell', overviewTarget: saved } })
    f.requests[0].resolve([interruptedPhone], saved === savedAndroid ? ['android'] : [])
    await tick()
    const view = await mountDeviceToolsApp(t, f)
    assert.equal(view.host.querySelector('[data-ios-tools]').dataset.iosTools, interruptedPhone.key)

    await view.refresh([savedAndroid], ['ios'])
    assert.equal(f.store.panel, 'shell')
    assert.equal(view.host.querySelector('#panel-shell [role="status"]')?.textContent, 'iosToolsDisconnected')
    assert.deepEqual(view.desktopMounts, [])
    assert.deepEqual(view.androidConnections, [])

    await view.refresh([savedAndroid, interruptedPhone])
    assert.equal(f.store.panel, 'shell')
    assert.equal(view.host.querySelector('[data-ios-tools]').dataset.iosTools, interruptedPhone.key)
    assert.deepEqual(view.desktopMounts, [])
    assert.deepEqual(view.androidConnections, [])
    assert.deepEqual(f.writes.filter(([, key]) => key === 'overviewTarget'), [])
  })
}


for (const override of [false, true]) {
  test(override
    ? 'the picker can replace the saved device after leaving resumed iPhone Tools'
    : 'confirmed departure from resumed iPhone Tools restores the saved Android', async t => {
    const harmony = target('harmony-first')
    const f = await fixture({
      initialize: false,
      saved: { panel: 'shell', target: harmony, overviewTarget: savedAndroid },
    })
    f.requests[0].resolve([interruptedPhone, harmony], ['android'])
    await tick()
    const view = await mountDeviceToolsApp(t, f)
    assert.equal(view.host.querySelector('[data-ios-tools]').dataset.iosTools, interruptedPhone.key)

    await view.fail()
    assert.equal(view.host.querySelector('#panel-shell [role="status"]')?.textContent, 'iosToolsDisconnected')
    const recovered = [harmony, savedAndroid, alternateAndroid, interruptedPhone]
    await view.refresh(recovered)
    await view.refresh(recovered)
    assert.equal(f.store.panel, 'shell')
    assert.equal(view.host.querySelector('[data-ios-tools]').dataset.iosTools, interruptedPhone.key)
    assert.deepEqual(view.androidConnections, [])
    assert.deepEqual(f.writes.filter(([, key]) => key === 'overviewTarget'), [])

    if (override) {
      await view.click('[data-navigation="overview"]')
      const picker = view.host.querySelector('#panel-overview select')
      assert.equal(picker.value, savedAndroid.key)
      await require('./helpers/workspace-renderer.cjs').React.act(async () => {
        picker.value = alternateAndroid.key
        picker.dispatchEvent(new window.Event('change', { bubbles: true }))
      })
      await view.click('[data-navigation="shell"]')
    }

    await view.refresh([harmony, savedAndroid, alternateAndroid])
    assert.equal(f.store.panel, override ? 'shell' : 'overview')
    assert.equal(f.store.overviewTarget.key, override ? alternateAndroid.key : savedAndroid.key)
    assert.deepEqual(view.androidConnections, override ? [alternateAndroid.key] : [])
    assert.deepEqual(f.writes.filter(([, key]) => key === 'overviewTarget'),
      override ? [['main', 'overviewTarget', alternateAndroid]] : [])
  })
}

for (const choice of ['confirm', 'select', 'panel']) {
  test('a deliberate ' + choice + ' can leave an interrupted iPhone tool', async t => {
    const f = await fixture({ initialize: false, saved: { panel: 'shell', overviewTarget: savedAndroid } })
    f.requests[0].resolve([interruptedPhone], ['android'])
    await tick()
    const view = await mountDeviceToolsApp(t, f)
    await view.refresh([savedAndroid, alternateAndroid], ['ios'])
    assert.deepEqual(view.desktopMounts, [])
    assert.deepEqual(view.androidConnections, [])

    if (choice === 'select') {
      const picker = view.host.querySelector('#panel-shell select')
      await require('./helpers/workspace-renderer.cjs').React.act(async () => {
        picker.value = alternateAndroid.key
        picker.dispatchEvent(new window.Event('change', { bubbles: true }))
      })
    } else {
      await view.click(choice === 'confirm' ? '[data-action="confirm-overview-device"]' : '[data-navigation="shell"]')
    }

    const next = choice === 'select' ? alternateAndroid.key : savedAndroid.key
    assert.equal(f.store.panel, 'shell')
    assert.deepEqual(view.desktopMounts, [next])
    assert.deepEqual(view.androidConnections, [next])
    await view.refresh([savedAndroid, alternateAndroid])
    assert.equal(f.store.panel, 'shell')
    assert.deepEqual(view.androidConnections, [next])
  })
}
