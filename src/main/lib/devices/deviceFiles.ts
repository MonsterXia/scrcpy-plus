// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import type { DeviceFileResult } from 'common/deviceFiles'
import { deviceFilePath } from 'common/deviceFiles'
import type { ITarget } from 'common/types'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { waitForAndroidOperation } from './androidShell'
import {
  DeviceFileFailure, downloadDeviceFile, listDeviceFiles, mutateDeviceFile, uploadDeviceFile, validateDeviceFileRequest,
} from './deviceFileOperations'
import { withDeviceFileConnection } from './deviceFileTransport'

function saveName(name: string) {
  if (process.platform !== 'win32') return name
  const safe = name.replace(/[<>:"\\|?*]/g, '_').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(safe) ? '_' + safe : safe || 'download'
}

export function initDeviceFiles(contents: WebContents, find: (key: string) => ITarget | undefined) {
  const requests = new Map<string, { controller: AbortController; work: Promise<DeviceFileResult> }>()
  const activeDevices = new Set<string>()
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  let disposed = false
  function authorize(event: IpcMainInvokeEvent) {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame || event.senderFrame?.url !== url) {
      throw new Error('File workspace unavailable')
    }
  }
  function cancelAll() {
    for (const { controller } of requests.values()) controller.abort()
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
    if (typeof id === 'string') requests.get(id)?.controller.abort()
  })
  ipcMain.handle('runDeviceFiles', async (event, key: unknown, input: unknown, id: unknown): Promise<DeviceFileResult> => {
    authorize(event)
    if (typeof key !== 'string' || typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || requests.has(id)) {
      return { status: 'error', error: 'invalid' }
    }
    const target = find(key)
    if (disposed || !target || (target.platform !== 'android' && target.platform !== 'harmony') ||
        (target.state && target.state !== 'ready')) return { status: 'error', error: 'unavailable' }
    if (activeDevices.has(key) || requests.size >= 16) return { status: 'error', error: 'busy' }
    const controller = new AbortController()
    activeDevices.add(key)
    const work = run(target, input, controller.signal)
    requests.set(id, { controller, work })
    try { return await work }
    finally { requests.delete(id); activeDevices.delete(key) }
  })

  async function run(target: ITarget, input: unknown, cancelled: AbortSignal): Promise<DeviceFileResult> {
    let deadline: AbortSignal | undefined
    let connectionSignal: AbortSignal | undefined
    try {
      const request = validateDeviceFileRequest(input)
      return await withDeviceFileConnection<DeviceFileResult>(target, cancelled, async connection => {
        connectionSignal = connection.signal
        const session = AbortSignal.any([cancelled, connection.signal])
        session.throwIfAborted()
        let local: string | undefined
        if (request.op === 'upload' || request.op === 'download') {
          const win = BrowserWindow.fromWebContents(contents)
          if (!win) throw new DeviceFileFailure('unavailable')
          if (request.op === 'upload') {
            const choice = await waitForAndroidOperation(session, () => dialog.showOpenDialog(win, { properties: ['openFile'] }))
            if (!choice.canceled) local = choice.filePaths[0]
          } else {
            const choice = await waitForAndroidOperation(session, () => dialog.showSaveDialog(win, { defaultPath: saveName(request.name) }))
            if (!choice.canceled) local = choice.filePath
          }
          session.throwIfAborted()
          if (!local) return { status: 'cancelled' }
        }
        const current = find(target.key)
        if (current?.platform !== target.platform || (current?.state && current.state !== 'ready')) {
          throw new DeviceFileFailure('unavailable')
        }
        const timeout = local ? 600000 : request.op === 'rename' ? 120000 : 15000
        deadline = AbortSignal.timeout(timeout)
        const signal = AbortSignal.any([session, deadline])
        const backend = connection.backend({ signal, deadline: Date.now() + timeout })
        switch (request.op) {
          case 'list':
            return { status: 'listed', entries: await listDeviceFiles(backend, request.path) }
          case 'upload':
            await uploadDeviceFile(backend, request.path, local!)
            break
          case 'download':
            await downloadDeviceFile(backend, deviceFilePath(request.path, request.name), local!)
            break
          default:
            await mutateDeviceFile(backend, request)
        }
        return { status: 'done' }
      })
    } catch (error) {
      if (error instanceof DeviceFileFailure && error.recoveryPath) {
        return { status: 'error', error: error.code, recoveryPath: error.recoveryPath }
      }
      if (cancelled.aborted) return { status: 'cancelled' }
      if (connectionSignal?.aborted) return { status: 'error', error: 'unavailable' }
      if (deadline?.aborted) return { status: 'error', error: 'timeout' }
      return { status: 'error', error: error instanceof DeviceFileFailure ? error.code : 'failed' }
    }
  }

  return dispose
}
