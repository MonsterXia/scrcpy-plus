// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const path = require('node:path')

// Split the primary work area into two simulated monitors. Real, hidden
// BrowserWindows exercise the window manager without moving any user window.
exports.simulate = (app, sessions, layout, audit) => {
  const { createDisplayAssignments } = require(path.join(app.getAppPath(), 'displayAssignments.cjs'))
  const { default: JsonFileStore } = require(path.join(app.getAppPath(), 'JsonFileStore.cjs'))
  const { BrowserWindow, screen } = require('electron')
  const store = new JsonFileStore(path.join(process.env.SCRCPY_PLUS_PROFILE, 'data', 'test-displays.json'))
  const members = new Map()
  const owner = {}
  let first, second, identity, monitors, controller
  const dispose = () => {
    for (const win of members.keys()) if (!win.isDestroyed()) win.destroy()
    members.clear()
  }
  app.once('before-quit', dispose)
  function init() {
    const { x, y, width, height } = screen.getPrimaryDisplay().workArea
    const half = Math.floor(width / 2)
    first = { id: 1, label: 'A', scaleFactor: 1, workArea: { x, y, width: half, height } }
    second = { id: 2, label: 'B', scaleFactor: 1.25, workArea: { x: x + half, y, width: half, height } }
    monitors = Object.assign(new EventEmitter(), {
      connected: true,
      getAllDisplays: () => monitors.connected ? [first, second] : [first],
      getPrimaryDisplay: () => first,
      getDisplayMatching: rect => monitors.connected && rect.x + rect.width / 2 >= x + half ? second : first,
    })
    controller = createDisplayAssignments(monitors, win => members.get(win) || [], store)
    globalThis.fixtureDisplay = connected => {
      monitors.connected = connected
      monitors.emit(connected ? 'display-added' : 'display-removed')
      return [...members.keys()].map(win => monitors.getDisplayMatching(win.getBounds()).id)
    }
  }
  return (_, request) => {
    if (!controller) init()
    const mode = layout()
    const list = [...sessions.values()]
    const current = JSON.stringify([mode, list.map(item => item.id)])
    if (identity !== current) {
      dispose()
      identity = current
      for (const group of mode === 'merged' ? [list] : list.map(item => [item])) {
        const { x, y, width, height } = first.workArea
        const win = new BrowserWindow({ show: false, frame: false, x: x + 15, y: y + 15,
          width: Math.min(340, width - 40), height: Math.min(530, height - 40) })
        members.set(win, group.map(item => ({
          id: item.id, mirrorIdentity: () => item.id, getTitle: () => item.name,
        })))
        controller.watch(win, mode === 'merged')
        if (mode === 'merged') win.syncMirrorDisplay()
      }
    }
    const result = controller.request(owner, request)
    if (result.result) (audit.displayChanges ??= []).push(result.result)
    return result
  }
}

exports.drive = async ({ page, app, act, capture, disk }, scene) => {
  const open = page.locator('[data-action="mirror-displays"]')
  const dialog = page.getByRole('dialog')
  const picker = dialog.locator('[data-display-target]')
  const move = dialog.locator('[data-display-move]')
  await act(open)
  await picker.waitFor()
  if (scene === 'merged') {
    assert.match(await dialog.locator('[data-display-window] option').innerText(), /Pixel fixture.*iPhone fixture/)
  }
  await act(picker, 'selectOption', '2')
  await dialog.locator('[data-display-preview]').waitFor()
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  await page.keyboard.press('Tab')
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
  await capture(scene + '-display-preview')
  await act(move)
  await dialog.getByRole('status').filter({ hasText: /assignment saved|分配已保存在/ }).waitFor()
  assert.equal(await picker.inputValue(), '2')
  const stored = await disk('test-displays')
  const prefix = 'display/' + (scene === 'merged' ? 'merged/' : 'single/')
  assert.ok(Object.entries(stored).some(([key, value]) => key.startsWith(prefix) && value?.id === 2))
  assert.deepEqual(await app.evaluate(() => globalThis.fixtureDisplay(false)), [1])
  await act(move)
  await dialog.getByRole('alert').filter({ hasText: /displays changed|显示器已变化/ }).waitFor()
  assert.equal(await picker.inputValue(), '1')
  await capture(scene + '-display-removed')
  assert.deepEqual(await app.evaluate(() => globalThis.fixtureDisplay(true)), [2])
  await act(dialog.getByRole('button', { name: /^(Refresh|刷新)$/ }))
  await dialog.locator('[data-display-target]:enabled').waitFor()
  assert.equal(await picker.inputValue(), '2')
  if (scene !== 'merged') await forget(dialog, act, disk)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await open.evaluate(el => document.activeElement === el))
}

async function forget(dialog, act, disk) {
  await act(dialog.locator('[data-display-clear]'))
  await dialog.getByRole('status').filter({ hasText: /Assignment cleared|已取消分配/ }).waitFor()
  assert.equal(Object.values(await disk('test-displays')).filter(Boolean).length, 0)
}

exports.restored = async ({ page, act, capture, disk }) => {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  for (const row of await panel.locator('[data-device-row] input:enabled').all()) await act(row, 'check')
  await act(panel.locator('[data-action="start-selected"]'))
  await panel.locator('[data-session-row]').nth(1).waitFor()
  await act(panel.locator('[data-layout="merged"]'))
  await panel.locator('[data-layout="merged"][aria-pressed="true"]:enabled').waitFor()
  await act(panel.locator('[data-action="mirror-displays"]'))
  const dialog = page.getByRole('dialog')
  await dialog.locator('[data-display-clear]').waitFor()
  assert.equal(await dialog.locator('[data-display-target]').inputValue(), '2')
  await capture('merged-display-restored')
  await forget(dialog, act, disk)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  for (let i = 0; i < 2; ++i) await act(panel.locator('[data-action="stop"]:enabled').first())
  await panel.locator('[data-session-row]').waitFor({ state: 'hidden' })
}
