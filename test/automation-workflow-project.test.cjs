// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const apps = require('./device-apps/apps.json')
const example = require('../docs/scrcpy-plus/automation/sp-check-project.json')
const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { AutomationSessions } = load('src/main/automation/sessions.ts')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { automationTools } = load('src/mcp/workflowTools.ts')

const platforms = ['android', 'harmony', 'ios']
const devices = ['android:fixture-a', 'fixture-h', 'ios:fixture-i']
const enabled = new Set([
  'sessions.start', 'apps.list', 'apps.info', 'apps.start', 'apps.top', 'layout.dump', 'screen.capture',
  'input.key', 'input.tap',
])
const ability = { android: apps.android.bundle + '/.MainActivity', harmony: 'EntryAbility' }
const size = { width: 390, height: 844 }

test('project fields are closed, bounded and independent of the source object', () => {
  for (const project of [
    null, { apps: [], path: 'x' }, { apps: {}, variables: {} },
    { apps: { check: { android: 'invalid name' } } },
    { apps: { check: { ios: 'a'.repeat(256) } } },
    { apps: { check: { ios: '-invalid.app' } } },
    { apps: { check: { desktop: 'org.example' } } },
    { apps: { check: {} } },
    { apps: { constructor: { ios: 'org.example' } } },
    { apps: Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['app' + i, { ios: 'org.example' }])) },
  ]) assert.throws(() => parseWorkflow({ ...example, project }), { code: 'INVALID_ARGUMENT' })
  for (const step of [
    { action: 'assert_app', name: 'a', app: 'check' },
    { action: 'open_app', app: '__proto__' },
    { action: 'open_app', app: 'a b' },
  ]) assert.throws(() => parseWorkflow({ ...example, steps: [step] }), { code: 'INVALID_ARGUMENT' })
  const input = structuredClone(example)
  const parsed = parseWorkflow(input)
  input.project.apps.check.ios = 'org.example.changed'
  assert.deepEqual(parsed, example)
})

test('mapped launch retains launch permissions and only batch schemas advertise mappings', () => {
  assert.throws(() => parseWorkflow(example, ['view']), { code: 'UNAUTHORIZED' })
  const tools = automationTools({ allow: ['view'], platforms })
  const steps = tools.phone_test.parameters.steps.items.oneOf
  assert.equal(steps.some(s => s.properties.action.enum.includes('open_app')), false)
  assert.equal(steps.some(s => s.properties.app), true)
  assert.equal(tools.phone_parallel.parameters.step.oneOf.some(s => s.properties.app), false)
  assert.deepEqual(tools.phone_replay.parameters.recording.properties.project, tools.phone_test.parameters.project)
})

function layout(platform, { title, bundle } = apps[platform]) {
  if (platform === 'ios') {
    const rect = { x: 10, y: 50, width: 320, height: 44 }
    return {
      artifact: { mimeType: 'application/json' },
      bytes: Buffer.from(JSON.stringify({
        screenWidth: size.width, screenHeight: size.height,
        elements: [{ type: 'XCUIElementTypeStaticText', label: title, visible: true, rect }],
      })),
    }
  }
  const node = platform === 'android'
    ? `node class="android.widget.TextView" package="${bundle}"`
    : `Text bundleName="${bundle}"`
  return {
    artifact: { mimeType: 'application/xml', ...size },
    bytes: Buffer.from(`<hierarchy rotation="0"><${node} text="${title}" bounds="[10,50][330,94]"/></hierarchy>`),
  }
}

