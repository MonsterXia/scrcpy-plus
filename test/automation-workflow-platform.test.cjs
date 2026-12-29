// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { PhoneAutomation, automationTools } = load('src/mcp/workflowTools.ts')
const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
const { parseWorkflow, stepSchema } = load('src/common/automation/workflow.ts')
const { workflowVerdict, skippedAssertions } = load('src/common/automation/workflowVerdict.ts')

const android = 'android:privateA', harmony = 'privateH', ios = 'ios:0123456789abcdef'
const devices = [android, harmony, ios]
const platforms = ['android', 'harmony', 'ios']
const check = { action: 'assert_app', name: 'org.private' }
const steps = [
  { ...check, platform: 'android' },
  { action: 'pause', ms: 1 },
  { ...check, platform: 'harmony' },
  { ...check, platform: 'ios' },
]
const script = { version: 1, steps }

function setup(t, allow = ['view'], onRequest) {
  const calls = []
  const inventory = devices.map((key, i) => ({
    key, name: key, platform: platforms[i], state: 'ready', transport: 'usb',
    connectionId: key.split(':').at(-1), androidAttachment: 1, connectionGeneration: 1,
  }))
  const enabled = new Set(['sessions.start', 'layout.dump', 'apps.top', 'input.key', 'screen.capture'])
  for (const item of inventory) item.capabilities = deviceCapabilities(item, enabled)
  let failing = harmony
  const call = async (op, params) => {
    const key = params.device ?? params.session ?? params.lease
    calls.push([op, key])
    onRequest?.(op, inventory)
    switch (op) {
      case 'devices.list': return { devices: inventory }
      case 'sessions.start': return { deviceKey: key, platform: inventory.find(item => item.key === key).platform, sessionId: key, leaseId: key }
      case 'sessions.wait':
      case 'sessions.get': return { state: 'running' }
      case 'sessions.release': return {}
      case 'input.key': return { observationToken: 'ack' }
      case 'apps.top': return { name: key === failing ? 'other' : check.name }
      case 'layout.dump': return {
        artifact: { mimeType: 'application/xml', width: 80, height: 80 },
        bytes: Buffer.from('<hierarchy><node text="OK" bounds="[0,0][80,80]"/></hierarchy>'),
      }
      case 'screen.capture': return {
        frame: { sessionId: key, frameId: 'f', width: 80, height: 80, stale: false },
        bytes: Uint8Array.of(8),
      }
      default: throw Error('Unexpected ' + op)
    }
  }
  let history = { limit: 20, entries: [] }
  const desktop = new DesktopWorkflow({
    recorder: {}, call, ready: async () => true,
    historyStore: {
      getForUpdate: () => history,
      set: (_key, value) => { history = value },
    },
    readCheckpoint: async key => {
      calls.push(['checkpoint', key])
      return { metadata: { width: 1, height: 1 }, png: Uint8Array.of(1) }
    },
  })
  const connection = new PhoneAutomation(call, { mode: 'automation', platforms, allow }, bytes => bytes, async () => {})
  t.after(() => connection.close())
  const signal = new AbortController().signal
  return {
    calls, inventory, call, fix: () => { failing = undefined }, history: () => history,
    desktop: (options = {}) => desktop.handle({ command: 'run', script, devices, parallelism: 1, ...options }),
    observe: device => connection.run('phone_observe', { device, image: false }, 60000, signal),
    preview: runId => desktop.handle({ command: 'preview-report', runId }),
    mcp: (name, fields) => connection.run(name, { devices, parallelism: 1, ...fields }, 60000, signal),
    async cli(keys, content, output, flags = []) {
      const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-platform-'))
      t.after(() => fs.rm(dir, { recursive: true, force: true }))
      const file = path.join(dir, 'report.xml')
      let stdout = ''
      const code = await runCli([
        'workflow', 'run', '--file', '-', '--json', '--junit', file, '--parallelism', '1',
        ...keys.flatMap(key => ['--device', key]), ...flags,
      ], { signal, stdin: [JSON.stringify(content)], stdout: s => { stdout += s }, stderr: assert.fail })
      assert.equal(code, output)
      return { report: JSON.parse(stdout).data, xml: await fs.readFile(file, 'utf8') }
    },
  }
}

