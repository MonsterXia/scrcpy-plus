// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./helpers/load-automation.cjs')
const { createMirrorStartup } = load('src/main/window/mirrorStartup.ts')
const { startupStatus } = load('src/common/mirrorStartup.ts')
const pixel = { key: 'android:pixel', name: 'Fixture', connectionId: 'pixel', platform: 'android',
  state: 'ready', transport: 'usb', androidUsbSource: 'adb', androidAttachment: 1 }
const iphone = { key: 'ios:12345678', connectionId: '12345678', connectionGeneration: 1,
  name: 'Fixture', platform: 'ios', state: 'ready', transport: 'usb' }
const harmony = { key: 'test-hdc', connectionId: 'test-hdc', connectionGeneration: 1,
  name: 'Fixture', platform: 'harmony', state: 'ready' }
const devices = [pixel, iphone, harmony]
const id = device => device.platform + '/' + device.key
const group = { name: 'Desk', ids: devices.map(id), layout: 'merged' }
const single = { enabled: true, ids: [id(pixel)], layout: 'independent' }
const groupId = '12345678-9abc-4def-abcd-123456789abc'
const linked = { ...group, id: groupId }
const batch = { enabled: true, groupId, ids: group.ids, layout: 'merged' }

function setup(saved, groups = [linked]) {
  let targets = [], serial = 0
  const log = [], sessions = []
  const prefs = { rule: saved, mirrorGroups: groups }
  const ops = {
    store: {
      getForUpdate(key) { assert.equal(key, 'rule'); return prefs[key] },
      set(key, value) { assert.equal(key, 'rule'); prefs[key] = structuredClone(value) },
    },
    groups: {
      getForUpdate(key) { assert.equal(key, 'mirrorGroups'); return prefs[key] },
      set(key, value) { assert.equal(key, 'mirrorGroups'); prefs[key] = structuredClone(value) },
    },
    current: key => targets.find(item => item.key === key),
    sessions: () => sessions,
    verifyIos: async () => 'ready',
    async start(key) {
      log.push(['start', key])
      const target = ops.current(key)
      sessions.push({ deviceKey: key, platform: target.platform, state: 'running', id: 'session-' + ++serial })
    },
    layout: (layout, keys) => log.push([layout, keys]),
  }
  const api = createMirrorStartup(ops)
  return { ops, log, prefs, sessions, ...api, read: () => api.request({ action: 'read' }),
    scan(rows = devices, errors = []) { targets = rows; return api.discovered({ targets, errors }) } }
}

test('off by default, only a deliberate save enables the next process, old snapshots cannot edit the rule', async () => {
  const f = setup()
  await f.scan()
  assert.equal(f.read().phase, 'off')
  assert.equal(f.prefs.rule, undefined)
  for (const bad of [null, {}, { action: 'enable' }, { action: 'save', device: pixel.key },
    { action: 'save', device: id(pixel), group }, { action: 'save', device: 'android/android:missing' }]) {
    assert.throws(() => f.request(bad))
  }
  const saved = f.request({ action: 'save', device: id(pixel), name: 'private', record: true, script: 'private' })
  assert.equal(saved.phase, 'next')
  saved.rule.ids[0] = id(iphone)
  await f.scan()
  assert.deepEqual(f.prefs.rule, single)
  assert.deepEqual(f.read().rule, single)
  assert.deepEqual(f.log, [])
  const g = setup(f.prefs.rule)
  await g.scan()
  assert.deepEqual(g.log, [['start', pixel.key]])
})

test('damaged or mixed stored rules never select a default target and can be removed', async () => {
  for (const bad of [true, 'pixel', {}, { ...single, enabled: 1 }, { ...single, ids: group.ids },
    { ...single, layout: 'merged' }, { ...batch, groupId: group.name }, { ...batch, ids: [] },
    { ...batch, ids: [id(pixel), id(pixel)] }, { ...single, ids: ['android/android:wireless:192.0.2.1'] }]) {
    const f = setup(bad)
    await f.scan()
    assert.equal(f.read().phase, 'invalid')
    assert.deepEqual(f.log, [])
    assert.equal(f.request({ action: 'delete' }).phase, 'off')
    assert.equal(f.prefs.rule, null)
  }
})

