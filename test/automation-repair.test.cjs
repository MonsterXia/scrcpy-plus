// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const protocol = load('src/common/automation/protocol.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts', {
  '../common/automation/protocol': protocol,
  '../../common/automation/protocol': protocol,
})
const { missingLocator } = load('src/common/automation/workflowRepair.ts')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')

const device = 'android:serial123'
const target = { label: 'Send', role: 'Button' }
const resource = { resourceId: 'org.example:id/send' }
const scriptFor = locator => ({
  version: 1,
  steps: [
    { action: 'pause', ms: 1 },
    { action: 'tap', ...locator, delayMs: 2 },
    { action: 'type', variable: 'query' },
  ],
})
const button = (label, y = 10, extra = '', role = 'Button', pkg = 'org.example') =>
  `<node class="android.widget.${role}" package="${pkg}" text="${label}" clickable="true" bounds="[0,${y}][100,${y + 10}]" ${extra}/>`
const renamed = button('Submit')
const reads = ['devices.list', 'layout.dump', 'devices.list']

// Keep the real runner, script library and IPC command parser. Only device
// transport and local storage are simulated.
function setup(t, locator = target) {
  const store = new Map()
  const script = scriptFor(locator)
  const calls = []
  const phone = {
    key: device, platform: 'android', connectionId: 'serial123', state: 'ready', transport: 'usb',
    androidAttachment: 1, name: 'Demo handset', model: 'Fixture model',
  }
  const state = { devices: [phone], nodes: renamed, foreground: 'org.example' }
  const desktop = new DesktopWorkflow({
    store,
    recorder: { start() { this.status = { device } }, finish() { this.status = undefined } },
    canRecord: () => true,
    ready: async () => true,
    async call(op, params, context) {
      calls.push({ op, params, client: context.clientId })
      await state.intercept?.(op)
      switch (op) {
        case 'devices.list': return { devices: state.devices }
        case 'sessions.start': return { deviceKey: params.device, platform: 'android', sessionId: 'session', leaseId: 'lease' }
        case 'sessions.wait':
        case 'sessions.get': return { state: 'running' }
        case 'sessions.release': return {}
        case 'screen.capture': return {
          frame: { frameId: 'frame', sessionId: 'session', width: 480, height: 800, stale: false },
          bytes: new Uint8Array(),
        }
        case 'layout.dump': return {
          artifact: { mimeType: 'application/xml', width: 480, height: 800, truncated: state.truncated },
          bytes: Buffer.from(`<hierarchy${state.noRotation ? '' : ' rotation="0"'}>${state.nodes}</hierarchy>`),
        }
        case 'apps.top': return { name: state.foreground }
        case 'input.tap':
        case 'input.text': return { observationToken: 'done' }
        default: assert.fail(op)
      }
    },
  })
  t.after(() => desktop.reset())
  const handle = (command, params) => desktop.handle({ command, ...params })
  let runId
  const run = async (input = script) => {
    const reply = await handle('run', { devices: [device], script: input, variables: { query: 'private-value' } })
    assert.ok(reply.report)
    runId = reply.runInfo.id
    return reply
  }
  const preview = extra => handle('preview-repair', { runId, row: 0, script, ...extra })
  const save = (id, extra) => handle('save-repair', { runId, row: 0, script, id, name: 'copy', ...extra })
  const reject = () => handle('reject-repair', { runId, row: 0 })
  return { run, preview, save, reject, calls, script, state, phone, desktop, store, handle }
}