// The real workflow entry points, session leases and hierarchy parsers run
// against a simulated device service. Never open a local desktop connection.
function fixture(t, { wrong, absent, allowed = platforms, replaceAt, page, allow = ['view', 'launch', 'input'] } = {}) {
  const sessions = new AutomationSessions('project')
  const inventory = platforms.map((platform, i) => ({
    key: devices[i], platform, transport: 'usb', state: 'ready', name: 'SP Check fixture',
    connectionId: devices[i].split(':').at(-1), connectionGeneration: 1, androidAttachment: 1,
    enabled: new Set(enabled),
  }))
  const calls = []
  const taps = []
  const requests = op => calls.filter(([name]) => name === op).map(([, params]) => params)
  const call = async (op, params, context) => {
    calls.push([op, params])
    const target = inventory.find(row => row.key === params.device)
    const platform = target?.platform
    switch (op) {
      case 'devices.list':
        if (requests(op).length === replaceAt) inventory[0].androidAttachment++
        return { devices: inventory.map(({ enabled, ...row }) => ({
          ...row, capabilities: deviceCapabilities(row, enabled, !!sessions.forDevice(row.key)),
        })) }
      case 'sessions.start':
        return sessions.start(target, context, async () => {
          const session = sessions.register(target, { close: async () => {} }, false)
          sessions.setState(session, 'running')
        })
      case 'sessions.wait': return sessions.wait(params.session, 'running', context)
      case 'sessions.get': return sessions.get(params.session)
      case 'sessions.release': return sessions.releaseLease(params.lease, context)
      case 'apps.list': {
        // A different installed app can have the missing identifier as its label.
        const bundles = [platform === absent ? 'org.example.other' : apps[platform].bundle]
        return params.withAndroidUser ? { bundles, androidUserId: 10 } : bundles
      }
      case 'apps.info': return { bundleName: params.bundle, mainAbility: ability[platform] }
      case 'apps.start':
        sessions.assertInputOwner(params.device, context)
        return { completed: true }
      case 'apps.top': return { name: platform === wrong ? 'org.example.other' : page?.bundle ?? apps[platform].bundle }
      case 'input.key': return { observationToken: 'key' }
      case 'input.tap': {
        const { deviceKey } = sessions.requireLease(params.session, context.clientId)
        sessions.assertInputOwner(deviceKey, context)
        taps.push([deviceKey, params.x, params.y])
        return { observationToken: 'tap' }
      }
      case 'layout.dump':
        if (!page) return layout(platform)
        if (taps.some(([device]) => device === params.device))
          return layout(platform, { title: 'Confirmed', bundle: page.bundle })
        return page.read(platform, requests(op).filter(p => p.device === params.device).length)
      case 'screen.capture': return {
        frame: { ...size, sessionId: params.session, frameId: String(calls.length), stale: false },
        bytes: Uint8Array.of(1),
      }
      default: throw Error('Unexpected operation ' + op)
    }
  }
  const signal = new AbortController().signal
  const disk = new Map()
  const desktop = new DesktopWorkflow({
    call, recorder: {}, ready: async () => true,
    store: { get: k => disk.get(k), set: (k, v) => disk.set(k, structuredClone(v)) },
  })
  const policy = { mode: 'automation', platforms: allowed, allow }
  const automation = new PhoneAutomation(call, policy, bytes => bytes, async () => {})
  t.after(() => {
    automation.close()
    assert.equal(sessions.hasLeases(), false)
  })
  async function run(entry, script = example, selected = devices, image = false) {
    const args = { devices: selected, parallelism: 3 }
    if (entry === 'desktop') {
      const saved = await desktop.handle({ command: 'save', name: 'SP Check', script })
      assert.deepEqual(saved.saved, [{ name: 'SP Check', script }])
      const loaded = (await desktop.handle({ command: 'list' })).saved[0].script
      assert.deepEqual(loaded, script)
      return (await desktop.handle({ command: 'run', script: loaded, ...args })).report
    }
    if (entry === 'CLI') {
      const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
      let output = ''
      const code = await runCli([
        'workflow', 'run', '--file', '-', '--json', '--parallelism', '3',
        ...selected.flatMap(key => ['--device', key]),
      ], { signal, stdin: [JSON.stringify(script)], stdout: s => { output += s }, stderr: assert.fail })
      const result = JSON.parse(output)
      assert.equal(result.ok, true)
      assert.equal(code, result.data.passed ? 0 : 1)
      return result.data
    }
    const input = entry === 'phone_test'
      ? { project: script.project, steps: script.steps }
      : { recording: script }
    return automation.run(entry, { ...args, ...input, image }, 120000, signal)
  }
  return { inventory, calls, requests, taps, run }
}

