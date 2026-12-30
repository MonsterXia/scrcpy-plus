// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { runWorkflowSuite } = load('src/renderer/main/components/devices/runWorkflowSuite.ts')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')

const list = { command: 'suite-list' }
const missing = { error: 'NOT_FOUND' }
const invalid = { error: 'INVALID_ARGUMENT' }
const busy = { error: 'BUSY' }
const pause = ms => ({ version: 1, steps: [{ action: 'pause', ms }] })
const key = 'android:fixture'
const request = (suite, script, item = suite.items[0]) => ({
  command: 'run', script, devices: [key], suite: { id: suite.id, item, token: randomUUID() },
})
const save = (suite, previous) => ({ command: 'suite-save', suite, previous })

async function setup(ready = async () => true) {
  const store = new Map()
  const calls = []
  const inventory = [{ key, connectionId: 'fixture', platform: 'android', state: 'ready', transport: 'usb', androidAttachment: 12 }]
  const app = new DesktopWorkflow({
    store, ready, recorder: { refresh() {} },
    async call(op) {
      calls.push(op)
      switch (op) {
        case 'devices.list': return { devices: inventory }
        case 'screen.capture': return {
          frame: { frameId: 'frame', sessionId: key, width: 480, height: 800, stale: false }, bytes: new Uint8Array(),
        }
        case 'layout.dump': return {
          artifact: { mimeType: 'application/xml', width: 480, height: 800 },
          bytes: Buffer.from('<hierarchy rotation="0"><node text="Other" bounds="[0,0][100,100]" /></hierarchy>'),
        }
        case 'sessions.start': return { deviceKey: key, platform: 'android', sessionId: key, leaseId: key }
        case 'sessions.wait': return { state: 'running' }
        case 'sessions.release': return {}
        default: assert.fail(op)
      }
    },
  })
  const handle = value => app.handle(value)
  for (const [index, name] of ['Smoke', 'Login', 'Order'].entries())
    await handle({ command: 'save', name, script: pause(index + 1) })
  const { saved, versions } = await handle(list)
  const items = saved.map(({ name }, i) => ({ name, folder: '', version: versions[i] }))
  return { handle, store, calls, inventory, suite: { id: randomUUID(), name: 'Regression', items } }
}

for (const mode of ['missing label', 'missing mapped label', 'disconnected', 'unauthorized']) {
  test('continuation distinguishes a missing control from a lost device: ' + mode, async () => {
    const { handle, suite, inventory } = await setup()
    const missing = mode.startsWith('missing')
    inventory[0].capabilities = Object.fromEntries(['sessions.start', 'screen.capture', 'layout.dump', 'input.tap']
      .map(op => [op, { available: true, supported: true }]))
    const script = mode === 'missing mapped label'
      ? { version: 1, project: { apps: {}, controls: { login: { android: { label: 'Login' } } } },
          steps: [{ action: 'tap', control: 'login' }] }
      : { version: 1, steps: [{ action: 'tap', label: 'Login' }] }
    await handle({ command: 'save', name: 'Tap', script })
    const { saved, versions } = await handle(list)
    suite.items[1] = { name: 'Tap', folder: '', version: versions[3] }
    assert.ok((await handle(save(suite))).suites)
    const dispatched = []
    const results = await runWorkflowSuite({
      cases: suite.items.map(item => ({ item, script: saved.find(entry => entry.name === item.name).script })),
      suiteId: suite.id, devices: [key], variableTargets: [variableTarget(inventory, key)], bindings: { variables: {} },
      parallelism: 1, requireAssertions: false, stopOnFailure: false, signal: new AbortController().signal,
      onChange() {},
      request(command) {
        dispatched.push(command.suite.item.name)
        if (dispatched.length === 2 && mode === 'disconnected') inventory.length = 0
        if (dispatched.length === 2 && mode === 'unauthorized') inventory[0].state = 'unauthorized'
        return handle(command)
      },
    })
    assert.equal(results[1].report.results[0].steps[0].code, missing ? 'NOT_FOUND' : 'UNAVAILABLE')
    assert.deepEqual(results.map(row => row.status), ['executed', 'failed', missing ? 'executed' : 'skipped'])
    assert.equal(dispatched.length, missing ? 3 : 2)
  })
}

test('suite order and folder-scoped revisions survive restart without copying scripts or bindings', async () => {
  const { handle, store, suite } = await setup()
  const { folders: [{ id: folder }] } = await handle({ command: 'new-folder', name: 'Other', parent: '' })
  await handle({ command: 'save', folder, name: 'Login', script: pause(7), groupId: randomUUID() })
  const { saved, versions } = await handle(list)
  const alternate = { folder, name: 'Login', version: versions[3] }
  const reordered = { ...suite, items: [alternate, ...suite.items] }
  const result = await handle(save(reordered))
  assert.deepEqual(result.saved, saved)
  assert.deepEqual(result.versions, versions)
  assert.deepEqual(result.suites, [reordered])
  assert.equal(result.history, undefined)
  assert.deepEqual(store.get('suites'), [reordered])
  const restarted = new DesktopWorkflow({ store, recorder: {} })
  assert.deepEqual(await restarted.handle(list), result)
  const wrongFolder = request(reordered, pause(2))
  assert.deepEqual(await handle(wrongFolder), missing)
  const ran = await handle(request(reordered, pause(7)))
  assert.equal(ran.report.passed, true)
  assert.equal(ran.runInfo.id, 1)
})

