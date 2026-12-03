// SPDX-License-Identifier: MIT
// Hidden Electron windows with the project's simulated device preload.
const path = require('node:path')
const { launch, profileDirectory } = require('../helpers/electron-fixture-profile.cjs')
const root = path.resolve(__dirname, '../..')

async function preview(panel, inspect) {
  if (!process.versions.electron) {
    process.exitCode = launch(process.argv[1], 'workspace-stream-')
    return
  }
  const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')
  app.setPath('userData', profileDirectory())
  if (process.platform === 'darwin') app.setActivationPolicy('accessory')
  app.on('window-all-closed', () => {})
  process.env.UI_PAGE = panel
  try {
    await app.whenReady()
    ipcMain.handle('fixture-theme', () => nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
    for (const locale of ['en-US', 'zh-CN']) {
      for (const theme of ['light', 'dark']) {
        process.env.UI_LANGUAGE = locale
        process.env.UI_THEME = nativeTheme.themeSource = theme
        const dictionary = {
          ...require(path.join(root, 'src/share/common/langs', locale + '.json')),
          ...require(path.join(root, 'src/common/langs', locale + '.json')),
        }
        const win = new BrowserWindow({ width: 960, height: 640, show: false, focusable: false,
          webPreferences: { sandbox: false, preload: path.join(root, 'script/ui-preview/preload.cjs') } })
        try {
          await win.loadFile(path.join(root, 'dist/renderer/index.html'))
          await inspect(win.webContents, dictionary, theme)
          console.log(panel, locale, theme, 'passed')
        } finally {
          win.destroy()
        }
      }
    }
  } catch (error) {
    console.error(error)
    app.exit(1)
    return
  }
  app.quit()
}
module.exports = { preview }