for (const entry of ['desktop', 'CLI', 'phone_replay', 'phone_test']) {
  test(entry + ' checks only the mappings and capabilities used on each platform', async t => {
    const f = fixture(t)
    const script = structuredClone(example)
    delete script.project.apps.check.harmony
    delete script.project.apps.check.ios
    const [launch, verify] = script.steps
    script.steps = [
      { ...launch, platform: 'android' },
      { ...verify, platform: 'android' },
      { action: 'key', key: 'down', platform: 'harmony' },
    ]
    f.inventory[2].enabled.clear()
    const report = await f.run(entry, script)
    assert.equal(report.preflight, undefined)
    assert.equal(report.succeeded, 2)
    assert.deepEqual(report.results.map(row => row.steps.map(step => step.index)), [[1, 2], [3], []])
    assert.equal(report.results[2].noApplicableSteps, true)
    assert.deepEqual(f.requests('apps.start').map(item => item.device), [devices[0]])
    assert.equal(f.requests('input.key').length, 1)
    assert.deepEqual(f.requests('sessions.start').map(item => item.device).sort(), devices.slice(0, 2))
  })

  test(entry + ' binds the attachment before starting a session on a reused key', async t => {
    const f = fixture(t, { replaceAt: 2 })
    const report = await f.run(entry, example, [devices[0]])
    assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
    assert.deepEqual(f.calls.map(([op]) => op), ['devices.list', 'devices.list'])
  })

  test(entry + ' launches and checks SP Check on all platforms in one batch', async t => {
    const f = fixture(t)
    const report = await f.run(entry)
    assert.equal(report.passed, true, JSON.stringify(report))
    assert.equal(report.succeeded, 3)
    assert.deepEqual(report.results.map(row => row.device), devices)
    for (const row of report.results) {
      assert.deepEqual(row.steps.map(step => step.action), ['open_app', 'assert_app', 'wait'])
      assert.equal(row.skipped, 0)
    }
    const [android, harmony, ios] = devices
    assert.deepEqual(f.requests('apps.info').find(p => p.device === android), {
      device: android, bundle: apps.android.bundle, androidUserId: 10,
    })
    assert.deepEqual(f.requests('apps.start').sort((a, b) => devices.indexOf(a.device) - devices.indexOf(b.device)), [
      { device: android, bundle: apps.android.bundle, ability: ability.android, androidUserId: 10 },
      { device: harmony, bundle: apps.harmony.bundle, ability: ability.harmony },
      { device: ios, bundle: apps.ios.bundle },
    ])
    assert.equal(f.requests('sessions.release').length, 3)
    for (const device of devices) {
      const operations = f.calls.filter(([, p]) => p.device === device).map(([op]) => op)
      assert.ok(operations.indexOf('apps.top') > operations.indexOf('apps.start'))
      assert.ok(operations.lastIndexOf('layout.dump') > operations.indexOf('apps.top'))
    }
  })

  test(entry + ' reports all project issues before opening even the valid target', async t => {
    const f = fixture(t)
    const script = structuredClone(example)
    delete script.project.apps.check.harmony
    f.inventory[2].enabled.delete('apps.top')
    const report = await f.run(entry, script)
    assert.equal(report.passed, false)
    assert.deepEqual(report.preflight, [
      { device: devices[1], reason: 'missing-app', key: 'check' },
      { device: devices[2], reason: 'unsupported' },
    ])
    assert.deepEqual(report.results.map(r => r.skipped), [3, 3, 3])
    assert.ok(f.calls.every(([op]) => op === 'devices.list'))
  })
}

test('a replacement during CLI session startup releases the lease without launching', async t => {
  const f = fixture(t, { replaceAt: 3 })
  const report = await f.run('CLI', example, [devices[0]])
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.equal(f.requests('sessions.release').length, 1)
  assert.equal(f.requests('apps.start').length, 0)
})

test('a wrong foreground app fails only that target and skips its SPProof wait', async t => {
  const f = fixture(t, { wrong: 'harmony' })
  const report = await f.run('desktop')
  assert.equal(report.passed, false)
  assert.equal(report.succeeded, 2)
  assert.deepEqual(report.results.map(row => row.passed), [true, false, true])
  const failed = report.results[1]
  assert.equal(failed.steps[1].action, 'assert_app')
  assert.equal(failed.steps[1].code, 'ASSERTION_FAILED')
  assert.equal(failed.skipped, 1)
  assert.equal(f.requests('sessions.release').length, 3)
})

test('MCP rejects disallowed project targets before running any device', async t => {
  const f = fixture(t, { allowed: ['android', 'harmony'] })
  const report = await f.run('phone_replay')
  assert.deepEqual(report.preflight, [{ device: devices[2], reason: 'unsupported' }])
  assert.equal(f.requests('sessions.start').length, 0)
})

