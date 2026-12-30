// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  deviceFilePath, deviceFilePhaseEvent, deviceFilePlatform, deviceFileBatchEvent,
  type DeviceFilePhase, type DeviceFileRecovery, type DeviceFileRequest, type DeviceFileResult,
} from 'common/deviceFiles'
import { isMirrorMedia, mirrorMediaDirectory } from 'common/mirrorMedia'
import type { HdcTarget, ITarget, MirrorTarget } from 'common/types'
import { isDev } from 'share/common/util'
import { getUserDataPath, resolve } from 'share/main/lib/util'
import JsonFileStore from '../JsonFileStore'
import { waitForAndroidOperation } from './androidShell'
import {
  DeviceFileFailure, downloadDeviceFile, listDeviceFiles, mutateDeviceFile, uploadDeviceFile, validateDeviceFileRequest,
} from './deviceFileOperations'
import { withDeviceFileConnection } from './deviceFileTransport'
import { runDeviceFileBatch, saveName, type BatchRequest } from './deviceFileBatch'

interface ActiveRequest {
  controller: AbortController
  mirror?: { frame: Electron.WebFrameMain; current: () => boolean }
  phase?: DeviceFilePhase
  confirm?: () => void
  stopping?: boolean
  work: Promise<DeviceFileResult>
}

// Older file workspaces may still supply a raw HDC row without a platform.
type FileTarget = ITarget | (HdcTarget & { platform?: undefined })

export interface MirrorMediaSource {
  target: MirrorTarget
  guiSignal?: AbortSignal
  generation: number
  current: () => boolean
}