test('review and rejection are read-only, saving keeps the original and only a separate run sends input', async t => {
  const f = setup(t)
  const original = { name: 'original', script: f.script }
  await f.handle('save', original)
  const { report, runInfo } = await f.run()
  assert.deepEqual(runInfo.repairRows, [0])
  assert.equal(report.results[0].steps[1].code, 'NOT_FOUND')
  assert.equal(f.calls.filter(item => item.op === 'layout.dump').length, 1)
  const runClient = f.calls[0].client
  f.calls.length = 0
  const { repair } = await f.preview()
  const [{ id }] = repair.choices
  assert.ok(repair.expiresAt > Date.now())
  assert.deepEqual(repair, {
    index: 2, original: target, choices: [{ id, label: 'Submit', role: 'Button' }], expiresAt: repair.expiresAt,
  })
  assert.deepEqual(f.calls.map(item => item.op), reads)
  assert.deepEqual(f.calls[1].params, { device, withDisplay: true })
  assert.ok(f.calls.every(item => item.client !== runClient && item.client.startsWith('phone.workflow.')))
  assert.deepEqual(await f.reject(), {})
  assert.equal((await f.save(id)).error, 'NOT_FOUND')
  assert.deepEqual(f.store.get('scripts'), [original])
  const next = (await f.preview()).repair.choices[0]
  assert.notEqual(next.id, id)
  assert.equal((await f.save(id)).error, 'NOT_FOUND')
  assert.equal((await f.save(next.id, { name: 'original' })).error, 'BUSY')
  assert.deepEqual(f.store.get('scripts'), [original])
  next.label = 'Do not trust the renderer'
  const fixed = scriptFor({ label: 'Submit', role: 'Button' })
  assert.deepEqual(await f.save(next.id), { saved: [original, { name: 'copy', script: fixed }] })
  assert.equal((await f.save(next.id)).error, 'NOT_FOUND')
  assert.deepEqual(f.calls.map(item => item.op), [...reads, ...reads, ...reads, ...reads])
  assert.deepEqual(f.script, scriptFor(target))
  f.calls.length = 0
  assert.equal((await f.run(f.store.get('scripts')[1].script)).report.passed, true)
  assert.deepEqual(f.calls.filter(item => item.op.startsWith('input.')).map(item => item.op), ['input.tap', 'input.text'])
})

test('repair candidates exclude shared defaults and values from every device row', async t => {
  const f = setup(t)
  const other = 'android:serial456'
  f.state.devices.push({ ...f.phone, key: other, connectionId: 'serial456', androidAttachment: 2 })
  const devices = [device, other]
  const script = { version: 1, steps: [
    { action: 'type', variable: 'shared' },
    { action: 'type', variable: 'query' },
    { action: 'tap', ...target },
  ] }
  const { runInfo } = await f.handle('run', {
    devices, script, variables: { shared: 'common-value' },
    variableTargets: devices.map(key => variableTarget(f.state.devices, key)),
    variableRows: [
      { name: 'a', device, values: { query: 'first-value' } },
      { name: 'b', device: other, values: { query: 'second-value' } },
    ],
  })
  assert.deepEqual(runInfo.repairRows, [0, 1])
  f.state.nodes = renamed + button('First-value', 40) + button('Second-value', 70) + button('Common-value', 100)
  const fields = { runId: runInfo.id, row: 0, script }
  const { repair } = await f.handle('preview-repair', fields)
  assert.deepEqual(repair.choices.map(choice => choice.label), ['Submit'])
  const { saved } = await f.handle('save-repair', { ...fields, id: repair.choices[0].id, name: 'copy' })
  assert.equal(saved[0].script.steps.at(-1).label, 'Submit')
  assert.doesNotMatch(JSON.stringify(saved), /-value/i)
})

test('platform skips preserve the original repair index and scope of the saved copy', async t => {
  const f = setup(t)
  f.script.steps[0].platform = 'ios'
  f.script.steps[1].platform = 'android'
  const { report, runInfo } = await f.run()
  assert.equal(report.results[0].platformSkips[0].index, 1)
  assert.equal(report.results[0].steps[0].index, 2)
  assert.deepEqual(runInfo.repairRows, [0])
  const { repair } = await f.preview()
  assert.equal(repair.index, 2)
  const { saved } = await f.save(repair.choices[0].id)
  const expected = structuredClone(f.script)
  expected.steps[1].label = 'Submit'
  assert.deepEqual(saved, [{ name: 'copy', script: expected }])
  assert.ok(!f.calls.some(({ op }) => op.startsWith('input.')))
})

test('repair copies preserve project mappings and reject a changed application', async t => {
  const f = setup(t)
  f.phone.capabilities = Object.fromEntries(
    ['sessions.start', 'screen.capture', 'input.tap', 'input.text', 'layout.dump', 'apps.top']
      .map(op => [op, { available: true, supported: true }]),
  )
  const script = structuredClone(f.script)
  script.project = { apps: { check: { android: 'org.example', ios: 'org.example.ios' } } }
  script.project.controls = { confirm: { android: target, ios: { label: 'Next' } } }
  script.steps.push({ action: 'assert_app', app: 'check' })
  await f.run(script)
  const preview = async () => (await f.preview({ script })).repair.choices[0].id
  const changed = structuredClone(script)
  changed.project.apps.check.ios = 'org.other'
  assert.equal((await f.save(await preview(), { script: changed })).error, 'INVALID_ARGUMENT')
  const other = structuredClone(script)
  other.project.controls.confirm.ios.label = 'Finish'
  assert.equal((await f.save(await preview(), { script: other })).error, 'INVALID_ARGUMENT')
  assert.equal(f.store.size, 0)
  const { saved } = await f.save(await preview(), { script })
  const expected = structuredClone(script)
  expected.steps[1].label = 'Submit'
  assert.deepEqual(saved, [{ name: 'copy', script: expected }])
})