test('iOS rejects all directional keys and Back before even an earlier mapped launch', async t => {
  for (const step of [
    ...['up', 'down', 'left', 'right'].map(key => ({ action: 'key', key })),
    { action: 'back' },
  ]) {
    const f = fixture(t)
    const script = { ...example, steps: [example.steps[0], step] }
    const report = await f.run('phone_test', script)
    assert.deepEqual(report.preflight, [{ device: devices[2], reason: 'unsupported' }])
    assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
  }
})

test('the same preflight allows iOS text keys and directional input on Android and HarmonyOS', async t => {
  for (const [targets, keys] of [
    [[devices[2]], ['enter', 'backspace', 'tab']],
    [devices.slice(0, 2), ['up', 'down', 'left', 'right']],
  ]) {
    const f = fixture(t)
    const steps = [example.steps[1], ...keys.map(key => ({ action: 'key', key }))]
    const report = await f.run('desktop', { ...example, steps }, targets)
    assert.equal(report.passed, true)
    assert.equal(f.requests('input.key').length, targets.length * keys.length)
  }
})

test('MCP checks final screen support even for a mapped assertion alone', async t => {
  const f = fixture(t)
  f.inventory[1].enabled.delete('screen.capture')
  const script = { ...example, steps: [example.steps[1]] }
  const report = await f.run('phone_test', script, devices, true)
  assert.deepEqual(report.preflight, [{ device: devices[1], reason: 'unsupported' }])
  assert.equal(f.requests('sessions.start').length, 0)
})

test('a mapped identifier never falls back to a display name', async t => {
  const f = fixture(t, { absent: 'android' })
  const report = await f.run('desktop', example, [devices[0]])
  assert.equal(report.passed, false)
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.requests('apps.list'), [{ device: devices[0], withAndroidUser: true }])
  assert.equal(f.requests('apps.start').length, 0)
})

test('legacy single-name steps still resolve labels and compare exact foreground identifiers', async t => {
  const f = fixture(t)
  const script = { version: 1, steps: [
    { action: 'open_app', name: 'SP Check' },
    { action: 'assert_app', name: apps.android.bundle },
  ] }
  const report = await f.run('desktop', script, [devices[0]])
  assert.equal(report.passed, true)
  assert.deepEqual(f.requests('apps.list')[1], { device: devices[0], matchLabel: 'SP Check', androidUserId: 10 })
  assert.equal(f.requests('apps.start')[0].bundle, apps.android.bundle)
})

// A synthetic order page, independent of the SP Check app and its identifiers.
const orderBundle = 'org.example.orders'
const confirm = {
  android: { resourceId: orderBundle + ':id/confirm' },
  harmony: { label: '确认', role: 'Button' },
  ios: { label: 'Continue' },
}
const orderScript = {
  version: 1,
  project: { apps: {}, controls: { confirm } },
  steps: [
    { action: 'pause', ms: 1 },
    { action: 'tap', control: 'confirm' },
    { action: 'assert_text', text: 'Confirmed' },
  ],
}
const centers = [[devices[0], 90, 120], [devices[1], 200, 240], [devices[2], 240, 620]]
const controls = {
  android: '<node class="android.widget.Button" package="org.example.orders" resource-id="org.example.orders:id/confirm" ' +
    'enabled="true" clickable="true" text="Pay" bounds="[20,100][160,140]"/>',
  harmony: '<Link text="确认" bounds="[20,80][160,120]"/><Button text="确认" bounds="[120,210][280,270]"/>',
  ios: [{ type: 'XCUIElementTypeButton', label: 'Continue', rect: { x: 140, y: 600, width: 200, height: 40 } }],
}
function orderPage(overrides = {}) {
  return {
    bundle: orderBundle,
    read(platform, read) {
      const body = overrides[platform]?.(controls[platform], read) ?? controls[platform]
      if (platform === 'ios') return {
        artifact: { mimeType: 'application/json' },
        bytes: Buffer.from(JSON.stringify({ screenWidth: size.width, screenHeight: size.height, elements: body })),
      }
      return {
        artifact: { mimeType: 'application/xml', ...size },
        bytes: Buffer.from('<hierarchy rotation="0">' + body + '</hierarchy>'),
      }
    },
  }
}