test('closed step schemas preserve only explicit platforms and authorize all actions before filtering', async t => {
  assert.deepEqual(parseWorkflow(script), script)
  const { parseDraft } = load('src/common/automation/workflowDraft.ts')
  assert.deepEqual(parseDraft(script, ['view']), script)
  const denied = { version: 1, steps: [{ action: 'home', platform: 'ios' }] }
  assert.throws(() => parseDraft(denied, ['view']), { code: 'UNAUTHORIZED' })
  for (const platform of ['all', 'Android', ['ios'], '', null, false])
    assert.throws(() => parseWorkflow({ version: 1, steps: [{ ...check, platform }] }), { code: 'INVALID_ARGUMENT' })
  for (const rule of stepSchema(['view', 'input', 'launch']).oneOf)
    assert.deepEqual(rule.properties.platform.enum, platforms)
  const f = setup(t)
  await assert.rejects(f.mcp('phone_test', { devices: [android], steps: [{ action: 'home', platform: 'ios' }] }), { code: 'UNAUTHORIZED' })
  assert.deepEqual(f.calls, [])
})

function mixed(report) {
  assert.equal(report.passed, false)
  assert.equal(report.succeeded, 2)
  assert.deepEqual(report.results.map(row => row.steps.map(step => step.index)), [[1, 2], [2, 3], [2, 4]])
  assert.deepEqual(report.results.map(row => row.platformSkips.map(skip => skip.index)), [[3, 4], [1], [1, 3]])
  assert.deepEqual(report.results.map(row => row.skipped), [2, 2, 2])
  assert.deepEqual(report.results.map(row => workflowVerdict(row, steps)), ['verified', 'assertionFailed', 'verified'])
  for (const row of report.results) {
    assert.equal(skippedAssertions(row, steps), true)
    assert.equal(row.platform, platforms[devices.indexOf(row.device)])
    for (const skip of row.platformSkips) {
      assert.equal(skip.reason, 'platform-mismatch')
      assert.equal(skip.platform, steps[skip.index - 1].platform)
    }
  }
  assert.equal(report.results[1].steps[1].code, 'ASSERTION_FAILED')
}

test('multiple checkpoints retain original indices across platform skips and a failure on another platform', async t => {
  const f = setup(t)
  const { checkpoints, report } = await f.desktop({ checkpoints: [4, 1, 3], parallelism: 3 })
  mixed(report)
  assert.deepEqual(checkpoints.map(c => c.index), [1, 3, 4])
  assert.deepEqual(checkpoints.map(c => c.frames.map(f => f.shot.status)), [
    ['captured', 'platform', 'platform'], ['platform', 'failed', 'platform'], ['platform', 'missed', 'captured'],
  ])
  for (const c of checkpoints) assert.deepEqual(c.frames.map(f => f.device), devices)
  assert.deepEqual(f.calls.filter(([op]) => op === 'checkpoint').map(([, key]) => key).sort(), [android, ios])
})

test('desktop checkpoints and failure-only retries stay anchored to the original step', async t => {
  const f = setup(t)
  const first = await f.desktop({ checkpoint: 1 })
  mixed(first.report)
  assert.deepEqual(first.checkpoint.frames.map(row => row.shot.status), ['captured', 'platform', 'platform'])
  assert.deepEqual(f.calls.filter(([op]) => op === 'checkpoint'), [['checkpoint', android]])
  assert.deepEqual(first.runInfo.eligible.map(row => row.device), [harmony])
  const { preview } = await f.preview(first.runInfo.id)
  assert.deepEqual(preview.devices[2].steps.map(step => step.action.split(' ')[0]), ['1', '2', '3', '4'])
  assert.match(preview.devices[2].steps[0].result, /Android/)
  assert.doesNotMatch(JSON.stringify(preview), /private|0123456789abcdef/)
  f.calls.length = 0
  f.fix()
  const retry = await f.desktop({ devices: [harmony], retryOf: first.runInfo.id, checkpoint: 3 })
  assert.equal(retry.report.passed, true)
  assert.deepEqual(retry.report.results[0].steps.map(step => step.index), [2, 3])
  assert.equal(retry.checkpoint.frames[0].shot.status, 'captured')
  assert.deepEqual(f.calls.filter(([op]) => op === 'apps.top'), [['apps.top', harmony]])
})

