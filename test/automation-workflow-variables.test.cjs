// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { WorkflowRetry } = load('src/main/automation/workflowRetry.ts')
const { groupConnection, variableTarget } = load('src/common/automation/workflowRetry.ts')
const { variableRowError } = load('src/common/automation/workflowVariables.ts')
const { PhoneAutomation } = load('src/mcp/workflowTools.ts')

const alpha = 'android:alpha', beta = 'android:beta'
const keys = [alpha, beta]
const names = ['account', 'city']
const steps = [
  ...names.map(variable => ({ action: 'type', variable })),
  { action: 'assert_app', name: 'org.example' },
]
const script = { version: 1, steps }
const variables = { city: 'test-default' }
const a = { device: alpha, name: 'test-甲', values: { account: 'test-alpha' } }
const b = { device: beta, name: 'test-B', values: { account: 'test-beta', city: 'test-city' } }
const request = {
  command: 'run', script, devices: keys, variables, variableRows: [a, b],
  variableTargets: ['target-a', 'target-b'], parallelism: 2,
}
const invalid = { error: 'INVALID_ARGUMENT' }
const privateData = /test-|variableRows|variableTargets/

test('the editor and IPC reject ambiguous assignments and invalid overrides before checking the service', async () => {
  let calls = 0
  const desktop = new DesktopWorkflow({ recorder: {}, ready: async () => { calls++; return false } })
  const check = async (error, rows, defaults = variables) => {
    assert.equal(variableRowError(names, keys, defaults, rows), error)
    assert.deepEqual(await desktop.handle({ ...request, variableRows: rows, variables: defaults }), invalid)
  }
  assert.equal(variableRowError(names, keys, variables, [a, b]), undefined)
  for (const name of [null, '', '   ', ' test-甲 ', 'x'.repeat(49), 'a\nb', 'a\u0085b'])
    await check('name', [a, { ...b, name }])
  for (const rows of [[], [a], [a, b, b], [a, { ...b, device: alpha }], [a, { ...b, device: 'android:other' }]])
    await check('device', rows)
  for (const values of [null, [], {}, { extra: 'test-x' }, { account: 'test-a', extra: 'x' },
    { account: '' }, { account: 4 }, { account: 'x'.repeat(16385) }, { account: 'invalid\0text' }])
    await check('value', [a, { ...b, values }])
  await check('value', [a, { ...b, extra: 'test-x' }])
  for (const defaults of [{}, null, { ...variables, extra: 'x' }, { ...variables, account: '' }])
    await check('value', [a, b], defaults)
  for (const variableTargets of [undefined, null, [], ['a'], ['a', 'a'], ['a', null]]) {
    assert.deepEqual(await desktop.handle({ ...request, variableTargets }), invalid)
  }
  assert.deepEqual(await desktop.handle({ ...request, devices: [alpha, alpha] }), invalid)
  assert.deepEqual(await desktop.handle({ ...request, script: { version: 1, steps: [{ action: 'observe' }] } }), invalid)
  assert.equal(calls, 0)
})

function setup(hooks = {}) {
  const writes = []
  let history = { entries: [], limit: 20 }
  const flow = fixture(keys, async (op, key, params, context) => {
    if (op === 'devices.list') hooks.discover?.()
    if (op === 'layout.dump') hooks.layout?.()
    if (op === 'sessions.wait') hooks.wait?.(key)
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 80, height: 80 },
      bytes: Buffer.from('<hierarchy><node text="Demo" bounds="[0,0][80,80]"/></hierarchy>'),
    }
    if (op === 'screen.capture') {
      hooks.capture?.(key)
      return { frame: { sessionId: key, frameId: 'f', width: 80, height: 80, stale: false }, bytes: Uint8Array.of(1) }
    }
    if (op === 'input.text') {
      writes.push([key, params.text])
      await hooks.write?.(key, params.text, context)
      return { observationToken: 'typed' }
    }
    if (op === 'apps.top') return { name: key === hooks.fail ? 'org.other' : 'org.example' }
  }, undefined, { getForUpdate: () => history, set: (_, value) => { history = value } }, undefined, hooks.logs)
  return {
    ...flow, writes, history: () => history,
    fingerprints: devices => devices.map(key => variableTarget(flow.devices, key)),
  }
}

