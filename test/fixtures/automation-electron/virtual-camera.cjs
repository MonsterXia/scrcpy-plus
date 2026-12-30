// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { targets } = require('./comparison.cjs')

// Simulate the device connection and external camera helper for both platforms.
// A replacement connection deliberately keeps the same public device and mirror IDs.
function simulate(audit) {
  const { VirtualCamera } = require(path.join(require('electron').app.getAppPath(), 'virtual-camera.cjs'))
  const sessions = new Map()
  let layout = 'independent', workspace
  const fixture = globalThis.cameraFixture = {
    mode: 'missing',
    reconnect(key) {
      const device = sessions.get(key)
      assert.ok(device)
      sessions.set(key, { ...device })
    },
  }
  audit.camera = []
  const camera = new VirtualCamera({
    availability: () => ['missing', 'unsupported'].includes(fixture.mode) ? fixture.mode : 'idle',
    publish(status) {
      if (!workspace.isDestroyed()) workspace.send('virtualCameraStatus', status)
    },
    pin({ key, id }) {
      const attempt = audit.camera.at(-1)
      attempt.pins.push([key, id])
      const device = sessions.get(key)
      assert.equal(device.id, id)
      const color = Buffer.from(device.color.slice(1) + 'ff', 'hex')
      return {
        current: () => sessions.get(key) === device,
        indicate: active => attempt.indicators.push([key, active]),
        async read(signal) {
          signal.throwIfAborted()
          attempt.reads[key] = (attempt.reads[key] || 0) + 1
          return Buffer.alloc(640 * 360 * 4, color)
        },
      }
    },
    async open(signal, onError) {
      signal.throwIfAborted()
      const attempt = audit.camera.at(-1)
      attempt.opens++
      if (fixture.mode !== 'ready') throw Error(fixture.mode)
      fixture.revoke = () => onError('denied')
      const device = sessions.get(attempt.key)
      const expected = Buffer.alloc(640 * 360 * 4, Buffer.from(device.color.slice(1) + 'ff', 'hex'))
      return {
        async write(rgba) {
          signal.throwIfAborted()
          assert.equal(attempt.closes, 0)
          assert.ok(expected.equals(rgba), 'Unexpected source or frame size')
          attempt.frames++
        },
        async close() {
          attempt.closes++
          delete fixture.revoke
        },
      }
    },
  })
  return {
    getMirrorSessions: () => [...sessions.values()],
    getMirrorLayout: () => layout,
    applyMirrorLayout(_, request) { layout = request.layout },
    showScreencast(_, key) {
      const target = targets.find(t => t.key === key)
      assert.ok(target)
      sessions.set(key, { ...target, deviceKey: key, id: 'mirror-' + key, state: 'running' })
    },
    virtualCamera(event, request) {
      workspace = event.sender
      if (request.command === 'start') audit.camera.push({
        key: request.key, id: request.id, layout, reads: {}, pins: [], indicators: [], opens: 0, frames: 0, closes: 0,
      })
      return camera.handle(request)
    },
  }
}

