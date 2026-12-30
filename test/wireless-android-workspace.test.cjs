// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

const usb = { key: 'android:usb1', platform: 'android', name: 'Pixel 8', transport: 'usb', state: 'ready' }
function wireless(port, androidAttachment) {
  const connectionId = '192.0.2.1:' + port
  return { ...usb, key: 'android:wireless:' + connectionId, transport: 'network', connectionId, androidAttachment }
}
function session(device) {
  return {
    id: 'session-' + (device.androidAttachment ?? 'usb'), deviceKey: device.key,
    platform: device.platform, name: device.name, state: 'running',
    temporaryAndroid: ['network', 'emulator'].includes(device.transport) ? { transport: device.transport, endpoint: device.connectionId, attachment: device.androidAttachment } : undefined,
  }
}

async function render(t, targets, devices, sessions = []) {
  const store = observable({ panel: 'devices', targets, temporaryAndroid: devices, discoveryErrors: [], refreshTargets: async () => {} })
  const calls = []
  const main = {
    getMainStore: async () => [], getMirrorLayout: async () => 'merged', getMirrorSessions: async () => sessions.slice(),
    showScreencast: async key => calls.push(['regular', key]),
    openTemporaryAndroidMirror: async (key, attachment) => {
      calls.push(['wireless', key, attachment])
      sessions.push(session(store.temporaryAndroid.find(device => device.key === key)))
    },
    focusMirror: async (...args) => calls.push(['focus', ...args]),
    stopMirrorSession: async id => {
      calls.push(['stop', id])
      sessions = sessions.filter(session => session.id !== id)
    },
  }
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  const Devices = load('src/renderer/main/components/devices/Devices.tsx', {
    '../../store': store, 'common/util': language,
  }, { main }).default
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(Devices)))
  const query = selector => host.querySelector(selector)
  const row = (device, kind = 'device') => query(`[data-${kind}-row="${device.key}"]`)
  const click = el => act(async () => { el.click() })
  return { store, calls, main, language, query, row, click }
}

const fill = (input, value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
})

async function openConnection({ query, click }) {
  await click(query('[data-action=wireless-android]'))
  const address = query('input[name=address]'), port = query('input[name=port]')
  const submit = query('[data-action=wireless-connect]')
  assert.equal(document.activeElement, address)
  assert.equal(address.value + port.value, '')
  assert.equal(submit.disabled, true)
  const enter = async (ip = '192.0.2.1', number = '5555') => {
    await fill(address, ip)
    await fill(port, number)
  }
  return { address, port, enter, submit, cancel: query('[data-action=wireless-cancel]') }
}

async function openPair(ui) {
  const { query, click } = ui
  const { address, enter, cancel } = await openConnection(ui)
  await enter()
  await click(query('[data-action=wireless-pair-mode]'))
  const port = query('input[name=pairPort]'), code = query('input[name=pairCode]')
  const submit = query('[data-action=wireless-pair]')
  assert.equal(document.activeElement, address)
  assert.equal(address.value, '192.0.2.1')
  assert.equal(port.value + code.value, '')
  assert.equal(code.type, 'password')
  assert.equal(code.autocomplete, 'off')
  assert.equal(submit.disabled, true)
  assert.equal(query('[data-action=wireless-connect]'), null)
  return { address, port, code, submit, cancel, back: query('[data-action=wireless-connect-mode]') }
}

