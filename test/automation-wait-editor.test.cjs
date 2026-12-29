// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, React, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const util = require('./helpers/load-automation.cjs')('src/common/util.ts')
const { WorkflowSteps } = load('src/renderer/main/components/devices/WorkflowSteps.tsx', { 'common/util': util })
const { reason } = load('src/common/automation/workflowLabels.ts', { 'common/util': util })

test('wait editor requires a mapping, validates timeouts and preserves platform and delay on edit', async t => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(() => React.act(async () => root.unmount()))
  let steps = []
  const render = controls => React.act(async () => root.render(React.createElement(WorkflowSteps, {
    controls, steps, change: next => { steps = structuredClone(next) }, suggestions: new WeakMap(),
  })))
  const field = name => host.querySelector('[data-flow="' + name + '"]')
  const button = name => host.querySelector('[data-action="flow-' + name + '"]')
  const click = name => React.act(async () => button(name).click())
  const set = (name, value) => React.act(async () => {
    const node = field(name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await render([])
  await set('action', 'wait_clickable')
  assert.ok(button('add').disabled)
  assert.ok(host.textContent.includes(util.t('flowWaitNeedsControl')))
  const controls = ['first', 'confirm']
  await render(controls)
  await click('add')
  assert.equal(field('wait-timeout').value, '15000')
  await set('wait-control', 'confirm')
  await set('wait-timeout', '60001')
  await click('save-wait')
  assert.equal(host.querySelector('[role="alert"]').textContent, util.t('flowWaitInvalid'))
  assert.deepEqual(steps, [])
  await set('wait-timeout', '1500')
  await click('save-wait')
  assert.deepEqual(steps, [{ action: 'wait_clickable', control: 'confirm', timeoutMs: 1500 }])
  await render(controls)
  await set('step-platform', 'ios')
  steps[0].delayMs = 10
  await render(controls)
  await click('edit-wait')
  assert.equal(field('wait-control').value, 'confirm')
  assert.equal(field('wait-timeout').value, '1500')
  await set('wait-control', 'first')
  await set('wait-timeout', '700')
  await click('save-wait')
  assert.deepEqual(steps, [{ action: 'wait_clickable', control: 'first', timeoutMs: 700, platform: 'ios', delayMs: 10 }])
  await render(controls)
  assert.ok(host.textContent.includes(util.t('flowWaitSummary', { control: 'first', ms: 700 })))
})

test('reports distinguish the last observed wait conditions in both languages', () => {
  for (const locale of ['en-US', 'zh-CN']) {
    util.i18n.locale(locale)
    const messages = ['disabled', 'obscured', 'ambiguous', 'incomplete', 'read-failed'].map(waitReason =>
      reason({ action: 'wait_clickable', ok: false, code: 'TIMEOUT', waitReason }))
    assert.equal(new Set(messages).size, messages.length)
    for (const message of messages) assert.match(message, locale === 'zh-CN' ? /等待超时/ : /Timed out/)
  }
})