test('suite saves require exact previous contents and reject collisions and malformed local data', async () => {
  const { handle, store, suite } = await setup()
  const first = suite.items[0]
  const extra = { ...first, script: pause(1) }
  for (const patch of [
    { id: 'bad' }, { name: ' ' }, { name: 'a'.repeat(65) }, { variables: {} }, { items: [first] },
    { items: Array(31).fill(first) }, { items: [first, first] }, { items: [first, extra] },
    { items: [first, { ...first, version: 'x' }] }, { items: [first, { ...first, folder: '../outside' }] },
  ]) assert.deepEqual(await handle(save({ ...suite, ...patch })), invalid)
  assert.deepEqual(await handle({ ...list, variables: {} }), invalid)
  assert.deepEqual(await handle({ ...save(suite), script: pause(1) }), invalid)
  assert.equal(store.has('suites'), false)
  await handle(save(suite))
  assert.deepEqual(await handle(save(suite)), busy)
  assert.deepEqual(await handle(save({ ...suite, id: randomUUID() })), busy)
  const changed = { ...suite, items: suite.items.slice().reverse() }
  assert.deepEqual((await handle(save(changed, suite))).suites, [changed])
  assert.deepEqual(await handle(save(suite, suite)), busy)
  assert.deepEqual(store.get('suites'), [changed])
  store.set('suites', [suite, suite])
  assert.deepEqual(await handle(list), invalid)
  assert.deepEqual(await handle(save(suite)), invalid)
  assert.deepEqual(store.get('suites'), [suite, suite])
})

test('a script replacement or deletion stays visible and blocks stale saves and runs before discovery', async () => {
  const { handle, suite, calls } = await setup()
  await handle(save(suite))
  const original = request(suite, pause(1))
  assert.deepEqual(await handle({ ...original, retryOf: 1 }), invalid)
  assert.deepEqual(await handle({ ...original, deploymentId: 'x' }), invalid)
  assert.deepEqual(await handle({ ...original, suite: { ...original.suite, variables: {} } }), invalid)
  assert.deepEqual(await handle({ ...original, suite: { ...original.suite, id: randomUUID() } }), missing)
  assert.deepEqual(await handle({ ...original, script: pause(2) }), missing)
  await handle({ command: 'save', name: 'Smoke', script: pause(10), replace: true })
  const { suites, versions } = await handle(list)
  assert.deepEqual(suites, [suite])
  assert.deepEqual(await handle(save(suite, suite)), missing)
  assert.deepEqual(await handle(original), missing)
  const item = { ...suite.items[0], version: versions[0] }
  const updated = { ...suite, items: [item, ...suite.items.slice(1)] }
  assert.deepEqual(await handle(request(updated, pause(10))), missing)
  assert.deepEqual(calls, [])
  await handle(save(updated, suite))
  const response = await handle(request(updated, pause(10)))
  assert.equal(response.report.passed, true)
  assert.equal(calls.filter(op => op === 'sessions.start').length, 1)
  assert.equal(calls.filter(op => op === 'sessions.release').length, 1)
  calls.length = 0
  await handle({ command: 'delete', name: 'Smoke' })
  assert.deepEqual((await handle(list)).suites, [updated])
  assert.deepEqual(await handle(request(updated, pause(10))), missing)
  assert.deepEqual(calls, [])
})

test('revalidate after asynchronous preparation and limit delayed cancellation to the exact execution', async () => {
  let resume
  const { handle, suite, calls } = await setup(() => new Promise(resolve => { resume = resolve }))
  await handle(save(suite))
  const first = request(suite, pause(1))
  const pending = handle(first)
  assert.deepEqual(await handle(save(suite, suite)), busy)
  await handle({ command: 'delete', name: 'Smoke' })
  resume(true)
  assert.deepEqual(await pending, missing)
  const second = request(suite, pause(2), suite.items[1])
  const next = handle(second)
  assert.deepEqual(await handle({ command: 'cancel', suiteToken: first.suite.token }), {})
  assert.equal((await handle({ command: 'status' })).running.cancelling, false)
  assert.equal((await handle({ command: 'cancel', suiteToken: second.suite.token })).running.cancelling, true)
  resume(true)
  assert.equal((await next).report.passed, false)
  assert.deepEqual(calls, [])
})