test('confirmed identity and authorization are required both when choosing and when starting', async () => {
  const other = { ...pixel, key: 'android:other', connectionId: 'other' }
  const cases = [
    [[other], 'missing'], [[pixel, pixel], 'ambiguous'], [[{ ...pixel, ambiguousIdentity: true }], 'ambiguous'],
    [[{ ...pixel, transientIdentity: true }], 'transient'], [[{ ...pixel, transport: 'network' }], 'transient'],
    [[{ ...pixel, connectionId: 'other' }], 'transient'], [[{ ...pixel, state: 'unauthorized' }], 'unauthorized'],
    [[{ ...pixel, androidUsbSource: 'direct' }], 'unauthorized'], [[{ ...pixel, androidAttachment: 0 }], 'unavailable'],
    [[{ ...pixel, state: 'offline' }], 'unavailable'], [[pixel], 'unavailable', ['android']],
  ]
  const f = setup(single)
  for (const [rows, reason, errors] of cases) {
    await f.scan(rows, errors)
    assert.equal(f.read().members[0].status, reason)
    assert.throws(() => f.request({ action: 'save', device: id(pixel) }))
    assert.throws(() => f.request({ action: 'save', group: linked }))
  }
  assert.deepEqual(f.log, [])
  for (const device of [iphone, harmony]) {
    assert.equal(startupStatus(id(device), [{ ...device, connectionGeneration: undefined }], []), 'unavailable')
    assert.equal(startupStatus(id(device), [{ ...device, state: 'unauthorized' }], []), 'unauthorized')
  }
  await f.scan([other, pixel], ['ios'])
  assert.deepEqual(f.log, [['start', pixel.key]])
})

test('linking an existing group preserves presets, workflows and unrelated rows without storing private fields', async () => {
  const rows = [{ ...group, presets: [{ name: 'Grid', ids: group.ids, layout: 'grid' }], note: 'keep' }, null]
  const f = setup(undefined, rows)
  await f.scan()
  await assert.rejects(async () => f.request({ action: 'save', group: linked }))
  await assert.rejects(async () => f.request({ action: 'save', group: { ...group, layout: 'independent' } }))
  await assert.rejects(async () => f.request({ action: 'save', group: { ...group, ids: group.ids.toReversed() } }))
  await f.request({ action: 'save', group })
  const uuid = f.prefs.rule.groupId
  assert.match(uuid, /^[\da-f-]{36}$/)
  assert.deepEqual(f.prefs.mirrorGroups, [{ ...rows[0], id: uuid }, null])
  assert.deepEqual(f.prefs.rule, { ...batch, groupId: uuid })
  assert.deepEqual(f.log, [])
  const g = setup(batch)
  await g.scan([])
  g.prefs.mirrorGroups = [{ ...linked, name: 'Renamed' }]
  await g.scan(devices.toReversed())
  assert.deepEqual(g.log, [...devices.map(item => ['start', item.key]), ['merged', devices.map(item => item.key)]])
})

test('a deleted, recreated, ambiguous, reordered or modified group cannot redirect a saved rule', async () => {
  for (const groups of [[], [group], [{ ...linked, ids: group.ids.toReversed() }], [{ ...linked, layout: 'independent' }],
    [linked, { ...linked, name: 'Duplicate' }], [linked, group]]) {
    const f = setup(batch, groups)
    await f.scan()
    assert.equal(f.read().phase, 'changed')
    f.prefs.mirrorGroups = [linked]
    await f.scan()
    assert.deepEqual(f.log, [])
  }
})

test('wait for late members, consume before awaiting, report partial failure and never restart a stopped window', async () => {
  const f = setup(batch)
  await f.scan([pixel])
  await f.scan([iphone, pixel])
  assert.deepEqual(f.log, [])
  assert.deepEqual(f.read().members.map(item => item.status), ['ready', 'ready', 'missing'])
  const gate = Promise.withResolvers()
  const start = f.ops.start
  f.ops.start = async key => {
    if (key === iphone.key) { f.log.push(['reject', key]); throw Error('private diagnostic') }
    await start(key)
    await gate.promise
  }
  const pending = f.scan(devices.toReversed())
  await new Promise(setImmediate)
  await f.scan()
  assert.equal(f.read().phase, 'starting')
  assert.equal(f.log.length, 3)
  gate.resolve()
  await pending
  assert.deepEqual(f.log, [['start', pixel.key], ['reject', iphone.key], ['start', harmony.key],
    ['merged', [pixel.key, harmony.key]]])
  assert.deepEqual(f.read().members.map(item => item.status), ['started', 'failed', 'started'])
  f.sessions.shift()
  f.sessions[0].state = 'error'
  await f.scan([])
  await f.scan()
  assert.deepEqual(f.read().members.map(item => item.status), ['stopped', 'failed', 'failed'])
  assert.equal(f.log.length, 4)
  assert.doesNotMatch(JSON.stringify(f.read()), /private diagnostic/)
})

