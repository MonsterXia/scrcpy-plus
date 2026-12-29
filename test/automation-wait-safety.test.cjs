// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const protocol = load('src/common/automation/protocol.ts')
const { runWorkflow } = load('src/automation/workflowRunner.ts', {
  '../common/automation/protocol': protocol, './protocol': protocol,
})
const { workflowJUnit } = load('src/cli/junit.ts')
const confirm = { label: 'Pay', role: 'Button' }
const ready = '<node class="Button" text="Pay" clickable="true" enabled="true" bounds="[20,10][80,50]"/>'
const wait = { action: 'wait_clickable', control: 'pay' }
const gone = { action: 'wait_gone', text: 'LoAdInG' }
const size = { width: 100, height: 200 }
function page(body = ready) {
  return {
    artifact: { mimeType: 'application/xml', ...size },
    bytes: Buffer.from('<hierarchy rotation="0">' + body + '</hierarchy>'),
  }
}

async function run({ layout = () => page(), selector = confirm, timeoutMs = 100, step = wait,
  frame = size, limit = 5000, cancel, image = false, session = 'running', top = () => 'org.orders',
  after = [{ action: 'home' }] } = {}) {
  const calls = []
  const target = {
    platform: 'android', key: 'android:fixture', transport: 'usb', connectionId: 'fixture',
    androidAttachment: 1, state: 'ready', capabilities: Object.fromEntries(
      ['sessions.start', 'layout.dump', 'apps.top', 'screen.capture', 'input.key'].map(op =>
        [op, { available: true, supported: true }]),
    ),
  }
  const project = { apps: {}, controls: { pay: { android: selector } } }
  const script = { version: 1, ...('control' in step && { project }), steps: [{ ...step, timeoutMs }, ...after] }
  const report = await runWorkflow({ script, devices: [target.key], variables: {}, parallelism: 1, image }, {
    signal: (cancel ?? new AbortController()).signal,
    deadline: Date.now() + limit,
    requestFor: () => async (op, params, c) => {
      calls.push(op)
      switch (op) {
        case 'devices.list': return { devices: [target] }
        case 'sessions.start': return { deviceKey: target.key, platform: 'android', leaseId: 'l', sessionId: 's' }
        case 'sessions.wait': case 'sessions.get': return { state: session }
        case 'sessions.release': return {}
        case 'apps.top': return { name: top() }
        case 'layout.dump': return layout(target, c, calls)
        case 'screen.capture': return {
          frame: { ...frame, stale: false, sessionId: 's', frameId: 'fresh' }, bytes: Uint8Array.of(42),
        }
        default: throw Error('Unexpected simulated operation')
      }
    },
  })
  assert.equal(calls.at(-1), 'sessions.release')
  assert.equal(calls.filter(op => op === 'sessions.start').length, 1)
  assert.equal(calls.some(op => op.startsWith('input.')), false)
  const [row] = report.results
  assert.equal(row.skipped, after.length)
  return { report, row, first: row.steps[0], calls }
}

test('clickability reports stable reasons without exposing page text or executing the tail', async () => {
  for (const [reason, options] of [
    ['missing', { layout: () => page(ready.replace('Pay', 'Private')) }],
    ['ambiguous', { layout: () => page(ready + ready.replace('enabled="true"', 'visible="false"')) }],
    ['disabled', { layout: () => page('<node enabled="false">' + ready + '</node>') }],
    ['hidden', { layout: () => page('<node visible="false">' + ready + '</node>') }],
    ['obscured', { layout: () => page(ready + '<node class="LoadingMask" clickable="false" bounds="[20,10][80,50]"/>') }],
    ['obscured', { layout: () => page(ready + '<node class="Button" enabled="false" bounds="[30,20][60,40]"/>') }],
    ['unreachable', { frame: { width: 200, height: 100 } }],
    ['unreachable', { frame: { width: 10, height: 20 }, layout: () => page(ready.replace('[20,10][80,50]', '[21,11][22,12]')) }],
    ['incomplete', { layout: () => page(ready.replace('enabled="true"', '')) }],
    ['incomplete', { layout: () => page(ready + '<node truncated="true"/>') }],
    ['wrong-app', { selector: { resourceId: 'org.private:id/pay' } }],
    ['read-failed', { layout: () => { throw new protocol.AutomationFault('UNAVAILABLE', 'Private') } }],
  ]) {
    const { report, first } = await run(options)
    assert.deepEqual([first.code, first.waitReason, first.outcome], ['TIMEOUT', reason, 'not-started'])
    assert.doesNotMatch(JSON.stringify(report), /Private|Pay|org\.private/i)
    assert.ok(workflowJUnit(report).includes(reason))
  }
})