test('a group checks every row preview before leasing and binds inputs in group order', async () => {
  const f = setup()
  const devices = [beta, alpha]
  const groupConnections = devices.map(key => groupConnection(f.devices, key))
  const variableTargets = f.fingerprints(devices)
  const options = { devices, variables, variableRows: [a, b], groupConnections, variableTargets, parallelism: 1 }
  const stale = await f.run(steps, { ...options, variableTargets: [variableTargets[0], 'stale'] })
  assert.equal(stale.error, 'NOT_FOUND')
  assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
  assert.equal((await f.run(steps, options)).report.passed, true)
  assert.deepEqual(f.writes, [[beta, 'test-beta'], [beta, 'test-city'], [alpha, 'test-alpha'], [alpha, 'test-default']])
})

test('parallel input follows device keys, merges defaults once and retains no row data for a retry or report', async () => {
  const barrier = Promise.withResolvers()
  const hooks = { fail: beta, write: async (key, text) => {
    if (text === a.values.account) barrier.resolve()
    if (text === b.values.account) await barrier.promise
  } }
  const f = setup(hooks)
  const devices = [beta, alpha]
  const options = structuredClone({ devices, variables, variableRows: [a, b], variableTargets: f.fingerprints(devices) })
  const pending = f.run(steps, options)
  options.variables.city = options.variableRows[1].values.account = 'test-late'
  options.variableTargets.reverse()
  const first = await pending
  assert.deepEqual(first.report.results.map(row => [row.device, row.passed]), [[beta, false], [alpha, true]])
  const sent = device => f.writes.filter(([key]) => key === device).map(([, text]) => text)
  assert.deepEqual(sent(alpha), ['test-alpha', 'test-default'])
  assert.deepEqual(sent(beta), ['test-beta', 'test-city'])
  assert.deepEqual(first.runInfo.eligible.map(row => row.device), [beta])
  const runId = first.runInfo.id
  const { preview } = await f.handle({ command: 'preview-report', runId })
  const { issueText } = await f.handle({ command: 'preview-issue', runId, description: '', row: 0 })
  assert.ok(preview && issueText)
  assert.equal(f.history().entries.length, 1)
  assert.doesNotMatch(JSON.stringify([first, script, preview, issueText, f.history()]), privateData)

  const retry = { devices: [beta], retryOf: runId, variables, variableTargets: f.fingerprints([beta]) }
  f.calls.length = f.writes.length = 0
  for (const variableRows of [undefined, [a], [a, b], [{ ...b, values: {} }]]) {
    assert.deepEqual(await f.run(steps, { ...retry, variableRows }), invalid)
  }
  assert.deepEqual(f.calls, [])
  hooks.fail = undefined
  const next = await f.run(steps, { ...retry, variableRows: [{ ...b, values: { account: 'test-fresh' } }] })
  assert.equal(next.runInfo.retryOf, runId)
  assert.equal(next.report.passed, true)
  assert.deepEqual(f.writes, [[beta, 'test-fresh'], [beta, 'test-default']])
  assert.doesNotMatch(JSON.stringify([next, f.history()]), privateData)
})

test('per-device rows preserve the full workflow when checking a project app alias', async () => {
  const f = setup()
  for (const device of f.devices)
    device.capabilities = Object.fromEntries(['sessions.start', 'input.text', 'screen.capture', 'apps.top']
      .map(op => [op, { supported: true, available: true }]))
  const mapped = {
    version: 1, project: { apps: { check: { android: 'org.example' } } },
    steps: [{ action: 'type', variable: 'account' }, { action: 'assert_app', app: 'check' }],
  }
  const result = await f.handle({
    ...request, script: mapped, variables: {}, variableTargets: f.fingerprints(keys),
    variableRows: [a, { ...b, values: { account: b.values.account } }],
  })
  assert.equal(result.report.passed, true)
  assert.deepEqual(f.writes.sort(), [[alpha, 'test-alpha'], [beta, 'test-beta']])
  assert.doesNotMatch(JSON.stringify([mapped, result, f.history()]), privateData)
})