test('a manual open and close between scans, or an existing session, excludes that member for the entire round', async () => {
  const f = setup(batch)
  f.sessions.push({ deviceKey: iphone.key, platform: 'ios', id: 'kept', state: 'running' })
  await f.scan([pixel, iphone])
  f.manual(pixel.key)
  f.sessions.pop()
  await f.scan()
  assert.deepEqual(f.log, [['start', harmony.key], ['merged', [harmony.key]]])
  assert.deepEqual(f.read().members.map(item => item.status), ['occupied', 'occupied', 'started'])
  const g = setup(batch)
  g.ops.hasMerged = () => true
  await g.scan()
  g.ops.hasMerged = () => false
  await g.scan()
  assert.ok(g.read().members.every(member => member.status === 'occupied'))
  assert.deepEqual(g.log, [])
})

test('layout never absorbs a replacement window or overrides a newer layout or disabled rule', async () => {
  for (const action of ['replace', 'disable', 'merged', 'dispose', 'fail']) {
    const f = setup(batch)
    const gate = Promise.withResolvers()
    const start = f.ops.start
    f.ops.start = async key => { await start(key); await gate.promise }
    const pending = f.scan()
    await new Promise(setImmediate)
    if (action === 'replace') f.sessions[0].id = 'replacement'
    if (action === 'disable') f.request({ action: 'disable' })
    if (action === 'merged') f.ops.hasMerged = () => true
    if (action === 'dispose') f.dispose()
    if (action === 'fail') f.ops.layout = () => { throw Error('failed') }
    gate.resolve()
    await pending
    if (action === 'replace') assert.deepEqual(f.log.at(-1), ['merged', [iphone.key, harmony.key]])
    else assert.equal(f.log.length, 3)
    if (action === 'disable') assert.equal(f.read().phase, 'disabled')
    if (action === 'fail' || action === 'merged') assert.equal(f.read().layoutFailed, true)
  }
})

test('disable, delete and replacement cancel a pending round, and write errors do not acknowledge a change', async () => {
  for (const action of ['disable', 'delete', 'save']) {
    const f = setup(batch)
    await f.scan([pixel])
    f.request(action === 'save' ? { action, device: id(pixel) } : { action })
    await f.scan()
    assert.deepEqual(f.log, [])
    const g = setup(f.prefs.rule)
    await g.scan()
    assert.deepEqual(g.log, action === 'save' ? [['start', pixel.key]] : [])
    assert.equal(g.read().phase, action === 'disable' ? 'disabled' : action === 'delete' ? 'off' : 'attempted')
  }
  const f = setup()
  await f.scan()
  f.ops.store.set = () => { throw Error('disk') }
  assert.throws(() => f.request({ action: 'save', device: id(pixel) }))
  assert.equal(f.read().phase, 'off')
  f.dispose()
  assert.throws(() => f.read())
})

test('only desktop discovery triggers a rule, manual opening and stop are observed, and shutdown retires it', async t => {
  const handlers = {}, events = []
  let result = { mode: 'confirmed', wda: 'confirmed' }
  let current = true
  let quit
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on(_, fn) { quit = fn }, quit() {} } },
    'share/main/lib/util': { handleEvent(name, fn) { handlers[name] = fn } },
    '../ios-provisioning': { disposeIosSetup() {}, inspectIosServices: async () => result },
    '../hdc': { deviceEvents: new EventEmitter(), getHarmonyTargetSnapshot: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [iphone], isCurrentIos: async () => current },
    './android': { discoverAndroid: async () => ({ targets: [pixel] }) },
    '../../window/nativeMirror': { nativeMirrors: {
      list: () => [{ platform: 'android', deviceKey: pixel.key, id: 'test' }],
      start: async (...args) => { if (args[0].platform === 'ios') events.push(args) },
      stop: async () => {}, reconcileAndroid: async () => {}, reconcileIos() {}, dispose() {},
    } },
    '../../window/screencast': { listSessions: () => [], closeSession: () => false, dispose() {} },
  })
  api.init(undefined, undefined, {
    async discovered(inventory) { events.push(inventory.targets[0]) },
    manual(key) { events.push(key) },
    dispose() { events.push('dispose') },
  })
  t.after(() => { quit({ preventDefault() {} }); assert.equal(events.at(-1), 'dispose') })
  await api.getDevices()
  assert.deepEqual(events, [])
  await handlers.getDevices()
  await api.startSelected(pixel.key)
  await handlers.stopMirrorSession('test')
  assert.deepEqual(events, [pixel, pixel.key, pixel.key])
  assert.equal(await api.verifyStartupIos(iphone), 'ready')
  result = { mode: 'unchecked', wda: 'confirmed' }
  assert.equal(await api.verifyStartupIos(iphone), 'unauthorized')
  result = { mode: 'trustRequired', wda: 'confirmed' }
  assert.equal(await api.verifyStartupIos(iphone), 'unauthorized')
  result = { mode: 'confirmed', wda: 'wdaInUse' }
  assert.equal(await api.verifyStartupIos(iphone), 'wdaUnavailable')
  current = false
  assert.equal(await api.verifyStartupIos(iphone), 'unavailable')
  current = true
  await api.startSelected(iphone.key, true)
  assert.deepEqual(events.at(-1), [iphone, true, true, true])
})

