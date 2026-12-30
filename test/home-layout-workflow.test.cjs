// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const createRoot = setup()
const { act } = React

test('Home shortcuts preserve the workflow draft, selected target and one cancellable run', async t => {
  const key = 'android:work'
  const reply = Promise.withResolvers()
  const flow = fixture([key], operation => {
    if (operation === 'apps.top') return reply.promise
  })
  const store = observable({ panel: 'devices', targets: flow.devices, discoveryErrors: [] })
  const requests = []
  let running
  const main = {
    getMainStore: async () => [],
    getMirrorSessions: async () => [],
    getMirrorLayout: async () => 'independent',
    phoneWorkflow(request) {
      if (request.command !== 'status') requests.push(request.command)
      const result = flow.handle(request)
      if (request.command === 'run') running = result
      return result
    },
  }
  const Devices = load('src/renderer/main/components/devices/Devices.tsx',
    { '../../store': store, 'common/util': { t: key => key } }, { main, getComputedStyle }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => {
      if (running) await flow.cancel()
      reply.resolve({ name: 'org.example' })
      await running
      root.unmount()
    })
    host.remove()
  })

  const find = selector => host.querySelector(selector)
  const action = id => find('[data-action="' + id + '"]')
  const click = id => act(async () => action(id).click())
  // The same Devices tree stays mounted behind both Home layouts. Each
  // shortcut click delivers a fresh request, including repeated destinations.
  const visit = async destination => {
    await act(async () => runInAction(() => { store.panel = 'home' }))
    await act(async () => {
      runInAction(() => { store.panel = 'devices' })
      root.render(React.createElement(Devices, { shortcut: { destination } }))
    })
  }
  await act(async () => root.render(React.createElement(Devices)))
  await visit('workflow')
  assert.equal(action('automation').getAttribute('aria-pressed'), 'true')
  const selected = find('[data-flow-device="' + key + '"]')
  await act(async () => selected.click())
  await click('flow-json')
  const draft = find('[data-flow="json"]')
  const json = JSON.stringify({ version: 1, steps: [{ action: 'assert_app', name: 'org.example' }, { action: 'home' }] })
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(draft), 'value').set.call(draft, json)
    draft.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await visit('mirror')
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
  assert.ok(draft.closest('[hidden]'))
  await visit('workflow')
  assert.equal(find('[data-flow="json"]'), draft)
  assert.equal(draft.value, json)
  assert.equal(draft.closest('[hidden]'), null)
  assert.ok(selected.checked)
  assert.deepEqual(requests, [])
  assert.deepEqual(flow.calls, [])

  await click('flow-apply')
  await click('flow-run')
  const cancel = action('flow-cancel')
  assert.ok(cancel && !cancel.disabled)
  assert.equal(flow.calls.filter(([op]) => op === 'apps.top').length, 1)
  for (const destination of ['workflow', 'workflow', 'mirror']) {
    await visit(destination)
    assert.equal(action('automation').getAttribute('aria-pressed'), 'true')
    assert.equal(action('flow-cancel'), cancel)
    assert.equal(cancel.closest('[hidden]'), null)
    assert.deepEqual(requests, ['run'])
  }
  await click('flow-cancel')
  await act(async () => {
    reply.resolve({ name: 'org.example' })
    await running
  })
  const { report } = await running
  assert.equal(report.results[0].steps[0].code, 'CANCELLED')
  assert.equal(report.results[0].skipped, 1)
  assert.deepEqual(requests, ['run', 'cancel'])
  assert.deepEqual(flow.calls.filter(([op]) => ['sessions.start', 'apps.top', 'sessions.release'].includes(op)),
    [['sessions.start', key], ['apps.top', key], ['sessions.release', key]])
  assert.equal(action('flow-cancel'), null)
  assert.ok(!action('flow-run').disabled)
  // A blocked mirror visit must not take effect when the run finishes.
  assert.equal(action('automation').getAttribute('aria-pressed'), 'true')
  await visit('mirror')
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
})