test('a lost session, changed attachment or missing mapping stops immediately without a new lease', async () => {
  for (const options of [{ session: 'disconnected' }, { layout(target) { target.androidAttachment++; return page() } }]) {
    const { first } = await run(options)
    assert.deepEqual([first.code, first.waitReason], ['NOT_FOUND', 'disconnected'])
  }
  const { first, calls } = await run({ step: { ...wait, control: 'other' } })
  assert.deepEqual([first.code, first.waitReason], ['NOT_FOUND', 'unmapped'])
  assert.ok(!calls.includes('layout.dump'))
})

test('an optional final screen uses the verified frame without a second capture', async () => {
  const { row, calls } = await run({ after: [], image: true, timeoutMs: 3000 })
  assert.ok(row.passed)
  assert.deepEqual(row.screen.bytes, Uint8Array.of(42))
  assert.equal(calls.filter(op => op === 'screen.capture').length, 1)
})

for (const step of [wait, gone]) test(step.action + ' discards late samples on cancel or the shorter deadline', async () => {
  for (const mode of ['cancel', 'step', 'run']) {
    let finish
    const cancel = new AbortController()
    const { first, calls } = await run({
      step, limit: mode === 'run' ? 120 : 5000, timeoutMs: mode === 'step' ? 120 : 3000, cancel,
      layout: () => new Promise(resolve => {
        finish = resolve
        if (mode === 'cancel') setImmediate(() => cancel.abort())
      }),
    })
    assert.equal(first.code, mode === 'cancel' ? 'CANCELLED' : 'TIMEOUT')
    assert.equal(calls.filter(op => op === 'layout.dump').length, 1)
    finish(page())
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.at(-1), 'sessions.release')
    assert.ok(!calls.includes('screen.capture'))
  }
})

test('absence needs a complete, nonempty read and a stable connection before the next action', async () => {
  for (const [reason, layout] of [
    ['empty', () => page('')],
    ['empty', () => page(ready.replace('Pay', ''))],
    ['empty', () => page('<node visible="false">' + ready + '</node>')],
    ['incomplete', () => ({ ...page(), artifact: { ...page().artifact, truncated: true } })],
    ['incomplete', () => ({ ...page(), artifact: { ...page().artifact, byteLength: 1 } })],
    ['incomplete', () => ({ ...page(), bytes: Buffer.from([0xff]) })],
    ['incomplete', () => page(ready + '<node incomplete="true"/>')],
    ['incomplete', () => page(ready + '<node class="Text" bounds="partial"/>')],
    ['incomplete', () => page(ready.replace('Pay', 'X'.repeat(121)))],
    ['read-failed', () => { throw new protocol.AutomationFault('UNAVAILABLE', 'Private') }],
    ['present', () => page(ready + '<node text="Private" content-desc="Loading more" enabled="false" bounds="[1,1][8,8]"/>')],
    ['disconnected', target => { target.androidAttachment++; return page() }],
  ]) {
    const { first, report, calls } = await run({ step: gone, layout })
    assert.deepEqual([first.code, first.waitReason, first.outcome],
      [reason === 'disconnected' ? 'NOT_FOUND' : 'TIMEOUT', reason, 'not-started'])
    assert.doesNotMatch(JSON.stringify(report), /Private|Loading|Pay/i)
    assert.ok(!calls.includes('screen.capture'))
  }
  const { row, calls } = await run({ step: gone, after: [], image: true, timeoutMs: 3000 })
  assert.ok(row.passed)
  assert.deepEqual(row.screen.bytes, Uint8Array.of(42))
  assert.equal(calls.filter(op => op === 'layout.dump').length, 1)
})

