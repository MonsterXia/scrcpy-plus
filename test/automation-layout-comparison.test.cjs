// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { groupConnection } = load('src/common/automation/workflowRetry.ts')
const app = 'org.example.orders'
const platforms = ['android', 'harmony', 'ios']
const all = value => Object.fromEntries(platforms.map(platform => [platform, value]))
const project = {
  apps: { orders: all(app) },
  controls: {
    detail: all({ label: 'Order details' }),
    confirm: { android: { resourceId: app + ':id/ok' }, harmony: { label: 'Confirm' }, ios: { label: 'Place order' } },
    cancel: all({ label: 'Cancel' }),
  },
}

function hierarchy(platform, landscape = false) {
  if (platform === 'ios') return {
    artifact: { mimeType: 'application/json' },
    bytes: Buffer.from(JSON.stringify({
      screenWidth: 400, screenHeight: 800,
      elements: ['Order details', 'Place order', 'Cancel'].map((label, i) => ({
        type: 'XCUIElementTypeButton', label, rect: { x: 100, y: [60, 660, 740][i], width: 200, height: 40 },
      })),
    })),
  }
  const android = platform === 'android'
  const width = android ? 1000 : 800
  const height = landscape ? 600 : width * 2
  const button = (label, y, id) =>
    '<node class="Button" enabled="true" clickable="true" package="' + app + '" text="' + label + '" ' +
    (id ? 'resource-id="' + app + ':id/' + id + '" ' : '') +
    'bounds="[100,' + (height * y - 20) + '][' + (width - 100) + ',' + (height * y + 20) + ']"/>'
  return {
    artifact: { mimeType: 'application/xml', width, height },
    bytes: Buffer.from('<hierarchy rotation="0">' + button('Order details', .1) +
      button('Confirm', .65, 'ok') + (android ? button('Cancel', .9) : '') +
      '<node text="unrelated private text"/></hierarchy>'),
  }
}