function checkTaps(f, expected) {
  assert.deepEqual(f.calls.filter(([op]) => op.startsWith('input.')).map(([op]) => op), expected.map(() => 'input.tap'))
  assert.deepEqual(f.taps.sort((a, b) => devices.indexOf(a[0]) - devices.indexOf(b[0])), expected)
  assert.equal(f.requests('sessions.release').length, f.requests('sessions.start').length)
}

test('a visible loading indicator blocks a view-only wait until it clears on each platform', async t => {
  const page = orderPage({
    android: (xml, read) => '<node class="FrameLayout" bounds="[0,0][390,844]">' + xml + '</node>' +
      (read === 1 ? '<node class="android.widget.ProgressBar" clickable="false" bounds="[80,110][100,130]"/>' : ''),
    harmony: (_, read) => '<Button enabled="true" visible="true" clickable="true" text="确认" bounds="[10,10][90,50]"/>' +
      `<LoadingProgress visible="${read === 1}" clickable="false" bounds="[30,15][70,45]"/>`,
    ios: ([node], read) => [
      { ...node, enabled: true, visible: true },
      { type: 'XCUIElementTypeActivityIndicator', visible: read === 1, rect: node.rect },
    ],
  })
  const f = fixture(t, { page, allow: ['view'] })
  for (const device of f.inventory)
    device.enabled = new Set(['sessions.start', 'layout.dump', 'screen.capture', 'apps.top'])
  const script = { ...orderScript, steps: [{ action: 'wait_clickable', control: 'confirm' }] }
  const report = await f.run('phone_test', script)
  assert.equal(report.succeeded, 3, JSON.stringify(report))
  for (const device of devices)
    assert.equal(f.requests('layout.dump').filter(p => p.device === device).length, 2)
  checkTaps(f, [])
})

test('the tap stops if a loading indicator returns after a successful wait', async t => {
  const f = fixture(t, { page: orderPage({
    android: (xml, read) => xml + (read === 1 ? '' :
      '<node class="android.widget.ProgressBar" clickable="false" bounds="[80,110][100,130]"/>'),
  }) })
  const script = { ...orderScript, steps: [
    { action: 'wait_clickable', control: 'confirm' }, { action: 'tap', control: 'confirm' },
  ] }
  const report = await f.run('CLI', script, [devices[0]])
  assert.deepEqual(report.results[0].steps.map(s => [s.ok, s.code]), [[true, undefined], [false, 'AMBIGUOUS_TARGET']])
  checkTaps(f, [])
})

const loading = {
  android: { resourceId: orderBundle + ':id/progress' },
  harmony: { role: 'Text', label: '请稍候' },
  ios: { role: 'ActivityIndicator' },
}
const loadingProject = { apps: {}, controls: { loading, confirm } }
const gone = { action: 'wait_gone', control: 'loading', timeoutMs: 1400 }

function loadingPage(stuck) {
  return orderPage({
    android(xml, read) {
      // A transient empty read must not authorize a tap on the next, still busy page.
      if (stuck && read === 1) return ''
      const ready = '<node class="android.widget.TextView" package="org.example.orders" enabled="true" ' +
        'visible-to-user="true" text="Ready" bounds="[10,10][100,50]"/>'
      const mask = '<node class="android.widget.ProgressBar" package="org.example.orders" enabled="true" ' +
        'visible-to-user="true" clickable="false" resource-id="org.example.orders:id/progress" bounds="[10,200][80,240]"/>'
      return ready + xml.replace('clickable=', 'visible-to-user="true" clickable=') + (stuck || read === 1 ? mask : '')
    },
    harmony(_, read) {
      const text = (label, y) =>
        `<Text visible="true" enabled="true" clickable="false" text="${label}" bounds="[10,${y}][320,${y + 40}]"/>`
      const submit = '<Button enabled="true" visible="true" clickable="true" text="确认" bounds="[120,210][280,270]"/>'
      return submit + text('Ready', 10) + (read === 1 ? text('请稍候', 300) : '') +
        (stuck ? text('Still LOADING records', 400) : '')
    },
    ios: ([button], read) => [
      { ...button, visible: true, enabled: true },
      { type: 'XCUIElementTypeStaticText', label: 'Ready', visible: true, enabled: true,
        rect: { x: 10, y: 10, width: 100, height: 40 } },
      ...(read === 1 ? [{ type: 'XCUIElementTypeActivityIndicator', visible: true, enabled: true,
        rect: { x: 10, y: 200, width: 40, height: 40 } }] : []),
    ],
  })
}