test('missing Android rotation prevents preview and invalidates an open repair', async t => {
  const f = setup(t)
  await f.run()
  const { id } = (await f.preview()).repair.choices[0]
  f.state.noRotation = true
  assert.equal((await f.save(id)).error, 'UNAVAILABLE')
  assert.equal((await f.preview()).error, 'UNAVAILABLE')
  assert.equal(f.store.size, 0)
})

test('a lost capture, app or layout is not evidence that a tap target is missing', async t => {
  for (const op of ['screen.capture', 'apps.top', 'layout.dump']) {
    const f = setup(t, op === 'screen.capture' ? target : resource)
    f.state.intercept = operation => {
      if (operation === op) throw new protocol.AutomationFault('NOT_FOUND', 'Session ended')
    }
    const result = await f.run()
    assert.equal(result.report.results[0].steps[1].code, 'NOT_FOUND')
    f.calls.length = 0
    assert.equal((await f.preview()).error, 'NOT_FOUND')
    assert.deepEqual(f.calls, [])
    assert.equal(result.runInfo.repairRows, undefined)
  }
})

test('only eligible missing taps can publish a preview, even with a forged report row', async t => {
  const failed = { index: 2, action: 'tap', ok: false, outcome: 'not-started', code: 'NOT_FOUND' }
  for (const patch of [{ ok: true }, { action: 'type' }, { outcome: 'unknown' }, { outcome: 'completed' },
    { code: 'AMBIGUOUS_TARGET' }, { code: 'CANCELLED' }])
    assert.equal(missingLocator({ steps: [{ ...failed, ...patch }] }, scriptFor(target)), undefined)
  assert.equal(missingLocator({ steps: [failed] }, scriptFor({ x: 0.5, y: 0.5 })), undefined)
  for (const mode of ['cleanup', 'cancel', 'ambiguous', 'unstable']) {
    const f = setup(t)
    if (mode === 'unstable') f.phone.transientIdentity = true
    if (mode === 'ambiguous') f.state.nodes = button('Send') + button('Send', 40)
    f.state.intercept = async op => {
      if (mode === 'cleanup' && op === 'sessions.release') throw Error('cleanup failed')
      if (mode === 'cancel' && op === 'sessions.release') await f.handle('cancel')
    }
    await f.run()
    f.calls.length = 0
    assert.equal((await f.preview()).error, 'NOT_FOUND')
    assert.deepEqual(f.calls, [])
  }
})

test('hidden, disabled, obscured, duplicate, sensitive or synthetic controls are excluded across roles', async t => {
  const f = setup(t, { label: 'Send' })
  await f.run()
  f.state.nodes = [
    renamed, button('Same', 40), button('Same', 70, '', 'Switch'),
    button('Hidden', 100), button('Hidden', 130, 'visible="false"'),
    button('Off', 160), button('Off', 190, 'enabled="false"'),
    button('Blocked', 220), button('Cover', 221), button('Editable', 250, 'editable="true"'),
    button('Password', 280, 'password="true"'), button('', 310), button('Suggest PRIVATE-VAL', 340),
    button('Forward serial123', 370), button('Demo handset', 400), button('Fixture model', 430),
    button('Coincident', 460), button('Coincident', 460), button('Disabled', 490, 'enabled="false"'),
  ].join('')
  const { repair } = await f.preview()
  assert.deepEqual(repair.choices.map(choice => choice.label), ['Submit'])
  assert.doesNotMatch(JSON.stringify(repair), /private|serial123|model|device|bounds|variable|query|bytes|lease/i)
  f.state.nodes = button('Same') + button('Same', 40)
  assert.deepEqual((await f.preview()).repair.choices, [])
  for (const nodes of [
    renamed + button('Send', 50, 'enabled="false"'), renamed + '<node clickable="true"/>',
    button('A'.repeat(121)), '<node>', renamed + button('Bad', 1000),
  ]) {
    f.state.nodes = nodes
    assert.equal((await f.preview()).error, 'UNAVAILABLE')
  }
  f.state.nodes = renamed
  f.state.truncated = true
  assert.equal((await f.preview()).error, 'UNAVAILABLE')
  assert.equal(f.store.size, 0)
})

