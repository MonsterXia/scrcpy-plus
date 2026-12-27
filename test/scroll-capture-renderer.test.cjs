// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

async function fixture(t) {
  const calls = [], cancelled = []
  const main = {
    iosWdaSnapshot: (...args) => new Promise(resolve => calls.push({ args, resolve })),
    screencap: (...args) => new Promise(resolve => calls.push({ args, resolve })),
    cancelIosWdaSnapshot: async id => cancelled.push(id),
  }
  const View = load('src/renderer/main/components/screenshot/ScrollCapture.tsx', {
    'common/util': { t: key => key },
  }, { main, crypto: { randomUUID } }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => {
    await act(() => root.unmount())
    host.remove()
  })
  const render = (device, active = true) => act(() => root.render(React.createElement(View, { device, active })))
  const open = () => act(() => host.querySelector('[data-action="scroll-capture"]').click())
  return { calls, cancelled, host, render, open }
}

test('an interrupted WDA request cannot enter a replacement series with the same key', async t => {
  const f = await fixture(t)
  const phone = { key: 'ios:A', platform: 'ios', state: 'ready', connectionGeneration: 3 }
  await f.render(phone)
  await f.open()
  const [key, panel, id, generation] = f.calls[0].args
  assert.deepEqual([key, panel, generation], [phone.key, 'screenshot', 3])
  await f.render({ ...phone, connectionGeneration: 4 })
  assert.deepEqual(f.cancelled, [id])
  await f.render(phone)
  await act(() => f.calls[0].resolve({ png: 'old' }))
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'scrollChanged')
  assert.equal(f.host.querySelector('[data-action="scroll-save"]'), null)
  assert.equal(f.calls.length, 1)
})

test('a missing attachment is never downgraded to an ordinary Android screenshot', async t => {
  const f = await fixture(t)
  const device = { key: 'android:A', platform: 'android', state: 'ready' }
  await f.render(device)
  await f.open()
  await f.render({ ...device, androidAttachment: 3, ambiguousIdentity: true })
  await f.open()
  assert.equal(f.calls.length, 0)
  await f.render({ ...device, androidAttachment: 3 })
  await f.open()
  assert.deepEqual(f.calls[0].args, [device.key, 3])
  await f.render({ ...device, key: 'android:B', androidAttachment: 3 })
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'scrollChanged')
})

test('a lost HarmonyOS route invalidates pending pixels even after the same page returns', async t => {
  const f = await fixture(t)
  const device = { key: 'H', platform: 'harmony', state: 'ready', connectionGeneration: 8 }
  await f.render(device)
  await f.open()
  await f.render({ ...device })
  assert.deepEqual(f.calls[0].args, ['H', 8])
  assert.equal(f.host.querySelector('[role="alert"]'), null)
  await f.render(null, false)
  await f.render(device)
  await act(() => f.calls[0].resolve('old'))
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'scrollChanged')
})
