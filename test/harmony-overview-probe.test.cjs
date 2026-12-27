const assert = require('node:assert/strict')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { JSDOM } = require('jsdom')
const zh = require('../src/common/langs/zh-CN.json')
const probe = import('../script/lib/harmony-overview-probe.mjs')
const raw = { key: 'phone', name: 'HUAWEI Phone', connectionGeneration: 3, ohosVersion: '6.0', sdkVersion: '20' }
const target = { ...raw, platform: 'harmony', state: 'ready', connectionId: raw.key }
const details = { name: 'Phone', serialNum: 'private serial', kernelVersion: 'Kernel', processor: 'Chip', abi: 'ARM',
  memTotal: 1.5 * 1024 ** 3, memUsed: 200, physicalResolution: '100x200' }

test('the combined inventory, HDC, renderer and overview selection must agree on a ready connection', async () => {
  const { readOverviewTarget } = await probe
  const bridge = {
    getDevices: async () => ({ targets: [target], errors: ['ios'] }),
    getHarmonyTargets: async () => [raw],
    getMemStore: async key => { assert.equal(key, 'targets'); return [target] },
    getMainStore: async key => { assert.equal(key, 'overviewTarget'); return target },
  }
  const page = (mocks = {}) => ({ evaluate: fn => runInNewContext('(' + fn + ')()', { main: { ...bridge, ...mocks } }) })
  assert.equal(await readOverviewTarget(page()), target)
  const stale = { ...target, connectionGeneration: 2 }
  await assert.rejects(readOverviewTarget(page(), stale))
  for (const mocks of [
    { getHarmonyTargets: () => [{ ...raw, connectionGeneration: undefined }] },
    { getDevices: () => ({ targets: [stale], errors: [] }) },
    { getDevices: () => ({ targets: [target], errors: ['harmony'] }) },
    { getDevices: () => ({ targets: [target, { ...target, platform: 'android' }], errors: [] }) },
    { getMemStore: () => [{ ...target, state: 'unavailable' }] },
    { getMainStore: () => ({ ...target, key: 'another' }) },
    { getMainStore: () => stale },
  ]) await assert.rejects(readOverviewTarget(page(mocks)))
})

test('overview IPC permits missing brand/model and variable used memory, without hiding invalid details', async () => {
  const { validateOverview } = await probe
  const checks = validateOverview(details, { ...details, memUsed: 100 })
  assert.ok(Object.values(checks).every(Boolean))
  for (const invalid of [{ memUsed: -1 }, { memTotal: 0 }, { memTotal: 1024 ** 5 }, { physicalResolution: 'invalid' },
    { brand: 7 }, { kernelVersion: '' }, { serialNum: undefined }]) {
    assert.throws(() => validateOverview({ ...details, ...invalid }))
  }
  assert.throws(() => validateOverview(details, { ...details, serialNum: 'another' }),
    error => !error.message.includes(details.serialNum))
})

test('display values use discovery and inferred brands after filtering product placeholders', async () => {
  const { expectedOverview } = await probe
  const device = { ...target, brand: 'Huawei', model: 'P_70' }
  const expected = expectedOverview(device, { ...details, brand: 'unknown', model: ' N/A ' })
  assert.deepEqual(expected.fields, { name: 'Phone', brand: 'HUAWEI', model: 'P_70', serialNum: 'private serial',
    ohosVersion: 'OpenHarmony 6.0 (API 20)', kernelVersion: 'Kernel', processor: 'Chip (ARM)',
    physicalResolution: '100x200', memory: '1.5G' })
  assert.equal(expected.subtitle, 'HUAWEI · P 70')
  assert.equal(expectedOverview(target, details).fields.brand, 'HUAWEI')
  assert.equal(expectedOverview({ ...target, name: target.key }).fields.brand, undefined)
  assert.equal(expectedOverview(target, { ...details, processor: '' }).fields.processor, 'ARM')
  assert.equal(expectedOverview(target, { ...details, brand: ' custom ' }).fields.brand, 'custom')
})

