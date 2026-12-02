// SPDX-License-Identifier: MIT
// Run with Electron after building the renderer. Only the simulated preload is loaded.
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'application-workspace-preview-'))
app.setPath('userData', profile)
if (process.platform === 'darwin') app.setActivationPolicy('accessory')
process.env.UI_PAGE = 'application'
app.on('window-all-closed', () => {})
app.on('quit', () => fs.rmSync(profile, { recursive: true, force: true }))

async function preview(language, theme) {
  process.env.UI_LANGUAGE = language
  process.env.UI_THEME = theme
  nativeTheme.themeSource = theme
  const win = new BrowserWindow({
    show: false, focusable: false, width: 960, height: 640,
    webPreferences: { preload: path.join(root, 'script/ui-preview/preload.cjs'), sandbox: false },
  })
  const dictionary = {
    ...require(path.join(root, 'src/share/common/langs', language + '.json')),
    ...require(path.join(root, 'src/common/langs', language + '.json')),
  }
  try {
    await win.loadFile(path.join(root, 'dist/renderer/index.html'))
    const result = await win.webContents.executeJavaScript(`(async () => {
      const pause = () => new Promise(r => setTimeout(r, 35))
      const find = s => document.querySelector('#panel-application ' + s)
      const waitFor = async selector => {
        for (let i = 0; i < 130 && !find(selector); i++) await pause()
        const found = find(selector)
        if (!found) throw Error('Missing ' + selector)
        return found
      }
      const id = '[data-application-item="com.example.notes"]'
      const row = await waitFor(id)
      row.focus()
      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      const drawer = await waitFor('[role="dialog"]')
      const matches = drawer.textContent.includes('com.example.notes')
      const maintenance = drawer.querySelector('details > summary')
      if (maintenance) maintenance.click()
      const uninstall = Array.from(drawer.querySelectorAll('button')).find(el => el.textContent.trim() === ${JSON.stringify(dictionary.uninstall)})
      uninstall.scrollIntoView({ block: 'nearest' })
      const action = uninstall.getBoundingClientRect()
      const maintenanceFits = action.width > 0 && action.top >= 0 && action.right <= innerWidth && action.bottom <= innerHeight
      if (maintenance) maintenance.click()
      const stop = Array.from(drawer.querySelectorAll('button')).find(el => el.textContent.trim() === ${JSON.stringify(dictionary.stop)})
      stop.focus()
      stop.click()
      const cancel = await waitFor('[data-confirm-cancel]')
      const rect = cancel.getBoundingClientRect()
      const cancelFocused = document.activeElement === cancel
      const buttonFits = rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await pause()
      const restoredDrawer = drawer.contains(document.activeElement)
      drawer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await pause()
      const restoredRow = document.activeElement === row
      find('[data-action="grid-view"]').click()
      const icon = await waitFor('.luna-icon-list-item[data-application-item="com.example.notes"]')
      return { title: find('h1').textContent, dark: document.body.classList.contains('-theme-with-dark-background'),
        matches, maintenanceFits, cancelFocused, buttonFits, restoredDrawer, restoredRow, icon: icon.tabIndex === 0 }
    })()`)
    assert.deepEqual(result, {
      title: dictionary.application, dark: theme === 'dark', matches: true, maintenanceFits: true,
      cancelFocused: true, buttonFits: true, restoredDrawer: true, restoredRow: true, icon: true,
    })
    console.log(language, theme, 'passed')
  } finally {
    win.destroy()
  }
}
app.whenReady().then(async () => {
  ipcMain.handle('fixture-theme', () => nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
  for (const language of ['zh-CN', 'en-US']) {
    for (const theme of ['light', 'dark']) await preview(language, theme)
  }
}).then(() => app.quit(), error => { console.error(error); app.exit(1) })
