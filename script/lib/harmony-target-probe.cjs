const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')

const retryVideoLabels = [
  require('../../src/common/langs/en-US.json').screencastRetryVideo,
  require('../../src/common/langs/zh-CN.json').screencastRetryVideo,
]

// Serialized into the screencast window. Check and click the same enabled
// button in one evaluation, since retry availability can change between polls.
function retryVideo(labels, click) {
  const toggle = document.querySelector('button[aria-controls="screencast-tools"]')
  if (!toggle) return false
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    if (!toggle.disabled) toggle.click()
    return false
  }
  const buttons = [...document.querySelectorAll('#screencast-tools button:enabled')].filter(button =>
    !button.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]') &&
    labels.includes(button.textContent.trim()))
  if (buttons.length > 1) throw new Error('Ambiguous video retry buttons in the screencast toolbar')
  if (!buttons.length) return false
  if (click) buttons[0].click()
  return true
}

// Serialized into the owned main process. The inspector can listen before
// Electron has installed its modules. Let bootstrap return to the event loop
// before loading Electron, then check the actual window, including older builds.
async function mainWindowReady() {
  if (typeof process === 'undefined' || process.type !== 'browser' ||
    typeof process.getBuiltinModule !== 'function' || typeof setImmediate !== 'function') return false
  await new Promise(resolve => setImmediate(resolve))
  const load = process.getBuiltinModule('module').createRequire(process.cwd() + '/package.json')
  const { app, BrowserWindow } = load('electron')
  return app.isReady() && BrowserWindow.getAllWindows().some(win => {
    const page = win.mirrorView?.webContents ?? win.webContents
    const url = page.getURL()
    return win.isVisible() && !page.isLoadingMainFrame() && url.includes('index.html') && !url.includes('page=')
  })
}

// Serialized into the renderer. Only an older installation can lack the named
// bridge. Never retry a failed enumeration through its deprecated alias.
async function selectScreencastTarget(installed) {
  const main = window.main
  if (!main) return false
  if (typeof main.showScreencast !== 'function' || typeof main.setMainStore !== 'function') {
    throw new Error('Screencast bridge unavailable')
  }
  const legacy = installed && main.getHarmonyTargets === undefined
  const targets = legacy
    ? await main.getTargets()
    : await main.getHarmonyTargets()
  const target = Array.isArray(targets) && targets.length === 1 ? targets[0] : undefined
  if (typeof target?.key !== 'string' || !target.key.trim() || (target.state && target.state !== 'ready')) {
    throw new Error('Exactly one authorized device required')
  }
  // showScreencast resolves the selected key against the combined inventory.
  // Await that discovery itself, not a panel shell or a persisted preference.
  let selected = target
  if (!legacy || main.getDevices !== undefined) {
    const { targets: devices, errors } = await main.getDevices()
    const matches = devices.filter(device => device.key === target.key)
    selected = matches[0]
    if (matches.length === 1 && (target.connectionGeneration == null || selected.connectionGeneration == null)) {
      const source = legacy ? 'getTargets' : 'getHarmonyTargets'
      throw new Error('Cannot verify the current Harmony connection without connectionGeneration from both ' + source + ' and getDevices')
    }
    if (errors.includes('harmony') || matches.length !== 1 ||
      selected.platform !== 'harmony' || selected.state !== 'ready' ||
      !Number.isSafeInteger(target.connectionGeneration) || target.connectionGeneration <= 0 ||
      selected.connectionGeneration !== target.connectionGeneration) {
      throw new Error('No matching current Harmony connection')
    }
  }
  await main.setMainStore('target', selected)
  return true
}

async function openDevicePicker(page) {
  await page.locator('[data-navigation="overview"]').click()
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  const picker = overview.locator('#workspace-device')
  await picker.waitFor({ state: 'visible' })
  return { overview, picker, refresh: overview.locator('[data-action="refresh-devices"]') }
}

