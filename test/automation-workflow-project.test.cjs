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
  'sessions.start', 'apps.list', 'apps.info', 'apps.start', 'apps.top', 'layout.dump', 'screen.capture', 'input.key',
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

function layout(platform) {
  const { title, bundle } = apps[platform]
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
function fixture(t, { wrong, absent, allowed = platforms, replaceAt } = {}) {
  const sessions = new AutomationSessions('project')
  const inventory = platforms.map((platform, i) => ({
    key: devices[i], platform, transport: 'usb', state: 'ready', name: 'SP Check fixture',
    connectionId: devices[i].split(':').at(-1), connectionGeneration: 1, androidAttachment: 1,
    enabled: new Set(enabled),
  }))
  const calls = []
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
      case 'apps.top': return { name: platform === wrong ? 'org.example.other' : apps[platform].bundle }
      case 'input.key': return { observationToken: 'key' }
      case 'layout.dump': return layout(platform)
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
  const policy = { mode: 'automation', platforms: allowed, allow: ['view', 'launch', 'input'] }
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
  return { inventory, calls, requests, run }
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
