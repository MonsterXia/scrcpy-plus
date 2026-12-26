// SPDX-License-Identifier: MIT
import { check } from './config.mjs'
import { pointFor, until } from './observations.mjs'
import { withCleanup } from './result.mjs'

// Read the selected mirror, including the intrinsic video dimensions.
// Object-fit: contain may introduce black bars on either axis.
export function canvasPoint(ui, name, video) {
  const p = pointFor(ui, video, name)
  const { width, height, left, top, boxWidth, boxHeight } = video
  const scale = Math.min(boxWidth / width, boxHeight / height)
  const x = Math.round(left + (boxWidth - width * scale) / 2 + p.x * scale)
  const y = Math.round(top + (boxHeight - height * scale) / 2 + p.y * scale)
  check(Number.isFinite(x) && Number.isFinite(y) && scale > 0 &&
    x > left && y > top && x < left + boxWidth && y < top + boxHeight, 'Invalid canvas point')
  return { x, y }
}

// Run inside the mirror renderer. Only return the identity and geometry.
export async function surfaceInfo(page, main, document, identityOnly = false) {
  const harmony = page === 'screencast'
  if (!harmony && page !== 'native-mirror') return
  const { target, state, videoMode } = harmony
    ? { target: await main.getScreencastTarget() }
    : await main.nativeMirrorInfo()
  if (identityOnly) return target.key
  if (harmony ? target.state !== 'ready' : state !== 'running' || videoMode === 'video-starting') return
  const canvas = document.querySelector(harmony
    ? '[data-loading="false"][data-failed="false"] > canvas'
    : 'canvas[data-unavailable="false"]')
  if (!canvas?.width || !canvas.height) return
  const { left, top, width, height } = canvas.getBoundingClientRect()
  if (!width || !height) return
  return { key: target.key, width: canvas.width, height: canvas.height,
    left, top, boxWidth: width, boxHeight: height }
}

function mirrorInfo(app, prior, identityOnly = false) {
  return app.evaluate(async ({ BrowserWindow }, { prior, identityOnly, source }) => {
    const windows = BrowserWindow.getAllWindows().filter(w => w.mirrorView && !prior.includes(w.id))
    if (windows.length !== 1) return
    const win = windows[0]
    const view = win.mirrorView.webContents
    // A BrowserView can exist for several polls before its first navigation.
    const address = view.getURL()
    if (!address || view.isLoadingMainFrame()) return
    const page = new URL(address).searchParams.get('page')
    if (page !== 'screencast' && page !== 'native-mirror') return
    const info = await view.executeJavaScript('(' + source + ')(' + JSON.stringify(page) +
      ',window.main,document,' + identityOnly + ')')
    if (identityOnly) return { key: info, window: win.id, view: view.id, page }
    if (info && win.isVisible()) return { ...info, window: win.id, view: view.id }
  }, { prior, identityOnly, source: surfaceInfo.toString() })
}

export async function counterSample(readMirror, phone, verify) {
  const video = await readMirror()
  if (!video) return
  check(video.key === phone.device, 'Unexpected SP Check mirror')
  // Startup can replace a PNG with a video frame and refit the window.
  // Re-read geometry around a fresh layout. Never poll a click itself.
  const ui = await verify(phone, 4)
  await phone.foreground()
  const current = await readMirror()
  if (!current || JSON.stringify(current) !== JSON.stringify(video)) return
  return { video, point: canvasPoint(ui, 'Tap 4', video) }
}

async function clickCounter(app, phone, verify, prior) {
  const { video, point } = await until(() =>
    counterSample(() => mirrorInfo(app, prior), phone, verify), 'stable SP Check mirror', 30000, 400)
  const dispatched = await app.evaluate(async ({ BrowserWindow }, { video, point }) => {
    const win = BrowserWindow.fromId(video.window)
    if (!win?.isVisible() || win.mirrorView?.webContents.id !== video.view) return false
    const view = win.mirrorView.webContents
    win.focus()
    view.focus()
    const onCanvas = await view.executeJavaScript('document.elementFromPoint(' + point.x + ',' + point.y + ') instanceof HTMLCanvasElement')
    if (!onCanvas) return false
    for (const type of ['mouseDown', 'mouseUp']) {
      view.sendInputEvent({ type, button: 'left', clickCount: 1, ...point })
    }
    return true
  }, { video, point })
  check(dispatched, 'Mirror not available before click')
}