test('automatic WDA reads and session claims stay on the verified USB generation', async () => {
  const connections = []
  const { IosMirror } = load('src/main/lib/devices/ios.ts', {
    './ios-usbmux': { async connectIos(udid, port, _signal, generation) {
      connections.push([udid, port, generation])
      throw Error('simulated unplug')
    } },
  })
  assert.throws(() => new IosMirror({ ...iphone, connectionGeneration: undefined }, true))
  const { client } = new IosMirror(iphone, true)
  await assert.rejects(client.request('GET', '/status'), /simulated unplug/)
  await assert.rejects(client.request('POST', '/session'), /simulated unplug/)
  await assert.rejects(client.request('GET', '/session/test/rotation'), /simulated unplug/)
  await assert.rejects(client.request('POST', '/session', {}, undefined, 100, undefined, 2), /USB connection changed/)
  assert.deepEqual(connections, Array(3).fill([iphone.connectionId, 8100, 1]))
})

test('unreadable startup files never claim to be off or arm after recovery', async () => {
  const f = setup(single)
  const read = f.ops.store.getForUpdate
  f.ops.store.getForUpdate = () => { throw Error('unreadable') }
  const app = createMirrorStartup(f.ops)
  assert.throws(() => app.request({ action: 'read' }))
  f.ops.store.getForUpdate = read
  await f.scan([])
  await app.discovered({ targets: devices, errors: [] })
  assert.equal(app.request({ action: 'read' }).phase, 'next')
  assert.equal(app.request({ action: 'disable' }).phase, 'disabled')
  assert.equal(f.prefs.rule.enabled, false)
  assert.deepEqual(f.log, [])
})

test('readable iPhone metadata never proves trust or WDA readiness when saving or starting', async () => {
  const f = setup(batch)
  for (const reason of ['unauthorized', 'unavailable', 'wdaUnavailable']) {
    f.ops.verifyIos = async () => reason
    await f.scan()
    assert.equal(f.read().members[1].status, reason)
    await assert.rejects(f.request({ action: 'save', device: id(iphone) }))
    await assert.rejects(f.request({ action: 'save', group: linked }))
    assert.deepEqual(f.log, [])
  }
  f.ops.verifyIos = async () => { throw Error('read failed') }
  await f.scan()
  assert.deepEqual(f.log, [])
  f.ops.verifyIos = async () => 'ready'
  await f.scan()
  assert.equal(f.log.length, 4)
})

test('a second iPhone cannot hide a change to the first generation during a slow verification', async () => {
  const second = { ...iphone, key: 'ios:87654321', connectionId: '87654321' }
  const ids = [id(iphone), id(second)]
  const f = setup({ ...batch, ids }, [{ ...linked, ids }])
  const gate = Promise.withResolvers()
  f.ops.verifyIos = async target => target === second ? gate.promise : 'ready'
  const discovery = f.scan([iphone, second])
  await new Promise(setImmediate)
  await f.scan([{ ...iphone, connectionGeneration: 2 }, second])
  gate.resolve('ready')
  await discovery
  assert.deepEqual(f.log, [])
  assert.equal(f.read().members[0].status, 'unavailable')
})

test('late iOS checks cannot outrun disconnect, duplicate scans, navigation, disable or group changes', async () => {
  for (const action of ['changed', 'disable', 'disconnect', 'navigation', 'superseded', 'dispose']) {
    const f = setup(batch)
    const gate = Promise.withResolvers()
    let count = 0
    f.ops.verifyIos = async () => { count++; return gate.promise }
    const controller = new AbortController()
    const write = action === 'navigation' || action === 'superseded'
    await f.scan([])
    if (write) f.manual(iphone.key)
    const pending = f.scan()
    const saving = write && f.request({ action: 'save', device: id(iphone) }, controller.signal)
    await f.scan(action === 'disconnect' ? [pixel, { ...iphone, connectionGeneration: 2 }, harmony] : devices)
    if (action === 'changed') f.prefs.mirrorGroups = []
    if (action === 'disable') f.request({ action: 'disable' })
    if (action === 'dispose') f.dispose()
    if (action === 'navigation') controller.abort()
    if (action === 'superseded') f.request({ action: 'delete' })
    gate.resolve('ready')
    await pending
    if (saving) await assert.rejects(saving)
    assert.equal(count, 1)
    if (!write) assert.deepEqual(f.log, [])
    assert.deepEqual(f.prefs.rule, action === 'superseded' ? null : { ...batch, enabled: action !== 'disable' })
  }
})
