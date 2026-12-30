// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const createRoot = setup()
const { act } = React

test('Home, Projects and Devices preserve the workflow draft, selected target and one cancellable run', async t => {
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
  const open = panel => act(async () => runInAction(() => { store.panel = panel }))
  // The same Devices tree stays mounted behind both Home layouts. Each
  // shortcut click delivers a fresh request, including repeated destinations.
  const visit = async destination => {
    await open('home')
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
  for (const panel of ['projects', 'devices']) {
    await open(panel)
    assert.equal(!!find('[data-project-nav]'), panel === 'projects')
    if (panel === 'projects') {
      for (const link of ['library', 'project', 'deploy', 'data'])
        assert.ok(find('[data-project-link="' + link + '"]').disabled, link)
    }
    assert.equal(find('[data-flow="json"]'), draft)
    assert.equal(draft.value, json)
    assert.equal(draft.closest('[hidden]'), null)
    assert.ok(find('[data-flow-device="' + key + '"]').checked)
  }
  assert.deepEqual(requests, [])
  assert.deepEqual(flow.calls, [])

  await click('flow-apply')
  await click('flow-run')
  const cancel = action('flow-cancel')
  assert.ok(cancel && !cancel.disabled)
  assert.equal(flow.calls.filter(([op]) => op === 'apps.top').length, 1)
  for (const panel of ['projects', 'devices']) {
    await open(panel)
    assert.equal(action('flow-cancel'), cancel)
    assert.equal(cancel.closest('[hidden]'), null)
    assert.deepEqual(requests, ['run'])
  }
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
  await open('projects')
  await act(async () => runInAction(() => { store.targets = [] }))
  assert.equal(find('[data-flow-device]'), null)
  assert.ok(action('flow-run').disabled)
  await open('devices')
  await act(async () => runInAction(() => { store.targets = [{ ...flow.devices[0], androidAttachment: 2 }] }))
  for (const panel of ['devices', 'projects']) {
    await open(panel)
    assert.equal(find('[data-flow-device="' + key + '"]').checked, false)
    assert.ok(action('flow-run').disabled)
    assert.deepEqual(requests, ['run', 'cancel'])
  }
  await visit('mirror')
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
})

test('App keeps one recording alive between Projects and the Devices editor until explicit finish', async t => {
  const key = 'android:work'
  const store = observable({
    panel: 'devices', theme: 'light', ready: true,
    targets: [{ key, connectionId: 'work', platform: 'android', state: 'ready', transport: 'usb', androidAttachment: 1 }],
    discoveryErrors: [], toolDevice: null, overviewTarget: null,
    selectPanel(id) { this.panel = id },
  })
  const calls = []
  let recording
  const main = {
    getMainStore: async () => [],
    getMirrorSessions: async () => [],
    getMirrorLayout: async () => 'independent',
    showScreencast: async device => { calls.push(['mirror', device]) },
    async phoneWorkflow({ command, device }) {
      if (command === 'status') return { recording }
      if (command === 'record') {
        calls.push([command, device])
        recording = { device, count: 0, stopped: false }
      } else {
        calls.push([command])
        recording = undefined
      }
      return { recording }
    },
  }
  const mocks = {
    './store': store,
    '../../store': store,
    '../lib/usePackageDrop': () => {},
    './components/common/loading': { PanelLoading: () => null },
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: () => {} },
  }
  for (const name of [
    'overview/Overview', 'application/Application', 'process/Process', 'shell/Shell',
    'layout/Layout', 'webview/Webview', 'screenshot/Screenshot', 'deviceLogs/DeviceLogs',
    'settings/SettingsContent', 'ios/IosDeviceTools', 'ios/IosWdaTools', 'ios/IosWebTools',
  ]) mocks['./components/' + name] = () => null
  const App = load('src/renderer/main/App.tsx', mocks, { main, getComputedStyle }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const action = id => host.querySelector('[data-action="' + id + '"]')
  const go = id => act(async () => host.querySelector('[data-navigation="' + id + '"]').click())
  await act(async () => root.render(React.createElement(App)))
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
  await go('projects')
  const editor = host.querySelector('#panel-projects[aria-hidden="false"] [data-automation]')
  assert.ok(editor)
  assert.deepEqual([...editor.querySelectorAll('[data-project-link]')].map(link => link.dataset.projectLink),
    ['library', 'project', 'deploy', 'data', 'history'])
  assert.deepEqual(calls, [])
  await act(async () => editor.querySelector('[data-flow-device="' + key + '"]').click())
  await act(async () => action('flow-record').click())
  const finish = action('flow-finish')
  assert.ok(finish && !finish.disabled)
  for (const id of ['devices', 'projects', 'devices']) {
    await go(id)
    assert.equal(host.querySelectorAll('[data-automation]').length, 1)
    for (const name of ['devices', 'projects']) {
      const entry = host.querySelector('[data-navigation="' + name + '"]')
      assert.equal(entry.getAttribute('aria-controls'), 'panel-' + id)
      assert.ok(document.getElementById(entry.getAttribute('aria-controls')).contains(editor))
    }
    assert.equal(host.querySelector('#panel-' + id + '[aria-hidden="false"] [data-automation]'), editor)
    assert.equal(action('automation').getAttribute('aria-pressed'), 'true')
    assert.equal(action('flow-finish'), finish)
    assert.equal(finish.closest('[hidden]'), null)
    if (id === 'projects') assert.ok([...editor.querySelectorAll('[data-project-link]')].every(link => link.disabled))
    assert.deepEqual(calls, [['mirror', key], ['record', key]])
  }
  await act(async () => finish.click())
  assert.equal(action('flow-finish'), null)
  await act(async () => action('automation').click())
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
  assert.ok(editor.closest('[hidden]'))
  await go('projects')
  assert.equal(host.querySelector('[data-automation]'), editor)
  assert.equal(editor.closest('[hidden]'), null)
  assert.deepEqual(calls, [['mirror', key], ['record', key], ['finish']])
})
