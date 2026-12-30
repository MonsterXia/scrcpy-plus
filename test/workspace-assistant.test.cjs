// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const { mcpLaunch } = load('src/main/automation/mcpConfig.ts')
const { defaultMcpPreferences } = load('src/common/automation/mcp.ts')
const runtime = { executable: 'electron', script: 'mcp.cjs', profile: '/PRIVATE-profile', packaged: false }
const script = { version: 1, steps: [{ action: 'assert_text', text: 'PRIVATE-draft' }] }
const trigger = '[data-action=assistant-drafts]'
const probe = '[data-action=mcp-test]'

async function fixture(t, { panel = 'assistant', ready = true, available = true, expiry } = {}) {
  const unexpected = [], writes = [], requests = [], probes = []
  let reads = 0
  let preferences = { ...defaultMcpPreferences, mode: 'automation' }
  let drafts = [{ id: 'draft-01', script, allow: ['view'], expiresAt: Date.now() + (expiry === 'before' ? -1 : 60000) }]
  const activity = [{ id: 1, time: 1000, operation: 'input.text', required: 'input',
    receipt: 'denied', ok: false, params: { text: 'PRIVATE-argument' } }]
  const store = observable({ panel, targets: [], settings: {
    language: 'system', theme: 'light', hdcPath: '', killHdcWhenExit: false, betaUpdate: false,
    set: key => unexpected.push(key),
  } })
  const main = new Proxy({
    async mcpSetup(value, command) {
      if (command !== undefined) unexpected.push(command)
      if (value !== undefined) {
        preferences = structuredClone(value)
        writes.push(preferences)
      } else reads++
      const { configuration, names } = mcpLaunch(runtime, preferences)
      return { preferences, configuration, tools: names.length, packaged: false, available, ready,
        pendingDrafts: drafts.length, activity }
    },
    testMcp() {
      const check = Promise.withResolvers()
      probes.push(check)
      return check.promise
    },
    async phoneWorkflow(request) {
      requests.push(structuredClone(request))
      if (['reject-draft', 'save-draft'].includes(request.command)) {
        drafts = []
        if (expiry === 'during') return { error: 'NOT_FOUND' }
      } else if (request.command !== 'drafts') unexpected.push(request.command)
      return { drafts }
    },
  }, {
    get: (target, key) => target[key] ?? (async () => { unexpected.push(key) }),
  })
  const Settings = load('src/renderer/main/components/settings/SettingsContent.tsx', {
    '../../store': store, 'common/util': { t: (key, values = {}) => key + Object.values(values).join('/') },
  }, { main, requestAnimationFrame: queueMicrotask }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    assert.deepEqual(unexpected, [])
  })
  const find = selector => host.querySelector(selector)
  const click = selector => act(async () => find(selector).click())
  const navigate = page => act(async () => runInAction(() => { store.panel = page }))
  await act(async () => root.render(React.createElement(Settings)))
  return { host, find, click, navigate, writes, requests, probes, reads: () => reads }
}