async function drive({ app, page, audit, act, capture, feature, report }) {
  const mac = feature === 'virtual-camera-mac'
  const simulated = mac && process.platform === 'win32'
  // Only the disposable workspace page needs a Mac renderer hint on Windows.
  if (simulated) await page.evaluate(() => {
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' })
  })
  const renderer = await page.evaluate(() => navigator.platform)
  report.cameraPlatform = { host: process.platform, renderer, simulated }
  assert.ok(renderer.startsWith(mac ? 'Mac' : 'Win'))
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const entry = panel.locator('[data-action="virtual-camera"]')
  const dialog = page.getByRole('dialog')
  const start = dialog.locator('[data-action="start-camera"]')
  const stop = dialog.locator('[data-action="stop-camera"]')
  const consent = dialog.locator('[data-camera-consent]')
  const radio = device => dialog.locator('[data-camera-key="' + device.key + '"]')
  const mode = value => app.evaluate((_, v) => { globalThis.cameraFixture.mode = v }, value)
  const [android, harmony, ios] = targets
  let attempts = 0, strings

  async function state(value) {
    await dialog.locator('[data-camera-state="' + value + '"]').waitFor()
    const message = { missing: mac ? strings.virtualCameraMacMissing : strings.virtualCameraMissing,
      denied: mac ? strings.virtualCameraMacDenied : strings.virtualCameraDenied,
      unsupported: strings.virtualCameraMacUnsupported,
      busy: strings.virtualCameraBusy, disconnected: strings.virtualCameraDisconnected, active: strings.virtualCameraActive }
    if (message[value]) await dialog.getByText(message[value], { exact: true }).waitFor()
    const guide = dialog.getByText(strings.virtualCameraMacGuide, { exact: true })
    if (mac && value !== 'active' && value !== 'unsupported') await guide.waitFor()
    else assert.equal(await guide.count(), 0)
    if (value === 'active') {
      await dialog.getByText(mac ? strings.virtualCameraMacMeeting : strings.virtualCameraMeeting, { exact: true }).waitFor()
    }
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.ok(await dialog.locator('footer').evaluate(el => el.scrollHeight <= el.clientHeight))
  }
  async function escape() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.ok(await entry.evaluate(el => el === document.activeElement))
  }
  async function choose(device) {
    await radio(device).waitFor()
    assert.equal(await dialog.locator('input:checked').count(), 0)
    assert.ok(await start.isDisabled())
    await act(radio(device), 'check')
    assert.ok(await start.isDisabled())
    await act(consent, 'check')
    assert.ok(await start.isEnabled())
  }
  async function waitForAttempt(check) {
    const deadline = Date.now() + 5000
    do {
      const { camera } = await audit()
      if (camera.length === attempts && check(camera.at(-1))) return camera.at(-1)
      await page.waitForTimeout(50)
    } while (Date.now() < deadline)
    assert.fail('Unexpected camera activity: ' + JSON.stringify((await audit()).camera.at(-1)))
  }
  async function share(device, outcome, layout) {
    await mode(outcome)
    await choose(device)
    await act(start)
    attempts++
    await state(outcome === 'ready' ? 'active' : outcome)
    const attempt = await waitForAttempt(a => a.opens === 1 && (outcome !== 'ready' || a.frames >= 2))
    assert.equal(attempt.layout, layout)
    assert.equal(attempt.key, device.key)
    assert.equal(attempt.id, 'mirror-' + device.key)
    assert.deepEqual(attempt.pins, [[attempt.key, attempt.id]])
    if (outcome === 'ready') {
      assert.ok(await stop.isEnabled())
      assert.ok((await dialog.innerText()).includes(device.name))
      assert.deepEqual(Object.keys(attempt.reads), [device.key])
      assert.deepEqual(attempt.indicators, [[device.key, true]])
    } else {
      assert.deepEqual(attempt.reads, {})
      assert.equal(attempt.frames, 0)
      assert.equal(attempt.closes, 0)
    }
  }
  async function stopped(device) {
    const attempt = await waitForAttempt(a => a.closes === 1)
    assert.deepEqual(attempt.indicators, [[device.key, true], [device.key, false]])
    assert.deepEqual(Object.keys(attempt.reads), [device.key])
    assert.ok(attempt.frames >= 2)
    return attempt
  }

  for (const [locale, theme, layout] of [['en-US', 'light', 'independent'], ['zh-CN', 'dark', 'merged']]) {
    strings = require('../../../src/common/langs/' + locale + '.json')
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
    if (layout === 'independent') {
      for (const t of targets) await act(panel.locator('[data-device-row="' + t.key + '"] input'), 'check')
      await act(panel.locator('[data-action="start-selected"]'))
    } else {
      await (await app.browserWindow(page)).evaluate(win => win.setSize(940, 690))
      await act(panel.locator('[data-layout="merged"]'))
    }
    await panel.locator('[data-layout="' + layout + '"][aria-pressed="true"]').waitFor()
    assert.equal(await entry.innerText(), strings.virtualCameraTitle)
    for (const unavailable of mac ? ['unsupported', 'missing'] : ['missing']) {
      await mode(unavailable)
      await act(entry)
      await state(unavailable)
      assert.equal(await dialog.locator('[data-action="start-camera"]:enabled').count(), 0)
      await capture(unavailable + '-' + locale)
      await escape()
    }
    await mode('ready')
    await act(entry)
    await state('idle')
    await dialog.getByText(strings.virtualCameraPrivacy, { exact: true }).waitFor()
    await page.keyboard.press('Shift+Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    await choose(android)
    await act(radio(harmony), 'check')
    assert.ok(!await consent.isChecked() && await start.isDisabled())
    await capture('change-selection-' + locale)
    await escape()
    assert.equal((await audit()).camera.length, attempts)

    await act(entry)
    await state('idle')
    for (const outcome of ['denied', 'busy']) {
      await share(android, outcome, layout)
      await capture(outcome + '-' + locale)
    }
    await share(harmony, 'ready', layout)
    await capture('active-' + locale)
    await act(stop)
    await state('idle')
    await stopped(harmony)
    await capture('stopped-' + locale)
    await share(ios, 'ready', layout)
    await app.evaluate((_, key) => globalThis.cameraFixture.reconnect(key), ios.key)
    await state('disconnected')
    const disconnected = await stopped(ios)
    await capture('disconnected-' + locale)
    const snapshot = await audit()
    assert.equal(snapshot.camera.length, attempts)
    assert.deepEqual(snapshot.camera.at(-1), disconnected)
    await share(android, 'ready', layout)
    await app.evaluate(() => globalThis.cameraFixture.revoke())
    await state('denied')
    await stopped(android)
    await capture('revoked-' + locale)
    await share(ios, 'ready', layout)
    await escape()
    await stopped(ios)
    await capture('closed-' + locale)
  }
}

module.exports = { targets, simulate, drive }