test('wireless pairing validates input and clears each code before IPC, including failed retries', async t => {
  const ui = await render(t, [], [])
  const { calls, language, main, click, query } = ui
  const { address, port, code, submit } = await openPair(ui)
  let status
  main.pairWirelessAndroid = async (ip, number, value, id) => {
    calls.push({ ip, number, received: value === '012345', cleared: code.value === '', id })
    if (!status) throw Error('sensitive response ' + value)
    return { status }
  }
  for (const [ip, number, value] of [
    ['localhost', '4711', '012345'], ['192.0.2.1', '65536', '012345'],
    ['192.0.2.1', '4711', '01234'], ['192.0.2.1', '4711', '0123456'], ['192.0.2.1', '4711', '01234x'],
  ]) {
    await fill(address, ip)
    await fill(port, number)
    await fill(code, value)
    assert.equal(submit.disabled, true)
    await click(submit)
  }
  assert.deepEqual(calls, [])
  await fill(address, ' [2001:db8::01] ')
  await fill(port, ' 4711 ')
  const ids = new Set()
  for (const [reply, key] of [
    ['failed', 'wirelessAndroidPairFailed'], ['invalid', 'wirelessAndroidPairInvalid'],
    ['unavailable', 'wirelessAndroidUnavailable'], ['busy', 'wirelessAndroidPairBusy'],
    ['cancelled', 'wirelessAndroidPairCancelled'], [undefined, 'wirelessAndroidPairFailed'],
  ]) {
    status = reply
    await fill(code, '012345')
    assert.equal(submit.disabled, false)
    assert.doesNotMatch(query('[data-wireless-android]').outerHTML, /012345/)
    await click(submit)
    assert.equal(calls.length, 1)
    const { id, ...request } = calls.pop()
    assert.match(id, /^[a-f\d-]{36}$/)
    assert.equal(ids.has(id), false)
    ids.add(id)
    assert.deepEqual(request, { ip: '[2001:db8::01]', number: '4711', received: true, cleared: true })
    for (const locale of ['zh-CN', 'en-US']) {
      await act(async () => language.i18n.locale(locale))
      assert.equal(query('[role=alert]').textContent, language.t(key))
      assert.doesNotMatch(query('[data-wireless-android]').outerHTML, /012345|sensitive response/)
      assert.equal(document.activeElement, code)
      assert.equal(code.value, '')
      assert.equal(submit.disabled, true)
      await click(submit)
      assert.deepEqual(calls, [])
    }
  }
})

test('paired phones need a separate confirmation with the connection port before manual mirroring', async t => {
  const a = wireless(5555, 3)
  const ui = await render(t, [usb], [])
  const { calls, store, language, main, click, query, row } = ui
  main.pairWirelessAndroid = async () => { calls.push('pair'); return { status: 'paired' } }
  main.connectWirelessAndroid = async (...args) => {
    calls.push(['connect', ...args])
    return { status: 'connected', key: a.key, attachment: 3 }
  }
  store.refreshTargets = async () => {
    calls.push('refresh')
    runInAction(() => store.temporaryAndroid.replace([a]))
    return true
  }
  const { address, port, code, submit } = await openPair(ui)
  await fill(port, '4711')
  await fill(code, '012345')
  await click(submit)
  const connection = query('input[name=port]'), connect = query('[data-action=wireless-connect]')
  assert.equal(document.activeElement, connection)
  assert.equal(address.value, '192.0.2.1')
  assert.equal(connection.value, '')
  assert.equal(query('input[name=pairCode]'), null)
  assert.equal(connect.disabled, true)
  await fill(connection, ' 4711 ')
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    assert.equal(query('[data-wireless-paired]').textContent, language.t('wirelessAndroidPaired'))
    assert.equal(query('[role=alert]').textContent, language.t('wirelessAndroidPairPortReused'))
    assert.equal(connect.disabled, true)
    await click(connect)
  }
  await fill(connection, '5555')
  assert.deepEqual(calls.splice(0), ['pair'])
  await click(connect)
  assert.deepEqual(calls.splice(0), [['connect', '192.0.2.1', '5555'], 'refresh'])
  assert.equal(document.activeElement, row(a))
  await click(row(a).querySelector('[data-action=start-device]'))
  assert.deepEqual(calls, [['wireless', a.key, 3]])
})

