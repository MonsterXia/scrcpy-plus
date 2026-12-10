// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import {
  deviceFilePath, deviceFilePhaseEvent, deviceFilePlatform,
  type DeviceFilePhase, type DeviceFileRequest, type DeviceFileResult,
} from 'common/deviceFiles'
import type { ITarget } from 'common/types'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { waitForAndroidOperation } from './androidShell'
import {
  DeviceFileFailure, downloadDeviceFile, listDeviceFiles, mutateDeviceFile, uploadDeviceFile, validateDeviceFileRequest,
} from './deviceFileOperations'
import { withDeviceFileConnection } from './deviceFileTransport'

interface ActiveRequest {
  controller: AbortController
  phase?: DeviceFilePhase
  work: Promise<DeviceFileResult>
}

function saveName(name: string) {
  if (process.platform !== 'win32') return name
  const safe = name.replace(/[<>:"\\|?*]/g, '_').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(safe) ? '_' + safe : safe || 'download'
}

export function initDeviceFiles(contents: WebContents, find: (key: string) => ITarget | undefined) {
  const requests = new Map<string, ActiveRequest>()
  const activeDevices = new Set<string>()
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  let disposed = false
  let pickerOpen = false
  function authorize(event: IpcMainInvokeEvent) {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame || event.senderFrame?.url !== url) {
      throw new Error('File workspace unavailable')
    }
  }
  function cancel(request: ActiveRequest | undefined) {
    if (request && request.phase !== 'committing') request.controller.abort()
  }
  function cancelAll() {
    for (const request of requests.values()) cancel(request)
  }
  async function dispose() {
    disposed = true
    cancelAll()
    await Promise.allSettled([...requests.values()].map(({ work }) => work))
  }
  contents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) cancelAll() })
  contents.on('render-process-gone', cancelAll)
  contents.once('destroyed', () => { void dispose() })

  ipcMain.handle('cancelDeviceFiles', (event, id: unknown) => {
    authorize(event)
    if (typeof id === 'string') cancel(requests.get(id))
  })
  ipcMain.handle('runDeviceFiles', async (event, key: unknown, input: unknown, id: unknown): Promise<DeviceFileResult> => {
    authorize(event)
    if (typeof key !== 'string' || typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || requests.has(id)) {
      return { status: 'error', error: 'invalid' }
    }
    const target = find(key)
    const platform = deviceFilePlatform(target?.platform)
    if (disposed || !target || (platform !== 'android' && platform !== 'harmony') ||
        (target.state && target.state !== 'ready')) return { status: 'error', error: 'unavailable' }
    if (activeDevices.has(key) || requests.size >= 16) return { status: 'error', error: 'busy' }
    activeDevices.add(key)
    const request: ActiveRequest = {
      controller: new AbortController(),
      work: Promise.resolve().then(() => run({ ...target, platform }, input, request, phase => {
        if (contents.isDestroyed()) return
        const frame = event.senderFrame
        if (frame && frame === contents.mainFrame && frame.url === url) frame.send(deviceFilePhaseEvent, id, phase)
      })),
    }
    requests.set(id, request)
    try { return await request.work }
    finally { requests.delete(id); activeDevices.delete(key) }
  })

  function pickLocalFile(request: Extract<DeviceFileRequest, { op: 'upload' | 'download' }>, session: AbortSignal) {
    return waitForAndroidOperation(session, async () => {
      if (pickerOpen) throw new DeviceFileFailure('busy')
      const win = BrowserWindow.fromWebContents(contents)
      if (!win) throw new DeviceFileFailure('unavailable')
      pickerOpen = true
      try {
        if (request.op === 'upload') {
          const choice = await dialog.showOpenDialog(win, { properties: ['openFile'] })
          return choice.canceled ? undefined : choice.filePaths[0]
        }
        const choice = await dialog.showSaveDialog(win, { defaultPath: saveName(request.name) })
        return choice.canceled ? undefined : choice.filePath
      } finally {
        // The native modal can outlive a disconnected or abandoned request.
        pickerOpen = false
      }
    })
  }

  async function run(target: ITarget, input: unknown, active: ActiveRequest,
    notifyPhase: (phase: DeviceFilePhase) => void): Promise<DeviceFileResult> {
    const cancelled = active.controller.signal
    const setPhase = (phase: DeviceFilePhase) => {
      active.phase = phase
      notifyPhase(phase)
    }
    let deadline: AbortSignal | undefined
    let connectionSignal: AbortSignal | undefined
    try {
      cancelled.throwIfAborted()
      const request = validateDeviceFileRequest(input)
      return await withDeviceFileConnection<DeviceFileResult>(target, cancelled, async connection => {
        connectionSignal = connection.signal
        const session = AbortSignal.any([cancelled, connection.signal])
        session.throwIfAborted()
        let local: string | undefined
        if (request.op === 'upload' || request.op === 'download') {
          local = await pickLocalFile(request, session)
          session.throwIfAborted()
          if (!local) return { status: 'cancelled' }
        }
        const current = find(target.key)
        if (!current || deviceFilePlatform(current.platform) !== target.platform || (current.state && current.state !== 'ready')) {
          throw new DeviceFileFailure('unavailable')
        }
        const timeout = local ? 600000 : request.op === 'rename' ? 120000 : 15000
        deadline = AbortSignal.timeout(timeout)
        const signal = AbortSignal.any([session, deadline])
        const backend = connection.backend({ signal, deadline: Date.now() + timeout })
        const beginCommit = () => {
          signal.throwIfAborted()
          setPhase('committing')
        }
        if (local) setPhase('transfer')
        switch (request.op) {
          case 'list':
            return { status: 'listed', entries: await listDeviceFiles(backend, request.path) }
          case 'upload':
            await uploadDeviceFile(backend, request.path, local!, beginCommit)
            break
          case 'download':
            await downloadDeviceFile(backend, deviceFilePath(request.path, request.name), local!, beginCommit)
            break
          default:
            await mutateDeviceFile(backend, request, beginCommit)
        }
        return { status: 'done' }
      })
    } catch (error) {
      if (error instanceof DeviceFileFailure && error.recoveryPath) {
        return { status: 'error', error: error.code, recoveryPath: error.recoveryPath }
      }
      if (active.phase !== 'committing') {
        if (cancelled.aborted) return { status: 'cancelled' }
        if (connectionSignal?.aborted) return { status: 'error', error: 'unavailable' }
        if (deadline?.aborted) return { status: 'error', error: 'timeout' }
      }
      return { status: 'error', error: error instanceof DeviceFileFailure ? error.code : 'failed' }
    }
  }

  return dispose
}