function fixture({ ready = async () => true, intercept = () => {} } = {}) {
  const inventory = [
    { key: 'android:pixel', connectionId: 'pixel', androidAttachment: 1 },
    { key: 'orders-h', connectionId: 'orders-h', connectionGeneration: 2 },
    { key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', connectionGeneration: 3 },
  ].map((d, i) => ({ ...d, platform: platforms[i], state: 'ready', transport: 'usb' }))
  const devices = inventory.map(d => d.key)
  const commands = []
  const desktop = new DesktopWorkflow({
    ready, recorder: { finish() {} },
    call: async (op, params, context) => {
      commands.push(op)
      const platform = platforms[devices.indexOf(params.device)]
      const intercepted = await intercept(op, platform, inventory, context, params)
      if (intercepted !== undefined) return intercepted
      if (op === 'devices.list') return { devices: [...inventory].reverse() }
      if (op === 'apps.top') return { name: app }
      if (op === 'layout.dump' && params.withDisplay === true) return hierarchy(platform)
      throw Error('Unexpected automation operation')
    },
  })
  const request = {
    command: 'compare-layout', requestId: 'read-only', project, app: 'orders', anchor: 'detail',
    controls: ['confirm', 'cancel'], devices, connections: devices.map(key => groupConnection(inventory, key)),
  }
  const compare = changes => desktop.handle({ ...request, ...changes })
  return { compare, request, inventory, desktop, commands }
}

test('order page comparison uses target order, normalized centers and only read operations', async () => {
  const f = fixture()
  const { comparison } = await f.compare()
  assert.deepEqual(comparison.map(page => page.device), f.request.devices)
  assert.deepEqual(comparison.map(page => page.platform), platforms)
  assert.deepEqual(comparison.map(page => page.cells.confirm), [
    { status: 'found', label: 'Confirm', x: .5, y: .65 },
    { status: 'found', label: 'Confirm', x: .5, y: .65 },
    { status: 'found', label: 'Place order', x: .5, y: .85 },
  ])
  assert.deepEqual(comparison.map(page => page.cells.cancel.status), ['found', 'missing', 'found'])
  assert.ok(comparison.every(page => page.orientation === 'portrait' && !('detail' in page.cells)))
  assert.doesNotMatch(JSON.stringify(comparison), /unrelated|resource-id|Order details|hierarchy|bytes/)
  assert.deepEqual(f.commands.sort(), [
    ...Array(6).fill('apps.top'), ...Array(3).fill('devices.list'), ...Array(3).fill('layout.dump'),
  ])
})

test('invalid comparisons and injected commands fail before discovery', async () => {
  const f = fixture()
  const { connections, devices } = f.request
  for (const changes of [
    { requestId: '' }, { requestId: 'a'.repeat(65) }, { steps: [] }, { app: 'toString' }, { anchor: 'unknown' },
    { controls: [] }, { controls: ['confirm', 'confirm'] }, { controls: ['detail'] }, { controls: ['constructor'] },
    { devices: devices.slice(0, 1), connections: connections.slice(0, 1) }, { devices: Array(3).fill(devices[0]) },
    { connections: [] }, { connections: Array(3) }, { connections: [null, ...connections.slice(1)] },
    { project: { ...project, credentials: 'no' } },
  ]) assert.equal((await f.compare(changes)).error, 'INVALID_ARGUMENT', JSON.stringify(changes))
  assert.deepEqual(f.commands, [])
})

test('before/after foreground checks, an unreadable device and missing mappings never imply absent controls', async () => {
  let reads = 0
  const f = fixture({ intercept(op, platform) {
    if (op === 'apps.top' && (platform === 'android' || (platform === 'harmony' && ++reads === 2))) return { name: 'other' }
    if (op === 'layout.dump' && platform === 'ios') throw Error('private driver error')
  } })
  const { comparison } = await f.compare()
  assert.deepEqual(comparison.map(p => p.cells.cancel.reason), ['page', 'page', 'unavailable'])
  assert.equal(f.commands.filter(op => op === 'layout.dump').length, 2)
  assert.doesNotMatch(JSON.stringify(comparison), /private driver error/)
  const partial = structuredClone(project)
  delete partial.apps.orders.android
  delete partial.controls.detail.harmony
  delete partial.controls.cancel.ios
  const result = await fixture().compare({ project: partial })
  assert.deepEqual(result.comparison.map(p => p.cells.cancel.reason), Array(3).fill('unmapped'))
  assert.equal(result.comparison[2].cells.confirm.status, 'found')
})

test('a connection changed during foreground discovery is excluded before any hierarchy read', async () => {
  const reads = []
  const f = fixture({ intercept(op, platform, inventory) {
    if (op === 'devices.list') return { devices: structuredClone(inventory) }
    if (op === 'apps.top' && platform === 'android') inventory[0].androidAttachment++
    if (op === 'layout.dump') reads.push(platform)
  } })
  const { comparison } = await f.compare()
  assert.deepEqual(reads, ['harmony', 'ios'])
  assert.deepEqual(comparison[0].cells.cancel, { status: 'verify', reason: 'changed' })
})

test('a changed connection cannot set the reference orientation or contribute a stale result', async () => {
  const f = fixture({ intercept(op, platform, inventory) {
    if (op === 'layout.dump' && platform === 'android') {
      inventory[0].androidAttachment++
      return hierarchy('android', true)
    }
  } })
  const result = await f.compare()
  assert.deepEqual(result.comparison.map(p => p.cells.confirm.reason), ['changed', undefined, undefined])
  const unexpected = fixture({ intercept(op, platform) {
    if (op === 'layout.dump' && platform === 'harmony') return hierarchy('harmony', true)
  } })
  const { comparison } = await unexpected.compare()
  assert.deepEqual(comparison[1].cells.cancel, { status: 'verify', reason: 'orientation' })
  assert.equal(comparison[2].cells.confirm.status, 'found')
})

test('disconnected, ambiguous or replaced targets are not queried and service failures remain unverified', async () => {
  const f = fixture()
  f.inventory[0].androidAttachment++
  f.inventory[1].ambiguousIdentity = true
  f.inventory.pop()
  assert.ok((await f.compare()).comparison.every(p => p.cells.confirm.status === 'verify'))
  assert.deepEqual(f.commands, ['devices.list'])
  const offline = fixture({ ready: async () => false })
  assert.ok((await offline.compare()).comparison.every(p => p.cells.cancel.reason === 'unavailable'))
  assert.deepEqual(offline.commands, [])
  let reads = 0
  const final = fixture({ intercept(op) {
    if (op === 'devices.list' && ++reads === 3) throw Error('gone')
  } })
  assert.ok((await final.compare()).comparison.every(p => p.cells.cancel.reason === 'unavailable'))
})

test('cancel and window reset discard late replies, leaving no operation or session behind', async () => {
  for (const reset of [false, true]) {
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const f = fixture({ intercept(op, platform, _, context) {
      if (op === 'apps.top') {
        started.resolve(context.signal)
        return release.promise
      }
    } })
    const pending = f.compare()
    const signal = await started.promise
    assert.equal((await f.compare({ requestId: 'other' })).error, 'BUSY')
    assert.equal((await f.desktop.handle({ command: 'record', device: f.request.devices[0] })).error, 'BUSY')
    assert.equal((await f.desktop.handle({ command: 'run' })).error, 'BUSY')
    await f.desktop.handle({ command: 'cancel-layout', requestId: 'other' })
    assert.equal(signal.aborted, false)
    if (reset) f.desktop.reset()
    else await f.desktop.handle({ command: 'cancel-layout', requestId: f.request.requestId })
    assert.equal(signal.aborted, true)
    release.resolve({ name: app })
    assert.equal((await pending).error, 'CANCELLED')
    assert.deepEqual(new Set(f.commands), new Set(['devices.list', 'apps.top']))
    assert.equal((await f.compare()).comparison[0].cells.confirm.status, 'found')
  }
})
