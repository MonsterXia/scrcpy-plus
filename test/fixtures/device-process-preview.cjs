// SPDX-License-Identifier: MIT
// Run with Electron after building the renderer. Only the simulated preload is loaded.
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'device-process-preview-'))
app.setPath('userData', profile)
if (process.platform === 'darwin') app.setActivationPolicy('accessory')
process.env.UI_PAGE = 'process'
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
  try {
    await win.loadFile(path.join(root, 'dist/renderer/index.html'))
    const result = await win.webContents.executeJavaScript(`(async () => {
      const panel = document.querySelector.bind(document, '#panel-process')
      const sleep = () => new Promise(resolve => setTimeout(resolve, 30))
      for (let i = 0; i < 150 && !panel()?.querySelector('[data-process-pid="1234"]'); i++) await sleep()
      const host = panel()
      const row = host.querySelector('[data-process-pid="1234"]')
      row.focus()
      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await sleep()
      const stop = host.querySelectorAll('button')[1]
      stop.focus()
      stop.click()
      await sleep()
      const cancel = host.querySelector('[data-confirm-cancel]')
      const accept = host.querySelector('[data-confirm-accept]')
      const rect = accept.getBoundingClientRect()
      const values = {
        title: host.querySelector('h1').textContent,
        dark: document.body.classList.contains('-theme-with-dark-background'),
        rows: host.querySelectorAll('[data-process-pid]').length,
        confirmation: host.querySelector('[role="alertdialog"]').textContent.includes('com.example.notes'),
        cancelFocused: document.activeElement === cancel,
        buttonFits: rect.width > 0 && rect.x >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      }
      cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await sleep()
      return { ...values, dismissed: !host.querySelector('[role="alertdialog"]'), restored: document.activeElement === stop }
    })()`)
    const dictionary = require(path.join(root, 'src/common/langs', language + '.json'))
    assert.deepEqual(result, {
      title: dictionary.process, dark: theme === 'dark', rows: 2, confirmation: true,
      cancelFocused: true, buttonFits: true, dismissed: true, restored: true,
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