// A background scan can supersede this request and suppress its notification.
// Retry only a missing healthy-refresh toast, never a failed click or fault check.
async function verifyHealthyRefresh(page, refresh, message) {
  const success = page.getByText(message, { exact: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    await success.waitFor({ state: 'hidden' })
    await refresh.click()
    try {
      await success.waitFor({ state: 'visible', timeout: 4000 })
      return
    } catch (error) {
      if (attempt || error.name !== 'TimeoutError') throw error
    }
  }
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

// A periodic discovery may publish before the tracker sees the same change.
// Notification counts are diagnostic only.
function isDisconnected({ rendererTargets, selected, overview, select }) {
  return rendererTargets.length === 0 && selected === null && overview === null &&
    select.disabled && select.deviceCount === 0 && select.value === ''
}

function isReconnected(state, previous) {
  const [before] = previous.ipcTargets
  const [current] = state.rendererTargets
  return state.rendererTargets.length === 1 && isReady(state, before.key) &&
    Number.isSafeInteger(current.connectionGeneration) && current.connectionGeneration > before.connectionGeneration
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
  if (previous) {
    assert.ok(isReconnected(state, previous), 'Expected the original device on a new connection')
    assert.deepEqual(ipcTargets.map(stableFields), previous.ipcTargets.map(stableFields))
  }
  for (const [index, target] of ipcTargets.entries()) {
    const current = rendererTargets[index]
    assert.equal(current.platform, 'harmony')
    assert.equal(current.connectionId, target.key)
    assert.equal(current.state, 'ready')
    assert.equal(target.state ?? 'ready', 'ready')
    const generation = target.connectionGeneration
    assert.ok(Number.isSafeInteger(generation) && generation > 0)
    assert.equal(current.connectionGeneration, generation)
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

// Observations can precede a timeout or a failed IPC read. Keep the alias set
// separate from the initial HDC list used to check the actual connection.
function createTargetEvidence() {
  const states = []
  const keys = new Set()
  function remember(value) {
    if (typeof value === 'string' && value) keys.add(value)
  }
  function observe(state) {
    for (const device of [...(state.rendererTargets ?? []), ...(state.ipcTargets ?? []), state.selected, state.overview]) {
      remember(device?.key)
      remember(device?.connectionId)
    }
    remember(state.select?.value)
    state.select?.keys?.forEach(remember)
  }

  async function snapshot(phase, picker, page) {
    const [selection, ipc] = await Promise.allSettled([
      picker.evaluate(readSelection), page.evaluate(() => window.main.getHarmonyTargets()),
    ])
    const state = { phase, at: new Date().toISOString(), ...selection.value, ipcTargets: ipc.value }
    observe(state)
    states.push(state)
    if (selection.status === 'rejected') throw selection.reason
    if (ipc.status === 'rejected') throw ipc.reason
    return state
  }

  function render(report, output) {
    const aliases = new Map()
    let index = 0
    for (const key of keys) {
      let label
      do { label = 'DEVICE_' + ++index } while (keys.has(label))
      aliases.set(key, label)
      aliases.set(JSON.stringify(key).slice(1, -1), label)
    }
    // Match once, longest first. A short key must not expose the suffix of a
    // longer one, and aliases must not be scanned as new input.
    const patterns = [...aliases.keys()].sort((a, b) => b.length - a.length)
      .map(key => key.replace(/[.*+?^{}()|[\]\\$]/g, '\\$&'))
    const known = patterns.length && new RegExp(patterns.join('|'), 'g')
    const redact = value => known && typeof value === 'string' ? value.replace(known, key => aliases.get(key)) : value
    const json = JSON.stringify({ ...report, states }, (_, value) => redact(value), 2) + '\n'
    // On an early failure there may be identifiers we never got to observe.
    const log = report.passed ? redact(output) : 'Raw application output omitted after failure.\n'
    return { json, log }
  }

  return { observe, snapshot, render }
}

module.exports = {
  createTargetEvidence, mainWindowReady, selectScreencastTarget, retryVideo, retryVideoLabels,
  openDevicePicker, verifyHealthyRefresh, readSelection, waitForSelection,
  isReady, isDisconnected, isReconnected, assertConnected, assertFault,
}