test('CLI, JUnit and MCP retain mixed-platform outcomes and allow an explicit failed subset', async t => {
  const f = setup(t)
  const { report, xml } = await f.cli(devices, script, 1)
  mixed(report)
  assert.match(xml, /Step 3 \(assert_app\) ASSERTION_FAILED/)
  assert.match(xml, /Step 1 \(assert_app\).*platform-mismatch.*android/)
  assert.doesNotMatch(xml, /private|0123456789abcdef/)
  mixed(await f.mcp('phone_test', { steps }))
  mixed(await f.mcp('phone_replay', { recording: script }))
  f.fix()
  for (const row of [(await f.cli([harmony], script, 0)).report, await f.mcp('phone_test', { devices: [harmony], steps })]) {
    assert.equal(row.passed, true)
    assert.deepEqual(row.results.map(r => r.steps.map(s => s.index)), [[2, 3]])
  }
})

test('no applicable steps are distinct from a pass or a failed assertion, and never start a session', async t => {
  const f = setup(t)
  const only = { version: 1, steps: [steps[0]] }
  const { report, xml } = await f.cli([ios], only, 1)
  const desk = await f.desktop({ script: only, devices: [ios], checkpoint: 1 })
  assert.deepEqual(desk.runInfo.eligible, [])
  assert.equal(desk.checkpoint.frames[0].shot.status, 'platform')
  for (const result of [report, desk.report, await f.mcp('phone_parallel', { devices: [ios], step: steps[0] })]) {
    assert.equal(result.passed, false)
    assert.equal(result.results[0].noApplicableSteps, true)
    assert.deepEqual(result.results[0].steps, [])
    assert.equal(workflowVerdict(result.results[0], only.steps), 'notApplicable')
  }
  assert.match(xml, /skipped="1"/)
  assert.match(xml, /<skipped message="NO_APPLICABLE_STEPS"/)
  assert.doesNotMatch(xml, /<error|<failure/)
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
  const partly = steps.slice(0, 2)
  const row = (await f.mcp('phone_test', { devices: [ios], steps: partly })).results[0]
  assert.equal(workflowVerdict(row, partly), 'executed')
  assert.equal(skippedAssertions(row, partly), true)
  const unchecked = await f.cli([ios], { version: 1, steps: partly }, 0)
  assert.equal(unchecked.report.results[0].passed, true)
  assert.match(unchecked.xml, /skipped="1"/)
  assert.match(unchecked.xml, /<skipped message="NO_APPLICABLE_ASSERTIONS"/)
  const { workflowJUnit } = load('src/cli/junit.ts')
  const failedCleanup = workflowJUnit({ ...unchecked.report, results: [{ ...row, cleanupFailed: true, passed: false }] })
  assert.match(failedCleanup, /errors="1"/)
  assert.match(failedCleanup, /CLEANUP_FAILED/)
  assert.doesNotMatch(failedCleanup, /<skipped/)
})