test('cancellation clears eligibility and the next single-group run cannot inherit queued or active data', async () => {
  const hooks = { write: async () => f.cancel() }
  const f = setup(hooks)
  const bindings = { variables, variableRows: [a, b], variableTargets: f.fingerprints(keys) }
  const stopped = await f.run(steps, { ...bindings, parallelism: 1 })
  assert.equal(stopped.report.passed, false)
  assert.deepEqual(stopped.runInfo.eligible, [])
  assert.deepEqual(f.writes, [[alpha, 'test-alpha']])
  assert.doesNotMatch(JSON.stringify([stopped, f.history()]), privateData)
  f.calls.length = f.writes.length = 0
  assert.deepEqual(await f.run(steps, { variables }), invalid)
  assert.deepEqual(await f.run(steps, { ...bindings, retryOf: stopped.runInfo.id }), invalid)
  assert.deepEqual(f.calls, [])
  hooks.write = undefined
  const fresh = await f.run(steps, { variables: { account: 'test-single', city: 'test-both' } })
  assert.equal(fresh.report.passed, true)
  for (const device of keys)
    assert.deepEqual(f.writes.filter(([key]) => key === device), [[device, 'test-single'], [device, 'test-both']])
})

test('same-key replacements cannot receive the previous input, even after acquiring the lease', async () => {
  for (const phase of ['before', 'during', 'before-text']) {
    const f = setup({
      wait: key => { if (phase === 'during' && key === beta) f.devices[1].androidAttachment++ },
      capture: key => { if (phase === 'before-text' && key === beta) f.devices[1].androidAttachment++ },
    })
    const variableTargets = f.fingerprints(keys)
    if (phase === 'before') f.devices[1].androidAttachment++
    const result = await f.run(steps, { variables, variableRows: [a, b], variableTargets })
    assert.equal(result.report.results[1].steps[0].code, 'NOT_FOUND')
    assert.deepEqual(f.writes, [[alpha, 'test-alpha'], [alpha, 'test-default']])
    assert.deepEqual(result.runInfo.eligible, [])
  }
})

test('initial discovery preserves authorization errors and per-device project preflight issues', async () => {
  const f = setup()
  const options = { devices: [alpha], variables: {}, variableRows: [a], variableTargets: f.fingerprints([alpha]) }
  f.devices[0].state = 'unauthorized'
  const scoped = await f.run([{ action: 'type', variable: 'account', platform: 'ios' }], options)
  assert.equal(scoped.report.results[0].steps[0].code, 'UNAUTHORIZED')
  const mapped = {
    version: 1, project: { apps: { check: { android: 'org.example' } } },
    steps: [{ action: 'type', variable: 'account' }, { action: 'assert_app', app: 'check' }],
  }
  for (const state of ['unauthorized', 'offline']) {
    f.devices[0].state = state
    const result = await f.handle({ command: 'run', script: mapped, ...options })
    assert.deepEqual(result.report.preflight, [{ device: alpha, reason: 'unsupported' }])
  }
  f.devices[0].state = 'ready'
  f.devices.push({ ...f.devices[0] })
  const duplicate = await f.run([steps[0]], options)
  assert.equal(duplicate.report.results[0].steps[0].code, 'NOT_FOUND')
  assert.ok(f.calls.every(([op]) => op === 'devices.list'))
})

test('platform filtering and authorization checks still apply to assigned input rows', async () => {
  const scoped = [
    { action: 'type', variable: 'city', platform: 'ios' },
    { action: 'type', variable: 'account', platform: 'android' },
  ]
  const f = setup({
    capture: key => { if (key === beta) f.devices[1].state = 'unauthorized' },
    logs: { read: () => assert.fail('Revoked target must not supply logs') },
  })
  const result = await f.run(scoped, { variables, variableRows: [b, a], variableTargets: f.fingerprints(keys) })
  assert.deepEqual(f.writes, [[alpha, 'test-alpha']])
  for (const row of result.report.results) {
    assert.deepEqual(row.platformSkips.map(step => step.index), [1])
    assert.deepEqual(row.steps.map(step => step.index), [2])
  }
  assert.equal(result.report.results[1].steps[0].code, 'UNAUTHORIZED')
  assert.deepEqual(result.runInfo.eligible, [])
  const request = { command: 'issue-logs', runId: result.runInfo.id, row: 1 }
  assert.equal((await f.handle(request)).issueLogs, 'unavailable')
  assert.doesNotMatch(JSON.stringify([result, f.history()]), privateData)
})

test('failed last-minute discovery blocks both input and access to the prior log source', async () => {
  let lost = false
  const f = setup({
    capture: () => { lost = true },
    discover: () => { if (lost) throw Error('Discovery unavailable') },
    logs: { read: () => assert.fail('Cannot identify the current attachment') },
  })
  const result = await f.run([steps[0]], {
    devices: [alpha], variableRows: [a], variableTargets: f.fingerprints([alpha]),
  })
  assert.equal(result.report.passed, false)
  assert.deepEqual(f.writes, [])
  const query = { command: 'issue-logs', runId: result.runInfo.id, row: 0 }
  assert.equal((await f.handle(query)).issueLogs, 'unavailable')
})