export async function desktopWorkflows({ app, page, client, devices, step, teardown }, verify, checkTap) {
  const original = await page.locator('[aria-current="page"][aria-controls^="panel-"]').getAttribute('aria-controls')
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const targets = flow.locator('[data-flow-device]')
  const expected = new Map(devices.map(d => [d, 4]))
  async function select(phones) {
    const keys = phones.map(d => d.device)
    await until(async () => {
      const present = await targets.evaluateAll(rows => rows.map(el => el.dataset.flowDevice))
      return keys.every(key => present.includes(key))
    }, 'desktop workflow targets')
    for (const row of await targets.all()) {
      await row.setChecked(keys.includes(await row.getAttribute('data-flow-device')))
    }
    const selection = await targets.evaluateAll(rows => rows.filter(el => el.checked).map(el => el.dataset.flowDevice))
    check(selection.length === keys.length && keys.every(key => selection.includes(key)), 'Unexpected GUI selection')
  }
  async function run(phones, expectedResult = 'pass') {
    await select(phones)
    for (const phone of phones) await verify(phone, expected.get(phone))
    await button('run').click()
    const passed = flow.locator('[data-result="' + expectedResult + '"] summary strong')
    await flow.locator('[data-flow="report"]').waitFor({ timeout: 120000 })
    const result = await passed.evaluateAll(rows => rows.map(el => el.title))
    check(result.length === phones.length && phones.every(d => result.includes(d.device)),
      'Desktop workflow failed or results missing')
  }
  let opened = false
  let mirror
  async function closeMirror() {
    const { phone, prior } = mirror
    // Only close the new, matching window. Poll for identity without waiting
    // for a painted canvas if loading or decoding failed.
    mirror = undefined
    const stopped = async () => (await client.cli('sessions.list')).every(row =>
      row.deviceKey !== phone.device || row.state === 'stopped')
    const info = await until(async () => await mirrorInfo(app, prior, true) || await stopped(),
      'owned desktop mirror window', 20000, 500)
    if (info === true) return
    check(info.key === phone.device, 'Unexpected mirror owner')
    await app.evaluate(({ BrowserWindow }, info) => {
      const win = BrowserWindow.fromId(info.window)
      const view = win?.mirrorView?.webContents
      if (view?.id === info.view && !view.isLoadingMainFrame() &&
        new URL(view.getURL()).searchParams.get('page') === info.page) win.close()
    }, info)
    await until(stopped, 'desktop mirror shutdown', 30000, 500)
  }
  await withCleanup(async () => {
    await step('desktop parallel SP Check assertions', async () => {
      await page.locator('[data-navigation="devices"]').click()
      await panel.locator('[data-action="automation"]').click()
      opened = true
      await button('json').click()
      await flow.locator('[data-flow="json"]').fill(JSON.stringify({ version: 1, steps: [
        { action: 'assert_text', text: 'SPProof' },
        { action: 'assert_text', text: 'Tap 4' },
        { action: 'assert_not_text', text: 'WRITE ERROR' },
      ] }))
      await button('apply').click()
      await run(devices)
      for (const d of devices) await d.requireIdle()
    })
    for (const phone of devices) {
      await step('desktop ' + phone.platform + ' record a mirror click Tap 4 to Tap 5', async () => {
        await button('clear').click()
        await select([phone])
        await verify(phone, 4)
        await phone.requireIdle()
        const prior = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.id))
        mirror = { prior, phone }
        await button('record').click()
        await button('finish').waitFor()
        await clickCounter(app, phone, verify, prior)
        await flow.getByRole('status').filter({ hasText: /1 (steps?|步)/ }).waitFor()
        await page.bringToFront()
        await button('finish').click()
        await flow.locator('[data-step="tap"]').waitFor()
        await button('json').click()
        const script = JSON.parse(await flow.locator('[data-flow="json"]').inputValue())
        checkTap(await verify(phone, 5), script)
        expected.set(phone, 5)
        await button('close-json').click()
      })
      await step('desktop ' + phone.platform + ' replay the original click Tap 5 to Tap 6', async () => {
        await run([phone], 'executed')
        expected.set(phone, 6)
        for (const d of devices) await verify(d, expected.get(d))
      })
      await step('desktop ' + phone.platform + ' close recorded mirror', closeMirror)
    }
  }, () => teardown('close owned workflow UI and restore panel', async () => {
    if (opened && await button('cancel').isVisible()) {
      if (await button('cancel').isEnabled()) await button('cancel').click()
      await flow.locator('[data-flow="report"]').waitFor({ timeout: 40000 })
    }
    if (opened && await button('discard').isVisible()) await button('discard').click()
    if (mirror) await closeMirror()
    if (opened) await panel.locator('[data-action="automation"]').click()
    if (original === 'panel-settings') await page.locator('aside [data-action="settings"]').click()
    else if (original !== 'panel-devices') await page.locator('[data-navigation="' + original.slice(6) + '"]').click()
  }))
}