test('requiring assertions blocks the entire selection before any input or lease, including queued devices', async t => {
  const f = setup(t, ['view', 'input'])
  const selected = [android, ios]
  const input = { action: 'home', platform: 'android' }
  const content = { version: 1, steps: [input, steps[0], steps[1]] }
  const options = { devices: selected, requireAssertions: true }
  const desk = await f.desktop({ ...options, script: content })
  const { report, xml } = await f.cli(selected, content, 1, ['--require-assertions'])
  for (const result of [
    desk.report, report,
    await f.mcp('phone_test', { ...options, steps: content.steps }),
    await f.mcp('phone_replay', { ...options, recording: content }),
  ]) {
    assert.deepEqual(result.preflight, [{ device: ios, reason: 'missing-assertion' }])
    assert.equal(result.passed, false)
    assert.equal(result.succeeded, 0)
    assert.deepEqual(result.results.map(r => [r.device, r.passed, r.skipped, r.steps]),
      selected.map(key => [key, false, 3, []]))
  }
  assert.deepEqual(desk.runInfo.eligible, [])
  assert.equal(f.history().entries[0].unrun, 2)
  assert.deepEqual(f.calls.map(([op]) => op), Array(4).fill('devices.list'))
  assert.match(xml, /errors="2"/)
  assert.match(xml, /name="Device 1"[^>]*><error type="PREFLIGHT_FAILED"/)
  assert.match(xml, /name="Device 2"[^>]*><error type="NO_APPLICABLE_ASSERTIONS"/)
  assert.doesNotMatch(xml, /private|0123456789abcdef|org\.|<skipped|<failure/)
})

test('strict coverage is platform-specific, excludes waits and observations, and lists every unchecked target', async t => {
  const f = setup(t)
  for (const list of [
    [steps[0]], [steps[0], { action: 'wait', text: 'OK' }, { action: 'observe' }],
    [steps[0], { action: 'assert_not_text', text: 'Error', platform: 'android' }],
  ]) {
    const report = await f.mcp('phone_test', { steps: list, requireAssertions: true })
    assert.deepEqual(report.preflight, [harmony, ios].map(device => ({ device, reason: 'missing-assertion' })))
  }
  const pause = { version: 1, steps: [steps[1]] }
  const rejected = await f.cli(devices, pause, 1, ['--require-assertions'])
  assert.deepEqual(rejected.report.preflight.map(issue => issue.device), devices)
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
  assert.equal((await f.desktop({ script: pause, requireAssertions: false })).report.passed, true)
  assert.equal((await f.cli(devices, pause, 0)).report.passed, true)
})

test('strict runs still execute applicable assertions and preserve failures on each client', async t => {
  const f = setup(t)
  const options = { requireAssertions: true }
  mixed((await f.desktop(options)).report)
  mixed(await f.mcp('phone_test', { ...options, steps }))
  const failed = await f.cli(devices, script, 1, ['--require-assertions'])
  mixed(failed.report)
  assert.match(failed.xml, /<failure type="ASSERTION_FAILED"/)
  f.fix()
  const green = await f.cli(devices, script, 0, ['--require-assertions'])
  assert.match(green.xml, /failures="0" errors="0" skipped="0"/)
  for (const result of [
    green.report, (await f.desktop(options)).report,
    await f.mcp('phone_replay', { ...options, recording: { version: 1, steps: [check] } }),
  ]) {
    assert.equal(result.passed, true)
    assert.equal(result.succeeded, 3)
    assert.ok(result.results.every(row => row.steps.some(s => s.action === 'assert_app' && s.ok)))
  }
})

test('strict mode is an explicit boolean for runs only and never alters the script', async t => {
  const f = setup(t)
  const tools = automationTools({ allow: ['view'], platforms })
  for (const name of ['phone_test', 'phone_replay'])
    assert.equal(tools[name].parameters.requireAssertions.type, 'boolean')
  assert.equal(tools.phone_parallel.parameters.requireAssertions, undefined)
  await assert.rejects(f.mcp('phone_parallel', { step: check, requireAssertions: true }), { code: 'INVALID_ARGUMENT' })
  for (const requireAssertions of [1, 'false', null]) {
    assert.equal((await f.desktop({ requireAssertions })).error, 'INVALID_ARGUMENT')
    await assert.rejects(f.mcp('phone_test', { steps, requireAssertions }), { code: 'INVALID_ARGUMENT' })
  }
  assert.throws(() => parseWorkflow({ ...script, requireAssertions: true }), { code: 'INVALID_ARGUMENT' })
  assert.deepEqual(f.calls, [])
})

