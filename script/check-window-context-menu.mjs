// Exercise the built desktop, preload, terminal renderer and Electron's native Menu.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const base = path.resolve('.superpowers/context-menu-check')
const language = process.argv[2] || 'en-US'
const labels = { 'en-US': ['Copy', 'Select All', '', 'Clear'], 'zh-CN': ['复制', '全选', '', '清空'] }[language]
assert.ok(labels, 'Expected en-US or zh-CN')
const nativeInput = process.argv.includes('--macos-native-input')
if (nativeInput) assert.equal(process.platform, 'darwin', 'macOS native input requires Darwin')
await mkdir(base, { recursive: true })
const run = await mkdtemp(path.join(base, 'run-'))
const inputProbe = path.join(run, 'menu-input')
if (nativeInput) {
  try {
    execFileSync('swiftc', ['script/check-macos-menu-input.swift', '-o', inputProbe])
  } catch (error) {
    await rm(run, { recursive: true, force: true })
    throw error
  }
}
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
  await app.evaluate(({ Menu }, nativeInput) => {
    globalThis.popupChecks = []
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      const record = { owner: options.window.webContents.getURL(), labels: this.items.map(item => item.label),
        focused: options.window.isFocused(), shown: false, closed: false }
      globalThis.popupChecks.push(record)
      this.once('menu-will-show', () => { record.shown = true })
      this.once('menu-will-close', () => { record.closed = true })
      globalThis.lastNativeMenu = this
      if (!nativeInput) setTimeout(() => this.closePopup(options.window), 300)
      return popup.call(this, options)
    }
  }, nativeInput)
  const copyButton = terminal.getByRole('button', { name: labels[0], exact: true })
  if (nativeInput) assert.ok(await copyButton.isDisabled())
  const terminalWindow = nativeInput && await app.browserWindow(terminal)
  // Open both menus through the terminal's contextmenu listener.
  for (const count of [1, 2]) {
    const position = { x: nativeInput ? 30 * count : 12, y: 12 }
    if (nativeInput) {
      await terminalWindow.evaluate(window => window.focus())
      await terminal.waitForFunction(() => document.hasFocus())
    }
    await host.click({ button: 'right', position })
    if (nativeInput) {
      const deadline = Date.now() + 10000
      while (!await app.evaluate((_, count) => globalThis.popupChecks[count - 1]?.shown, count)) {
        assert.ok(Date.now() < deadline, 'Native menu did not appear')
        await delay(25)
      }
      const content = await terminalWindow.evaluate(window => window.getContentBounds())
      const box = await host.boundingBox()
      execFileSync(inputProbe, [String(app.process().pid), count === 1 ? 'escape' : 'choose',
        String(content.x + box.x + position.x), String(content.y + box.y + position.y), labels[1]])
    }
    const deadline = Date.now() + 10000
    while (!await app.evaluate((_, expected) => globalThis.popupChecks.length === expected &&
      globalThis.popupChecks.at(-1).closed, count)) {
      assert.ok(Date.now() < deadline, `Native menu ${count} did not close`)
      await delay(50)
    }
    if (!nativeInput || count === 1) assert.deepEqual(await terminal.evaluate(() => window.menuClicks), [])
  }
  const windows = await app.evaluate(() => globalThis.popupChecks)
  for (const menu of windows) {
    assert.ok(new URL(menu.owner).searchParams.get('page') === 'terminal' && menu.focused && menu.shown && menu.closed, JSON.stringify(menu))
    assert.deepEqual(menu.labels, labels)
  }
  // The portable probe invokes MenuItem directly after dismissal.
  if (!nativeInput) {
    await app.evaluate((_, label) => globalThis.lastNativeMenu.items.find(item => item.label === label).click(), labels[1])
  }
  await terminal.waitForFunction(() => window.menuClicks.length === 1)
  if (nativeInput) await terminal.getByRole('button', { name: labels[0], exact: true, disabled: false }).waitFor()
  assert.deepEqual(await mainWindow.evaluate(() => window.menuClicks), [])
  const result = { platform: process.platform, language, electron: await app.evaluate(() => process.versions.electron),
    popups: windows.map(({ owner, ...rest }) => ({ page: new URL(owner).searchParams.get('page'), ...rest })),
    ...(nativeInput && { cancel: 'CGEvent Escape to Electron PID', choose: 'AXPress on native Select All' }),
    terminalCallbacks: 1, mainWindowCallbacks: 0 }
  await writeFile(path.join(run, 'result.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(run, result)
} finally {
  await app.close()
}
