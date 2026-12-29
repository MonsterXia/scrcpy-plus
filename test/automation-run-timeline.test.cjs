// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { deviceCapabilities } = load('src/common/automation/capabilities.ts')

const keys = ['android:alpha', 'beta', 'ios:0123456789abcdef']
const steps = [
  { action: 'pause', ms: 15, delayMs: 5 },
  { action: 'assert_app', name: 'org.private', platform: 'android' },
  { action: 'assert_app', name: 'org.private' },
  { action: 'pause', ms: 10 },
]
function simulated() {
  let fails = true
  const f = fixture(keys, async (op, key) => {
    if (op === 'sessions.start' && key === keys[1])
      return { deviceKey: key, platform: 'harmony', sessionId: key, leaseId: key }
    if (op === 'apps.top') return { name: fails && key === keys[1] ? 'org.other' : 'org.private' }
  })
  f.devices[1].platform = 'harmony'
  for (const device of f.devices) {
    device.connectionGeneration = 1
    device.capabilities = deviceCapabilities(device, new Set(['sessions.start', 'apps.top']))
  }
  return { ...f, fix() { fails = false } }
}

test('three concurrent rows share a real axis, with independent waits, skips and an early failure', async () => {
  const f = simulated()
  const { report, runInfo, timing } = await f.run(steps, { parallelism: 3 })
  assert.deepEqual(report.results.map(r => r.passed), [true, false, true])
  assert.equal(timing.runId, runInfo.id)
  assert.equal(timing.rows.length, 3)
  const [a, h, i] = timing.rows
  assert.deepEqual(timing.rows.map(row => row.steps.map(s => s.index)), [[1, 2, 3, 4], [1, 2, 3], [1, 2, 3, 4]])
  assert.equal(h.steps[1].start, h.steps[1].end)
  assert.equal(h.steps[1].actionStart, undefined)
  assert.equal(i.steps[1].actionStart, undefined)
  assert.ok(a.steps[1].actionStart)
  assert.ok(Math.max(a.start, h.start, i.start) <= Math.min(a.end, h.end, i.end))
  for (const row of timing.rows) {
    const s = row.steps[0]
    const t = [timing.start, row.queued, row.start, s.start, s.delayStart, s.delayEnd, s.actionStart, s.end,
      row.steps.at(-1).end, row.end, timing.end]
    assert.ok(t.every((time, index) => Number.isFinite(time) && (!index || time >= t[index - 1])))
  }
  assert.doesNotMatch(JSON.stringify(timing), /alpha|beta|org\.private|0123456789abcdef/)
  assert.doesNotMatch(JSON.stringify(report), /actionStart|delayStart|queued|timing/)
  assert.equal(f.calls.filter(([op]) => op === 'apps.top').length, 4)
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 3)
})

test('queue time and retry rows stay tied to their run, never inferred from per-step elapsed time', async () => {
  const f = simulated()
  const first = await f.run(steps, { parallelism: 1 })
  const [a, b, c] = first.timing.rows
  assert.equal(a.queued, b.queued)
  assert.equal(c.queued, b.queued)
  assert.ok(a.end <= b.start && b.end <= c.start && b.queued < b.start)
  const previous = JSON.stringify(first.timing)
  f.fix()
  const second = await f.run(steps, { parallelism: 1, retryOf: first.runInfo.id, devices: [keys[1]] })
  assert.equal(second.report.passed, true)
  assert.equal(second.runInfo.retryOf, first.runInfo.id)
  assert.notEqual(second.timing.runId, first.timing.runId)
  assert.equal(second.timing.rows.length, 1)
  assert.deepEqual(second.timing.rows[0].steps.map(s => s.index), [1, 2, 3, 4])
  assert.equal(JSON.stringify(first.timing), previous)
})

test('preflight exclusions have no invented start times', async () => {
  const f = simulated()
  const result = await f.run([steps[0]], { requireAssertions: true })
  assert.equal(result.report.passed, false)
  assert.deepEqual(result.timing.rows, [null, null, null])
  assert.equal(f.calls.some(([op]) => op === 'sessions.start'), false)
})

