// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
const createRoot = setup()
const { act } = React
const keys = ['android:first', 'android:second']

async function editor(t) {
  const writes = []
  const { devices, handle, calls } = fixture(keys, (op, key, params) => {
    const size = { width: 16, height: 24 }
    if (op === 'screen.capture') return {
      frame: { frameId: 'fresh', sessionId: key, ...size, stale: false }, bytes: Uint8Array.of(1),
    }
    if (op === 'layout.dump') return {
      artifact: { ...size, mimeType: 'application/xml' },
      bytes: Buffer.from('<hierarchy><node text="Demo" bounds="[0,0][16,24]"/></hierarchy>'),
    }
    if (op === 'input.text') {
      writes.push([key, params.text])
      return { observationToken: 'written' }
    }
    // Fail after typing so the panel offers a retry for each device.
    if (op === 'apps.top') return { name: 'org.other' }
  })
  let running
  const main = {
    getMainStore: async () => [],
    phoneWorkflow(request) {
      const result = handle(request)
      if (request.command === 'run') running = result
      return result
    },
  }
  const Panel = load('src/renderer/main/components/devices/AutomationPanel.tsx',
    { 'common/util': language }, { main, getComputedStyle }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const render = (active, targets = devices) => act(async () => root.render(React.createElement(Panel, {
    active, targets, initial: keys, sessions: [], setBusy() {},
  })))
  const find = selector => host.querySelector(selector)
  const click = selector => act(async () => {
    find(selector).click()
    await running
    running = undefined
  })
  const fill = (selector, value) => act(async () => {
    const el = find(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
  await render(true)
  await click('[data-action="flow-json"]')
  await fill('[data-flow="json"]', JSON.stringify({ version: 1, steps: [
    { action: 'type', variable: 'query' }, { action: 'assert_app', name: 'org.example' },
  ] }))
  await click('[data-action="flow-apply"]')
  return { render, devices, find, click, fill, writes, calls }
}

const shared = '[data-bindings="run"] [data-variable="query"]'
const row = '[data-variable-row="0"] [data-row-variable="query"]'
const rows = '[data-action="flow-rows"]'
const run = '[data-action="flow-run"]'

test('a coordinate preflight cannot outlive a connection or bypass retry confirmation', async t => {
  const { render, devices, find, click, fill, calls, writes } = await editor(t)
  const keep = '[data-action="flow-risk-run"]'
  await click('[data-action="flow-json"]')
  await fill('[data-flow="json"]', JSON.stringify({ version: 1, steps: [
    { action: 'type', variable: 'query' },
    { action: 'assert_app', name: 'org.example' },
    { action: 'tap', orientation: 'landscape', x: 0.2, y: 0.3 },
  ] }))
  await click('[data-action="flow-apply"]')
  await fill(shared, 'first')
  await click(run)
  assert.ok(find('[data-tap-risk="3"] p'))
  assert.equal(find('[data-risk-conflict]'), null)
  await render(true, [{ ...devices[0], androidAttachment: 2 }, devices[1]])
  await render(true)
  assert.equal(find(keep), null)
  assert.deepEqual(calls, [])
  await fill(shared, 'second')
  await click(run)
  assert.deepEqual(writes, [])
  await click(keep)
  assert.equal(writes.length, 2)
  await click('[data-retry-device="android:first"]')
  await fill('[data-bindings="retry"] [data-variable="query"]', 'third')
  await click('[data-flow="confirm-retry"]')
  const retry = '[data-action="flow-retry"]'
  await click(retry)
  await click('[data-action="flow-risk-cancel"]')
  assert.equal(writes.length, 2)
  await click(retry)
  await click(keep)
  assert.deepEqual(writes.slice(2), [[keys[0], 'third']])
})

test('a fresh single group may precede the first selection but cannot follow a device change', async t => {
  const { find, click, fill, calls, writes } = await editor(t)
  await click('[data-action="flow-select"]')
  await fill(shared, 'before selection')
  assert.equal(find(run).disabled, true)
  await click('[data-flow-device="android:first"]')
  assert.equal(find(shared).value, 'before selection')
  assert.equal(find(run).disabled, false)
  await click('[data-flow-device="android:first"]')
  await click('[data-flow-device="android:second"]')
  assert.equal(find(shared).value, '')
  assert.equal(find(run).disabled, true)
  assert.deepEqual(calls, [])
  await fill(shared, 'new value')
  await click(run)
  assert.deepEqual(writes, [[keys[1], 'new value']])
})

test('the mounted panel clears defaults and rows on reselection, reattachment and hiding', async t => {
  const { render, devices, find, click, fill, calls } = await editor(t)
  const populate = async () => {
    await fill(shared, 'shared')
    await click(rows)
    await fill(row, 'local')
    assert.equal(find(run).disabled, false)
  }
  const cleared = () => {
    assert.equal(find(shared).value, '')
    assert.equal(find(row), null)
    assert.equal(find(run).disabled, true)
  }
  await populate()
  await render(true, devices.map(device => ({ ...device })))
  assert.equal(find(row).value, 'local')
  await click('[data-flow-device="android:second"]')
  await click('[data-flow-device="android:second"]')
  cleared()
  await populate()
  await render(true, [{ ...devices[0], androidAttachment: 2 }, devices[1]])
  cleared()
  await render(true)
  await populate()
  await render(false)
  await render(true)
  cleared()
  assert.deepEqual(calls, [])
})

test('every device needs a unique named row and a value before the panel can dispatch', async t => {
  const { find, click, fill, calls, writes } = await editor(t)
  await click(rows)
  await fill(row, 'local')
  assert.equal(find(row).type, 'password')
  assert.equal(find(run).disabled, true)
  await fill(shared, 'shared')
  assert.equal(find(run).disabled, false)
  const first = '[data-variable-row="0"]'
  const second = '[data-variable-row="1"]'
  await fill(first + ' [data-row-name]', 'Case')
  await fill(second + ' [data-row-name]', ' Case ')
  assert.equal(find(run).disabled, true)
  await fill(second + ' [data-row-name]', 'Other')
  assert.equal(find(run).disabled, false)
  await fill(first + ' [data-row-device]', keys[1])
  assert.equal(find(run).disabled, true)
  assert.deepEqual(calls, [])
  await fill(second + ' [data-row-device]', keys[0])
  const preview = '[data-action="flow-preview-values"]'
  assert.equal(find(row).type, 'password')
  await act(async () => find(preview).focus())
  await click(preview)
  assert.equal(find(row).type, 'text')
  assert.equal(find(shared).type, 'text')
  await act(async () => find(preview).blur())
  assert.equal(find(row).type, 'password')
  assert.equal(find(shared).type, 'password')
  await click(run)
  assert.deepEqual(writes.sort(), [[keys[0], 'shared'], [keys[1], 'local']])
  assert.equal(find(shared).value, '')
  assert.equal(find(row), null)
  assert.equal(find(run).disabled, true)
})

test('retry requires fresh values and renewed confirmation after selection or value changes', async t => {
  const { find, click, fill, writes } = await editor(t)
  const retry = '[data-action="flow-retry"]'
  const confirm = '[data-flow="confirm-retry"]'
  const replacement = '[data-bindings="retry"] [data-variable="query"]'
  await fill(shared, 'initial')
  await click(run)
  assert.equal(writes.length, 2)
  writes.length = 0
  await fill(shared, 'next normal run')
  await click('[data-retry-device="android:first"]')
  assert.equal(find(replacement).value, '')
  assert.equal(find(confirm).disabled, true)
  await fill(replacement, 'retry only')
  await click(confirm)
  assert.equal(find(retry).disabled, false)
  await click('[data-retry-device="android:second"]')
  assert.equal(find(replacement).value, '')
  assert.equal(find(confirm).checked, false)
  await click('[data-retry-device="android:first"]')
  await fill(replacement, 'new')
  await click('[data-bindings="retry"] ' + rows)
  await click(confirm)
  assert.equal(find(retry).disabled, false)
  await fill('[data-bindings="retry"] ' + row, 'revised')
  assert.equal(find(confirm).checked, false)
  assert.equal(find(retry).disabled, true)
  await click(confirm)
  await click(retry)
  assert.deepEqual(writes, [[keys[1], 'revised']])
  assert.equal(find(shared).value, '')
})