test('leaving pairing discards unsubmitted codes, cancels only the active request and ignores late success', async t => {
  const ui = await render(t, [], [])
  const { calls, store, main, click, query } = ui
  const first = await openPair(ui)
  await fill(first.port, '4711')
  await fill(first.code, '012345')
  await click(first.back)
  assert.equal(first.code.value, '')
  assert.equal(query('input[name=port]').value, '')
  await click(query('[data-action=wireless-pair-mode]'))
  const abandoned = query('input[name=pairCode]')
  await fill(abandoned, '012345')
  await click(first.cancel)
  assert.equal(abandoned.value, '')
  assert.deepEqual(calls, [])

  main.cancelWirelessAndroidPair = async id => { calls.push(['cancel', id]) }
  for (const exit of ['cancel', 'escape', 'panel']) {
    const request = Promise.withResolvers()
    main.pairWirelessAndroid = async (_ip, _number, _code, id) => { calls.push(['pair', id]); return request.promise }
    const { address, port, code, submit, back, cancel } = await openPair(ui)
    await fill(port, '4711')
    await fill(code, '012345')
    await click(submit)
    assert.ok(address.readOnly && port.readOnly && code.readOnly && submit.disabled && back.disabled)
    assert.equal(code.value, '')
    await click(submit)
    const id = calls[0][1]
    if (exit === 'cancel') await click(cancel)
    else if (exit === 'escape') await act(async () => {
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    else {
      await act(async () => runInAction(() => { store.panel = 'overview' }))
      await act(async () => runInAction(() => { store.panel = 'devices' }))
    }
    assert.deepEqual(calls.splice(0), [['pair', id], ['cancel', id]])
    const next = await openPair(ui)
    await act(async () => request.resolve({ status: 'paired' }))
    assert.equal(document.activeElement, next.address)
    assert.equal(query('[data-wireless-paired]'), null)
    assert.equal(query('input[name=pairCode]'), next.code)
    await click(next.cancel)
    assert.deepEqual(calls, [])
  }
})

test('wireless connect validates before IPC, translates errors in place and retries only on confirmation', async t => {
  const ui = await render(t, [], [])
  const { calls, language, main, click, query } = ui
  let status
  main.connectWirelessAndroid = async (...args) => { calls.push(args); return { status } }
  const { enter, submit, address, port } = await openConnection(ui)
  for (const [ip, number] of [['localhost', '5555'], ['192.0.2.1:5555', '5555'], ['192.0.2.1', '65536']]) {
    await enter(ip, number)
    assert.equal(submit.disabled, true)
    assert.equal(query('[role=alert]').textContent, language.t('wirelessAndroidInvalid'))
    await click(submit)
  }
  await enter(' [2001:db8::01] ', ' 5555 ')
  assert.ok(query('[data-wireless-endpoint]').textContent.includes('[2001:db8::1]:5555'))
  assert.deepEqual(calls, [])
  for (const code of ['invalid', 'unpaired', 'unavailable', 'failed', 'ambiguous', 'pending']) {
    status = code
    await click(submit)
    for (const locale of ['zh-CN', 'en-US']) {
      await act(async () => language.i18n.locale(locale))
      assert.equal(query('[role=alert]').textContent, language.t('wirelessAndroid' + code[0].toUpperCase() + code.slice(1)))
      assert.equal(address.value, ' [2001:db8::01] ')
      assert.equal(port.value, ' 5555 ')
      assert.equal(submit.disabled, false)
    }
  }
  assert.deepEqual(calls, Array(6).fill(['[2001:db8::01]', '5555']))
  main.connectWirelessAndroid = async () => { throw Error('private ADB details') }
  await click(submit)
  assert.equal(query('[role=alert]').textContent, language.t('wirelessAndroidFailed'))
})

test('confirmation refreshes and focuses only the returned wireless row or its session, leaving USB selected', async t => {
  const a = wireless(5555, 3), other = wireless(5556, 4)
  const ui = await render(t, [usb], [other])
  const { store, calls, main, row, click, query } = ui
  main.connectWirelessAndroid = async (...args) => {
    calls.push(['connect', ...args])
    return { status: 'connected', key: a.key, attachment: 3 }
  }
  store.refreshTargets = async () => {
    calls.push(['refresh'])
    runInAction(() => store.temporaryAndroid.replace([other, a]))
    return true
  }
  await click(row(usb).querySelector('input'))
  for (const kind of ['device', 'session']) {
    const { enter, submit } = await openConnection(ui)
    await enter()
    await click(submit)
    assert.deepEqual(calls.splice(0), [['connect', '192.0.2.1', '5555'], ['refresh']])
    assert.equal(query('[data-wireless-android]'), null)
    assert.ok(row(a, kind))
    assert.equal(document.activeElement, row(a, kind))
    assert.ok(row(usb).querySelector('input').checked)
    if (kind === 'device') {
      await click(row(a).querySelector('[data-action=start-device]'))
      assert.deepEqual(calls.splice(0), [['wireless', a.key, 3]])
    }
  }
})

test('a superseded refresh, conflicting key, changed attachment or stale session never redirects focus', async t => {
  const a = wireless(5555, 3), other = wireless(5555, 4)
  const ui = await render(t, [usb], [a], [session(other)])
  const { store, calls, main, row, click, query, language } = ui
  main.connectWirelessAndroid = async () => ({ status: 'connected', key: a.key, attachment: 3 })
  const { enter, submit } = await openConnection(ui)
  await enter()
  for (const [devices, ok, ambiguous] of [[[a], undefined], [[a], false], [[a, other], true, true],
    [[{ ...a, ambiguousIdentity: true }], true, true], [[{ ...a, state: 'offline' }], true],
    [[{ ...a, transport: 'emulator' }], true], [[], true], [[other], true], [[a], true]]) {
    store.refreshTargets = async () => {
      runInAction(() => store.temporaryAndroid.replace(devices))
      return ok
    }
    await click(submit)
    assert.equal(query('[role=alert]').textContent, language.t(ambiguous ? 'wirelessAndroidAmbiguous' : 'wirelessAndroidPending'))
    assert.notEqual(document.activeElement, row(a, 'session'))
    assert.equal(submit.disabled, false)
  }
  assert.deepEqual(calls, [])
})

test('dismissal and changing panels discard input and ignore late wireless replies', async t => {
  const a = wireless(5555, 3)
  const ui = await render(t, [], [a])
  const { store, calls, main, click, query } = ui
  const reply = { status: 'connected', key: a.key, attachment: 3 }
  const request = Promise.withResolvers(), refresh = Promise.withResolvers()
  main.connectWirelessAndroid = async () => { calls.push('connect'); return request.promise }
  store.refreshTargets = async () => { calls.push('refresh'); return refresh.promise }
  const first = await openConnection(ui)
  await first.enter()
  await click(first.submit)
  assert.ok(first.submit.disabled && first.address.readOnly && first.port.readOnly)
  await click(first.submit)
  await click(first.cancel)
  assert.equal(document.activeElement, query('[data-action=wireless-android]'))
  const second = await openConnection(ui)
  await act(async () => request.resolve(reply))
  assert.deepEqual(calls, ['connect'])
  assert.equal(document.activeElement, second.address)
  await second.enter()
  await click(second.submit)
  await act(async () => runInAction(() => { store.panel = 'overview' }))
  await act(async () => refresh.resolve(true))
  await act(async () => runInAction(() => { store.panel = 'devices' }))
  assert.deepEqual(calls, ['connect', 'connect', 'refresh'])
  assert.equal(query('[data-wireless-android]'), null)
  await openConnection(ui)
})

test('same-name emulators show the instance and open only the selected attachment', async t => {
  const avds = [5554, 5556].map((port, i) => ({ ...usb, key: 'android:emulator:emulator-' + port,
    transport: 'emulator', connectionId: 'emulator-' + port, androidAttachment: i + 1 }))
  const { calls, language, row, click } = await render(t, [usb], [...avds, wireless(5555, 3)])
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    for (const item of avds) {
      assert.ok(row(item).textContent.includes(language.t('plusEmulator') + ' · ' + item.connectionId))
      assert.equal(row(item).querySelector('input'), null)
    }
  }
  await click(row(avds[1]).querySelector('[data-action="start-device"]'))
  assert.deepEqual(calls[0].slice(1), [avds[1].key, 2])
  assert.ok(row(avds[1], 'session').textContent.includes('Emulator · emulator-5556'))
  assert.ok(row(avds[0]))
})

function emulator(port, attachment) {
  const connectionId = 'emulator-' + port
  const key = 'android:emulator:' + connectionId
  return { ...usb, transport: 'emulator', transientIdentity: true, key, connectionId, androidAttachment: attachment,
    workflowKey: key + '@' + require('node:crypto').randomUUID() }
}

test('workflow selection binds local emulators individually, clearing disconnected aliases and their data', async t => {
  const a = emulator(5554, 1), b = emulator(5556, 2)
  const phone = { ...usb, key: 'android:usb2', connectionId: 'usb2', androidAttachment: 3 }
  const { main, query, click, row, calls, store, language } = await render(t, [usb, phone], [
    a, b, { ...wireless(5555, 4), workflowKey: 'forbidden' },
    { ...emulator(5558, 5), workflowKey: undefined }, { ...emulator(5560, 6), ambiguousIdentity: true },
    { ...emulator(5562, 7), state: 'offline' }, emulator(5564, 0), { ...emulator(5566, 9), workflowKey: a.workflowKey },
  ])
  const toggle = () => click(query('[data-action=automation]'))
  const checkbox = device => query('[data-flow-emulator="' + device.connectionId + '"]')
  const run = () => query('[data-action=flow-run]')
  const input = () => query('[data-variable=query]')
  assert.equal(row(a).querySelector('input'), null)
  await toggle()
  assert.equal(query('[data-flow=emulators]').querySelectorAll('input').length, 2)
  assert.equal(query('[data-flow-device^="android:emulator:"]'), null)
  await click(query('[data-action=flow-select]'))
  assert.ok(!checkbox(a).checked && !checkbox(b).checked)
  await click(query('[data-action=flow-select]'))
  await click(checkbox(a))
  assert.equal(query('[data-action=flow-record]').disabled, true)
  await click(query('[data-action=flow-select]'))
  assert.ok(checkbox(a).checked && !checkbox(b).checked)
  await click(query('[data-action=flow-select]'))
  assert.ok(checkbox(a).checked && !checkbox(b).checked)
  await click(checkbox(b))
  await click(query('[data-flow-device="android:usb2"]'))
  await click(query('[data-action=flow-json]'))
  const script = { version: 1, steps: [{ action: 'type', variable: 'query' }] }
  await act(async () => {
    const el = query('[data-flow=json]')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(el, JSON.stringify(script))
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click(query('[data-action=flow-apply]'))
  await fill(input(), 'discard on disconnect')
  assert.equal(run().disabled, false)
  const fresh = emulator(5554, 8)
  await act(async () => runInAction(() => store.temporaryAndroid.replace([fresh, b])))
  assert.equal(checkbox(fresh).checked, false)
  assert.equal(checkbox(b).checked, true)
  assert.equal(input().value, '')
  assert.equal(run().disabled, true)
  await click(checkbox(fresh))
  await fill(input(), 'new selection')
  const requests = []
  main.phoneWorkflow = async request => {
    requests.push(request)
    const results = request.devices.map(device => ({
      device, source: device === phone.key ? 'device' : 'emulator', platform: 'android',
      passed: true, elapsedMs: 7, skipped: 0, steps: [{ index: 1, action: 'type', ok: true, elapsedMs: 7 }],
    }))
    return { report: { results, passed: true, total: 3, succeeded: 3, elapsedMs: 9 } }
  }
  await click(run())
  assert.equal(requests.length, 1)
  const keys = [b.workflowKey, phone.key, fresh.workflowKey]
  assert.deepEqual([...requests[0].devices], keys)
  assert.deepEqual(Array.from(requests[0].variableTargets, item => JSON.parse(item)[0]), keys)
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    for (const [source, label] of [['device', 'flowPhysicalDevice'], ['emulator', 'plusEmulator']]) {
      assert.ok(query('[data-flow=source-preview]').textContent.includes(language.t(label)))
      assert.ok(query('[data-source=' + source + '] summary').textContent.includes(language.t(label)))
    }
    const report = query('[data-flow=report]')
    assert.match(report.textContent, /emulator-5556/)
    assert.doesNotMatch(report.textContent, /@/)
    assert.equal(report.querySelector('[title*="@"]'), null)
  }
  let copied
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
    writeText: async value => { copied = value },
  } })
  t.after(() => { delete window.navigator.clipboard })
  await click(query('[data-action=flow-report]'))
  assert.deepEqual(JSON.parse(copied).results.map(row => row.source), ['emulator', 'device', 'emulator'])
  assert.doesNotMatch(copied, /android:|emulator-\d+|@|new selection/)
  await toggle()
  await toggle()
  assert.ok(!checkbox(fresh).checked && !checkbox(b).checked)
  assert.deepEqual(calls, [])
})

