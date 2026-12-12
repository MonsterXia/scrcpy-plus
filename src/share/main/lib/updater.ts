// SPDX-License-Identifier: MIT
import { autoUpdater } from 'electron-updater'
import pkg from '../../../../package.json'
import { app, shell } from 'electron'
import { CancellationToken, type ProgressInfo, type UpdateFileInfo, type UpdateInfo } from 'builder-util-runtime'
import type { UpdateAction, UpdateDownload, UpdateState } from 'common/types'
import { gt } from 'semver'
import { beginReleaseCheck, cancelReleaseChecks, getReleaseExecutor } from '../../../main/lib/ReleaseProvider'
import { downloadInstaller } from '../../../main/lib/updateDownload'
import { installWindowsUpdate } from '../../../main/lib/installWindowsUpdate'
import {
  showUpdateWindow,
  setUpdateState,
  closeUpdateWindow,
  focusUpdateWindow,
} from '../../../main/window/update'

type ReleaseInfo = UpdateInfo & { tag?: string }
let checking: Promise<void> | undefined
let pendingCheck: ReturnType<typeof autoUpdater.checkForUpdates> | undefined
let pendingDownload: Promise<void> | undefined
let installationStarted = false

function selectInstaller(info: ReleaseInfo): UpdateFileInfo | undefined {
  if (!app.isPackaged || installationStarted || 'packages' in info || !Array.isArray(info.files)) return
  const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : undefined
  if (!platform) return
  const extension = platform === 'mac' ? '.zip' : '.exe'
  // The provider resolves these basenames against the selected GitHub tag.
  // Require a single matching installer for this build's platform and architecture.
  if (info.files.some(file => !file || typeof file.url !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 ._+-]*$/.test(file.url))) return
  const installers = info.files.filter(file => file.url.toLowerCase().endsWith(extension))
  const [installer] = installers
  if (installers.length === 1 &&
    installer.url.replaceAll(' ', '-') === `${pkg.productName.replaceAll(' ', '-')}-${info.version}-${platform}-${process.arch}${extension}` &&
    typeof installer.sha512 === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(installer.sha512) &&
    Number.isSafeInteger(installer.size) && installer.size! > 0) return installer
}

