const assert = require('node:assert/strict')
const test = require('node:test')
const vm = require('node:vm')
const {
  mainWindowReady, selectScreencastTarget, retryVideo, retryVideoLabels, openDevicePicker, verifyHealthyRefresh, readSelection,
  waitForSelection, isReady, isDisconnected, isReconnected, assertConnected, assertFault, createTargetEvidence,
} = require('../script/lib/harmony-target-probe.cjs')

// Probe callbacks run as standalone functions in the renderer, without Node globals.
const render = (fn, main, arg) => vm.runInNewContext('(' + fn + ')(arg)', { window: { main }, arg })
const raw = {
  key: 'phone', name: 'Phone', model: 'One', brand: 'Brand',
  ohosVersion: '5.0', sdkVersion: '15', connectionGeneration: 4,
}
const ready = { ...raw, platform: 'harmony', state: 'ready', connectionId: raw.key }

test('bootstrap waits for Electron and a visible, loaded main document without any log markers', async () => {
  const check = context => vm.runInNewContext('(' + mainWindowReady + ')()', context)
  assert.equal(await check({}), false)
  let loaded = false
  const page = { getURL: () => 'file:///app/renderer/index.html', isLoadingMainFrame: () => !loaded }
  const win = { isVisible: () => true, webContents: page }
  const electron = { app: { isReady: () => true }, BrowserWindow: { getAllWindows: () => [win] } }
  const context = { setImmediate, process: {
    type: 'browser', cwd: () => '/fixture',
    getBuiltinModule: () => ({ createRequire: () => () => electron }),
  } }
  assert.equal(await check(context), false)
  loaded = true
  assert.equal(await check(context), true)
  win.mirrorView = { webContents: { ...page, getURL: () => 'file:///index.html?page=screencast' } }
  assert.equal(await check(context), false)
  win.mirrorView.webContents = page
  assert.equal(await check(context), true)
  win.isVisible = () => false
  assert.equal(await check(context), false)
})

test('only a ready bridge and completed combined discovery can select the capture target', async () => {
  assert.equal(await render(selectScreencastTarget, undefined, false), false)
  const saved = []
  const discovery = Promise.withResolvers()
  const main = {
    getHarmonyTargets: async () => [raw], getDevices: () => discovery.promise,
    showScreencast() {}, setMainStore: (...args) => saved.push(args),
  }
  const pending = render(selectScreencastTarget, main, false)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(saved, [])
  discovery.resolve({ targets: [ready], errors: ['android'] })
  assert.equal(await pending, true)
  assert.deepEqual(saved, [['target', ready]])
})

test('a stale, failed or ambiguous discovery cannot silently start capture', async () => {
  const main = {
    getHarmonyTargets: async () => [raw], getTargets: () => assert.fail('legacy fallback'),
    showScreencast() {}, setMainStore: () => assert.fail('unexpected write'),
  }
  for (const discovery of [
    { targets: [], errors: [] }, { targets: [ready], errors: ['harmony'] },
    { targets: [ready, ready], errors: [] },
    { targets: [{ ...ready, state: 'unavailable' }], errors: [] },
    { targets: [{ ...ready, connectionGeneration: 3 }], errors: [] },
    { targets: [{ ...ready, platform: 'android' }], errors: [] },
  ]) {
    main.getDevices = async () => discovery
    await assert.rejects(render(selectScreencastTarget, main, true), /current Harmony/)
  }
  main.getDevices = async () => { throw new Error('inventory rejected') }
  await assert.rejects(render(selectScreencastTarget, main, true), /inventory rejected/)
})

test('screencast selects the named method even on an installed build with both methods', async () => {
  const saved = []
  const main = {
    getHarmonyTargets: async () => [raw],
    getDevices: async () => ({ targets: [ready], errors: [] }),
    showScreencast() {},
    getTargets: () => assert.fail('used legacy bridge'),
    setMainStore: (...args) => saved.push(args),
  }
  await render(selectScreencastTarget, main, true)
  await render(selectScreencastTarget, main, false)
  assert.deepEqual(saved, [['target', ready], ['target', ready]])
})

test('installed 1.0.5 can match getTargets against a ready combined connection', async () => {
  const saved = []
  const main = {
    getTargets: async () => [raw], getDevices: async () => ({ targets: [ready], errors: [] }),
    showScreencast() {}, setMainStore: (...args) => saved.push(args),
  }
  assert.equal(await render(selectScreencastTarget, main, true), true)
  assert.deepEqual(saved, [['target', ready]])
})

