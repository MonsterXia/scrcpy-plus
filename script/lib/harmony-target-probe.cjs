const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')

// Serialized into the renderer. Only an older installation can lack the named
// bridge. Never retry a failed enumeration through its deprecated alias.
async function selectScreencastTarget(installed) {
  const main = window.main
  const targets = installed && main.getHarmonyTargets === undefined
    ? await main.getTargets()
    : await main.getHarmonyTargets()
  const target = Array.isArray(targets) && targets.length === 1 ? targets[0] : undefined
  if (typeof target?.key !== 'string' || !target.key.trim() || (target.state && target.state !== 'ready')) {
    throw new Error('Exactly one authorized device required')
  }
  await main.setMainStore('target', target)
}

async function openDevicePicker(page) {
  await page.locator('[data-navigation="overview"]').click()
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  const picker = overview.locator('#workspace-device')
  await picker.waitFor({ state: 'visible' })
  return { overview, picker, refresh: overview.locator('[data-action="refresh-devices"]') }
}

// Serialized by Playwright. Keep other platforms' identifiers out of the report.
async function readSelection(select) {
  const main = window.main
  const inventory = await main.getMemStore('targets')
  const rendererTargets = inventory.filter(device => device.platform === 'harmony')
  const keys = new Set(rendererTargets.map(device => device.key))
  const options = [...select.options].filter(option => keys.has(option.value))
  const overview = await main.getMainStore('overviewTarget')
  const otherPlatform = overview && overview.platform !== 'harmony'
  return {
    rendererTargets, selected: await main.getMainStore('target'),
    overview: otherPlatform ? { platform: overview.platform } : overview,
    events: window.targetChangeCount,
    select: { disabled: select.disabled, nativeDisabled: select.disabled,
      value: otherPlatform ? undefined : select.value,
      keys: options.map(option => option.value), labels: options.map(option => option.text),
      deviceCount: [...select.options].filter(option => option.value).length },
  }
}

async function waitForSelection(picker, matches, timeout = 15_000) {
  const deadline = Date.now() + timeout
  do {
    const state = await picker.evaluate(readSelection)
    if (matches(state)) return state
    await delay(150)
  } while (Date.now() < deadline)
  throw new Error('Timed out waiting for the requested device connection state')
}

function isReady({ rendererTargets, selected, overview, select }, key = selected?.key) {
  return !select.disabled && select.value === key && selected?.key === key && overview?.key === key &&
    rendererTargets.some(device => device.key === key && device.state === 'ready')
}

function stableFields({ key, name, brand, model, ohosVersion, sdkVersion }) {
  return { key, name, brand, model, ohosVersion, sdkVersion }
}

function assertConnected(state, previous) {
  const { ipcTargets, rendererTargets, selected, overview, select } = state
  assert.ok(isReady(state), 'Current Harmony selection does not match the overview')
  assert.equal(selected.platform, 'harmony')
  assert.equal(overview.platform, 'harmony')
  assert.deepEqual(select.keys, ipcTargets.map(device => device.key))
  assert.deepEqual(rendererTargets.map(stableFields), ipcTargets.map(stableFields))
  if (previous) assert.deepEqual(ipcTargets.map(stableFields), previous.ipcTargets.map(stableFields))
  for (const [index, target] of ipcTargets.entries()) {
    const current = rendererTargets[index]
    assert.equal(current.platform, 'harmony')
    assert.equal(current.connectionId, target.key)
    assert.equal(current.state, 'ready')
    assert.equal(target.state ?? 'ready', 'ready')
    const generation = target.connectionGeneration
    assert.ok(Number.isSafeInteger(generation) && generation > 0)
    assert.equal(current.connectionGeneration, generation)
    if (previous) assert.ok(generation > previous.ipcTargets[index].connectionGeneration, 'Expected a new connection')
  }
}

function assertFault(fault, key, state, discovery) {
  const { selected, overview, rendererTargets, select } = state
  assert.equal(selected?.key, key)
  assert.equal(overview?.key, key)
  assert.deepEqual(discovery.targets.filter(device => device.platform === 'harmony'), rendererTargets)
  assert.equal(discovery.errors.includes('harmony'), fault === 'enumeration')
  if (fault === 'enumeration') {
    // Partial discovery is not proof of unplugging. Preferences must survive.
    assert.deepEqual(rendererTargets, [])
    assert.deepEqual(select.keys, [])
    assert.equal(select.disabled, true)
    assert.equal(select.value, '')
  } else {
    assert.equal(rendererTargets.length, 1)
    const [device] = rendererTargets
    assert.equal(device.key, key)
    assert.equal(device.connectionId, key)
    assert.equal(device.name, key)
    assert.equal(device.state, 'unavailable')
    assert.equal(device.connectionGeneration, undefined)
    assert.equal(device.sdkVersion, '')
    assert.equal(device.ohosVersion, '')
    assert.deepEqual(select.keys, [key])
    assert.equal(select.disabled, false)
    assert.equal(select.value, key)
  }
}

module.exports = {
  selectScreencastTarget, openDevicePicker, readSelection, waitForSelection, isReady, assertConnected, assertFault,
}
