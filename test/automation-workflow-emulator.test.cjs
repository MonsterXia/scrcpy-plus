// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { createAutomationService } = load('src/main/automation/service.ts')
const { createDeviceToolHandlers } = load('src/main/automation/adapters/harmonyTools.ts')
const { bindWorkflowTarget, variableTarget, groupConnection, workflowIdentity } = load('src/common/automation/workflowRetry.ts')
const { selectWorkflowEmulator, workflowEmulatorSerial } = load('src/common/automation/workflowEmulator.ts')
const { WorkflowRetry } = load('src/main/automation/workflowRetry.ts')

const usb = { key: 'android:phone', platform: 'android', name: 'Pixel', state: 'ready', transport: 'usb',
  connectionId: 'phone', androidAttachment: 5 }
function emulator(n) {
  const connectionId = 'emulator-' + n
  const key = 'android:emulator:' + connectionId
  return selectWorkflowEmulator({ ...usb, key, connectionId, androidAttachment: n, transport: 'emulator',
    transientIdentity: true, workflowKey: key + '@' + randomUUID() })
}
const one = emulator(5554), two = emulator(5556)
const context = clientRole => ({ clientId: 'client-1', clientRole, deadline: Date.now() + 10000, signal: new AbortController().signal })

test('ordinary discovery keeps emulators separate and workflow capabilities never enable unrelated tools', async () => {
  const discover = async () => ({ targets: [usb], workflowEmulators: [one, two], errors: [] })
  const service = createAutomationService({ instanceId: 'service', version: '1', discover })
  for (const name of ['apps.start', 'apps.top', 'apps.info', 'apps.list', 'layout.dump', 'sessions.start', 'input.key',
    'screen.capture', 'shell.run', 'apps.link-check', 'apps.link', 'apps.uninstall', 'logs.capture', 'ports.add']) service.register(name, assert.fail)
  const request = { apiVersion: 1, requestId: 'request-1', clientId: 'client-1', operation: 'devices.list', params: {} }
  for (const role of ['persistent', 'interactive']) {
    const { data } = await service.dispatch(request, context(role))
    assert.deepEqual(data.devices.map(row => row.key), [usb.key])
    assert.deepEqual(data.workflowEmulators, [one, two])
    const denied = await service.dispatch({ ...request, operation: 'devices.capabilities', params: { device: one.key } }, context(role))
    assert.equal(denied.error.code, 'NOT_FOUND')
  }
  const { data } = await service.dispatch(request, context('workflow'))
  assert.deepEqual(data.devices.map(row => row.key), [usb.key, one.key, two.key])
  const capabilities = data.devices[1].capabilities
  for (const op of ['apps.start', 'apps.top', 'apps.info', 'apps.list', 'sessions.start', 'layout.dump', 'input.key', 'screen.capture'])
    assert.equal(capabilities[op].supported, true)
  for (const op of ['ports.add', 'shell.run', 'apps.link-check', 'apps.link', 'apps.uninstall', 'logs.capture'])
    assert.equal(capabilities[op].supported, false)
})

test('only workflow reads and launches can route to an explicit, unambiguous live alias', async () => {
  const calls = []
  let rows = [one, two]
  const discover = async () => ({ targets: [usb], workflowEmulators: rows, errors: [] })
  const handler = async (_p, _c, device) => calls.push(device.key)
  const tools = createDeviceToolHandlers({ discover }, { 'apps.top': handler, 'apps.start': handler, 'shell.run': handler })
  const run = (op, role, device = one.key) => tools[op]({ device }, context(role))
  for (const role of ['persistent', 'interactive']) await assert.rejects(run('apps.top', role), { code: 'NOT_FOUND' })
  await assert.rejects(run('shell.run', 'workflow'), { code: 'NOT_FOUND' })
  await run('apps.top', 'workflow')
  await run('apps.start', 'workflow', two.key)
  for (const list of [[one, one], [emulator(5554)], [{ ...one, state: 'offline' }], [{ ...one, ambiguousIdentity: true }],
    [{ ...one, transientIdentity: false }], [{ ...one, transport: 'network' }], [{ ...one, workflowKey: two.key }]]) {
    rows = list
    await assert.rejects(run('apps.top', 'workflow'), { code: 'NOT_FOUND' })
  }
  assert.deepEqual(calls, [one.key, two.key])
})

test('reused emulator IDs cannot bind queued work, saved groups, logs or a history retry', async () => {
  const raw = 'android:emulator:' + one.connectionId
  assert.equal(workflowEmulatorSerial(one.key), one.connectionId)
  for (const key of [raw, raw + '@1', one.key + ':extra', one.key.replace('5554', '65536'), one.key.replace('5554', '0')])
    assert.equal(workflowEmulatorSerial(key), undefined)
  const selected = [usb, one, two]
  const binding = bindWorkflowTarget(selected, one.key)
  assert.equal(binding.logTarget, undefined)
  assert.equal(binding.status, 'transient')
  assert.equal(workflowIdentity(selected, one.key), undefined)
  assert.equal(groupConnection(selected, one.key), undefined)
  assert.throws(() => binding.check([emulator(5554)]), { code: 'NOT_FOUND' })
  assert.throws(() => binding.check([{ ...one, androidAttachment: 3 }]), { code: 'NOT_FOUND' })
  const retry = new WorkflowRetry()
  const run = { devices: [one.key], variables: {}, script: { version: 1, steps: [{ action: 'home' }] } }
  const attempt = retry.begin(run, undefined, async () => ({ devices: selected }), undefined, [variableTarget(selected, one.key)])
  const call = attempt.requestFor(one.key)
  await call('devices.list', {}, context('workflow'))
  await call('sessions.wait', {}, context('workflow'))
  const info = attempt.finish({ results: [{ device: one.key, passed: false,
    steps: [{ ok: false, code: 'NOT_FOUND', outcome: 'not-started' }] }] }, false)
  assert.deepEqual(info.eligible, [])
  assert.throws(() => retry.begin(run, info.id, assert.fail), { code: 'INVALID_ARGUMENT' })
})
