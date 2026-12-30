// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const { observable, runInAction } = require('mobx')
const { DesktopWorkflow } = require('./helpers/load-automation.cjs')('src/main/automation/desktopWorkflow.ts')
const createRoot = setup()
const { act } = React

test('Home focuses the exact library entry once, preserves drafts and only remembers explicit saves and loads', async t => {
  const profile = new Map()
  const flows = new DesktopWorkflow({ recorder: {}, store: {
    get: key => structuredClone(profile.get(key)),
    set: (key, value) => profile.set(key, structuredClone(value)),
  } })
  const { folders: [{ id: folder }] } = await flows.handle({ command: 'new-folder', name: 'Tests', parent: '' })
  const script = { version: 1, steps: [{ action: 'type', variable: 'privateInput' }] }
  const { projects: [jump] } = await flows.handle({ command: 'save', folder, name: 'Example', script, includeProjects: true })
  const requests = []
  const main = {
    getMainStore: async key => structuredClone(profile.get(key)),
    setMainStore: async (key, value) => profile.set(key, structuredClone(value)),
    getMirrorSessions: async () => [],
    getMirrorLayout: async () => 'independent',
    phoneWorkflow(request) {
      requests.push(request.command)
      return flows.handle(request)
    },
  }
  const store = observable({ panel: 'devices', targets: [], discoveryErrors: [] })
  const Devices = load('src/renderer/main/components/devices/Devices.tsx',
    { '../../store': store, 'common/util': { t: key => key } }, { main, getComputedStyle }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const query = selector => host.querySelector(selector)
  const action = id => query('[data-action="' + id + '"]')
  const click = id => act(async () => action(id).click())
  const fill = (selector, value) => act(async () => {
    const field = query(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const visit = async projectJump => {
    await act(async () => runInAction(() => { store.panel = 'home' }))
    await act(async () => {
      runInAction(() => { store.panel = 'devices' })
      root.render(React.createElement(Devices, { projectJump }))
    })
  }
  await visit(jump)
  assert.equal(query('[data-flow="folder"]').value, folder)
  assert.equal(document.activeElement, action('flow-load'))
  assert.equal(profile.has('homeRecents'), false)
  assert.equal(action('flow-clear'), null)
  await click('flow-load')
  assert.deepEqual(profile.get('homeRecents'), { devices: [], projects: [jump] })
  assert.ok(action('flow-clear'))
  await fill('[data-flow="name"]', 'Copy')
  await visit({ ...jump })
  assert.equal(query('[data-flow="name"]').value, 'Copy')
  await click('flow-save')
  assert.deepEqual(profile.get('homeRecents').projects, [{ ...jump, name: 'Copy' }, jump])
  await click('flow-json')
  await fill('[data-flow="json"]', 'unfinished edit')
  await visit({ ...jump })
  assert.equal(query('[data-flow="json"]').value, 'unfinished edit')
  assert.ok(host.textContent.includes('homeProjectSelect'))
  await click('flow-close-json')
  assert.equal(action('flow-load'), null)
  await click('flow-library')
  assert.equal(query('[data-flow="folder"]').value, '')
  await click('automation')
  assert.equal(action('automation').getAttribute('aria-pressed'), 'false')
  await visit({ ...jump, version: '0'.repeat(64) })
  assert.ok(host.textContent.includes('homeProjectSelect'))
  assert.equal(query('[data-flow="folder"]').value, '')
  assert.deepEqual(requests, ['list', 'list', 'save', 'list', 'list'])
})