test('mixed prerelease bridges without connection generations cannot authorize by key alone', async () => {
  for (const [rawGeneration, mergedGeneration] of [[undefined, undefined], [4, undefined], [undefined, 4]]) {
    const main = {
      getTargets: async () => [{ ...raw, connectionGeneration: rawGeneration }],
      getDevices: async () => ({ targets: [{ ...ready, connectionGeneration: mergedGeneration }], errors: [] }),
      showScreencast() {}, setMainStore: () => assert.fail('unverified selection'),
    }
    await assert.rejects(render(selectScreencastTarget, main, true), /connectionGeneration.*getTargets.*getDevices/)
  }
})

test('video retry uses the unique enabled toolbar action in both languages, including check-only mode', () => {
  const { JSDOM } = require('jsdom')
  for (const label of [require('../src/common/langs/en-US.json').screencastRetryVideo,
    require('../src/common/langs/zh-CN.json').screencastRetryVideo]) {
    const { window } = new JSDOM(`
      <button>${label}</button>
      <button aria-controls="screencast-tools" aria-expanded="true"></button>
      <div id="screencast-tools" aria-hidden="false">
        <button disabled>${label}</button><button disabled>${label}</button>
      </div>`)
    const { document } = window
    const buttons = [...document.querySelectorAll('#screencast-tools button')]
    const clicks = []
    document.addEventListener('click', event => clicks.push(event.target))
    const retry = click => vm.runInNewContext('(' + retryVideo + ')(labels, click)', {
      document, labels: retryVideoLabels, click,
    })
    assert.equal(retry(true), false)
    buttons[1].disabled = false
    assert.equal(retry(false), true)
    assert.deepEqual(clicks, [])
    assert.equal(retry(true), true)
    buttons[0].disabled = false
    assert.throws(() => retry(true), /Ambiguous/)
    assert.deepEqual(clicks, [buttons[1]])
    window.close()
  }
})

test('only installed builds missing the named method can use the old HDC method', async () => {
  const saved = []
  const legacy = { key: raw.key, name: raw.name }
  const main = { showScreencast() {}, getTargets: async () => [legacy], setMainStore: (...args) => saved.push(args) }
  await render(selectScreencastTarget, main, true)
  await assert.rejects(render(selectScreencastTarget, main, false), /getHarmonyTargets/)
  await assert.rejects(render(selectScreencastTarget, { ...main, getHarmonyTargets: null }, true), /getHarmonyTargets/)
  assert.deepEqual(saved, [['target', legacy]])
})

test('a failing or invalid current enumeration cannot trigger fallback or change the selection', async () => {
  const failure = new Error('discovery failed')
  const main = {
    showScreencast() {}, getHarmonyTargets: async () => { throw failure },
    getTargets: () => assert.fail('masked discovery failure'),
    setMainStore: () => assert.fail('changed selection'),
  }
  await assert.rejects(render(selectScreencastTarget, main, true), error => error === failure)
  for (const targets of [[], [raw, raw], [null], [{ key: 1 }], [{ ...raw, state: 'unavailable' }], { targets: [raw] }]) {
    main.getHarmonyTargets = () => targets
    await assert.rejects(render(selectScreencastTarget, main, true), /Exactly one authorized device/)
  }
})