test('an unsupported action cannot hide a missing assertion on a known platform', async t => {
  const f = setup(t)
  const script = { version: 1, steps: [steps[1], { action: 'back' }, steps[0]] }
  const { report, xml } = await f.cli([android, ios], script, 1, ['--require-assertions'])
  assert.deepEqual(report.preflight, [
    { device: ios, reason: 'unsupported' },
    { device: ios, reason: 'missing-assertion' },
  ])
  assert.match(xml, /name="Device 2"[^>]*><error type="NO_APPLICABLE_ASSERTIONS"/)
  assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
})

test('strict checks still enforce supported operations, project mappings and the preflight attachment', async t => {
  const f = setup(t)
  f.inventory[2].capabilities['apps.top'].available = false
  const projection = { project: { apps: { demo: { android: 'org.private' } } },
    steps: [{ action: 'assert_app', app: 'demo' }], requireAssertions: true }
  const blocked = await f.mcp('phone_test', projection)
  assert.deepEqual(blocked.preflight, [
    { device: harmony, reason: 'missing-app', key: 'demo' }, { device: ios, reason: 'unsupported' },
  ])
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
  let reads = 0
  const changed = setup(t, ['view', 'input'], (op, inventory) => {
    if (op === 'devices.list' && ++reads === 2) inventory[0].androidAttachment++
  })
  const report = await changed.mcp('phone_test', {
    devices: [android], steps: [{ action: 'home' }, check], requireAssertions: true,
  })
  assert.equal(report.passed, false)
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.ok(changed.calls.every(([op]) => op === 'devices.list'))
})

test('an unauthorized target is a permission error even when the first step targets another platform', async t => {
  const f = setup(t)
  f.inventory[0].state = 'unauthorized'
  const only = { version: 1, steps: [steps[3]] }
  const { report, xml } = await f.cli([android], only, 1)
  const desk = await f.desktop({ devices: [android], script: only })
  for (const result of [report, desk.report, await f.mcp('phone_replay', { devices: [android], recording: only })]) {
    assert.equal(result.results[0].steps[0].code, 'UNAUTHORIZED')
    assert.ok(!result.results[0].noApplicableSteps)
  }
  assert.match(xml, /<error type="UNAUTHORIZED"/)
  assert.doesNotMatch(xml, /<skipped/)
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
})

test('history and HTML distinguish platform exclusions, unchecked execution and failed checks', async t => {
  const f = setup(t)
  const { historyView } = load('src/common/automation/workflowHistory.ts')
  const content = { version: 1, steps: [steps[0], { ...steps[1], platform: 'ios' }, { ...check, platform: 'ios', name: 'other' }] }
  const { runInfo } = await f.desktop({ script: content })
  assert.deepEqual(runInfo.eligible.map(row => row.device), [ios])
  const { preview } = await f.preview(runInfo.id)
  assert.match(preview.summary, /1\s*\/\s*3/)
  assert.ok(preview.devices[1].steps.every(step => !Object.hasOwn(step, 'ok')))
  assert.deepEqual(f.history().entries[0].failures, [3])
  assert.equal(f.history().entries[0].unrun, 1)
  await f.desktop({ script: { version: 1, steps: steps.slice(0, 2) } })
  assert.equal(f.history().entries[1].executed, 2)
  const failure = { action: 'tap', label: 'absent', platform: 'ios' }
  await f.desktop({ script: { version: 1, steps: [steps[0], failure] } })
  assert.equal(f.history().entries[2].failuresWithoutChecks, 1)
  const view = historyView(f.history(), '', 0, 'all')
  assert.deepEqual([view.total.verified, view.total.failed, view.assessed, view.rate], [3, 2, 4, 75])
  assert.doesNotMatch(JSON.stringify(f.history()), /private|0123456789abcdef|android|ios|harmony|absent/)
})

test('the final image belongs to the last applicable action, and skipped inputs send no commands', async t => {
  const f = setup(t, ['view', 'input'])
  const trailing = { action: 'home', platform: 'ios' }
  const report = await f.mcp('phone_test', { devices: [android], steps: [steps[2], steps[0], trailing], image: true })
  assert.equal(report.passed, true)
  assert.deepEqual(report.results[0].steps.map(step => step.index), [2])
  assert.deepEqual(report.results[0].screen.bytes, Uint8Array.of(8))
  assert.deepEqual(f.calls.filter(([op]) => op.startsWith('input.')), [])
  assert.deepEqual(f.calls.filter(([op]) => op === 'sessions.release'), [['sessions.release', android]])
})