function nameDraft(find, value) {
  const input = find('[data-draft-name]')
  return act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

test('settings and assistant share one MCP connection test without implicit writes or phone calls', async t => {
  const { host, find, click, navigate, probes, writes, requests, reads } = await fixture(t, { panel: 'settings' })
  const card = find('[data-mcp]')
  assert.ok(card && find('[data-explore]'))
  assert.equal(find(trigger), null)
  await click(probe)
  await navigate('assistant')
  assert.equal(find('h1').textContent, 'workspaceAssistant')
  assert.ok(find('[data-mcp]') === card)
  assert.equal(find('[data-explore]'), null)
  assert.equal(find(trigger).textContent, 'assistantDrafts1')
  assert.ok(find(probe).disabled)
  await click(probe)
  await navigate('settings')
  assert.ok(find(probe).disabled)
  assert.equal(reads(), 1)
  assert.equal(probes.length, 1)
  await act(async () => probes[0].resolve({ ok: true, tools: 17 }))
  await navigate('assistant')
  assert.match(card.textContent, /mcpTestPassed17/)
  assert.equal(reads(), 2)
  assert.equal(find(probe).disabled, false)
  assert.equal(host.querySelectorAll('[data-mcp-activity] li').length, 1)
  await click('[data-mcp-activity] summary')
  await click('[data-action=activity-details]')
  assert.match(find('[data-activity-observation]').textContent, /input\.text/)
  assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  assert.deepEqual(writes, [])
  assert.deepEqual(requests, [])
})

test('client and permission changes propagate both ways while assistant previews require a click', async t => {
  const { host, find, navigate, writes, requests, probes } = await fixture(t, { panel: 'settings' })
  const client = find('[aria-label=mcpClient]')
  await act(async () => {
    client.value = 'cursor'
    client.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await navigate('assistant')
  assert.equal(find('[aria-label=mcpClient]').value, 'cursor')
  assert.equal(find('[data-mcp-config]'), null)
  const permission = key => [...host.querySelectorAll('[data-mcp] label')]
    .find(label => label.textContent === key).querySelector('input')
  await act(async () => permission('mcpInput').closest('details').querySelector('summary').click())
  for (const key of ['mcpInput', 'mcpLaunch']) await act(async () => permission(key).click())
  assert.deepEqual(writes.map(p => [p.client, p.input, p.launch]), [
    ['cursor', true, true], ['cursor', false, true], ['cursor', false, false],
  ])
  assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  for (const open of [true, false]) {
    const preview = find('[data-assistant-preview]')
    await act(async () => {
      const toggled = new Promise(resolve => preview.addEventListener('toggle', resolve, { once: true }))
      preview.querySelector('summary').click()
      await toggled
    })
    assert.equal(preview.open, open)
    if (open) {
      const { args } = JSON.parse(find('[data-mcp-config]').textContent).mcpServers['scrcpy-plus']
      assert.ok(args.includes(runtime.profile))
      assert.equal(args[args.indexOf('--allow') + 1], 'view')
    } else assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  }
  await navigate('settings')
  assert.equal(permission('mcpInput').checked, false)
  assert.equal(permission('mcpLaunch').checked, false)
  assert.equal(writes.length, 3)
  assert.deepEqual(requests, [])
  assert.deepEqual(probes, [])
})

test('an offline service only runs an explicit connection test and hides diagnostic arguments', async t => {
  const { host, find, click, writes, requests, probes } = await fixture(t, { ready: false })
  assert.equal(find('[data-ready=false]').textContent, 'mcpOffline')
  assert.equal(probes.length, 0)
  await click(probe)
  assert.equal(probes.length, 1)
  await act(async () => probes[0].reject(Error('PRIVATE-diagnostics')))
  assert.equal(find('[data-mcp] [role=alert]').textContent, 'mcpTestFailed')
  assert.equal(find(probe).disabled, false)
  assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  assert.deepEqual([writes, requests], [[], []])
})

test('missing MCP files disable connection tests and copying', async t => {
  const { host, find, writes, requests, probes } = await fixture(t, { ready: false, available: false })
  assert.equal(find('[data-ready=false]').textContent, 'mcpOffline')
  assert.match(host.textContent, /mcpMissing/)
  assert.ok(find(probe).disabled && find('[data-action=mcp-copy]').disabled)
  assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  assert.deepEqual([writes, requests, probes], [[], [], []])
})

test('expired drafts cannot be accepted or rejected and cancel returns to assistant', async t => {
  const { host, find, click, requests } = await fixture(t, { expiry: 'before' })
  assert.deepEqual(requests, [])
  await click(trigger)
  await nameDraft(find, 'Check')
  assert.equal(find('[data-draft] [role=alert]').textContent, 'draftExpired')
  assert.ok(find('[data-action=draft-save]').disabled && find('[data-action=draft-reject]').disabled)
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })))
  assert.equal(find('[role=dialog]'), null)
  assert.ok(document.activeElement === find(trigger))
  assert.equal(find('h1').textContent, 'workspaceAssistant')
  assert.doesNotMatch(host.innerHTML, /PRIVATE/)
  assert.deepEqual(requests, [{ command: 'drafts' }])
})

test('a draft that disappears during review cannot be retried by editing its name', async t => {
  const { host, find, click, requests } = await fixture(t, { expiry: 'during' })
  await click(trigger)
  await nameDraft(find, 'Check')
  await click('[data-action=draft-save]')
  await nameDraft(find, 'Retry')
  assert.equal(find('[data-draft] [role=alert]').textContent, 'draftExpired')
  assert.ok(find('[data-action=draft-save]').disabled && find('[data-action=draft-reject]').disabled)
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })))
  assert.equal(find(trigger).dataset.pendingDrafts, '0')
  assert.doesNotMatch(host.innerHTML, /PRIVATE|assistantSaved|assistantRejected/)
  assert.deepEqual(requests, [{ command: 'drafts' }, { command: 'save-draft', id: 'draft-01', script, name: 'Check' }])
})

for (const decision of ['reject', 'save']) {
  test(`assistant only sends an explicit draft ${decision} and refreshes the count without running it`, async t => {
    const { host, find, click, requests, writes, probes } = await fixture(t)
    assert.equal(find(trigger).dataset.pendingDrafts, '1')
    assert.doesNotMatch(host.innerHTML, /PRIVATE/)
    await click(trigger)
    assert.deepEqual(JSON.parse(find('[data-draft] textarea').value), script)
    const request = { command: decision + '-draft', id: 'draft-01' }
    if (decision === 'reject') {
      await click('[data-action=draft-reject]')
      await click('[data-confirm-cancel]')
      await click('[data-action=draft-reject]')
      assert.deepEqual(requests, [{ command: 'drafts' }])
      await click('[data-confirm-accept]')
    } else {
      assert.ok(find('[data-action=draft-save]').disabled)
      await nameDraft(find, 'Check')
      Object.assign(request, { script, name: 'Check' })
      await click('[data-action=draft-save]')
    }
    assert.deepEqual(requests, [{ command: 'drafts' }, request])
    assert.equal(find('[role=dialog]'), null)
    assert.ok(document.activeElement === find(trigger))
    assert.equal(find(trigger).dataset.pendingDrafts, '0')
    assert.match(host.textContent, decision === 'save' ? /assistantSaved/ : /assistantRejected/)
    assert.doesNotMatch(host.innerHTML, /PRIVATE/)
    assert.deepEqual([writes, probes], [[], []])
  })
}
