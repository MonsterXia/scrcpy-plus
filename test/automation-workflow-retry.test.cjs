// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { workflowIdentity, canRetryFailure } = load('src/common/automation/workflowRetry.ts')

const pass = 'android:pass', fail = 'android:fail', unknown = 'android:unknown'
const keys = [pass, fail, unknown]
const steps = [{ action: 'type', variable: 'input1' }, { action: 'assert_app', name: 'org.example' }]
const variables = { input1: 'first value' }
function setup() {
  const writes = []
  let onWait, onWrite, cleanup, after = false
  const fixtureRun = fixture(keys, (op, key, params) => {
    if (op === 'sessions.wait') onWait?.()
    if (op === 'sessions.release' && cleanup) throw Error('Not released')
    if (op === 'screen.capture') {
      if (params.afterAction && after) throw Error('No new frame')
      return {
        frame: { width: 1080, height: 2400, stale: false, frameId: 'f', sessionId: key },
        bytes: new Uint8Array(),
      }
    }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 1080, height: 2400 },
      bytes: Buffer.from('<hierarchy><node text="Demo" bounds="[0,0][20,20]"/></hierarchy>'),
    }
    if (op === 'input.text') {
      writes.push([key, params.text])
      if (key === unknown) throw Error('No receipt')
      onWrite?.()
      return { observationToken: 'write' }
    }
    if (op === 'apps.top') return { name: key === pass ? 'org.example' : 'org.other' }
  })
  const run = (args) => fixtureRun.run(steps, { variables, ...args })
  return {
    ...fixtureRun, run, writes,
    changeDuringStart(cb) { onWait = cb },
    changeAfterWrite(cb) { onWrite = cb },
    cancelDuringWrite() { onWrite = () => void fixtureRun.cancel() },
    loseFrame() { after = true },
    failCleanup() { cleanup = true },
  }
}

test('retry is bound to the last script and eligible device, takes fresh bindings and never reuses them', async () => {
  const { run, calls, writes } = setup()
  const first = await run()
  assert.equal(first.report.results[0].passed, true)
  assert.equal(first.report.results[1].steps[1].code, 'ASSERTION_FAILED')
  assert.equal(first.report.results[2].steps[0].outcome, 'unknown')
  assert.deepEqual(first.runInfo.eligible.map((d) => d.device), [fail])
  assert.doesNotMatch(JSON.stringify(first), /first value/)
  const options = { retryOf: first.runInfo.id, devices: [fail], variables: { input1: 'replacement' } }
  calls.length = writes.length = 0
  for (const invalid of [
    { devices: [pass] }, { devices: [unknown, fail] }, { devices: [fail, fail] },
    { script: { version: 1, steps: steps.slice(0, 1) } }, { variables: {} }, { parallelism: 5 },
    { retryOf: -1 },
  ]) assert.equal((await run({ ...options, ...invalid })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(calls, [])
  const retried = await run(options)
  assert.equal(retried.runInfo.retryOf, first.runInfo.id)
  assert.notEqual(retried.runInfo.id, first.runInfo.id)
  assert.deepEqual(retried.report.results.map((row) => row.device), [fail])
  assert.deepEqual(writes, [[fail, 'replacement']])
  assert.doesNotMatch(JSON.stringify(retried), /first value|replacement/)
  assert.equal((await run(options)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(calls.filter(([op]) => op === 'sessions.release'), [['sessions.release', fail]])
})

test('offline, duplicate and replaced devices cannot receive retry input even during lease acquisition', async () => {
  for (const scenario of ['offline', 'duplicate', 'replaced']) {
    const f = setup()
    const { runInfo } = await f.run({ devices: [fail] })
    const target = f.devices[1]
    if (scenario === 'offline') target.state = 'offline'
    if (scenario === 'duplicate') f.devices.push({ ...target })
    if (scenario === 'replaced') f.changeDuringStart(() => { target.model = 'changed' })
    f.calls.length = f.writes.length = 0
    const { report, runInfo: next } = await f.run({ devices: [fail], retryOf: runInfo.id })
    assert.deepEqual(next.eligible, [])
    assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
    assert.deepEqual(f.writes, [])
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, scenario === 'replaced' ? 1 : 0)
  }
})

test('a change at first acquisition cannot bind a later retry to a different phone', async () => {
  const f = setup()
  const target = f.devices[1]
  target.model = 'A'
  f.changeDuringStart(() => { target.model = 'B' })
  const { report, runInfo } = await f.run({ devices: [fail] })
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(runInfo.eligible, [])
  target.model = 'A'
  assert.equal((await f.run({ devices: [fail], retryOf: runInfo.id })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(f.writes, [])
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
})

test('a changed target between retry actions gets no second write', async () => {
  const f = setup()
  const script = { version: 1, steps: [steps[0], ...steps] }
  const { runInfo } = await f.run({ devices: [fail], script })
  f.writes.length = 0
  f.changeAfterWrite(() => { f.devices[1].model = 'changed' })
  const next = await f.run({ devices: [fail], script, retryOf: runInfo.id })
  assert.deepEqual(f.writes, [[fail, 'first value']])
  assert.deepEqual(next.runInfo.eligible, [])
  assert.equal(next.report.results[0].steps[1].code, 'NOT_FOUND')
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 2)
})

test('lost post-action frames, cleanup failures, manual interruption and cancellation are excluded', async () => {
  for (const mode of ['loseFrame', 'failCleanup', 'cancelDuringWrite']) {
    const f = setup()
    const { runInfo } = await f.run({ devices: [fail] })
    f[mode]()
    const next = await f.run({ devices: [fail], retryOf: runInfo.id })
    assert.deepEqual(next.runInfo.eligible, [])
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 2)
    assert.equal(f.writes.length, 2)
  }
  for (const code of ['CANCELLED', 'OUTCOME_UNKNOWN'])
    assert.equal(canRetryFailure({ steps: [{ ok: false, code, outcome: 'not-started' }] }), false)
})

test('ambiguous USB fallback and changed Harmony routes cannot establish the previous identity', () => {
  const item = { platform: 'android', state: 'ready', transport: 'usb', key: 'android:usb:x', connectionId: 'usb:x' }
  assert.equal(workflowIdentity([item], item.key), undefined)
  const harmony = { platform: 'harmony', state: 'ready', key: 'device', connectionId: 'device' }
  assert.equal(workflowIdentity([harmony], harmony.key), undefined)
  const id = (connectionGeneration) => workflowIdentity([{ ...harmony, connectionGeneration }], harmony.key)
  assert.notEqual(id(1), id(2))
})
