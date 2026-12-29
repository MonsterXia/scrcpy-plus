// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')

const keys = ['android:one', 'two', 'ios:aaaaaaaa']
const steps = [
  { action: 'pause', ms: 5, platform: 'ios' },
  { action: 'assert_app', name: 'com.first' },
  { action: 'pause', ms: 5 },
  { action: 'assert_app', name: 'com.second' },
]
function simulate() {
  let generation = 1
  let wait
  const counts = new Map()
  const reads = []
  const logs = {
    async read(target, purpose) {
      reads.push([target, purpose])
      if (target.generation !== generation) return 'unavailable'
      if (wait) await wait
      return {
        token: 'current', source: target.platform === 'android' ? 'Logcat' : 'HiLog',
        conditions: 'Error', rows: [{ time: Date.now(), text: 'private\ncontinued' }],
        evicted: true, traces: ['com.first:ui', 'com.firstly', 'com.second'].map(processName => ({
          time: Date.now(), end: Date.now(), processName, kind: 'crash', lines: ['Fatal', '  at ' + processName],
        })),
      }
    },
    current: (token, purpose) => token === 'current' && purpose === 'timeline' && generation === 1,
  }
  const f = fixture(keys, async (op, key) => {
    if (op === 'sessions.start' && key === keys[1])
      return { deviceKey: key, platform: 'harmony', sessionId: key, leaseId: key }
    if (op === 'apps.top') {
      counts.set(key, 1 + (counts.get(key) ?? 0))
      return { name: counts.get(key) % 2 ? 'com.first' : 'com.second' }
    }
  }, undefined, undefined, undefined, logs)
  f.devices[1].platform = 'harmony'
  for (const device of f.devices) device.connectionGeneration = 1
  return { ...f, logs, reads, reconnect() { generation++ }, delay(promise) { wait = promise } }
}

test('read-only step logs bind original indices to actual devices, windows and preceding apps', async () => {
  const f = simulate()
  const { runInfo, report, timing } = await f.run(steps)
  assert.ok(report.passed)
  assert.equal(f.reads.length, 0)
  const calls = f.calls.slice()
  const request = { command: 'run-logs', row: 0, index: 3, runId: runInfo.id }
  for (const change of [{ runId: 0 }, { row: -1 }, { index: 99 }, { index: 2.1 }, { device: keys[0] }, { start: 0 }])
    assert.equal((await f.handle({ ...request, ...change })).error, 'INVALID_ARGUMENT')
  assert.equal((await f.handle({ ...request, index: 1 })).runLogs, 'unavailable')
  assert.equal((await f.handle({ ...request, row: 2 })).runLogs, 'unavailable')
  assert.equal(f.reads.length, 0)
  const { runLogs: android } = await f.handle(request)
  assert.equal(android.source, 'Logcat')
  assert.equal(android.evicted, true)
  assert.equal(android.rows[0].text, 'private\ncontinued')
  assert.deepEqual(android.application, { name: 'com.first', index: 2 })
  assert.deepEqual(android.traces.map(x => x.processName), ['com.first:ui'])
  assert.equal(android.start, timing.rows[0].steps[2].start)
  assert.equal(android.end, timing.rows[0].steps[2].end)
  assert.doesNotMatch(JSON.stringify({ report, runInfo, timing }), /Fatal|private|current|com\.first/)
  const valid = { ...request, command: 'check-run-logs', token: android.token }
  assert.equal((await f.handle(valid)).logsCurrent, true)
  assert.equal((await f.handle({ ...valid, index: 4 })).logsCurrent, false)
  const { runLogs: harmony } = await f.handle({ ...request, row: 1, index: 4 })
  assert.deepEqual(harmony.traces.map(x => x.processName), ['com.second'])
  assert.equal(harmony.source, 'HiLog')
  assert.deepEqual(f.reads, [
    [{ device: keys[0], platform: 'android', generation: 1 }, 'timeline'],
    [{ device: keys[1], platform: 'harmony', generation: 1 }, 'timeline'],
  ])
  assert.equal((await f.handle(valid)).logsCurrent, false)
  assert.deepEqual(f.calls, calls)
  f.reconnect()
  assert.equal((await f.handle({ ...valid, row: 1, index: 4 })).logsCurrent, false)
  assert.equal((await f.handle(request)).runLogs, 'unavailable')
  await f.run(steps)
  assert.equal((await f.handle(request)).error, 'INVALID_ARGUMENT')
})

test('reconnect, replacement and rerun during a read discard the late snapshot', async () => {
  for (const change of ['reconnect', 'rerun', 'replace']) {
    const f = simulate()
    const { runInfo } = await f.run(steps)
    const barrier = Promise.withResolvers()
    f.delay(barrier.promise)
    const request = { command: 'run-logs', row: 0, index: 2, runId: runInfo.id }
    const reading = f.handle(request)
    assert.equal(f.reads.length, 1)
    if (change === 'reconnect') f.reconnect()
    if (change === 'rerun') await f.run(steps)
    if (change === 'replace') {
      f.delay()
      assert.equal((await f.handle({ ...request, row: 1 })).runLogs.source, 'HiLog')
    }
    barrier.resolve()
    assert.equal((await reading).runLogs, 'unavailable')
  }
})

test('unavailable streams, excess data and a wrong source never fall back to a different device', async () => {
  for (const reply of ['unavailable', 'tooLarge', { token: 'current', source: 'HiLog', rows: [] }]) {
    const f = simulate()
    f.logs.read = async () => reply
    const { runInfo } = await f.run(steps)
    const { runLogs } = await f.handle({ command: 'run-logs', row: 0, index: 4, runId: runInfo.id })
    assert.equal(runLogs, reply === 'tooLarge' ? reply : 'unavailable')
  }
})

test('time correction uses device minus computer and preserves whole in-range stacks only', () => {
  const { logWindow } = load('src/renderer/main/components/devices/logWindow.ts')
  const data = { start: 20000, end: 20100, rows: [
    { time: 20000, text: 'other window' }, { time: 25010, text: 'start\nend' }, { time: 30000, text: 'later' },
  ], traces: [{ time: 25000, end: 25100 }, { time: 25011, end: 25101 }, { time: 25002, end: 25001 }] }
  const corrected = logWindow(data, '5000', 0)
  assert.deepEqual(corrected.rows, [data.rows[1]])
  assert.deepEqual(corrected.traces, [data.traces[0]])
  assert.equal(logWindow(data, '', 2000).rows[0].text, 'other window')
  assert.equal(logWindow(data, '5000', 10000).traces.length, 2)
  assert.equal(logWindow(data, '-5000', 0).rows.length, 0)
  for (const input of ['1e2', '2.3', '-', '9999999999999999999999']) assert.equal(logWindow(data, input, 0), undefined)
})
