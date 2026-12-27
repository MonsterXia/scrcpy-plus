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
const usbPath = 'usb:1234x5678:1:2'
const oneOffTargets = [
  { ambiguousIdentity: true },
  { transientIdentity: true },
  { key: 'android:' + usbPath, connectionId: usbPath, transientIdentity: true },
]
function setup(list) {
  const writes = []
  let onWait, onWrite, cleanup, after = false
  const fixtureRun = fixture(keys, (op, key, params, context) => {
    if (op === 'devices.list') return list?.(context)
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
    if (op === 'apps.list') return { androidUserId: 0, bundles: ['org.example'] }
    if (op === 'apps.info') return { bundleName: 'org.example', mainAbility: 'MainActivity' }
    if (op === 'apps.start') return { completed: true }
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

test('a remembered serial collision reaches retries after the original phone leaves', async () => {
  // Android discovery collapses duplicate serials to a single flagged row.
  // Later scans of the remaining phone no longer flag it at the provider.
  let duplicate = false
  const { getDevices } = load('src/main/lib/devices/index.ts', {
    electron: {}, 'share/main/lib/util': {}, '../ios-provisioning': {},
    '../hdc': { getHarmonyTargetSnapshot: async () => ({ targets: [] }) },
    './android': { discoverAndroid: async () => ({ targets: [{
      platform: 'android', key: fail, connectionId: 'fail', state: 'ready', transport: 'usb',
      ambiguousIdentity: duplicate, androidAttachment: 1,
    }] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [] },
  })
  const { createAutomationService } = load('src/main/automation/service.ts')
  const service = createAutomationService({ instanceId: 'test', version: 'test', discover: getDevices })
  const f = setup(async context => {
    const result = await service.dispatch({
      apiVersion: 1, clientId: context.clientId, requestId: 'test', operation: 'devices.list', params: {},
    }, context)
    assert.equal(result.ok, true)
    return result.data
  })
  const { runInfo } = await f.run({ devices: [fail] })
  assert.deepEqual(runInfo.eligible.map(row => row.device), [fail])
  duplicate = true
  await getDevices()
  duplicate = false
  f.calls.length = f.writes.length = 0
  const next = await f.run({ devices: [fail], retryOf: runInfo.id })
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
  assert.equal(next.report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(next.runInfo.eligible, [])
})

test('a replacement Android attachment with the same identifier, user and model cannot receive retry writes', async () => {
  const f = setup()
  const { runInfo } = await f.run({ devices: [fail] })
  f.writes.length = f.calls.length = 0
  f.devices[1].androidAttachment++
  const next = await f.run({ devices: [fail], retryOf: runInfo.id })
  assert.deepEqual(f.calls, [['devices.list', undefined]])
  assert.deepEqual(f.writes, [])
  assert.equal(next.report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(next.runInfo.eligible, [])
})

for (const [operation, code] of [['apps.start', 'NOT_FOUND'], ['input.text', 'NOT_FOUND'], ['input.key', 'UNAVAILABLE']])
test(`late ${operation} failure ${code} revokes eligibility only when the target was lost`, async () => {
  const { WorkflowRetry } = load('src/main/automation/workflowRetry.ts')
  const target = { key: fail, connectionId: 'fail', platform: 'android', transport: 'usb', state: 'ready', androidAttachment: 1 }
  const run = { devices: [fail], script: { version: 1, steps: [{ action: 'open_app', name: 'org.example' }] } }
  const retries = new WorkflowRetry()
  const report = code => ({ results: [{ device: fail, passed: false, steps: [{ ok: false, outcome: 'not-started', code }] }] })
  const call = async op => {
    if (op === 'devices.list') return { devices: [target] }
    if (op === operation) throw Object.assign(Error('Write rejected'), { code })
  }
  const acquire = async attempt => {
    const request = attempt.requestFor(fail)
    await request('devices.list', {})
    await request('sessions.wait', {})
    return request
  }
  const first = retries.begin(run, undefined, call)
  await acquire(first)
  const original = first.finish(report('ASSERTION_FAILED'), false)
  const next = retries.begin(run, original.id, call)
  const write = await acquire(next)
  await assert.rejects(write(operation, { device: fail }), { code })
  assert.deepEqual(next.finish(report(code), false).eligible, code === 'NOT_FOUND' ? [] : original.eligible)
})

test('explicit runs on ready devices with temporary or conflicted IDs do not authorize retries', async () => {
  for (const initial of oneOffTargets) {
    const f = setup()
    const target = Object.assign(f.devices[1], initial)
    const { runInfo, report } = await f.run({ devices: [target.key] })
    assert.deepEqual(f.writes, [[target.key, 'first value']])
    assert.equal(report.results[0].steps[1].code, 'ASSERTION_FAILED')
    assert.deepEqual(runInfo.eligible, [])
    target.ambiguousIdentity = target.transientIdentity = false
    assert.equal((await f.run({ devices: [target.key], retryOf: runInfo.id })).error, 'INVALID_ARGUMENT')
    assert.equal(f.writes.length, 1)
  }
})

test('a change at first acquisition cannot bind a later retry to a different phone', async () => {
  for (const initial of [{}, ...oneOffTargets]) {
    const f = setup()
    const target = f.devices[1]
    Object.assign(target, initial, { model: 'A' })
    f.changeDuringStart(() => { target.model = 'B' })
    const { report, runInfo } = await f.run({ devices: [target.key] })
    assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
    assert.deepEqual(runInfo.eligible, [])
    target.model = 'A'
    assert.equal((await f.run({ devices: [target.key], retryOf: runInfo.id })).error, 'INVALID_ARGUMENT')
    assert.deepEqual(f.writes, [])
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
  }
})

test('a newly reported conflict during lease acquisition stops the first write and releases the lease', async () => {
  for (const mode of ['first', 'retry', 'temporary']) {
    const f = setup()
    if (mode === 'temporary') f.devices[1].transientIdentity = true
    const retryOf = mode === 'retry' ? (await f.run({ devices: [fail] })).runInfo.id : undefined
    f.calls.length = f.writes.length = 0
    f.changeDuringStart(() => { f.devices[1].ambiguousIdentity = true })
    const { report, runInfo } = await f.run({ devices: [fail], retryOf })
    assert.deepEqual(f.writes, [])
    assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
    assert.deepEqual(runInfo.eligible, [])
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
  }
})

test('a changed target between retry actions gets no second write', async () => {
  for (const change of [{ model: 'changed' }, { ambiguousIdentity: true }, { transientIdentity: true }]) {
    const f = setup()
    const script = { version: 1, steps: [steps[0], ...steps] }
    const { runInfo } = await f.run({ devices: [fail], script })
    f.writes.length = 0
    f.changeAfterWrite(() => Object.assign(f.devices[1], change))
    const next = await f.run({ devices: [fail], script, retryOf: runInfo.id })
    assert.deepEqual(f.writes, [[fail, 'first value']])
    assert.deepEqual(next.runInfo.eligible, [])
    assert.equal(next.report.results[0].steps[1].code, 'NOT_FOUND')
    assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 2)
  }
})

test('a conflict before an app launch prevents the retry from starting that app', async () => {
  const f = setup()
  const script = { version: 1, steps: [steps[0], { action: 'open_app', name: 'org.example' }, steps[1]] }
  const { runInfo } = await f.run({ devices: [fail], script })
  assert.equal(f.calls.filter(([op]) => op === 'apps.start').length, 1)
  f.calls.length = 0
  f.changeAfterWrite(() => { f.devices[1].ambiguousIdentity = true })
  const next = await f.run({ devices: [fail], script, retryOf: runInfo.id })
  assert.ok(f.calls.some(([op]) => op === 'apps.info'))
  assert.ok(!f.calls.some(([op]) => op === 'apps.start'))
  assert.equal(next.report.results[0].steps[1].code, 'NOT_FOUND')
  assert.deepEqual(next.runInfo.eligible, [])
  assert.equal(f.calls.filter(([op]) => op === 'sessions.release').length, 1)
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

test('retry identities require a stable device plus a ready platform-specific connection', () => {
  const android = { platform: 'android', key: fail, connectionId: 'fail', transport: 'usb', state: 'ready', androidAttachment: 4 }
  assert.equal(workflowIdentity([{ ...android, androidAttachment: undefined }], fail), undefined)
  assert.notEqual(workflowIdentity([{ ...android, androidAttachment: 5 }], fail), workflowIdentity([android], fail))
  const ios = { ...android, platform: 'ios', key: 'ios:01234567', connectionId: '01234567', connectionGeneration: 4 }
  const harmony = { platform: 'harmony', state: 'ready', key: 'phone', connectionId: 'phone', connectionGeneration: 1 }
  for (const item of [android, ios, harmony]) {
    const id = patch => workflowIdentity([{ ...item, ...patch }], item.key)
    const initial = id({})
    assert.ok(initial)
    assert.equal(id({ name: 'new name' }), initial)
    for (const patch of [{ ambiguousIdentity: true }, { transientIdentity: true }, { transport: 'network' },
      { transport: 'receiver' }, { state: 'unauthorized' }, { connectionId: 'other' }, { connectionId: '' }])
      assert.equal(id(patch), undefined)
    for (const patch of [{ model: 'new model' }, { brand: 'new brand' }, { connectionGeneration: 5 }])
      assert.notEqual(id(patch), initial)
  }
  for (const [item, serial] of [
    [android, 'unknown'], [android, '1234x5678'], [android, '0123456789ABCDEF'], [android, 'emulator-custom'],
    [android, 'localhost:5555'],
    [ios, 'invalid-id'], [harmony, '192.0.2.3'], [harmony, '192.0.2.3:5555'],
  ]) {
    const key = item === harmony ? serial : item.platform + ':' + serial
    assert.equal(workflowIdentity([{ ...item, key, connectionId: serial }], key), undefined, key)
  }
})