test('stale, ambiguous and changing target platforms cannot authorize a step', async t => {
  const f = setup(t)
  f.inventory[0].state = 'offline'
  const run = () => f.mcp('phone_test', { devices: [android], steps: [steps[0]] })
  assert.equal((await run()).results[0].steps[0].code, 'UNAVAILABLE')
  f.inventory[0].state = 'ready'
  f.inventory.push({ ...f.inventory[0], platform: 'ios' })
  assert.equal((await run()).results[0].steps[0].code, 'NOT_FOUND')
  f.inventory.pop()
  const { runWorkflow } = load('src/automation/workflowRunner.ts')
  let reads = 0
  const result = await runWorkflow({ devices: [android], script, variables: {}, parallelism: 1, image: false }, {
    signal: new AbortController().signal, deadline: Date.now() + 10000,
    requestFor: () => async (op, ...args) => {
      if (op === 'devices.list' && ++reads === 2) f.inventory[0].platform = 'ios'
      return f.call(op, ...args)
    },
  })
  assert.equal(result.results[0].steps[0].code, 'UNAVAILABLE')
  assert.ok(!f.calls.some(([op]) => op === 'apps.top'))
  assert.ok(!f.calls.some(([op]) => op === 'sessions.start'))
})

test('a same-key replacement between platform discovery and lease acquisition cannot receive input', async () => {
  let reads = 0
  const f = fixture([android], op => {
    if (op === 'devices.list' && ++reads === 2) f.devices[0].androidAttachment++
    if (op === 'input.key') return { observationToken: 'ack' }
  }, () => assert.fail('unexpected checkpoint'))
  const run = await f.run([{ action: 'home', platform: 'android' }, check], { checkpoint: 1 })
  assert.equal(run.report.results[0].steps[0].code, 'NOT_FOUND')
  assert.equal(run.checkpoint.frames[0].shot.status, 'failed')
  assert.deepEqual(run.runInfo.eligible, [])
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
})

test('a one-off USB selection with an emulator-like serial cannot be retargeted or retried', async t => {
  const key = 'android:emulator-custom'
  const step = { action: 'home', platform: 'android' }
  let reads = 0
  const f = fixture([key], op => {
    if (op === 'devices.list' && ++reads === 2) f.devices[0].androidAttachment++
    if (op === 'input.key') return { observationToken: 'ack' }
  })
  const failed = await f.run([step])
  assert.equal(failed.report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(failed.runInfo.eligible, [])
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))

  const borrowed = setup(t, ['view', 'input'])
  Object.assign(borrowed.inventory[0], { key, connectionId: 'emulator-custom' })
  await borrowed.observe(key)
  const send = () => borrowed.mcp('phone_parallel', { devices: [key], step, image: false })
  assert.equal((await send()).passed, true)
  borrowed.inventory[0].androidAttachment++
  assert.equal((await send()).results[0].steps[0].code, 'NOT_FOUND')
  assert.equal(borrowed.calls.filter(([op]) => op === 'input.key').length, 1)
  assert.equal(borrowed.calls.filter(([op]) => op === 'sessions.release').length, 1)
})

test('phone_parallel pins a borrowed connection for unscoped loading text and rejects a replacement', async t => {
  let replace = false
  const f = setup(t, ['view'], (op, inventory) => {
    if (op === 'layout.dump' && replace) inventory[0].androidAttachment++
  })
  await f.observe(android)
  const wait = () => f.mcp('phone_parallel', {
    devices: [android], image: false, step: { action: 'wait_gone', text: 'Loading', timeoutMs: 1000 },
  })
  assert.equal((await wait()).passed, true)
  replace = true
  const result = await wait()
  assert.equal(result.passed, false)
  assert.equal(result.results[0].steps[0].waitReason, 'disconnected')
  assert.equal(f.calls.filter(([op]) => op === 'sessions.start').length, 1)
})