test('wireless rows distinguish ports and transport states in both languages and never enter batch selection', async t => {
  const a = wireless(5555, 1), b = wireless(5556, 2)
  const offline = { ...wireless(5557), state: 'offline' }
  const locked = { ...wireless(5558), state: 'unauthorized' }
  const conflict = { ...wireless(5559, 3), ambiguousIdentity: true }
  const unbound = wireless(5560)
  const harmony = { key: 'hdc', platform: 'harmony', transport: 'network', name: 'Other', state: 'ready' }
  const { calls, language, query, row, click } = await render(t, [usb, harmony], [a, b, offline, locked, conflict, unbound])
  assert.match(row(usb).textContent, /USB/)
  assert.equal(row(harmony).querySelector('input').disabled, false)
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    assert.equal(query('[data-device-counts]').textContent, language.t('plusDeviceCounts', { found: 8, running: 0 }))
    for (const [item, key] of [
      [a, 'plusReadyToMirror'], [b, 'plusReadyToMirror'], [offline, 'plusDeviceOffline'],
      [locked, 'plusAuthorizationRequired'], [conflict, 'plusWirelessConflict'], [unbound, 'plusDeviceUnavailable'],
    ]) {
      const device = row(item)
      assert.ok(device.textContent.includes('Android · ' + language.t('plusWireless') + ' · ' + item.connectionId))
      assert.ok(device.textContent.includes(language.t(key)))
      assert.ok(!device.querySelector('input, [data-action="edit-profile"]'))
      assert.equal(device.querySelector('[data-action="start-device"]').disabled, key !== 'plusReadyToMirror')
    }
  }
  await click(row(usb).querySelector('input'))
  await click(query('[data-action="start-selected"]'))
  assert.deepEqual(calls, [['regular', usb.key]])
  await click(row(b).querySelector('[data-action="start-device"]'))
  assert.deepEqual(calls[1], ['wireless', b.key, 2])
  assert.ok(row(a))
  assert.ok(!row(b))
  assert.ok(row(b, 'session').textContent.includes(b.connectionId))
})