export function initDeviceFiles(contents: WebContents, find: (key: string) => FileTarget | undefined,
  refreshAndroidWorkspace?: (key: string) => Promise<void>,
  mediaSource?: (event: IpcMainInvokeEvent) => MirrorMediaSource | undefined) {
  const requests = new Map<string, ActiveRequest>()
  const recoveryStore = new JsonFileStore(getUserDataPath('data/device-file-recoveries.json'))
  // Until the first successful read this map contains only unsaved notices.
  let recoveries = new Map<string, DeviceFileRecovery>()
  let loaded = false
  function loadRecoveries() {
    if (loaded) return
    const saved = recoveryStore.getForUpdate('records')
    const merged = new Map<string, DeviceFileRecovery>()
    if (Array.isArray(saved)) {
      for (const item of saved) {
        if (!item || typeof item.id !== 'string' || typeof item.recoveryPath !== 'string') continue
        // Reserve the ID of an admitted transfer, even if its notice is still pending.
        if (recoveries.has(item.id) || requests.has(item.id)) item.id = randomUUID()
        merged.set(item.id, item)
      }
    }
    for (const [id, item] of recoveries) merged.set(id, item)
    recoveries = merged
    loaded = true
  }
  function visibleRecoveries() {
    try { loadRecoveries() } catch { /* Pending notices remain visible while the file is unreadable. */ }
    return recoveries
  }
  function saveRecoveries(dismiss?: string) {
    loadRecoveries()
    if (dismiss !== undefined && !recoveries.has(dismiss)) return
    recoveryStore.set('records', [...recoveries.values()].filter(item => item.id !== dismiss))
    if (dismiss !== undefined) recoveries.delete(dismiss)
  }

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
    if (!request) return
    request.stopping = true
    if (request.phase !== 'committing') request.controller.abort()
  }
  function recover(target: ITarget, id: string, result: Extract<DeviceFileResult, { status: 'error' }>) {
    if (!result.recoveryPath) return
    const recovery = { ...result, id, deviceLabel: target.name || target.key, deviceKey: target.key, recoveryPath: result.recoveryPath }
    recoveries.set(id, recovery)
    try { saveRecoveries() }
    catch (error) { console.error('Could not persist device file recovery', error) }
    try {
      if (!contents.isDestroyed() && contents.mainFrame.url === url) contents.mainFrame.send('deviceFileRecovery', recovery)
    } catch { /* Reloaded documents read the saved record on mount. */ }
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

  ipcMain.handle('listDeviceFileRecoveries', event => {
    authorize(event)
    return [...visibleRecoveries().values()]
  })
  ipcMain.handle('dismissDeviceFileRecovery', (event, id: unknown) => {
    authorize(event)
    if (typeof id === 'string') saveRecoveries(id)
  })
  ipcMain.handle('cancelDeviceFiles', (event, id: unknown) => {
    authorize(event)
    const request = typeof id === 'string' ? requests.get(id) : undefined
    if (!request?.mirror) cancel(request)
  })
  ipcMain.handle('confirmDeviceFileBatch', (event, id: unknown) => {
    authorize(event)
    const request = typeof id === 'string' ? requests.get(id) : undefined
    if (!request?.mirror) request?.confirm?.()
  })
  ipcMain.handle('runDeviceFiles', (event, key: unknown, input: unknown, id: unknown, generation: unknown, dropped?: unknown) => {
    authorize(event)
    return start(event, key, input, id, generation, dropped)
  })
  function ownedMedia(event: IpcMainInvokeEvent, id: unknown) {
    const request = typeof id === 'string' ? requests.get(id) : undefined
    if (request?.mirror && request.mirror.frame === event.senderFrame && event.senderFrame === event.sender.mainFrame)
      return request
  }
  ipcMain.handle('cancelMirrorMedia', (event, id: unknown) => cancel(ownedMedia(event, id)))
  ipcMain.handle('confirmMirrorMedia', (event, id: unknown) => ownedMedia(event, id)?.confirm?.())
  ipcMain.handle('runMirrorMedia', (event, id: unknown, files: unknown): DeviceFileResult | Promise<DeviceFileResult> => {
    const { sender, senderFrame } = event
    if (!senderFrame || sender === contents || senderFrame !== sender.mainFrame ||
        !Array.isArray(files) || !files.length || !files.every(file => typeof file === 'string' &&
          isAbsolute(file) && isMirrorMedia(basename(file)))) return { status: 'error', error: 'invalid' }
    let source: MirrorMediaSource | undefined
    try { source = mediaSource?.(event) } catch { /* Retired or unsupported mirror. */ }
    const platform = source?.target.platform
    if (!source || (platform !== 'android' && platform !== 'harmony') || !Number.isSafeInteger(source.generation) ||
        source.generation < 1 || senderFrame.url !== url + '?page=' + (platform === 'android' ? 'native-mirror' : 'screencast') ||
        !source.current()) return { status: 'error', error: 'unavailable' }
    return start(event, source.target.key, { op: 'batchUpload', path: mirrorMediaDirectory(platform) },
      id, source.generation, files, source)
  })

  async function start(event: IpcMainInvokeEvent, key: unknown, input: unknown, id: unknown,
    generation: unknown, dropped: unknown, source?: MirrorMediaSource): Promise<DeviceFileResult> {
    if (typeof key !== 'string' || typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || requests.has(id) || visibleRecoveries().has(id)) {
      return { status: 'error', error: 'invalid' }
    }
    const selected = find(key)
    const target: ITarget | undefined = selected && (selected.platform === undefined
      ? { ...selected, platform: 'harmony' } : selected)
    const platform = target?.platform
    if (disposed || !target || (platform !== 'android' && platform !== 'harmony') ||
        (platform === 'harmony' && generation !== target.connectionGeneration) ||
        (source && (target.key !== key || target.ambiguousIdentity || target.platform !== source.target.platform ||
          target.connectionId !== source.target.connectionId || target.androidAttachment !== source.target.androidAttachment)) ||
        (target.state && target.state !== 'ready')) return { status: 'error', error: 'unavailable' }
    if (activeDevices.has(key) || requests.size >= 16) return { status: 'error', error: 'busy' }
    const { sender, senderFrame: frame } = event
    if (!frame) return { status: 'error', error: 'unavailable' }
    const documentUrl = frame.url
    let retired = false
    const currentDocument = () => !retired && !sender.isDestroyed() && frame === sender.mainFrame && frame.url === documentUrl
    // Preserve the same numbered heading users see on identically named panes.
    const selectedTarget = { ...target, name: source?.target.mirrorHeading.name || target.name }
    activeDevices.add(key)
    const request: ActiveRequest = {
      controller: new AbortController(),
      mirror: source && { frame, current: () => currentDocument() && source.current() },
      work: Promise.resolve().then(() => run(selectedTarget, input, generation, request, dropped, (channel, update) => {
        try {
          if (currentDocument()) {
            frame.send(channel, id, update)
            return
          }
        } catch { /* Navigation can invalidate the frame during a send. */ }
        cancel(request)
      })),
    }
    requests.set(id, request)
    const retire = () => { retired = true; cancel(request) }
    const navigate = (details: { isMainFrame: boolean; isSameDocument: boolean }) => {
      if (details.isMainFrame && !details.isSameDocument) retire()
    }
    if (source) {
      source.guiSignal?.addEventListener('abort', retire, { once: true })
      sender.on('did-start-navigation', navigate)
      sender.on('render-process-gone', retire)
      sender.on('destroyed', retire)
    }
    try {
      const result = await request.work
      if (result.status === 'error') recover(target, id, result)
      return result
    }
    finally {
      if (source) {
        source.guiSignal?.removeEventListener('abort', retire)
        sender.off('did-start-navigation', navigate)
        sender.off('render-process-gone', retire)
        sender.off('destroyed', retire)
      }
      requests.delete(id)
      activeDevices.delete(key)
    }
  }

  function pickLocalFiles(request: Extract<DeviceFileRequest, { op: 'upload' | 'download' }> | BatchRequest, session: AbortSignal) {
    return waitForAndroidOperation(session, async () => {
      if (pickerOpen) throw new DeviceFileFailure('busy')
      const win = BrowserWindow.fromWebContents(contents)
      if (!win) throw new DeviceFileFailure('unavailable')
      pickerOpen = true
      try {
        if (request.op !== 'download') {
          const choice = await dialog.showOpenDialog(win, {
            properties: request.op === 'batchDownload' ? ['openDirectory'] :
              request.op === 'batchUpload' ? ['openFile', 'multiSelections'] : ['openFile'],
          })
          return choice.canceled ? undefined : choice.filePaths
        }
        const choice = await dialog.showSaveDialog(win, { defaultPath: saveName(request.name) })
        return choice.canceled || !choice.filePath ? undefined : [choice.filePath]
      } finally {
        // The native modal can outlive a disconnected or abandoned request.
        pickerOpen = false
      }
    })
  }

  async function run(target: ITarget, input: unknown, generation: unknown, active: ActiveRequest, dropped: unknown,
    notify: (channel: string, update: unknown) => void): Promise<DeviceFileResult> {
    const cancelled = active.controller.signal
    const setPhase = (phase: DeviceFilePhase) => {
      active.phase = phase
      notify(deviceFilePhaseEvent, phase)
    }
    let deadline: AbortSignal | undefined
    let connectionSignal: AbortSignal | undefined
    try {
      cancelled.throwIfAborted()
      const request = validateDeviceFileRequest(input)
      if (dropped !== undefined && (request.op !== 'batchUpload' || !Array.isArray(dropped) ||
          !dropped.length || !dropped.every(file => typeof file === 'string'))) throw new DeviceFileFailure('invalid')
      // HDC binds the discovery generation. Android binds the live ADB
      // connection that returned this listing, before any native picker opens.
      let route = target
      if (target.platform === 'android') {
        if (request.op === 'list') {
          await refreshAndroidWorkspace?.(target.key)
          route = { ...target, connectionGeneration: undefined }
        } else {
          if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1)
            throw new DeviceFileFailure('unavailable')
          route = { ...target, connectionGeneration: generation }
        }
      }
      return await withDeviceFileConnection<DeviceFileResult>(route, cancelled, async connection => {
        connectionSignal = connection.signal
        if (active.mirror && target.platform === 'android' && connection.generation !== generation)
          throw new DeviceFileFailure('unavailable')
        const session = AbortSignal.any([cancelled, connection.signal])
        session.throwIfAborted()
        const current = () => {
          const live = find(target.key)
          return !!live && live.connectionGeneration === target.connectionGeneration &&
            live.connectionId === target.connectionId && deviceFilePlatform(live.platform) === target.platform &&
            (!active.mirror || (!live.ambiguousIdentity && active.mirror.current() &&
              (live.platform !== 'android' || live.androidAttachment === target.androidAttachment))) &&
            (!live.state || live.state === 'ready')
        }
        if (request.op === 'batchUpload' || request.op === 'batchDownload') {
          const paths = Array.isArray(dropped) ? dropped : await pickLocalFiles(request, session)
          session.throwIfAborted()
          if (!paths?.length) return { status: 'cancelled' }
          if (!current()) throw new DeviceFileFailure('unavailable')
          return runDeviceFileBatch(request, paths, {
            target, connection, signal: session, current, stopping: () => !!active.stopping, media: !!active.mirror,
            async confirm(batch) {
              const ready = Promise.withResolvers<void>()
              active.confirm = () => {
                if (active.mirror && !current()) ready.reject(new DeviceFileFailure('unavailable'))
                else ready.resolve()
              }
              try {
                notify(deviceFileBatchEvent, { stage: 'confirm', batch })
                await waitForAndroidOperation(session, () => ready.promise)
              } finally { active.confirm = undefined }
            },
            update(progress) {
              active.phase = progress.item.status === 'committing' ? 'committing' : 'transfer'
              notify(deviceFileBatchEvent, progress)
            },
            recover: error => recover(target, randomUUID(), error),
          })
        }
        let local: string | undefined
        if (request.op === 'upload' || request.op === 'download') {
          local = (await pickLocalFiles(request, session))?.[0]
          session.throwIfAborted()
          if (!local) return { status: 'cancelled' }
        }
        if (!current()) throw new DeviceFileFailure('unavailable')
        const timeout = local ? 600000 : request.op === 'rename' ? 120000 : 15000
        deadline = AbortSignal.timeout(timeout)
        const signal = AbortSignal.any([session, deadline])
        const backend = connection.backend({ signal, deadline: Date.now() + timeout })
        const beginCommit = () => {
          signal.throwIfAborted()
          if (!current()) throw new DeviceFileFailure('unavailable')
          setPhase('committing')
        }
        if (local) setPhase('transfer')
        switch (request.op) {
          case 'list':
            return { status: 'listed', entries: await listDeviceFiles(backend, request.path),
              connectionGeneration: connection.generation ?? target.connectionGeneration }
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