test('a platform-scoped action needs an identifiable connection even when the key matches', async t => {
  const f = setup(t, ['view', 'input'])
  delete f.inventory[0].connectionId
  const report = await f.mcp('phone_test', { devices: [android], steps: [{ action: 'home', platform: 'android' }] })
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
})

test('a replacement during session startup is released before any CLI, desktop or MCP action', async t => {
  const content = { version: 1, steps: [{ action: 'home', platform: 'android' }] }
  for (const entry of ['CLI', 'desktop', 'phone_test', 'phone_parallel']) {
    const f = setup(t, ['view', 'input'], (op, inventory) => {
      if (op === 'sessions.start') inventory[0].androidAttachment++
    })
    const report = entry === 'CLI' ? (await f.cli([android], content, 1)).report
      : entry === 'desktop' ? (await f.desktop({ devices: [android], script: content })).report
      : await f.mcp(entry, { devices: [android], ...(entry === 'phone_test' ? { steps: content.steps } : { step: content.steps[0] }) })
    assert.equal(report.results[0].steps[0].code, 'NOT_FOUND', entry)
    assert.ok(!f.calls.some(([op]) => op.startsWith('input.')), entry)
    assert.deepEqual(f.calls.filter(([op]) => op === 'sessions.release'), [['sessions.release', android]], entry)
  }
})

test('revoking authorization after initial discovery cannot grant retry eligibility', async t => {
  for (const phase of ['before-start', 'during-start', 'after-wait']) {
    let reads = 0
    const f = setup(t, ['view'], (op, inventory) => {
      if (op === 'devices.list' && ++reads === ({ 'before-start': 2, 'during-start': 3, 'after-wait': 4 })[phase])
        inventory[0].state = 'unauthorized'
    })
    const { report, runInfo } = await f.desktop({ devices: [android] })
    assert.equal(report.results[0].steps[0].code, 'UNAUTHORIZED')
    assert.deepEqual(runInfo.eligible, [])
    assert.ok(!f.calls.some(([op]) => op === 'apps.top'))
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, phase === 'before-start' ? 0 : 1)
  }
})

test('a scoped parallel action never borrows a stale interactive lease after a same-key replacement', async t => {
  const f = setup(t, ['view', 'input'])
  await f.observe(android)
  const parallel = () => f.mcp('phone_parallel', {
    devices: [android], step: { action: 'home', platform: 'android' }, image: false,
  })
  assert.equal((await parallel()).passed, true)
  f.inventory[0].androidAttachment++
  const report = await parallel()
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.equal(f.calls.filter(([op]) => op === 'sessions.start').length, 1)
  assert.equal(f.calls.filter(([op]) => op === 'input.key').length, 1)
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
})

test('a borrowed interactive session is rechecked after the delay and session lookup', async t => {
  const f = setup(t, ['view', 'input'], (op, inventory) => {
    if (op === 'sessions.get') inventory[0].androidAttachment++
  })
  await f.observe(android)
  const report = await f.mcp('phone_parallel', {
    devices: [android], step: { action: 'home', platform: 'android', delayMs: 1 }, image: false,
  })
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.ok(!f.calls.some(([op]) => op.startsWith('input.')))
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
})

test('a cancellation keeps known platform exclusions separate from the next cancelled step', async () => {
  const f = fixture([android], async () => {}, async () => {
    await f.cancel()
    return { metadata: {}, png: Uint8Array.of(8) }
  })
  const run = await f.run([{ ...steps[1], platform: 'android' }, steps[3], { action: 'home' }], { checkpoint: 1 })
  const row = run.report.results[0]
  assert.deepEqual(row.steps.map(step => step.index), [1, 3])
  assert.equal(row.steps[1].code, 'CANCELLED')
  assert.deepEqual(row.platformSkips.map(step => step.index), [2])
  assert.deepEqual(run.runInfo.eligible, [])
  assert.ok(!f.calls.some(([op]) => op.startsWith('input.')))
})
