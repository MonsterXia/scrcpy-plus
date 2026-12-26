// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

async function fixture(t) {
  const settings = new Map()
  const requests = []
  const canceled = []
  const main = {
    getMainStore: async key => settings.get(key),
    setMainStore: async (key, ids) => settings.set(key, structuredClone(ids)),
    runIosWorkspace(key, request, id) {
      const pending = Promise.withResolvers()
      requests.push({ key, ...request, id, ...pending })
      return pending.promise
    },
    async cancelIosWorkspace(id) { canceled.push(id) },
  }
  const Tools = load('src/renderer/main/components/ios/IosDeviceTools.tsx', {
    'common/util': { t: key => key }, '../workspace/ConfirmDialog': () => null,
  }, { main }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const render = (key, duplicate = false) => act(async () => root.render(React.createElement(Tools,
    { key, deviceKey: key, panel: 'application', targets: Array(duplicate ? 2 : 1).fill({ key, platform: 'ios', transport: 'usb' }) })))
  const apps = (...ids) => act(async () => requests.at(-1).resolve(
    ids.map(bundleId => ({ bundleId, name: 'Notes', version: '1', user: true }))))
  const click = selector => act(async () => host.querySelector(selector).click())
  await render('ios:0123456789abcdef')
  await apps('org.a', 'org.b')
  await click('[data-favorite-toggle="org.b"]')
  return { host, requests, canceled, render, apps, click, settings }
}

test('USB iPhone rechecks favorites by bundle id, reports launch errors and keeps missing entries removable', async t => {
  const f = await fixture(t)
  assert.deepEqual([...f.settings.values()], [['org.b']])
  await f.click('[data-favorite-launch]')
  assert.equal(f.requests.at(-1).op, 'apps')
  await f.apps('org.a', 'org.b')
  const request = f.requests.at(-1)
  assert.equal(request.op, 'launch')
  assert.equal(request.bundleId, 'org.b')
  assert.equal(request.key, 'ios:0123456789abcdef')
  await act(async () => request.reject(Error('device-locked')))
  assert.match(f.host.textContent, /iosToolsLocked/)
  await f.click('[data-favorite-launch]')
  await f.apps('org.a')
  assert.match(f.host.textContent, /appFavoriteMissing/)
  assert.equal(f.host.querySelector('[data-favorite-launch]').disabled, true)
  assert.equal(f.requests.filter(q => q.op === 'launch').length, 1)
  await f.click('[data-favorite-remove]')
  assert.deepEqual([...f.settings.values()], [[]])
})

test('leaving an iPhone cancels the pending favorite check and never launches it on a new target', async t => {
  const f = await fixture(t)
  await f.click('[data-favorite-launch]')
  const stale = f.requests.at(-1)
  await f.render('ios:abcdef0123456789')
  await f.apps('org.a', 'org.b')
  assert.ok(f.canceled.includes(stale.id))
  await act(async () => stale.resolve([{ bundleId: 'org.b', name: 'Notes' }]))
  assert.equal(f.requests.filter(q => q.op === 'launch').length, 0)
  assert.equal(f.host.querySelectorAll('[data-favorite-launch]').length, 0)
  await f.render('ios:0123456789abcdef')
  await f.apps('org.b')
  assert.equal(f.host.querySelector('[data-favorite-launch]').disabled, false)
})

test('duplicate iPhone identities revoke favorite launch checks without touching storage', async t => {
  const f = await fixture(t)
  await f.click('[data-favorite-launch]')
  await f.render('ios:0123456789abcdef', true)
  await f.apps('org.b')
  assert.equal(f.requests.filter(q => q.op === 'launch').length, 0)
  assert.equal(f.host.querySelector('[data-favorite-launch]'), null)
  assert.deepEqual([...f.settings.values()], [['org.b']])
})
