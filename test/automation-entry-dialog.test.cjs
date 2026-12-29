// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
window.HTMLElement.prototype.scrollIntoView = () => {}

async function fixture(t) {
  const targets = [
    { key: 'android:pixel', connectionId: 'pixel', platform: 'android', transport: 'usb', androidAttachment: 1, state: 'ready' },
  ]
  const requests = [], updates = []
  const project = {
    apps: { shop: { android: 'com.example.shop' } },
    controls: { back: { android: { label: 'Back' } }, next: { android: { label: 'Continue' } } },
    entries: { cart: { app: 'shop', anchor: 'back',
      controls: { next: { platforms: ['android'], exceptions: ['android'] } } } },
  }
  const main = {
    async phoneWorkflow(request) {
      requests.push(request)
      return { comparison: [{ device: targets[0].key, platform: 'android',
        orientation: 'portrait', cells: { next: { status: 'missing' } } }] }
    },
  }
  const { WorkflowEntries } = load('src/renderer/main/components/devices/WorkflowEntries.tsx',
    { 'common/util': { t: key => key } }, { main, getComputedStyle })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  function View({ inventory }) {
    const [saved, save] = React.useState(project)
    const [open, show] = React.useState(true)
    return open && React.createElement(WorkflowEntries, {
      project: saved, targets, inventory, steps: [{ action: 'tap', control: 'next' }],
      save: value => { save(value); updates.push(structuredClone(value)) }, close: () => show(false),
    })
  }
  const render = attachment => act(async () => root.render(React.createElement(View, {
    inventory: [{ ...targets[0], androidAttachment: attachment }],
  })))
  await render(1)
  const get = attr => host.querySelector('[data-entry-' + attr + ']')
  const click = attr => act(async () => get(attr).click())
  const pick = (attr, value) => act(async () => {
    const select = get(attr)
    select.value = value
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  return { main, requests, updates, render, get, click, pick, host }
}

test('editing an entry page rejects an empty platform list and supports removing the last page without a device request', async t => {
  const { host, get, updates, requests, click, pick } = await fixture(t)
  await click('edit')
  const platform = 'platform="android"'
  assert.equal(get(platform).value, 'optional')
  await pick(platform, 'skip')
  await click('save')
  assert.match(host.textContent, /entriesInvalid/)
  assert.equal(updates.length, 0)
  await pick(platform, 'required')
  await click('save')
  assert.deepEqual(updates[0].entries.cart.controls.next, { platforms: ['android'] })
  await click('edit')
  get('delete').focus()
  await click('delete')
  const confirm = host.querySelector('[role="alertdialog"]')
  assert.ok(confirm)
  assert.equal(document.activeElement, confirm.querySelector('[data-confirm-cancel]'))
  await act(async () => document.activeElement.click())
  assert.equal(document.activeElement, get('delete'))
  assert.equal(updates.length, 1)
  await click('delete')
  await act(async () => host.querySelector('[data-confirm-accept]').click())
  assert.ok(!('entries' in updates[1]))
  assert.ok(updates[1].controls.next)
  assert.ok(!host.querySelector('dialog'))
  assert.deepEqual(requests, [])
})

test('replacing a phone invalidates an exception, and a retry cannot keep an old result on error', async t => {
  const { host, requests, get, render, click, pick, main } = await fixture(t)
  const verdict = () => get('device="android"').dataset.status
  await click('read')
  assert.equal(verdict(), 'exception')
  await pick('decision', 'ignored')
  assert.equal(get('decision').value, 'ignored')
  assert.equal(requests[0].page, 'cart')
  assert.ok(requests[0].connections[0])
  await render(2)
  assert.equal(verdict(), 'verify')
  assert.equal(get('decision'), null)
  assert.match(host.textContent, /layoutCompareChanged/)
  main.phoneWorkflow = async () => { throw Error('private-diagnostics') }
  await click('read')
  assert.equal(verdict(), 'idle')
  assert.match(host.textContent, /layoutLoadError/)
  assert.doesNotMatch(host.textContent, /private-diagnostics/)
})

test('dismissing the list cancels a pending page read and ignores the late result', async t => {
  const { main, requests, click, get } = await fixture(t)
  const pending = Promise.withResolvers()
  main.phoneWorkflow = async request => {
    requests.push(request)
    if (request.command === 'check-entries') return pending.promise
    return {}
  }
  await click('read')
  assert.ok(get('read').disabled && get('edit').disabled && get('page').disabled)
  await click('close')
  assert.deepEqual(requests.map(r => r.command), ['check-entries', 'cancel-layout'])
  assert.equal(requests[0].requestId, requests[1].requestId)
  await act(async () => pending.resolve({ comparison: [] }))
  assert.equal(get('read'), null)
})
