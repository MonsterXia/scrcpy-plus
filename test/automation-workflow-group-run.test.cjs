// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { workflowIdentity } = load('src/common/automation/workflowRetry.ts')

const android = 'android:alpha', harmony = 'fixture-h', ios = 'ios:01234567'
const keys = [android, harmony, ios]
const bundle = 'org.example.check'
const check = { action: 'assert_app', name: bundle }
const home = { action: 'home' }
const project = { apps: { check: { android: bundle, harmony: bundle, ios: bundle } } }

function setup(selected = keys, onCall) {
  const f = fixture(selected, (op, key) => {
    onCall?.(op, key, f.devices)
    switch (op) {
      case 'sessions.start':
        if (key === harmony) return { deviceKey: key, platform: 'harmony', sessionId: key, leaseId: key }
        break
      case 'apps.top': return { name: bundle }
      case 'apps.list': return { androidUserId: 0, bundles: [bundle] }
      case 'apps.info': return { bundleName: bundle, mainAbility: 'MainActivity' }
      case 'apps.start': return { completed: true }
      case 'input.tap':
      case 'input.key': return { observationToken: 'written' }
      case 'screen.capture': return {
        frame: { width: 80, height: 80, stale: false, frameId: 'f', sessionId: key },
        bytes: Uint8Array.of(1),
      }
      case 'layout.dump': return {
        artifact: { mimeType: 'application/xml', width: 80, height: 80 },
        bytes: Buffer.from('<hierarchy><node text="OK" bounds="[0,0][80,80]"/></hierarchy>'),
      }
    }
  })
  for (const row of f.devices) {
    if (row.key === harmony) row.platform = 'harmony'
    if (row.platform !== 'android') row.connectionGeneration = 1
    row.capabilities = Object.fromEntries([
      'sessions.start', 'apps.top', 'apps.list', 'apps.info', 'apps.start', 'screen.capture',
    ].map(op => [op, { supported: true, available: true }]))
  }
  const groupConnections = selected.map(key => workflowIdentity(f.devices, key))
  assert.ok(groupConnections.every(Boolean))
  const targets = op => f.calls.filter(([name]) => name === op).map(([, key]) => key)
  const writes = () => f.calls.filter(([op]) => op.startsWith('input.') || op === 'apps.start')
  return { ...f, groupConnections, targets, writes }
}

test('desktop group runs require one non-empty connection string per selected device before discovery', async () => {
  const f = setup([android, ios])
  const [a, b] = f.groupConnections
  for (const groupConnections of [
    null, a, {}, [], [a], [a, b, b], Array(2), [a, 1], [a, ''], [a, '  '], [a, 'x'.repeat(4097)],
  ]) {
    assert.equal((await f.run([home], { groupConnections })).error, 'INVALID_ARGUMENT')
  }
  assert.deepEqual(f.calls, [])
})

test('a mapped project follows group order when discovery returns the same three phones in another order', async () => {
  const f = setup()
  f.devices.reverse()
  const script = { version: 1, project, steps: [{ action: 'assert_app', app: 'check' }] }
  const { report } = await f.handle({ command: 'run', devices: keys, script, groupConnections: f.groupConnections, parallelism: 1 })
  assert.equal(report.passed, true)
  assert.deepEqual(report.results.map(row => row.device), keys)
  assert.deepEqual(f.targets('apps.top'), keys)
  assert.deepEqual(f.targets('sessions.release'), keys)
})

test('one stale, missing, ambiguous or mismatched connection rejects the whole group before any lease', async () => {
  for (const change of [
    f => f.devices[0].androidAttachment++,
    f => f.devices[1].connectionGeneration++,
    f => f.devices[2].connectionGeneration++,
    f => f.devices.pop(),
    f => f.devices.push({ ...f.devices[1] }),
    f => { f.devices[1].state = 'offline' },
    f => { f.devices[0].state = 'unauthorized' },
    f => { f.devices[2].ambiguousIdentity = true },
    f => { f.devices[1].transientIdentity = true },
    f => f.groupConnections.reverse(),
  ]) {
    const f = setup()
    change(f)
    const result = await f.run([home], { groupConnections: f.groupConnections, parallelism: 1 })
    assert.equal(result.error, 'NOT_FOUND', String(change))
    assert.deepEqual(f.calls.map(([op]) => op), ['devices.list'])
  }
})

