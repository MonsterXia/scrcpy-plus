import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import zh from '../../src/common/langs/zh-CN.json' with { type: 'json' }

const require = createRequire(import.meta.url)
const fileSize = require('@scrcpy-plus/utilities/fileSize')
const { productValue, deviceBrand, deviceBrands } = require('../../src/renderer/main/components/devices/deviceBrands.ts')

// Serialized into the isolated Electron main process. Both discovery and details
// send identical "param get" frames, including during background inventory polls.
// Route only sockets created by the two real overview handlers to a second
// allowlisted listener on the same proxy. Keep the original arguments and result.
export function routeOverviewRequests({ ipcMain }, { discoveryPort, overviewPort }) {
  const { AsyncLocalStorage } = process.getBuiltinModule('node:async_hooks')
  const { Socket } = process.getBuiltinModule('node:net')
  const scope = new AsyncLocalStorage()
  for (const channel of ['getDeviceOverview', 'getHarmonyOverview']) {
    const handler = ipcMain._invokeHandlers.get(channel)
    if (typeof handler !== 'function') throw new Error('Missing overview handler')
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (...args) => scope.run(true, handler, ...args))
  }
  const connect = Socket.prototype.connect
  Socket.prototype.connect = function (options, ...args) {
    if (scope.getStore()) {
      if (options?.host !== '127.0.0.1' || options.port !== discoveryPort) {
        throw new Error('Unexpected overview endpoint')
      }
      options = { ...options, port: overviewPort }
    }
    return connect.call(this, options, ...args)
  }
}

export async function readOverviewTarget(page, previous) {
  const { raw, inventory, targets, selected } = await page.evaluate(async () => ({
    raw: await main.getHarmonyTargets(),
    inventory: await main.getDevices(),
    targets: await main.getMemStore('targets'),
    selected: await main.getMainStore('overviewTarget'),
  }))
  assert.ok(raw.length === 1 && !inventory.errors.includes('harmony'))
  const [source] = raw
  const { key, connectionGeneration } = source
  assert.ok(typeof key === 'string' && key.trim() && (!source.state || source.state === 'ready'))
  assert.ok(Number.isSafeInteger(connectionGeneration) && connectionGeneration > 0)
  if (previous) assert.ok(previous.key === key && previous.connectionGeneration === connectionGeneration)
  for (const list of [inventory.targets, targets]) {
    assert.equal(list.filter(device => device.platform === 'harmony' || device.key === key).length, 1)
  }
  const current = targets.find(device => device.key === key)
  for (const item of [inventory.targets.find(device => device.key === key), current, selected]) {
    assert.ok(item?.platform === 'harmony' && item.state === 'ready' && item.key === key &&
      item.connectionId === key && item.connectionGeneration === connectionGeneration)
    for (const field of ['name', 'brand', 'model', 'ohosVersion', 'sdkVersion']) {
      assert.ok(item[field] === source[field], 'Inconsistent Harmony discovery field: ' + field)
    }
  }
  return current
}

// Return only non-identifying checks for evidence. Used memory can change
// between the direct and generation-checked reads.
export function validateOverview(details, combined) {
  const { name, kernelVersion, processor, abi, memTotal, memUsed, physicalResolution } = details
  const required = ['serialNum', 'kernelVersion', 'processor', 'physicalResolution']
  const optional = ['name', 'brand', 'model', 'abi']
  const memory = Number.isFinite(memTotal) && memTotal > 0 ? fileSize(memTotal) : ''
  const checks = {
    expectedKeys: required.every(key => typeof details[key] === 'string') &&
      optional.every(key => details[key] === undefined || typeof details[key] === 'string'),
    descriptiveFields: !!(name && kernelVersion && (processor || abi)),
    resolutionValid: /^[1-9]\d*x[1-9]\d*$/.test(physicalResolution),
    memoryValid: /^\d+(?:\.\d+)?[KMGT]?$/.test(memory) && parseFloat(memory) > 0 &&
      Number.isFinite(memUsed) && memUsed >= 0 && memUsed <= memTotal,
  }
  for (const [check, passed] of Object.entries(checks)) assert.ok(passed, check)
  if (combined !== undefined) {
    validateOverview(combined)
    for (const field of [...required, ...optional, 'memTotal']) {
      assert.ok(details[field] === combined[field], 'Inconsistent overview field: ' + field)
    }
  }
  return checks
}