test('Android USB waiting cancels by session id without stopping a wireless mirror of the same model', async t => {
  const peer = wireless(5555, 9)
  const waiting = { ...session(usb), state: 'waiting' }
  const { calls, language, query, row, click, store } = await render(t, [], [peer], [waiting, session(peer)])
  const retained = () => row(usb, 'session')
  const connected = () => row(peer, 'session')
  for (const locale of ['zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    assert.ok(retained().textContent.includes('Android · USB'))
    assert.ok(retained().textContent.includes(language.t('plusAndroidUsbWaiting')))
    assert.ok(retained().textContent.includes(language.t('plusAndroidUsbWaitHint')))
    assert.equal(retained().querySelector('[data-action=stop]').textContent, language.t('plusCancelWait'))
    assert.ok(!retained().querySelector('[data-action=retry]'))
    assert.equal(connected().querySelector('[data-action=stop]').textContent, language.t('stop'))
  }
  await act(async () => runInAction(() => store.targets.replace([{ ...usb, name: 'Unconfirmed replacement' }])))
  assert.ok(!row(usb))
  assert.doesNotMatch(retained().textContent, /Unconfirmed replacement/)
  assert.ok(query('[data-action=start-selected]').disabled)
  await click(retained().querySelector('[data-action=stop]'))
  assert.ok(!retained())
  assert.ok(row(usb))
  await click(connected().querySelector('[data-action=focus]'))
  assert.deepEqual(calls, [['stop', 'session-usb'], ['focus', peer.key, 9]])
})

test('Android USB waiting keeps the offline demo out of the way until cancellation', async t => {
  const { query, row, click } = await render(t, [], [], [{ ...session(usb), state: 'waiting' }])
  assert.ok(!query('[data-action=comparison-demo]'))
  await click(row(usb, 'session').querySelector('[data-action=stop]'))
  assert.ok(query('[data-action=comparison-demo]'))
})

test('an independent wireless session cannot participate in a merged layout or follow a replacement attachment', async t => {
  const a = wireless(5555, 11), replacement = wireless(5555, 12)
  const { calls, language, query, row, click, store } = await render(t, [usb], [a], [session(usb), session(a)])
  const mirror = () => row(a, 'session')
  assert.ok(!mirror().querySelector('[data-action="edit-profile"]'))
  assert.match(row(usb, 'session').textContent, /USB/)
  assert.ok(query('section[aria-labelledby=mirror-sessions-heading]').textContent.includes(language.t('plusLayoutWithoutTemporary')))
  assert.equal(query('[data-action="compare"]').disabled, true)
  assert.equal(query('[data-action="merged-video"]').disabled, true)
  assert.equal(query('[data-action="sync-tap"]').disabled, true)
  assert.equal(query('[data-device-counts]').textContent, language.t('plusDeviceCounts', { found: 2, running: 2 }))
  await click(mirror().querySelector('[data-action="focus"]'))
  await act(async () => runInAction(() => store.temporaryAndroid.replace([replacement])))
  assert.ok(mirror().textContent.includes(language.t('plusSessionStopped')))
  assert.ok(mirror().textContent.includes(language.t('plusWirelessRestartHint')))
  assert.equal(mirror().querySelector('[data-action="focus"]').disabled, true)
  assert.ok(!mirror().querySelector('[data-action="retry"]'))
  assert.ok(!row(replacement))
  await click(mirror().querySelector('[data-action="stop"]'))
  assert.ok(row(usb, 'session'))
  assert.ok(!mirror())
  assert.deepEqual(calls, [['focus', a.key, 11], ['stop', 'session-11']])
  await click(row(replacement).querySelector('[data-action="start-device"]'))
  assert.deepEqual(calls[2], ['wireless', a.key, 12])
})

test('wireless-only sessions stay out of layouts and automation and stop individually after a disconnect', async t => {
  const a = wireless(5555, 21), b = wireless(5556, 22)
  const { store, calls, language, row, query, click } = await render(t, [], [a, b], [session(a), session(b)])
  for (const selector of ['[data-layout="independent"]', '[data-layout="merged"]', '[data-action="compare"]',
    '[data-action="sync-tap"]', '[data-action="merged-video"]', '[data-action="start-selected"]']) {
    assert.equal(query(selector).disabled, true, selector)
  }
  await click(query('[data-action="automation"]'))
  assert.ok(!query('[data-flow-device]'))
  assert.equal(query('[data-action="flow-record"]').disabled, true)
  await click(query('[data-action="automation"]'))
  await act(async () => runInAction(() => store.temporaryAndroid.replace([b])))
  assert.equal(query('[data-device-counts]').textContent, language.t('plusDeviceCounts', { found: 1, running: 1 }))
  assert.equal(row(a, 'session').querySelector('[data-action="focus"]').disabled, true)
  await click(row(a, 'session').querySelector('[data-action="stop"]'))
  await click(row(b, 'session').querySelector('[data-action="focus"]'))
  assert.deepEqual(calls, [['stop', 'session-21'], ['focus', b.key, 22]])
})

test('a stale start cannot be retargeted and a rejected binding never falls back to another device', async t => {
  const a = wireless(5555, 1)
  const { main, calls, store, query, row, click, language } = await render(t, [], [a])
  assert.ok(!query('[data-action="comparison-demo"]'))
  const start = () => row(a).querySelector('[data-action="start-device"]')
  const stale = start()
  await act(async () => runInAction(() => { store.temporaryAndroid[0].androidAttachment = 2 }))
  await click(stale)
  assert.deepEqual(calls, [])
  main.openTemporaryAndroidMirror = async (...args) => { calls.push(args); throw Error('attachment changed') }
  await click(start())
  assert.deepEqual(calls, [[a.key, 2]])
  assert.equal(query('[role="alert"]').textContent, language.t('plusWirelessStartFailed'))
  await act(async () => runInAction(() => store.temporaryAndroid.clear()))
  assert.ok(query('[data-action="comparison-demo"]'))
})
