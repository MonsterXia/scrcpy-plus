import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import { UUID, type UpdateFileInfo } from 'builder-util-runtime'
import { appId } from '../../../package.json'

type InstallScope = 'allusers' | 'currentuser'

// Use the same GUID namespace and registry view as the assisted x64 NSIS installer.
const nsisGuid = UUID.v5(appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'))
const lookupMachineInstall = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$base = [Microsoft.Win32.RegistryKey]::OpenBaseKey('LocalMachine', 'Registry64')
$key = $base.OpenSubKey($env:SCRCPY_PLUS_NSIS_KEY)
if ($null -ne $key) { [Console]::Write($key.GetValue('InstallLocation', '')) }
`

async function installationScope(): Promise<InstallScope | undefined> {
  const systemRoot = process.env.SystemRoot
  if (!systemRoot) throw new Error('Windows system directory is unavailable')
  const powershell = path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const registered = (await new Promise<string>((resolve, reject) => {
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', lookupMachineInstall], {
      env: { ...process.env, SCRCPY_PLUS_NSIS_KEY: `Software\\${nsisGuid}` }, windowsHide: true, timeout: 10000,
    }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })).trim()
  if (!registered) return
  // The registry and process can refer to the same directory via different
  // paths, such as an 8.3 name or a junction.
  const machine = await realpath(registered).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
  })
  if (!machine) return 'currentuser'
  const current = await realpath(path.win32.dirname(process.execPath))
  return path.win32.resolve(machine).toLowerCase() === path.win32.resolve(current).toLowerCase()
    ? 'allusers' : 'currentuser'
}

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

async function launchVerifiedInstaller(file: string, info: UpdateFileInfo, scope?: InstallScope) {
  const hash = createHash('sha512')
  for await (const block of createReadStream(file)) hash.update(block)
  if (hash.digest('base64') !== info.sha512) throw new Error('Update installer checksum mismatch')
  const cwd = path.dirname(file)
  const args = ['--updated', '/S', '--force-run']
  if (scope) args.push(`/${scope}`)
  if (scope !== 'allusers') {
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
  // An assisted installer can request UAC internally for an existing all-users
  // installation even when the release metadata does not request elevation.
  const scope = info.isAdminRightsRequired ? 'allusers' : await installationScope()

  return new Promise<void>((resolve, reject) => {
    let launching = false
    const install = (event: Electron.Event) => {
      // Existing shutdown handlers run first. NSIS may terminate the old
      // process if it is still running by the time installation starts.
      if (event.defaultPrevented) return
      event.preventDefault()
      if (launching) return
      launching = true
      void launchVerifiedInstaller(file, info, scope).then(() => {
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