test('failed overview keeps discovery data, rejects stale text and copy actions, then recovers', async () => {
  const { assertOverviewUi, expectedOverview } = await probe
  const device = { ...target, model: 'HUAWEI_Phone' }
  const dom = new JSDOM('<section id="panel-overview" aria-hidden="false"><select id="workspace-device"><option>phone</option></select>' +
    '<section><h2></h2><p></p><button aria-label="refresh" data-action="refresh"></button></section><section aria-busy="false"></section></section>')
  const panel = dom.window.document.querySelector('#panel-overview')
  const locator = {
    locator: selector => ({ waitFor: async () => assert.equal(panel.querySelectorAll(selector).length, 1) }),
    evaluate: (fn, arg) => fn(panel, arg),
  }
  function render(value) {
    const { title, subtitle, fields } = expectedOverview(device, value)
    panel.querySelector('h2').textContent = title
    panel.querySelector('p').textContent = subtitle
    panel.querySelector('[aria-busy]').innerHTML = Object.entries(fields).map(([field, text]) =>
      '<button ' + (text ? '' : 'disabled') + '><span data-overview-field="' + field + '">' +
      (text || zh.unknown) + '</span></button>').join('')
  }
  render()
  panel.insertAdjacentHTML('afterbegin', '<dialog data-shared-dialog><div><button data-action="refresh"></button></div><p role="alert">Port error</p></dialog>')
  panel.insertAdjacentHTML('beforeend', '<div role="alert"><span>' + zh.workspaceOverviewFailed + '</span></div>')
  assert.deepEqual(await assertOverviewUi(locator, device), { descriptive: true, processor: true, memory: true })
  for (const field of panel.querySelectorAll('[data-overview-field]')) {
    const value = field.textContent
    field.textContent = 'private stale text'
    await assert.rejects(assertOverviewUi(locator, device), error => !error.message.includes('private'))
    field.textContent = value
    field.parentElement.disabled = !field.parentElement.disabled
    await assert.rejects(assertOverviewUi(locator, device))
    field.parentElement.disabled = !field.parentElement.disabled
  }
  panel.querySelector(':scope > [role=alert]').remove()
  await assert.rejects(assertOverviewUi(locator, device))
  render(details)
  await assertOverviewUi(locator, device, details)
  panel.querySelector('#workspace-device').disabled = true
  await assert.rejects(assertOverviewUi(locator, device, details))
  dom.window.close()
})

test('only sockets of the original overview handlers take the detail path, including after await', async () => {
  const { routeOverviewRequests } = await probe
  class Socket { connect(options) { return options.port } }
  const dispatch = async (_event, key, port = 6001) => {
    await new Promise(resolve => setImmediate(resolve))
    if (key === 'error') throw new Error('original error')
    return new Socket().connect({ host: '127.0.0.1', port })
  }
  const handlers = new Map(['getDevices', 'getDeviceOverview', 'getHarmonyOverview'].map(key => [key, dispatch]))
  const ipcMain = { _invokeHandlers: handlers, removeHandler: key => handlers.delete(key), handle: (key, fn) => handlers.set(key, fn) }
  const process = { getBuiltinModule: id => id === 'node:net' ? { Socket } : require(id) }
  runInNewContext('(' + routeOverviewRequests + ')', { process })({ ipcMain }, { discoveryPort: 6001, overviewPort: 6002 })
  const result = await Promise.all([...handlers.values()].map(fn => fn(null, 'phone')))
  assert.deepEqual(result, [6001, 6002, 6002])
  await assert.rejects(handlers.get('getDeviceOverview')(null, 'error'), /original error/)
  await assert.rejects(handlers.get('getHarmonyOverview')(null, 'phone', 6003))
})

test('summary refresh ignores a mounted closed port-mapping dialog with its own refresh button', async () => {
  const { overviewRefreshSelector } = await probe
  const { document } = new JSDOM('<section id="panel-overview" aria-hidden="false">' +
    '<section><button aria-label="refresh" data-action="refresh">Details</button></section>' +
    '<dialog data-shared-dialog><div><button data-action="refresh">Ports</button></div></dialog></section>').window
  const panel = document.querySelector('#panel-overview')
  assert.equal(panel.querySelectorAll('[data-action="refresh"]').length, 2)
  assert.deepEqual([...panel.querySelectorAll(overviewRefreshSelector)].map(el => el.textContent), ['Details'])
  document.defaultView.close()
})

test('paired reads require both HDC sequences and pass the current generation to device overview', async () => {
  const { readOverview } = await import('../script/lib/harmony-overview-session.mjs')
  const { overviewCommands } = await import('../script/lib/harmony-discovery-proxy.mjs')
  const requests = ['earlier read']
  let observed = overviewCommands
  let combined = { ...details, memUsed: 42 }
  const main = {
    getHarmonyOverview(key) {
      assert.equal(key, target.key)
      requests.push(...overviewCommands)
      return details
    },
    getDeviceOverview(key, generation) {
      assert.equal(key, target.key)
      assert.equal(generation, target.connectionGeneration)
      requests.push(...observed)
      return combined
    },
  }
  const page = { evaluate: (fn, arg) => runInNewContext('(' + fn + ')(arg)', { main, arg }) }
  const result = await readOverview(page, target, requests)
  assert.equal(result.details, combined)
  assert.deepEqual(Object.keys(result.evidence).sort(),
    ['descriptiveFields', 'elapsedMs', 'expectedKeys', 'memoryValid', 'resolutionValid'])
  assert.doesNotMatch(JSON.stringify(result.evidence), /phone|private|Kernel|Chip|100x200/i)
  for (observed of [[], overviewCommands.slice(1), [...overviewCommands, ...overviewCommands]]) {
    await assert.rejects(readOverview(page, target, requests), assert.AssertionError)
  }
  observed = overviewCommands
  combined = undefined
  await assert.rejects(readOverview(page, target, requests), assert.AssertionError)
})