// The summary and copy buttons intentionally use different formatting.
// After a failure only discovery metadata is still available.
export function expectedOverview(target, details = {}) {
  const { name, serialNum, kernelVersion, processor, abi, physicalResolution, memTotal } = details
  const { ohosVersion, sdkVersion } = target
  const reported = productValue(details.brand)
  const model = productValue(details.model) || productValue(target.model)
  const brand = reported || productValue(target.brand)
  const inferred = deviceBrand({ ...target, brand, model })
  const displayBrand = inferred ? deviceBrands[inferred].name : brand
  return {
    title: name || target.name || zh.unknown,
    subtitle: [displayBrand, model?.replaceAll('_', ' ')].filter(Boolean).join(' · ') || zh.unknown,
    fields: {
      name, serialNum, kernelVersion, physicalResolution,
      brand: reported || displayBrand, model,
      ohosVersion: ohosVersion ? 'OpenHarmony ' + ohosVersion + (sdkVersion ? ' (API ' + sdkVersion + ')' : '') : undefined,
      processor: processor && abi ? processor + ' (' + abi + ')' : processor || abi,
      memory: Number.isFinite(memTotal) && memTotal > 0 ? fileSize(memTotal) : undefined,
    },
  }
}

// A closed port-mapping dialog remains mounted with its own refresh button.
export const overviewRefreshSelector = 'section > button[data-action="refresh"][aria-label]'

export async function assertOverviewUi(panel, target, details) {
  await panel.locator(overviewRefreshSelector + ':enabled').waitFor()
  await panel.locator('section[aria-busy="false"] [data-overview-field="memory"]').waitFor()
  const actual = await panel.evaluate((root, refreshSelector) => {
    const picker = root.querySelector('#workspace-device')
    const heading = root.querySelector(refreshSelector).closest('section').querySelector('h2')
    return {
      active: root.id === 'panel-overview' && root.getAttribute('aria-hidden') === 'false',
      key: !picker.disabled && picker.value,
      title: heading.textContent, subtitle: heading.nextElementSibling.textContent,
      errors: [...root.querySelectorAll('[role="alert"]')].filter(el => !el.closest('[data-shared-dialog]'))
        .map(el => el.querySelector('span')?.textContent),
      fields: [...root.querySelectorAll('[data-overview-field]')].map(el => ({
        field: el.dataset.overviewField, text: el.textContent, disabled: el.closest('button').disabled,
      })),
    }
  }, overviewRefreshSelector)
  assert.ok(actual.active && actual.key === target.key)
  assert.ok(details ? actual.errors.length === 0 :
    actual.errors.length === 1 && actual.errors[0] === zh.workspaceOverviewFailed)
  const expected = expectedOverview(target, details)
  assert.ok(actual.title === expected.title && actual.subtitle === expected.subtitle, 'Unexpected device summary')
  assert.equal(actual.fields.length, Object.keys(expected.fields).length)
  for (const [field, value] of Object.entries(expected.fields)) {
    const item = actual.fields.find(entry => entry.field === field)
    const disabled = value === undefined || value === null || value === ''
    assert.ok(item && item.disabled === disabled && item.text === (disabled ? zh.unknown : String(value)),
      'Unexpected overview field: ' + field)
  }
  if (!details) {
    const cleared = field => actual.fields.some(item => item.field === field && item.disabled && item.text === zh.unknown)
    return { descriptive: ['name', 'serialNum', 'kernelVersion', 'physicalResolution'].every(cleared),
      processor: cleared('processor'), memory: cleared('memory') }
  }
}
