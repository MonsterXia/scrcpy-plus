import { autoUpdater } from 'electron-updater'
import { app, autoUpdater as nativeUpdater } from 'electron'
import isMac from '@scrcpy-plus/utilities/isMac'
import { ReleaseProvider } from './ReleaseProvider'
import { getSettingsStore } from './store'
import { beginUpdateRecovery, closingForUpdate, setClosingForUpdate } from './updateQuit'

// Shared startup registers error handling before the application configures its feed.
export function init() {
  const channel = isMac && process.arch !== 'arm64' ? 'latest-x64' : 'latest'
  // channel also enables downgrades; undo that side effect below.
  autoUpdater.channel = channel
  autoUpdater.setFeedURL({ provider: 'custom', updateProvider: ReleaseProvider })
  const settings = getSettingsStore()
  autoUpdater.allowPrerelease = settings.get('betaUpdate') === true
  settings.on('change', (name, value) => {
    if (name === 'betaUpdate') autoUpdater.allowPrerelease = value === true
  })
  autoUpdater.allowDowngrade = false
  // The explicit feed above also works for local builds without a dev YAML file.
  autoUpdater.forceDevUpdateConfig = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.disableWebInstaller = true
  // The pinned updater does not abort an in-flight differential range request.
  autoUpdater.disableDifferentialDownload = true
  if (isMac) {
    nativeUpdater.on('before-quit-for-update', () => setClosingForUpdate(true))
    app.on('window-all-closed', () => {
      // Squirrel owns the quit once it has closed the windows for an update.
      if (!closingForUpdate) app.quit()
    })
    nativeUpdater.prependListener('error', () => {
      if (!closingForUpdate) return
      setClosingForUpdate(false)
      // The workspace IPC belongs to the original window. Reopen the current
      // version after the standalone error window closes and the app quits.
      if (beginUpdateRecovery()) app.relaunch()
    })
  }
}
