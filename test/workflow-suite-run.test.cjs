// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { runWorkflowSuite } = load('src/renderer/main/components/devices/runWorkflowSuite.ts')
const { parseRun } = load('src/common/automation/workflow.ts')

const cases = ['Smoke', 'Login', 'Order'].map((name, i) => ({
  item: { name, version: String(i).repeat(64), folder: '' },
  script: { version: 1, steps: i ? [
    { action: 'type', variable: i === 1 ? 'account' : 'product' },
    { action: 'assert_text', text: 'Ready' },
  ] : [{ action: 'home' }] },
}))

function receipt(command, id, failure, cleanupFailed = false) {
  const results = command.devices.map(device => {
    const steps = command.script.steps.map(({ action }, i) => ({ index: i + 1, action, ok: true, elapsedMs: 0 }))
    if (failure) Object.assign(steps.at(-1), { ok: false, ...failure })
    return { device, passed: !failure && !cleanupFailed, steps, skipped: 0, cleanupFailed, elapsedMs: 2 }
  })
  const passed = results.every(row => row.passed)
  return {
    report: { results, total: results.length, succeeded: passed ? results.length : 0, passed, elapsedMs: 2 },
    runInfo: { id, eligible: [] },
  }
}

function fixture() {
  const controller = new AbortController()
  const commands = []
  const snapshots = []
  const options = {
    cases, suiteId: randomUUID(), devices: ['android:one'], variableTargets: ['pinned'], groupConnections: ['group'],
    parallelism: 1, requireAssertions: false, stopOnFailure: false, signal: controller.signal,
    bindings: {
      variables: { account: 'secret-account', product: 'secret-product' }, variableTargets: ['pinned'],
      variableRows: [{ name: 'private-row', device: 'android:one', values: { product: 'secret-override' } }],
    },
    request: async command => receipt(command, 100 + commands.length),
    onChange: results => snapshots.push(results),
  }
  const run = () => runWorkflowSuite({
    ...options,
    request: async command => {
      commands.push(command)
      if (command.command === 'run') parseRun(command.script, command)
      return options.request(command)
    },
  })
  return { commands, snapshots, controller, options, run }
}

const statuses = rows => rows.map(row => row.status)
test('ordered subset passes only each script’s inputs and retains per-run evidence without secrets', async () => {
  const { run, commands, options, snapshots } = fixture()
  options.cases = [cases[2], cases[0]]
  const result = await run()
  assert.deepEqual(statuses(result), ['verified', 'executed'])
  assert.deepEqual(result.map(row => row.runId), [101, 102])
  assert.deepEqual(commands.map(cmd => cmd.suite.item.name), ['Order', 'Smoke'])
  assert.deepEqual(commands.map(cmd => cmd.variables), [{ product: 'secret-product' }, {}])
  assert.deepEqual(commands[0].variableRows[0].values, { product: 'secret-override' })
  assert.equal(commands[1].variableRows, undefined)
  assert.deepEqual(statuses(snapshots[0]), ['running', 'pending'])
  assert.deepEqual(statuses(snapshots[2]), ['verified', 'running'])
  assert.doesNotMatch(JSON.stringify(snapshots), /secret-|private-row/)
  for (const command of commands) {
    assert.equal(command.suite.id, options.suiteId)
    assert.deepEqual(command.variableTargets, ['pinned'])
    assert.deepEqual(command.groupConnections, ['group'])
    assert.equal(command.retryOf, undefined)
  }
  assert.notEqual(commands[0].suite.token, commands[1].suite.token)
})

for (const stopOnFailure of [false, true]) {
  test('a failed login assertion respects stopOnFailure=' + stopOnFailure, async () => {
    const { run, commands, options } = fixture()
    options.stopOnFailure = stopOnFailure
    options.request = async command => receipt(command, commands.length, command.suite.item.name === 'Login'
      ? { code: 'ASSERTION_FAILED', outcome: 'not-started' } : undefined)
    const result = await run()
    assert.deepEqual(statuses(result), ['executed', 'failed', stopOnFailure ? 'skipped' : 'verified'])
    assert.equal(result[1].report.results[0].steps[1].code, 'ASSERTION_FAILED')
    assert.equal(result[1].runId, 2)
    assert.equal(commands.length, stopOnFailure ? 2 : 3)
  })
}

