// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()

test('project links focus the existing editor and data, and only open explicit previews', async t => {
  const targets = [{ key: 'android:lab', platform: 'android', androidAttachment: 1,
    transport: 'usb', connectionId: 'lab', name: 'Lab', state: 'ready' }]
  const requests = []
  const main = {
    getMainStore: async () => [],
    phoneWorkflow: async ({ command }) => {
      requests.push(command)
      return { scripts: [], folders: [], history: { entries: [], limit: 0 } }
    },
    projectDeployment: async ({ command }) => { requests.push(command); return {} },
  }
  const Panel = load('src/renderer/main/components/devices/AutomationPanel.tsx',
    { 'common/util': { t: key => key } }, { main, getComputedStyle }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await React.act(async () => root.unmount()); host.remove() })
  const query = selector => document.querySelector(selector)
  const link = name => query('[data-project-link="' + name + '"]')
  const action = name => query('[data-action="' + name + '"]')
  const click = el => React.act(async () => el.click())
  const initial = [targets[0].key]
  const render = projectPage => React.act(async () => root.render(React.createElement(Panel,
    { active: true, projectPage, initial, targets, sessions: [], setBusy() {} })))
  await render(true)
  assert.ok(link('deploy').disabled && link('data').disabled)
  await click(link('library'))
  assert.equal(document.activeElement, action('flow-library'))
  assert.equal(action('flow-library').getAttribute('aria-pressed'), 'true')
  assert.ok(link('project').disabled)
  await click(action('flow-library'))
  await click(link('project'))
  assert.equal(document.activeElement, action('flow-project'))
  const alias = query('[data-flow="project-key"]')
  alias.value = 'unsaved'
  await render(false)
  await render(true)
  assert.equal(query('[data-flow="project-key"]'), alias)
  assert.equal(alias.value, 'unsaved')
  assert.ok(link('library').disabled)
  await click(action('flow-project'))
  await click(action('flow-json'))
  const script = { version: 1, project: { apps: { check: { android: 'org.example.check' } } },
    steps: [{ action: 'open_app', app: 'check' }, { action: 'type', variable: 'query' }] }
  await React.act(async () => {
    const input = query('[data-flow="json"]')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(input, JSON.stringify(script))
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await click(action('flow-apply'))
  await click(link('data'))
  assert.ok(document.activeElement.contains(query('[data-bindings="run"]')))
  assert.equal(document.activeElement.tagName, 'FIELDSET')
  await click(link('history'))
  assert.ok(query('[data-flow="history"]'))
  await click(action('history-close'))
  await click(link('deploy'))
  assert.equal(query('[data-deploy-device]').dataset.deployDevice, targets[0].key)
  assert.deepEqual(requests, ['list', 'history'])
})