test('an iOS identity without a safe USB generation cannot authorize a group, even if the strings match', async () => {
  for (const generation of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const f = setup([ios])
    f.devices[0].connectionGeneration = generation
    const groupConnections = [workflowIdentity(f.devices, ios)]
    assert.equal((await f.run([home], { groupConnections })).error, 'NOT_FOUND')
    assert.deepEqual(f.targets('sessions.start'), [])
  }
})

test('a queued group member replaced after initial discovery cannot acquire a lease', async () => {
  const f = setup([android, 'android:bravo'], (op, key, devices) => {
    if (op === 'sessions.release' && key === android) devices[1].androidAttachment++
  })
  const { report, runInfo } = await f.run([home], { groupConnections: f.groupConnections, parallelism: 1 })
  assert.equal(report.results[0].passed, true)
  assert.equal(report.results[1].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.targets('sessions.start'), [android])
  assert.deepEqual(f.writes(), [['input.key', android]])
  assert.deepEqual(runInfo.eligible, [])
})

test('a group connection changed during sessions.wait is released without input', async () => {
  const f = setup([ios], (op, key, devices) => {
    if (op === 'sessions.wait') devices[0].connectionGeneration++
  })
  const { report, runInfo } = await f.run([home], { groupConnections: f.groupConnections })
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.targets('sessions.release'), [ios])
  assert.deepEqual(f.writes(), [])
  assert.deepEqual(runInfo.eligible, [])
})

for (const [boundary, step] of [
  ['screen.capture', { action: 'tap', x: 0.5, y: 0.5 }],
  ['apps.info', { action: 'open_app', app: 'check' }],
]) test(`a replacement during ${boundary} blocks the pending group write`, async () => {
  const f = setup([android], (op, key, devices) => {
    if (op === boundary) devices[0].androidAttachment++
  })
  const script = { version: 1, project, steps: [step] }
  const { report, runInfo } = await f.handle({ command: 'run', devices: [android], script, groupConnections: f.groupConnections })
  assert.deepEqual(f.targets(boundary), [android])
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.writes(), [])
  assert.deepEqual(f.targets('sessions.release'), [android])
  assert.deepEqual(runInfo.eligible, [])
})

for (const [boundary, step] of [
  ['sessions.get', check],
  ['apps.top', check],
  ['layout.dump', { action: 'assert_text', text: 'OK' }],
]) test(`a replacement during ${boundary} cannot supply a passing assertion`, async () => {
  const f = setup([android], (op, key, devices) => {
    if (op === boundary) devices[0].androidAttachment++
  })
  const steps = boundary === 'sessions.get' ? [check, check] : [step]
  const { report, runInfo } = await f.run(steps, { groupConnections: f.groupConnections })
  assert.equal(report.passed, false)
  assert.equal(report.results[0].steps.at(-1).ok, false)
  assert.deepEqual(f.targets('sessions.release'), [android])
  assert.deepEqual(f.writes(), [])
  assert.deepEqual(runInfo.eligible, [])
})

test('a group retry cannot accept an assertion from a replacement while reusing a session', async () => {
  let attempts = 0
  const f = fixture([android], op => {
    if (op === 'sessions.get') f.devices[0].androidAttachment++
    if (op === 'apps.top') return { name: attempts++ === 0 ? 'org.other' : bundle }
  })
  const groupConnections = [workflowIdentity(f.devices, android)]
  const steps = [check, check]
  const first = await f.run(steps, { groupConnections })
  assert.equal(first.runInfo.eligible.length, 1)
  const retry = await f.run(steps, { retryOf: first.runInfo.id })
  assert.equal(retry.report.passed, false)
  assert.equal(retry.report.results[0].steps[1].ok, false)
  assert.deepEqual(retry.runInfo.eligible, [])
  assert.equal(attempts, 2)
})

test('a manual run without group connections still accepts a one-off device', async () => {
  const f = setup([android])
  f.devices[0].transientIdentity = true
  const { report } = await f.run([check])
  assert.equal(report.passed, true)
  assert.deepEqual(f.targets('apps.top'), [android])
  assert.deepEqual(f.targets('sessions.release'), [android])
})
