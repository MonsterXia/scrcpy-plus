// SPDX-License-Identifier: MIT
import { setupTitlebar } from 'custom-electron-titlebar/main'
import { app, session } from 'electron'
import process from 'node:process'
import pkg from '../../../package.json'
import { init as initIpc } from './lib/ipc'
import { init as initLanguage } from './lib/language'
import { init as initTheme } from './lib/theme'
import { init as initUpdater } from './lib/updater'

// Finish shared setup before the desktop entry's ready listener opens windows.
function prepareDesktop() {
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    session.defaultSession.setSpellCheckerLanguages([])
  }
  setupTitlebar()
  initLanguage()
  initTheme()
  initIpc()
  initUpdater()
}

if (app.requestSingleInstanceLock()) {
  // The desktop profile normally sets the name before stores are imported.
  if (app.name !== pkg.productName) app.setName(pkg.productName)
  if (process.platform !== 'darwin') app.disableHardwareAcceleration()
  app.once('ready', prepareDesktop)
} else {
  app.quit()
  process.exit(0)
}