test('view-only MCP waits for non-interactive loading controls to leave each hierarchy', async t => {
  const f = fixture(t, { page: loadingPage(false), allow: ['view'] })
  for (const device of f.inventory)
    device.enabled = new Set(['sessions.start', 'layout.dump', 'apps.top'])
  const report = await f.run('phone_test', { version: 1, project: loadingProject, steps: [gone] })
  assert.equal(report.succeeded, 3, JSON.stringify(report))
  for (const device of devices)
    assert.equal(f.requests('layout.dump').filter(p => p.device === device).length, 2)
  checkTaps(f, [])
})

for (const entry of ['desktop', 'CLI', 'phone_replay', 'phone_test']) {
  test(entry + ' rejects empty reads and lingering loading text before submitting an order', async t => {
    const f = fixture(t, { page: loadingPage(true) })
    const script = {
      version: 1, project: loadingProject,
      steps: [gone, { action: 'wait_gone', text: 'Loading', platform: 'harmony', timeoutMs: 1400 },
        ...orderScript.steps.slice(1)],
    }
    const report = await f.run(entry, script)
    assert.equal(report.succeeded, 1, JSON.stringify(report))
    const [returned, lingering, clear] = report.results
    for (const [row, index] of [[returned, 1], [lingering, 2]]) {
      const failure = row.steps.at(-1)
      assert.deepEqual([failure.index, failure.action, failure.code, failure.waitReason],
        [index, 'wait_gone', 'TIMEOUT', 'present'])
      assert.equal(row.skipped, script.steps.length - index)
    }
    assert.ok(lingering.steps[0].ok)
    assert.deepEqual(clear.steps.map(s => [s.index, s.action, s.ok]), [
      [1, 'wait_gone', true], [3, 'tap', true], [4, 'assert_text', true],
    ])
    assert.deepEqual(clear.platformSkips.map(s => s.index), [2])
    checkTaps(f, [centers[2]])
  })

  test(entry + ' waits for a mapped button, then taps its new center only on the ready device', async t => {
    const script = {
      ...orderScript,
      steps: [{ action: 'wait_clickable', control: 'confirm', timeoutMs: 1400 }, ...orderScript.steps.slice(1)],
    }
    const f = fixture(t, { page: orderPage({
      android(xml, read) {
        const button = xml.replace('clickable=', 'visible-to-user="true" clickable=')
        if (read === 1) return button.replace('enabled="true"', 'enabled="false"')
        // It moves after the successful poll. The tap needs a fresh lookup.
        return read === 2 ? button : button.replace('[20,100][160,140]', '[120,200][260,240]')
      },
      harmony: () => [10, 90].map(y =>
        `<Button enabled="true" visible="true" clickable="true" text="确认" bounds="[10,${y}][90,${y + 40}]"/>`,
      ).join(''),
      ios: ([node]) => [
        { ...node, enabled: true, visible: true },
        { type: 'XCUIElementTypeActivityIndicator', visible: true, rect: { x: 220, y: 600, width: 40, height: 40 } },
      ],
    }) })
    const report = await f.run(entry, script)
    assert.equal(report.succeeded, 1, JSON.stringify(report))
    const [ready, duplicate, covered] = report.results
    assert.deepEqual(ready.steps.map(s => [s.action, s.ok]), [
      ['wait_clickable', true], ['tap', true], ['assert_text', true],
    ])
    checkTaps(f, [[devices[0], 190, 220]])
    for (const [row, reason] of [[duplicate, 'ambiguous'], [covered, 'obscured']]) {
      assert.equal(row.skipped, 2)
      assert.deepEqual(row.steps.map(s => [s.index, s.action, s.ok, s.code, s.waitReason]), [
        [1, 'wait_clickable', false, 'TIMEOUT', reason],
      ])
      assert.ok(f.requests('layout.dump').filter(p => p.device === row.device).length > 1)
    }
  })

  test(entry + ' resolves a single mapped tap to three distinct controls at step 2', async t => {
    const f = fixture(t, { page: orderPage() })
    const report = await f.run(entry, orderScript)
    assert.equal(report.passed, true, JSON.stringify(report))
    assert.equal(report.succeeded, 3)
    for (const row of report.results) {
      assert.deepEqual(row.steps.map(s => [s.index, s.action]), [[1, 'pause'], [2, 'tap'], [3, 'assert_text']])
      assert.equal(row.skipped, 0)
    }
    checkTaps(f, centers)
    assert.deepEqual(f.requests('apps.top'), [{ device: devices[0] }, { device: devices[0] }])
  })
}

