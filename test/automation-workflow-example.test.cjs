// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { textExample, exampleText } = load('src/common/automation/workflowExample.ts')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const first = 'android:first'
const second = 'android:second'

function setup(keys, onRead) {
  return fixture(keys, async (op, key) => {
    const size = { width: 16, height: 24 }
    if (op === 'screen.capture') return {
      frame: { frameId: 'fresh', sessionId: key, ...size, stale: false },
      bytes: Uint8Array.of(1),
    }
    if (op === 'layout.dump') return {
      artifact: { ...size, mimeType: 'application/xml' },
      bytes: Buffer.from('<hierarchy><node text="' + onRead(key) + '" bounds="[0,0][16,24]"/></hierarchy>'),
    }
  })
}

function checkReads(calls, devices) {
  const allowed = ['devices.list', 'sessions.start', 'sessions.wait', 'sessions.get',
    'layout.dump', 'screen.capture', 'sessions.release']
  for (const [op] of calls) assert.ok(allowed.includes(op), op)
  assert.deepEqual(calls.filter(([op]) => op === 'sessions.release').map(([, key]) => key).sort(), devices)
}

test('the example validates offline, round-trips as a view-only script and requires explicit devices', async () => {
  for (const text of ['', '  ', 'x\0y', 'x'.repeat(256)]) assert.throws(() => textExample(text, false))
  const script = textExample('  首页  ', true)
  assert.deepEqual(script.steps, [
    { action: 'wait', text: '首页', timeoutMs: 5000 },
    { action: 'assert_text', text: '首页' },
  ])
  assert.deepEqual(parseWorkflow(JSON.parse(JSON.stringify(script)), ['view']), script)
  assert.equal(exampleText(script.steps), '首页')
  assert.equal(exampleText([{ action: 'home' }, script.steps[1]]), undefined)
  assert.equal(exampleText([{ action: 'wait', text: 'Other' }, script.steps[1]]), undefined)
  const { run, calls } = setup([])
  assert.equal((await run(script.steps)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(calls, [])
})

test('the example distinguishes a text match, a miss and an unreadable hierarchy without input', async () => {
  const { run, calls } = setup([first, second], key => key === first ? 'Ready Android' : 'Ready')
  const { steps } = textExample('android', false)
  assert.equal(exampleText(steps), 'android')
  const { report } = await run(steps)
  assert.equal(report.succeeded, 1)
  assert.equal(report.results[0].passed, true)
  assert.equal(report.results[1].steps[0].code, 'ASSERTION_FAILED')
  checkReads(calls, [first, second])
  const empty = setup([first], () => '')
  assert.equal((await empty.run(steps)).report.results[0].steps[0].code, 'UNAVAILABLE')
  checkReads(empty.calls, [first])
})

test('waiting for the example checks the text again after it appears', async () => {
  let reads = 0
  const { run, calls } = setup([first], () => ++reads === 1 ? 'Ready' : 'Other')
  const { report } = await run(textExample('Ready', true).steps)
  assert.equal(report.results[0].steps[1].code, 'ASSERTION_FAILED')
  checkReads(calls, [first])
})

for (const code of ['CANCELLED', 'TIMEOUT']) {
  test('a read-only wait skips the assertion and releases the session on ' + code, async () => {
    const started = Promise.withResolvers()
    const { run, calls, cancel } = setup([first], () => { started.resolve(); return 'Other' })
    const { steps } = textExample('Ready', true)
    if (code === 'TIMEOUT') steps[0].timeoutMs = 50
    const pending = run(steps)
    if (code === 'CANCELLED') {
      await started.promise
      await cancel()
    }
    const { report } = await pending
    assert.equal(report.results[0].steps[0].code, code)
    assert.equal(report.results[0].skipped, 1)
    checkReads(calls, [first])
  })
}

test('offline example editing preserves drafts and existing steps until an explicit replacement', async t => {
  const { React, setup, load: render } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const calls = []
  const Panel = render('src/renderer/main/components/devices/AutomationPanel.tsx',
    { 'common/util': { t: key => key } },
    { main: { getMainStore: async () => [], phoneWorkflow: async request => { calls.push(request); return {} } },
      getComputedStyle }).default
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const find = selector => document.querySelector(selector)
  const button = action => find('[data-action="flow-' + action + '"]')
  const field = name => find('[data-flow="' + name + '"]')
  const click = el => React.act(async () => el.click())
  const fill = (name, value) => React.act(async () => {
    const el = field(name)
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await React.act(async () => root.render(React.createElement(Panel, {
    active: true, initial: [], targets: [], sessions: [], setBusy() {},
  })))
  await fill('value', 'draft')
  await click(button('example'))
  await fill('example-text', '  ')
  await click(button('example-load'))
  assert.equal(find('[role="alert"]').textContent, 'flowExampleInvalid')
  await fill('example-text', 'First')
  await click(button('example-load'))
  assert.equal(field('value').value, 'draft')
  assert.equal(button('run').disabled, true)
  await click(button('example'))
  assert.equal(field('example-text').value, 'First')
  await fill('example-text', 'Second')
  assert.equal(button('example-load').disabled, true)
  await click(button('example-cancel'))
  assert.match(find('[data-step]').textContent, /First/)
  await click(button('example'))
  await fill('example-text', 'Second')
  await click(field('example-replace'))
  await click(button('example-load'))
  assert.match(find('[data-step]').textContent, /Second/)
  await click(button('undo'))
  assert.match(find('[data-step]').textContent, /First/)
  await click(button('json'))
  assert.equal(button('example').disabled, true)
  assert.deepEqual(calls, [])
})