for (const [reason, status, reply] of [
  ['script was replaced', 'stale', () => ({ error: 'NOT_FOUND' })],
  ['IPC rejected', 'unknown', () => { throw Error('lost') }],
  ['missing receipt', 'unknown', () => ({})],
  ['unknown action', 'unknown', command => receipt(command, 2, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown' })],
  ['completed action without observation', 'failed', command => receipt(command, 2, { code: 'UNAVAILABLE', outcome: 'completed' })],
  ['cancelled externally', 'cancelled', command => receipt(command, 2, { code: 'CANCELLED' })],
  ['cleanup failed', 'failed', command => receipt(command, 2, undefined, true)],
]) {
  test(reason + ' stops even with continuation enabled and never replays the operation', async () => {
    const { run, commands, options } = fixture()
    options.request = async command => commands.length === 1 ? receipt(command, 1) : reply(command)
    const result = await run()
    assert.deepEqual(statuses(result), ['executed', status, 'skipped'])
    assert.equal(commands.length, 2)
    if (reason === 'cleanup failed') assert.equal(result[1].cleanupFailed, true)
  })
}

test('an in-flight cancellation is scoped to the outstanding dispatch and awaits its final receipt', async () => {
  const { run, controller, commands, options } = fixture()
  let release
  const pending = new Promise(resolve => { release = resolve })
  options.request = async command => {
    if (command.command === 'cancel') return {}
    if (command.suite.item.name === 'Login') {
      controller.abort()
      await pending
      return receipt(command, 2, { code: 'CANCELLED' })
    }
    return receipt(command, 1)
  }
  const completion = run()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(commands.map(command => command.command), ['run', 'run', 'cancel'])
  assert.equal(commands[2].suiteToken, commands[1].suite.token)
  release()
  const result = await completion
  assert.deepEqual(statuses(result), ['executed', 'cancelled', 'skipped'])
  assert.equal(result[1].runId, 2)
  assert.equal(commands.length, 3)
})

test('cancellation after a receipt sends neither a late cancel nor a new run', async () => {
  const { run, options, commands, controller } = fixture()
  options.onChange = rows => { if (rows[0].runId) controller.abort() }
  assert.deepEqual(statuses(await run()), ['executed', 'skipped', 'skipped'])
  assert.equal(commands.length, 1)
})

test('replaced connections invalidate previously bound data before any dispatch', async () => {
  const { run, options, commands } = fixture()
  options.variableTargets = ['replacement']
  assert.deepEqual(statuses(await run()), ['stale', 'skipped', 'skipped'])
  assert.deepEqual(commands, [])
})

test('an incomplete target preview stops the queue before dispatch', async () => {
  const { run, options, commands } = fixture()
  options.bindings.variableTargets = []
  assert.equal((await run())[0].status, 'stale')
  assert.deepEqual(commands, [])
})

test('preflight blocks remaining scripts and retains the run ID without claiming any steps ran', async () => {
  const { run, options, commands } = fixture()
  options.request = async command => {
    const reply = receipt(command, 42)
    reply.report.preflight = [{ device: command.devices[0], reason: 'missing-assertion' }]
    reply.report.passed = false
    reply.report.succeeded = 0
    Object.assign(reply.report.results[0], { passed: false, steps: [], skipped: 1 })
    return reply
  }
  const result = await run()
  assert.deepEqual(statuses(result), ['skipped', 'skipped', 'skipped'])
  assert.equal(result[0].runId, 42)
  assert.equal(result[1].runId, undefined)
  assert.equal(commands.length, 1)
})

test('a multi-platform case does not upgrade mixed execution to verification or count a skipped platform', async () => {
  const { run, options } = fixture()
  options.devices = ['android:one', 'ios:two']
  options.groupConnections = undefined
  options.variableTargets = ['one', 'two']
  options.bindings = { variables: {} }
  const scoped = { action: 'assert_text', text: 'Ready', platform: 'android' }
  options.cases = [
    { ...cases[0], script: { version: 1, steps: [{ action: 'home' }, scoped] } },
    { ...cases[1], script: { version: 1, steps: [scoped] } },
    { ...cases[2], script: { version: 1, steps: [{ ...scoped, platform: 'harmony' }] } },
  ]
  let id = 0
  options.request = async command => {
    const reply = receipt(command, ++id)
    for (const [i, row] of reply.report.results.entries()) {
      row.platform = i ? 'ios' : 'android'
      const last = command.script.steps.at(-1)
      if (last.platform === row.platform) continue
      const { action, index } = row.steps.pop()
      row.skipped = 1
      row.platformSkips = [{ action, index, platform: last.platform, reason: 'platform-mismatch' }]
      if (!row.steps.length) {
        row.noApplicableSteps = true
        row.passed = reply.report.passed = false
        reply.report.succeeded--
      }
    }
    return reply
  }
  assert.deepEqual(statuses(await run()), ['executed', 'verified', 'skipped'])
})