for (const [scenario, platform, code, change] of [
  ['missing mapping', 'ios', 'NOT_FOUND'],
  ['unmatched label', 'ios', 'NOT_FOUND', ([node]) => [{ ...node, label: 'Continue later' }]],
  ['duplicate', 'harmony', 'AMBIGUOUS_TARGET', xml => xml + '<Button text="确认" bounds="[20,10][70,40]"/>'],
  ['hidden duplicate', 'harmony', 'AMBIGUOUS_TARGET', xml => xml + '<Button visible="false" text="确认"/>'],
  ['covered center', 'android', 'AMBIGUOUS_TARGET', xml => xml + '<Button text="Cancel" bounds="[70,110][100,130]"/>'],
  ['incomplete layout', 'harmony', 'UNAVAILABLE', xml => xml + '<Button text="Cancel"/>'],
  ['hidden ancestor', 'harmony', 'UNAVAILABLE', xml => '<Row visible="false">' + xml + '</Row>'],
  ['disabled', 'ios', 'UNAVAILABLE', ([node]) => [{ ...node, enabled: false }]],
  ['late disabled duplicate', 'ios', 'AMBIGUOUS_TARGET', (nodes, read) => read === 1 ? nodes :
    [...nodes, { ...nodes[0], enabled: false, rect: { x: 10, y: 20, width: 100, height: 50 } }]],
  ['wrong resource owner', 'android', 'UNAVAILABLE', xml => xml.replace('package="org.example.orders"', 'package="org.other"')],
  ['wrong foreground', 'android', 'ASSERTION_FAILED'],
]) {
  test('mapped tap stops only the affected device before input: ' + scenario, async t => {
    const script = structuredClone(orderScript)
    if (scenario === 'missing mapping') delete script.project.controls.confirm[platform]
    const f = fixture(t, { page: orderPage({ [platform]: change }), wrong: scenario === 'wrong foreground' && platform })
    const report = await f.run('phone_test', script)
    assert.equal(report.succeeded, 2, JSON.stringify(report))
    const index = platforms.indexOf(platform)
    const row = report.results[index]
    assert.equal(row.device, devices[index])
    assert.equal(row.skipped, 1)
    assert.deepEqual(row.steps.map(s => [s.index, s.action, s.code]), [[1, 'pause', undefined], [2, 'tap', code]])
    checkTaps(f, centers.filter((_, i) => i !== index))
  })
}

test('a role alone must still identify a unique control', async t => {
  const script = structuredClone(orderScript)
  script.project.controls.confirm.harmony = { role: 'Button' }
  const f = fixture(t, { page: orderPage() })
  assert.equal((await f.run('desktop', script, [devices[1]])).passed, true)
  checkTaps(f, [centers[1]])

  const duplicate = fixture(t, { page: orderPage({ harmony: xml => xml.replace('Link', 'Button') }) })
  const report = await duplicate.run('desktop', script, [devices[1]])
  assert.equal(report.results[0].steps[1].code, 'AMBIGUOUS_TARGET')
  checkTaps(duplicate, [])
})

test('an Android-only mapped tap needs no selector or tap grant on the other devices', async t => {
  const script = structuredClone(orderScript)
  script.project.controls.confirm = { android: confirm.android }
  script.steps = [script.steps[0], { ...script.steps[1], platform: 'android' }, script.steps[0]]
  const f = fixture(t, { page: orderPage() })
  for (const device of f.inventory.slice(1)) device.enabled = new Set(['sessions.start'])
  const report = await f.run('desktop', script)
  assert.equal(report.passed, true, JSON.stringify(report))
  assert.deepEqual(report.results.map(row => row.steps.map(step => step.index)), [[1, 2, 3], [1, 3], [1, 3]])
  checkTaps(f, [centers[0]])
})

test('literal label taps need no project', async t => {
  const legacy = fixture(t, { page: orderPage() })
  const report = await legacy.run('CLI', { version: 1, steps: [{ action: 'tap', label: 'Continue' }] }, [devices[2]])
  assert.equal(report.passed, true)
  checkTaps(legacy, [centers[2]])
})
