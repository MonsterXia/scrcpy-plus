// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()

for (const actionName of ['save', 'cancel', 'reject']) test(`draft ${actionName} restores focus after the modal closes even with an early animation frame`, async t => {
  const script = { version: 1, steps: [{ action: 'assert_text', text: 'Check' }] }
  const main = {
    async getMainStore() { return [] },
    async phoneWorkflow({ command }) {
      if (command === 'drafts') return { drafts: [{ id: 'draft-01', script, allow: ['view'], expiresAt: Date.now() + 60000 }] }
      if (command === 'save-draft' || command === 'reject-draft') return { drafts: [] }
      return { saved: [], folders: [], projects: [] }
    },
  }
  const Panel = load('src/renderer/main/components/devices/AutomationPanel.tsx',
    { 'common/util': { t: key => key } }, { main, requestAnimationFrame: queueMicrotask }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await React.act(async () => root.unmount()); host.remove() })
  await React.act(async () => root.render(React.createElement(Panel,
    { active: true, initial: [], targets: [], sessions: [], setBusy() {} })))
  const action = name => host.querySelector('[data-action="' + name + '"]')
  const library = action('flow-library')
  const focus = library.focus.bind(library)
  // Match native showModal, which prevents focusing background controls.
  library.focus = () => { if (!host.querySelector('dialog[open]')) focus() }
  await React.act(async () => { action('flow-drafts').focus(); action('flow-drafts').click() })
  await React.act(async () => {
    const input = host.querySelector('[data-draft-name]')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Check')
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  if (actionName === 'save') await React.act(async () => action('draft-save').click())
  else if (actionName === 'cancel') {
    await React.act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })))
  } else {
    await React.act(async () => action('draft-reject').click())
    await React.act(async () => host.querySelector('[data-confirm-accept]').click())
  }
  assert.equal(host.querySelector('dialog[open]'), null)
  assert.equal(library.getAttribute('aria-pressed'), String(actionName === 'save'))
  assert.ok(document.activeElement === (actionName === 'save' ? library : action('flow-drafts')))
})
