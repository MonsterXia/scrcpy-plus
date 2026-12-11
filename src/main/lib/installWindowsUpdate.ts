import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import type { UpdateFileInfo } from 'builder-util-runtime'

function launch(file: string, args: string[], cwd: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

function launchElevated(file: string, args: string[], cwd: string) {
  return new Promise<void>((resolve, reject) => {
    const helper = spawn(path.join(process.resourcesPath, 'elevate.exe'), [file, ...args], {
      cwd, windowsHide: true, stdio: 'ignore',
    })
    helper.once('error', reject)
    // Without -w, elevate.exe returns ShellExecuteEx's launch result as soon
    // as the user responds to UAC. It does not wait for NSIS to finish.
    helper.once('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`Update installer elevation failed (${code ?? signal})`))
    })
  })
}

async function launchVerifiedInstaller(file: string, info: UpdateFileInfo) {
  const hash = createHash('sha512')
  for await (const block of createReadStream(file)) hash.update(block)
  if (hash.digest('base64') !== info.sha512) throw new Error('Update installer checksum mismatch')
  const cwd = path.dirname(file)
  const args = ['--updated', '/S', '--force-run']
  if (!info.isAdminRightsRequired) {
    try {
      await launch(file, args, cwd)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EACCES' && code !== 'UNKNOWN') throw error
    }
  }
  await launchElevated(file, args, cwd)
}

export async function installWindowsUpdate(file: string, info: UpdateFileInfo) {
  // Keep the current workspace open if the updater cache was already cleared.
  const cached = await stat(file)
  if (!cached.isFile() || cached.size !== info.size) throw new Error('Update installer is missing or incomplete')

  return new Promise<void>((resolve, reject) => {
    let launching = false
    const install = (event: Electron.Event) => {
      // Existing shutdown handlers run first. NSIS may terminate the old
      // process if it is still running by the time installation starts.
      if (event.defaultPrevented) return
      event.preventDefault()
      if (launching) return
      launching = true
      void launchVerifiedInstaller(file, info).then(() => {
        app.removeListener('will-quit', install)
        setImmediate(() => app.quit())
        resolve()
      }, error => {
        app.removeListener('will-quit', install)
        // The workspace and its services are already closed. Restart the
        // current version after the user dismisses the update error.
        app.relaunch()
        app.once('window-all-closed', () => app.quit())
        reject(error)
      })
    }
    app.on('will-quit', install)
    app.quit()
  })
}