test('picker navigation scopes the select and refresh to the visible overview', async () => {
  const actions = []
  const locator = selector => ({
    selector, locator: child => locator(selector + ' ' + child),
    click: async () => actions.push(selector),
    waitFor: async ({ state }) => actions.push([selector, state]),
  })
  const { picker, refresh } = await openDevicePicker({ locator })
  assert.deepEqual(actions, ['[data-navigation="overview"]', [picker.selector, 'visible']])
  assert.match(picker.selector, /^#panel-overview\[aria-hidden="false"\] .*#workspace-device$/)
  assert.match(refresh.selector, /^#panel-overview\[aria-hidden="false"\] .*\[data-action="refresh-devices"\]$/)
})

function connected(generation = 4) {
  const selected = { ...ready, connectionGeneration: generation }
  return {
    ipcTargets: [{ ...raw, connectionGeneration: generation }],
    rendererTargets: [selected], selected, overview: selected,
    select: { value: raw.key, disabled: false, keys: [raw.key] },
  }
}

test('picker reads Harmony rows separately from other platforms and checks the same connection', async () => {
  const other = { key: 'other', platform: 'android', state: 'ready' }
  const state = await render(readSelection, {
    getMemStore: async () => [other, ready],
    getMainStore: async key => ({ target: ready, overviewTarget: ready })[key],
  }, {
    value: raw.key, disabled: false,
    options: [{ value: other.key, text: 'Other' }, { value: raw.key, text: raw.name }],
  })
  const snapshot = JSON.parse(JSON.stringify(state))
  assert.deepEqual(snapshot.rendererTargets, [ready])
  assert.deepEqual(snapshot.select.labels, [raw.name])
  assertConnected({ ...snapshot, ipcTargets: [raw] })
  for (const [field, invalid] of Object.entries({
    key: 'other', name: 'other', model: '', brand: '', ohosVersion: '', sdkVersion: '',
    connectionGeneration: 5, connectionId: 'wrong', state: 'unavailable', platform: 'android',
  })) {
    const changed = connected()
    changed.rendererTargets = [{ ...ready, [field]: invalid }]
    assert.throws(() => assertConnected(changed), assert.AssertionError, field)
  }
})

test('polling can observe a complete reconnect without any target notifications', async () => {
  const before = { ...connected(), events: 0 }
  const absent = {
    rendererTargets: [], selected: null, overview: null, events: 0,
    select: { value: '', disabled: true, deviceCount: 0 },
  }
  const states = [before, absent, { ...connected(5), events: 0 }]
  const picker = { evaluate: async () => states.shift() }
  assert.equal(await waitForSelection(picker, isDisconnected), absent)
  const current = await waitForSelection(picker, state => isReconnected(state, before))
  assert.equal(current.events, before.events)
  assertConnected(current, before)
})

test('even a new event cannot prove disconnection, a new generation or the selected device', () => {
  const before = connected()
  const stale = { ...connected(), events: 1 }
  assert.equal(isDisconnected(stale), false)
  assert.equal(isReconnected(stale, before), false)
  assert.throws(() => assertConnected(stale, before), assert.AssertionError)
  const other = { ...connected(5), events: 2 }
  other.selected.key = other.ipcTargets[0].key = other.select.value = 'another'
  other.selected.connectionId = 'another'
  other.select.keys = ['another']
  assert.ok(isReady(other))
  assert.equal(isReconnected(other, before), false)
  assert.throws(() => assertConnected(other, before), assert.AssertionError)
})

test('picker waiting propagates a failed IPC read', async () => {
  const picker = {}
  const error = new Error('selection unavailable')
  picker.evaluate = async () => { throw error }
  await assert.rejects(waitForSelection(picker, isReady), cause => cause === error)
})

test('the overview option, persisted choices and rendered list must agree', () => {
  for (const change of [
    { selected: null }, { overview: { ...ready, key: 'other' } }, { rendererTargets: [] },
    { select: { ...connected().select, disabled: true } },
    { select: { ...connected().select, keys: [] } },
  ]) assert.throws(() => assertConnected({ ...connected(), ...change }), assert.AssertionError)
})

test('reconnect requires every stable field to match and the live generation to advance', () => {
  const before = connected()
  assertConnected(connected(6), before)
  for (const generation of [4, 1, null, 0, 5.5]) {
    assert.throws(() => assertConnected(connected(generation), before), assert.AssertionError)
  }
  const missing = connected()
  delete missing.ipcTargets[0].connectionGeneration
  delete missing.rendererTargets[0].connectionGeneration
  assert.throws(() => assertConnected(missing), assert.AssertionError)
  for (const field of ['name', 'brand', 'model', 'sdkVersion', 'ohosVersion']) {
    const changed = connected(6)
    changed.ipcTargets[0][field] = changed.rendererTargets[0][field] = 'changed'
    assert.throws(() => assertConnected(changed, before), assert.AssertionError, field)
  }
})

test('an enumeration error removes the active option while preserving the saved choices', () => {
  const failed = { ...connected(), rendererTargets: [], select: { disabled: true, value: '', keys: [] } }
  const discovery = { targets: [], errors: ['harmony'] }
  assertFault('enumeration', raw.key, failed, discovery)
  assert.throws(() => assertFault('enumeration', raw.key, failed, { targets: [], errors: ['android'] }))
  assert.throws(() => assertFault('enumeration', raw.key, { ...failed, selected: null }, discovery))
  assert.throws(() => assertFault('enumeration', raw.key, connected(), discovery))
})

test('a parameter error keeps the unavailable device and its option, without a stale generation', () => {
  const item = { platform: 'harmony', connectionId: raw.key, key: raw.key,
    name: raw.key, state: 'unavailable', sdkVersion: '', ohosVersion: '' }
  const failed = { ...connected(), rendererTargets: [item] }
  const discovery = { targets: [item], errors: ['ios'] }
  assertFault('parameters', raw.key, failed, discovery)
  assert.throws(() => assertFault('parameters', raw.key, connected(), discovery))
  assert.throws(() => assertFault('parameters', raw.key, failed, { ...discovery, errors: ['harmony'] }))
  assert.throws(() => assertFault('parameters', raw.key, failed, { targets: [], errors: [] }))
  assert.throws(() => assertFault('parameters', raw.key,
    { ...failed, rendererTargets: [{ ...item, connectionGeneration: 4 }] }, discovery))
})

test('failure before the first successful enumeration hides keys from the partial picker snapshot', async () => {
  const evidence = createTargetEvidence()
  const picker = { evaluate: async () => ({
    rendererTargets: [{ key: 'wire-abc', connectionId: 'port-123' }],
    selected: { key: 'wire' }, overview: { key: 'pref-123' },
    select: { keys: ['option-123'], value: 'picker-123', labels: ['wire-abc (wire) port-123'] },
  }) }
  const failure = new Error('unobserved-device-id')
  const page = { evaluate: async () => { throw failure } }
  await assert.rejects(evidence.snapshot('failure', picker, page), error => error === failure)
  const { json, log } = evidence.render({ passed: false }, failure.stack)
  assert.doesNotMatch(json + log, /wire|-abc|port-123|pref-123|option-123|picker-123|unobserved-device-id/)
  const [state] = JSON.parse(json).states
  assert.equal(state.phase, 'failure')
  assert.equal(state.select.labels[0], state.rendererTargets[0].key + ' (' + state.selected.key + ') ' +
    state.rendererTargets[0].connectionId)
  assert.match(state.rendererTargets[0].key, /^DEVICE_\d+$/)
})

test('an unexpected reconnect still redacts IPC keys when the picker read fails', async () => {
  const evidence = createTargetEvidence()
  const key = 'phone.42[1]+"'
  const picker = { evaluate: async () => connected() }
  const page = { evaluate: async () => [raw] }
  await evidence.snapshot('connected', picker, page)
  picker.evaluate = async () => { throw new Error('picker unavailable') }
  page.evaluate = async () => [{ key, connectionGeneration: 7 }]
  await assert.rejects(evidence.snapshot('failure', picker, page), /picker unavailable/)
  const { json, log } = evidence.render({ passed: false }, key)
  const { states } = JSON.parse(json)
  const [first, second] = states.map(state => state.ipcTargets[0].key)
  assert.match(first, /^DEVICE_\d+$/)
  assert.match(second, /^DEVICE_\d+$/)
  assert.notEqual(first, second)
  assert.equal(states[1].ipcTargets[0].connectionGeneration, 7)
  assert.equal(states[0].select.disabled, false)
  assert.doesNotMatch(json + log, /phone|42\[1\]/)
})

test('a successful log redacts overlapping keys and escaped forms observed only while polling', () => {
  const evidence = createTargetEvidence()
  const key = 'phone.42[1]+"'
  evidence.observe({ rendererTargets: [{ key: 'phone' }, { key }] })
  const { log } = evidence.render({ passed: true }, ['phone', key, JSON.stringify(key)].join(' '))
  const [short, long, quoted] = log.split(' ')
  assert.match(short, /^DEVICE_\d+$/)
  assert.match(long, /^DEVICE_\d+$/)
  assert.notEqual(short, long)
  assert.equal(quoted, JSON.stringify(long))
})

test('only a missing fresh healthy notification permits a bounded retry', async () => {
  const actions = []
  const timeout = Object.assign(new Error('superseded'), { name: 'TimeoutError' })
  let seen = 0
  const page = { getByText: () => ({ waitFor: async ({ state }) => {
    actions.push(state)
    if (state === 'visible' && ++seen !== 2) throw timeout
  } }) }
  const refresh = { click: async () => actions.push('click') }
  await verifyHealthyRefresh(page, refresh, 'updated')
  assert.deepEqual(actions, ['hidden', 'click', 'visible', 'hidden', 'click', 'visible'])
  await assert.rejects(verifyHealthyRefresh(page, refresh, 'updated'), error => error === timeout)
  assert.equal(seen, 4)
  const failed = { click: async () => { throw new Error('click failed') } }
  await assert.rejects(verifyHealthyRefresh(page, failed, 'updated'), /click failed/)
  assert.equal(actions.length, 13)
})