export function checkUpdate() {
  if (checking) {
    focusUpdateWindow()
    return checking
  }
  const includePrerelease = autoUpdater.allowPrerelease
  let closed = false
  let selected: ReleaseInfo | undefined
  let status: UpdateState['status'] = 'checking'
  let installer: UpdateFileInfo | undefined
  let downloadedPath: string | undefined
  let progress: number | undefined
  let metrics: UpdateDownload | undefined
  let downloadToken: CancellationToken | undefined
  let openingRelease = false
  let releaseOpenFailed = false
  let dismiss!: () => void
  const dismissed = new Promise<void>((resolve) => { dismiss = resolve })
  const state = (): UpdateState => ({
    status,
    productName: pkg.productName,
    currentVersion: pkg.version,
    latestVersion: selected?.version,
    canDownload: !!installer,
    progress,
    download: status === 'downloading' ? metrics : undefined,
    releaseOpenFailed,
  })
  const present = (next: UpdateState['status']) => {
    if (closed) return
    status = next
    return setUpdateState(state())
  }
  const installFailed = (error: unknown) => {
    autoUpdater.removeListener('error', installFailed)
    console.error('Update installation failed', error)
    // MacUpdater can still have a native update-downloaded callback registered
    // after a failed handoff. Keep subsequent checks manual until relaunch.
    if (process.platform !== 'darwin') installationStarted = false
    // Native installation can close the update window before reporting an error.
    if (!present('installFailed')) showUpdateWindow(state(), onAction)
  }
  const close = () => {
    if (closed) return
    closed = true
    if (status === 'checking') cancelReleaseChecks()
    downloadToken?.cancel()
    autoUpdater.removeListener('error', installFailed)
    closeUpdateWindow()
    dismiss()
  }

  const download = () => {
    const token = new CancellationToken()
    downloadToken = token
    progress = undefined
    metrics = undefined
    releaseOpenFailed = false
    present('downloading')
    const reportProgress = ({ percent, total, transferred, bytesPerSecond, phase = 'downloading' }: ProgressInfo & Partial<UpdateDownload>) => {
      if (closed || !Number.isFinite(percent)) return
      progress = Math.max(0, Math.min(100, Math.floor(percent)))
      if (total > 0 && Number.isFinite(transferred) && Number.isFinite(bytesPerSecond)) {
        metrics = { total, transferred, bytesPerSecond, phase }
      }
      setUpdateState(state())
    }
    const operation = Promise.resolve().then(async () => {
      autoUpdater.on('download-progress', reportProgress)
      try {
        if (token.cancelled || !installer) return
        const files = await downloadInstaller(autoUpdater, getReleaseExecutor(autoUpdater), installer, token)
        downloadedPath = files[0]
        if (process.platform === 'win32' && !downloadedPath) throw new Error('Update installer was not downloaded')
        present('ready')
      } catch (error) {
        if (!closed) console.error('Update download failed', error)
        present('downloadFailed')
      } finally {
        autoUpdater.removeListener('download-progress', reportProgress)
        token.dispose()
        downloadToken = undefined
        if (pendingDownload === operation) pendingDownload = undefined
      }
    })
    pendingDownload = operation
  }

  const onAction = async (action: UpdateAction) => {
    if (closed || status === 'installing') return
    if (action === 'cancel' || action === 'close') {
      close()
    } else if (action === 'download' && !openingRelease && installer && (status === 'available' || status === 'downloadFailed')) {
      download()
    } else if (action === 'install' && !openingRelease && status === 'ready' && installer && !installationStarted) {
      installationStarted = true
      present('installing')
      if (process.platform === 'win32') {
        try {
          await installWindowsUpdate(downloadedPath!, installer)
        } catch (error) {
          installFailed(error)
        }
      } else {
        autoUpdater.once('error', installFailed)
        try {
          autoUpdater.quitAndInstall()
        } catch (error) {
          if (autoUpdater.listeners('error').includes(installFailed)) installFailed(error)
        }
      }
    } else if (action === 'openRelease' && !openingRelease && selected &&
      (status === 'available' || status === 'downloadFailed' || status === 'installFailed')) {
      openingRelease = true
      try {
        const releases = new URL(pkg.homepage)
        releases.hash = ''
        releases.search = ''
        const tag = selected.tag ? `/tag/${encodeURIComponent(selected.tag)}` : ''
        releases.pathname = `${releases.pathname.replace(/\/$/, '')}/releases${tag}`
        await shell.openExternal(releases.href)
        close()
      } catch {
        releaseOpenFailed = true
        present(status)
      } finally {
        openingRelease = false
      }
    }
  }
  showUpdateWindow(state(), onAction)
  const request = async () => {
    // A cancelled AppUpdater may still be finishing filesystem initialization.
    // Show the new progress UI immediately, but drain that operation before
    // starting another so the library cannot reuse its cancelled Promise.
    if (pendingCheck) await pendingCheck.catch(() => {})
    if (pendingDownload) await pendingDownload
    if (closed) return null
    const end = beginReleaseCheck(includePrerelease)
    let result: ReturnType<typeof autoUpdater.checkForUpdates>
    try { result = autoUpdater.checkForUpdates() }
    catch (error) { end(); throw error }
    const operation = result.finally(() => {
      end()
      if (pendingCheck === operation) pendingCheck = undefined
    })
    pendingCheck = operation
    return operation
  }
  const task = (async () => {
    try {
      const result = await Promise.race([request(), dismissed.then(() => null)])
      if (!closed) {
        selected = result?.updateInfo
        if (selected && result?.isUpdateAvailable) {
          installer = selectInstaller(selected)
          present('available')
        } else {
          present(!selected ? 'error' : gt(selected.version, pkg.version) ? 'unavailable' : 'upToDate')
        }
      }
    } catch {
      present('error')
    }
    await dismissed
  })()
  checking = task
  void task.then(() => { if (checking === task) checking = undefined })
  return task
}

export function init() {
  // The application updater owns the feed, channel and download policy.
  // Checks and downloads handle rejected promises. Installation failures are
  // reported as events. Keep an error listener even between these operations.
  autoUpdater.on('error', () => {})
}