test('a failed group discovery after reading the layout revokes access to the previous log source', async () => {
  let lost = false
  let reads = 0
  const f = setup({
    layout: () => { lost = true },
    discover: () => { if (lost) throw Error('Discovery unavailable') },
    logs: { read: () => { reads++ } },
  })
  const result = await f.run([steps[0]], {
    devices: [alpha], variableRows: [a], variableTargets: f.fingerprints([alpha]),
    groupConnections: [groupConnection(f.devices, alpha)],
  })
  assert.ok(lost)
  assert.equal(result.report.passed, false)
  assert.deepEqual(f.writes, [])
  const response = await f.handle({ command: 'issue-logs', runId: result.runInfo.id, row: 0 })
  assert.equal(reads, 0)
  assert.equal(response.issueLogs, 'unavailable')
  assert.deepEqual(result.runInfo.eligible, [])
})

test('one-off network targets permit explicit input but require an unchanged preview and cannot authorize a retry', async () => {
  for (const change of [false, true]) {
    const f = setup({ fail: alpha, capture: () => { if (change) f.devices[0].connectionGeneration++ } })
    Object.assign(f.devices[0], { transport: 'network', transientIdentity: true, connectionGeneration: 1 })
    const variableTargets = f.fingerprints([alpha])
    const result = await f.run(steps, { devices: [alpha], variables, variableRows: [a], variableTargets })
    assert.deepEqual(f.writes, change ? [] : [[alpha, 'test-alpha'], [alpha, 'test-default']])
    assert.deepEqual(result.runInfo.eligible, [])
  }
})

test('a renderer preview cannot bypass initial binding on retry or expose values in status, scripts or errors', async () => {
  const target = { key: alpha, platform: 'android', state: 'ready', transport: 'usb', connectionId: 'alpha', androidAttachment: 1 }
  const targets = [variableTarget([target], alpha)]
  const run = { devices: [alpha], script }
  const retry = new WorkflowRetry()
  const call = async op => {
    if (op === 'devices.list') return { devices: [target] }
    assert.equal(op, 'sessions.wait')
  }
  const first = retry.begin(run, undefined, call, undefined, targets)
  const bound = first.requestFor(alpha)
  await bound('devices.list', {})
  await bound('sessions.wait', {})
  const info = first.finish({ results: [{ device: alpha, passed: false,
    steps: [{ ok: false, outcome: 'not-started', code: 'ASSERTION_FAILED' }] }] }, false)
  const unbound = retry.begin(run, info.id, call, undefined, targets).requestFor(alpha)
  await assert.rejects(unbound('input.text', { text: 'test-not-sent' }), { code: 'NOT_FOUND' })

  const gate = Promise.withResolvers()
  let stored
  const desktop = new DesktopWorkflow({
    ready: () => gate.promise, recorder: { refresh() {} },
    store: { get: () => stored, set: (_, data) => { stored = data } },
  })
  const pending = desktop.handle(request)
  const status = await desktop.handle({ command: 'status' })
  assert.equal(status.running.progress.length, 2)
  gate.resolve(false)
  const failed = await pending
  assert.deepEqual(failed, { error: 'UNAVAILABLE' })
  const save = { command: 'save', script, name: 'Example' }
  assert.deepEqual(await desktop.handle({ ...save, variableRows: [a, b] }), invalid)
  assert.deepEqual((await desktop.handle(save)).saved, [{ script, name: save.name }])
  assert.doesNotMatch(JSON.stringify([stored, status, failed]), privateData)
})

test('MCP continues to reject desktop-only assignment fields before starting a service', async t => {
  const mcp = new PhoneAutomation(assert.fail, {
    mode: 'automation', platforms: ['android'], allow: ['view', 'input'],
  }, assert.fail, assert.fail)
  t.after(() => mcp.close())
  for (const extra of [{ variableRows: [a, b] }, { variableTargets: ['a', 'b'] }]) {
    await assert.rejects(mcp.run('phone_replay', {
      ...extra, recording: script, devices: keys, variables: { ...variables, account: 'test-value' },
    }, undefined, new AbortController().signal), { code: 'INVALID_ARGUMENT' })
  }
})