test('cancellation during a real delay distinguishes queued devices from an executing one', async () => {
  const f = simulated()
  const promise = f.run([{ action: 'pause', ms: 50, delayMs: 5000 }], { parallelism: 1 })
  await new Promise(resolve => setImmediate(resolve))
  await f.cancel()
  const { timing, report } = await promise
  assert.deepEqual(report.results.map(r => r.steps[0].code), ['CANCELLED', 'CANCELLED', 'CANCELLED'])
  assert.ok(timing.rows[0].steps[0].delayStart)
  assert.ok(timing.rows[0].steps[0].delayEnd >= timing.rows[0].steps[0].delayStart)
  assert.ok(timing.rows.every(row => !row.steps[0].actionStart))
  assert.deepEqual(timing.rows.map(r => !!r.cancelledInQueue), [false, true, true])
  const { rows } = runAxis(report, [{ action: 'pause', ms: 50, delayMs: 5000 }], timing.runId, timing)
  assert.ok(rows[0].find(event => event.step).delay)
  assert.deepEqual(rows.map(row => !!row.find(event => event.step).cancelledInQueue), [false, true, true])
  assert.equal(f.calls.some(([op]) => op === 'sessions.start'), false)
})

const { runAxis } = load('src/renderer/main/components/devices/runAxis.ts')

test('selecting timing events is local and does not apply measurements from a previous run', async () => {
  const f = simulated()
  const { report, runInfo, timing } = await f.run(steps)
  const recorded = JSON.stringify({ report, timing, calls: f.calls })
  const axis = runAxis(report, steps, runInfo.id, timing)
  assert.deepEqual(axis.rows[1].map(s => s.state), ['queued', 'start', 'wait', 'skipped', 'failed', 'failed'])
  assert.deepEqual(axis.rows.map(track => track.at(-1).verdict), ['verified', 'assertionFailed', 'verified'])
  assert.equal(axis.rows[1][3].step.index, 2)
  assert.ok(axis.rows[1][2].delay && axis.rows[1][2].action)
  assert.equal(axis.rows[1][4].step.code, 'ASSERTION_FAILED')
  assert.equal(JSON.stringify({ report, timing, calls: f.calls }), recorded)
  for (const source of [undefined, { ...timing, runId: runInfo.id + 1 }, { ...timing, rows: timing.rows.slice(1) },
    { ...timing, end: timing.start - 1 }]) {
    const unknown = runAxis(report, steps, runInfo.id, source)
    assert.equal(unknown.axis, undefined)
    assert.equal(unknown.rows.flat().some(event => event.span || event.action || event.delay), false)
  }
  delete timing.rows[0].steps[0].start
  timing.rows[0].steps[1].end = timing.start - 1
  const partial = runAxis(report, steps, runInfo.id, timing)
  assert.deepEqual(partial.rows[0].filter(e => e.step).map(e => !!e.span), [false, false, true, true])
})

test('a fully excluded device has only explicit skips, never a simulated successful step', async () => {
  const f = simulated()
  const { report, runInfo, timing } = await f.run([steps[1]])
  const { rows } = runAxis(report, [steps[1]], runInfo.id, timing)
  assert.deepEqual(rows[1].map(e => e.state), ['queued', 'start', 'skipped', 'skipped'])
  assert.equal(f.calls.some(([op, key]) => op === 'sessions.start' && key === keys[1]), false)
})

test('finish uses the report verdict for uncertain commands, missing screens and untested smoke runs', async () => {
  const script = [{ action: 'back' }]
  for (const [reply, expected] of [[{}, 'unknown'], [{ observationToken: 'ok' }, 'completed']]) {
    const f = fixture([keys[0]], async op => {
      if (op === 'input.key') return reply
      if (op === 'screen.capture') throw Error('no screen')
    })
    const { report, timing } = await f.run(script)
    const row = report.results[0]
    assert.equal(row.steps[0].outcome, expected)
    const track = () => runAxis(report, script, timing.runId, timing).rows[0]
    assert.equal(track().at(-1).verdict, expected)
    assert.equal(track().at(-1).state, 'uncertain')
    assert.equal(track().find(e => e.step).state, 'uncertain')
    row.steps[0].code = 'CANCELLED'
    assert.equal(track().at(-1).verdict, expected)
    row.smoke = { reason: 'cancelled' }
    assert.equal(track().at(-1).verdict, 'untested')
  }
})