test('a static wrapper can own its label and Android absence rechecks the foreground after reading', async () => {
  const step = { action: 'wait_gone', control: 'pay' }
  const wrapped = await run({ step, selector: { role: 'Group', label: 'Pay' },
    layout: () => page('<node class="Group" bounds="[0,0][90,90]">' + ready + '</node>') })
  assert.equal(wrapped.first.waitReason, 'present')
  let count = 0
  const selector = { resourceId: 'org.orders:id/mask' }
  const activity = () => page(ready.replace('<node ', '<node package="org.orders" '))
  const switched = await run({ step, selector, layout: activity,
    top: () => ++count === 1 ? 'org.orders' : 'other' })
  assert.equal(switched.first.waitReason, 'wrong-app')
  assert.equal(switched.calls.filter(op => op === 'layout.dump').length, 1)
  // A system dialog can replace the hierarchy while the activity remains resumed.
  for (const owner of ['com.android.systemui', '']) {
    const dialog = await run({ step, selector,
      layout: () => page(ready.replace('<node ', '<node package="' + owner + '" ')) })
    assert.equal(dialog.first.waitReason, 'wrong-app')
  }
  const absent = await run({ step, selector, layout: activity, after: [], timeoutMs: 3000 })
  assert.equal(absent.row.passed, true)
})

test('Harmony preserves incomplete nodes through device XML conversion before checking absence', () => {
  const { toHierarchyXml } = load('src/main/lib/hdc/layoutXml.ts')
  const { phoneWaitLayout } = load('src/automation/phoneLayout.ts')
  const title = { type: 'Text', text: 'Ready', bounds: '[0,0][10,10]' }
  const inspect = tree => phoneWaitLayout('harmony', {
    artifact: { mimeType: 'application/xml', ...size },
    bytes: Buffer.from(toHierarchyXml(tree)),
  }, undefined, 'loading')
  for (const key of ['truncated', 'incomplete']) {
    const tree = { attributes: { type: 'Page' }, children: [{ attributes: title }] }
    assert.equal(inspect({ ...tree, [key]: true }), 'incomplete')
    assert.equal(inspect({ ...tree, children: [{ attributes: { ...title, [key]: false }, [key]: 1 }] }), 'incomplete')
    assert.equal(inspect({ ...tree, children: [{ attributes: { ...title, [key]: true }, [key]: false }] }), 'incomplete')
    assert.equal(typeof inspect({ ...tree, [key]: 'false' }), 'object')
  }
})

test('iOS absence checks the flattened subtree flags, secondary names and visible content', () => {
  const { parseIosLayout } = load('src/main/lib/devices/ios-layout.ts')
  const { phoneWaitLayout } = load('src/automation/phoneLayout.ts')
  const rect = { x: 2, y: 2, width: 10, height: 10 }
  const inspect = children => phoneWaitLayout('ios', {
    artifact: { mimeType: 'application/json' },
    bytes: Buffer.from(JSON.stringify({ screenWidth: 100, screenHeight: 200,
      elements: parseIosLayout({ type: 'Application', label: 'Orders', rect, children }) })),
  }, undefined, 'loading')
  const title = { type: 'StaticText', label: 'Ready', rect, visible: true }
  assert.equal(inspect([]), 'empty')
  for (const flag of ['incomplete', 'truncated'])
    assert.equal(inspect([title, { type: 'Group', [flag]: true }]), 'incomplete')
  assert.equal(inspect([{ ...title, name: 'LOADING records' }]), 'present')
  assert.equal(typeof inspect([title, { ...title, name: 'loading', visible: false }]), 'object')
})
