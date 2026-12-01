// Exercise the built desktop, preload, terminal renderer and Electron's native Menu.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const base = path.resolve('.superpowers/context-menu-check')
const language = process.argv[2] || 'en-US'
const labels = { 'en-US': ['Copy', 'Select All', '', 'Clear'], 'zh-CN': ['复制', '全选', '', '清空'] }[language]
assert.ok(labels, 'Expected en-US or zh-CN')
await mkdir(base, { recursive: true })
const run = await mkdtemp(path.join(base, 'run-'))
const profile = path.join(run, 'profile')
await mkdir(path.join(profile, 'data'), { recursive: true })
await writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({ language, killHdcWhenExit: false }))
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  env: { ...process.env, SCRCPY_PLUS_PROFILE: profile }, args: ['.'],
})
try {
  const mainWindow = await app.firstWindow()
  await mainWindow.locator('[data-workspace]').waitFor()
  const terminalReady = app.waitForEvent('window', { predicate: page => page !== mainWindow })
  await mainWindow.evaluate(() => main.showTerminal())
  const terminal = await terminalReady
  const host = terminal.locator('.terminal .xterm')
  await host.waitFor()
  for (const page of [mainWindow, terminal]) {
    await page.evaluate(() => {
      window.menuClicks = []
      main.on('clickContextMenu', id => window.menuClicks.push(id))
    })
  }
  await app.evaluate(({ Menu }) => {
    globalThis.popupChecks = []
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      const record = { owner: options.window.webContents.getURL(), labels: this.items.map(item => item.label),
        focused: options.window.isFocused(), shown: false, closed: false }
      globalThis.popupChecks.push(record)
      this.once('menu-will-show', () => { record.shown = true })
      this.once('menu-will-close', () => { record.closed = true })
      globalThis.lastNativeMenu = this
      setTimeout(() => this.closePopup(options.window), 300)
      return popup.call(this, options)
    }
  })
  // Right-click twice through the terminal's actual DOM listener, dismissing each native popup.
  for (const count of [1, 2]) {
    await host.click({ button: 'right', position: { x: 12, y: 12 } })
    const deadline = Date.now() + 10000
    while (!await app.evaluate((_, expected) => globalThis.popupChecks.length === expected &&
      globalThis.popupChecks.at(-1).closed, count)) {
      assert.ok(Date.now() < deadline, 'Native menu did not close')
      await delay(50)
    }
    assert.deepEqual(await terminal.evaluate(() => window.menuClicks), [])
  }
  const windows = await app.evaluate(() => globalThis.popupChecks)
  for (const menu of windows) {
    assert.ok(new URL(menu.owner).searchParams.get('page') === 'terminal' && menu.focused && menu.shown && menu.closed)
    assert.deepEqual(menu.labels, labels)
  }
  // Invoke the captured Electron MenuItem; no synthesized desktop mouse click is needed for this assertion.
  await app.evaluate((_, label) => globalThis.lastNativeMenu.items.find(item => item.label === label).click(), labels[1])
  await terminal.waitForFunction(() => window.menuClicks.length === 1)
  assert.deepEqual(await mainWindow.evaluate(() => window.menuClicks), [])
  const result = { platform: process.platform, language, electron: await app.evaluate(() => process.versions.electron),
    popups: windows.map(({ owner, ...rest }) => ({ page: new URL(owner).searchParams.get('page'), ...rest })),
    terminalCallbacks: 1, mainWindowCallbacks: 0 }
  await writeFile(path.join(run, 'result.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(run, result)
} finally {
  await app.close()
}