test('resource-ID repair checks the foreground package before and after the read and drops only the old locator', async t => {
  const f = setup(t, resource)
  await f.run()
  f.calls.length = 0
  f.state.nodes = renamed + button('Overlay', 60, '', 'Button', 'org.other')
  const { repair } = await f.preview()
  assert.deepEqual(repair.original, resource)
  assert.deepEqual(repair.choices.map(item => item.label), ['Submit'])
  const operations = ['devices.list', 'apps.top', 'layout.dump', 'apps.top', 'devices.list']
  assert.deepEqual(f.calls.map(item => item.op), operations)
  const copy = await f.save(repair.choices[0].id)
  assert.deepEqual(copy.saved[0].script, scriptFor({ label: 'Submit', role: 'Button' }))
  assert.deepEqual(f.calls.map(item => item.op), [...operations, ...operations])
  f.state.nodes = button('Returned', 10, 'resource-id="org.example:id/send" enabled="true"')
  assert.equal((await f.preview()).error, 'UNAVAILABLE')
  f.state.nodes = renamed
  f.state.intercept = op => { if (op === 'layout.dump') f.state.foreground = 'org.other' }
  assert.equal((await f.preview()).error, 'UNAVAILABLE')
  assert.equal((await f.preview()).error, 'UNAVAILABLE')
})

test('save binds to the exact script, row, device attachment, unique control and short-lived ID', async t => {
  const f = setup(t)
  const { runInfo } = await f.run()
  f.calls.length = 0
  const changed = structuredClone(f.script)
  changed.steps[0].ms++
  for (const extra of [{ row: -1 }, { row: '0' }, { runId: runInfo.id + 1 }, { script: changed },
    { device }, { identity: runInfo.eligible[0].identity }]) assert.ok((await f.preview(extra)).error)
  assert.deepEqual(f.calls, [])
  const preview = async () => (await f.preview()).repair.choices[0].id
  const id = await preview()
  for (const extra of [{ row: 1 }, { replace: true }, { choices: [] }, { label: 'Override' }, { script: changed }])
    assert.ok((await f.save(id, extra)).error)
  assert.deepEqual(f.calls.map(item => item.op), reads)
  for (const nodes of [
    button('Gone'), renamed + button('Submit', 80), renamed + button('Send', 80),
    button('Submit', 20), button('Submit', 10, 'resource-id="org.example:id/different"'),
  ]) {
    const current = await preview()
    f.state.nodes = nodes
    assert.ok((await f.save(current)).error)
    f.state.nodes = renamed
    assert.equal((await f.save(current)).error, 'NOT_FOUND')
  }
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const expired = await preview()
  now += 120000
  assert.equal((await f.save(expired)).error, 'NOT_FOUND')
  const replacement = await preview()
  f.state.intercept = op => { if (op === 'layout.dump') f.phone.androidAttachment++ }
  assert.equal((await f.save(replacement)).error, 'NOT_FOUND')
  f.calls.length = 0
  assert.equal((await f.preview()).error, 'NOT_FOUND')
  assert.deepEqual(f.calls.map(item => item.op), ['devices.list'])
  assert.equal(f.store.size, 0)
})

test('a busy device during save is not reported as a script library conflict', async t => {
  const f = setup(t)
  await f.run()
  const { id } = (await f.preview()).repair.choices[0]
  f.state.intercept = op => {
    if (op === 'layout.dump') throw Object.assign(Error('Layout reader busy'), { code: 'BUSY' })
  }
  assert.deepEqual(await f.save(id), { error: 'UNAVAILABLE' })
  assert.equal(f.store.size, 0)
  assert.deepEqual(await f.save(id), { error: 'NOT_FOUND' })
})

test('reject, reset, recording and a new run invalidate a pending save without writing', async t => {
  for (const action of ['reject', 'reset', 'record', 'run']) {
    const f = setup(t)
    await f.run()
    const { id } = (await f.preview()).repair.choices[0]
    const entered = Promise.withResolvers(), waiting = Promise.withResolvers()
    f.state.intercept = op => {
      if (op !== 'layout.dump') return
      entered.resolve()
      return waiting.promise
    }
    const saving = f.save(id)
    await entered.promise
    assert.equal((await f.save(id)).error, 'UNAVAILABLE')
    assert.equal((await f.preview()).error, 'BUSY')
    f.state.intercept = undefined
    if (action === 'reject') await f.reject()
    if (action === 'reset') f.desktop.reset()
    if (action === 'record') await f.handle('record', { device })
    if (action === 'run') await f.run()
    waiting.resolve()
    assert.equal((await saving).error, 'CANCELLED')
    assert.equal((await f.save(id)).error, 'NOT_FOUND')
    assert.equal(f.store.size, 0)
  }
})
