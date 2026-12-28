// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
window.HTMLElement.prototype.scrollIntoView = () => {}
const project = {
  apps: { orders: { android: 'org.example.orders', harmony: 'org.example.orders' } },
  controls: {
    page: { android: { label: 'Orders' }, harmony: { label: 'Orders' } },
    buy: { android: { label: 'Confirm' }, harmony: { label: 'Submit' } },
    cancel: { android: { label: 'Cancel' } },
  },
}

async function fixture(t) {
  const targets = [
    { key: 'android:pixel', connectionId: 'pixel', platform: 'android', transport: 'usb', androidAttachment: 1, state: 'ready' },
    { key: 'orders-h', connectionId: 'orders-h', platform: 'harmony', transport: 'usb', connectionGeneration: 2, state: 'ready' },
  ]
  const requests = []
  const main = {
    async phoneWorkflow(request) {
      requests.push(structuredClone(request))
      if (request.command === 'cancel-layout') return {}
      return { comparison: targets.map(({ key: device, platform }, index) => ({
        device, platform, orientation: 'portrait', cells: {
          buy: { status: 'found', label: index ? 'Submit' : 'Confirm', x: .5, y: index ? .85 : .65 },
          cancel: index ? { status: 'verify', reason: 'unmapped' } : { status: 'missing' },
        },
      })) }
    },
  }
  const { LayoutComparison } = load('src/renderer/main/components/devices/LayoutComparison.tsx',
    { 'common/util': { t: key => key } }, { main, getComputedStyle })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await React.act(async () => root.unmount()); host.remove() })
  function View() {
    const [open, setOpen] = React.useState(true)
    return open && React.createElement(LayoutComparison, { project, targets, close: () => setOpen(false) })
  }
  await React.act(async () => root.render(React.createElement(View)))
  const find = selector => document.querySelector(selector)
  const click = selector => React.act(async () => find(selector).click())
  const read = () => click('[data-action="layout-read"]')
  return { main, requests, find, click, read }
}

test('layout comparison is opt-in, keeps expected aliases distinct from movement and discards previous reviews', async t => {
  const { requests, find, click, read } = await fixture(t)
  assert.deepEqual(requests, [])
  await read()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].command, 'compare-layout')
  assert.deepEqual(requests[0].devices, ['android:pixel', 'orders-h'])
  assert.deepEqual(requests[0].controls, ['buy', 'cancel'])
  assert.ok(requests[0].connections.every(Boolean))
  const other = '[data-layout-row="buy"] [data-layout-device="orders-h"] '
  assert.ok(find(other + '[data-layout="alias"]'))
  assert.ok(find(other + '[data-layout="moved"]'))
  assert.ok(find('[data-status="missing"]'))
  assert.ok(find('[data-reason="unmapped"]'))
  assert.equal(find('[data-status="verify"] select'), null)
  const review = other + '[data-layout="review"]'
  await React.act(async () => {
    find(review).value = 'expected'
    find(review).dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(find(review).value, 'expected')
  assert.equal(requests.length, 1)
  await read()
  assert.equal(find(review).value, '')
  await click('[data-layout-control="cancel"]')
  assert.equal(find('[data-layout-row]'), null)
  await read()
  assert.deepEqual(requests[2].controls, ['buy'])
  await click('[data-layout-control="buy"]')
  assert.equal(find('[data-action="layout-read"]').disabled, true)
})

test('closing the dialog cancels only the outstanding read and ignores a late result', async t => {
  const { main, requests, click, find, read } = await fixture(t)
  const reply = Promise.withResolvers()
  main.phoneWorkflow = async request => {
    requests.push(request)
    if (request.command === 'compare-layout') return reply.promise
    return {}
  }
  await read()
  assert.equal(find('[data-action="layout-read"]').disabled, true)
  await click('[data-action="layout-close"]')
  assert.deepEqual(requests.map(r => r.command), ['compare-layout', 'cancel-layout'])
  assert.equal(requests[0].requestId, requests[1].requestId)
  await React.act(async () => reply.resolve({ comparison: [] }))
  assert.equal(find('[data-layout-row]'), null)
})
