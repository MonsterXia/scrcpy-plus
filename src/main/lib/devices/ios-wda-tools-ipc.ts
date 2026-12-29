import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import type { ITarget } from 'common/types'
import type { IosWdaPanel } from 'common/iosWdaTools'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { getWin } from 'share/main/lib/window'
import { writeFileAtomically } from 'share/main/lib/writeFileAtomically'
import { nativeMirrors } from '../../window/nativeMirror'
import { pngSize } from './ios-wda'
import { isCurrentIos } from './ios-usbmux'

function cancelOnDocumentEnd(sender: WebContents, controller: AbortController) {
  const cancel = () => controller.abort()
  const navigate = (details: Electron.WebContentsDidStartNavigationEventParams) => {
    if (details.isMainFrame && !details.isSameDocument) cancel()
  }
  sender.on('did-start-navigation', navigate)
  sender.once('destroyed', cancel)
  sender.once('render-process-gone', cancel)
  return () => {
    sender.removeListener('did-start-navigation', navigate)
    sender.removeListener('destroyed', cancel)
    sender.removeListener('render-process-gone', cancel)
  }
}

export function initIosWdaTools(find: (key: string) => ITarget | undefined) {
  const calls = new Map<string, { key: string; controller: AbortController }>()
  let saving: { id: string; controller: AbortController } | undefined
  const mainUrl = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  function checkOwner(event: IpcMainInvokeEvent) {
    if (event.sender !== getWin('main')?.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== mainUrl) {
      throw Error('iOS tool window unavailable')
    }
  }
  ipcMain.handle('ios:wdaSnapshot', async (event, key: string, panel: IosWdaPanel, requestId: string, generation?: number) => {
    checkOwner(event)
    const target = typeof key === 'string' && find(key)
    if (!target || (panel !== 'layout' && panel !== 'screenshot') ||
        target.platform !== 'ios' || target.transport !== 'usb' || target.state !== 'ready' ||
        typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestId) || calls.has(requestId) || calls.size >= 4) {
      throw Error('Invalid iOS snapshot request')
    }
    const controller = new AbortController()
    calls.set(requestId, { key, controller })
    const cleanup = cancelOnDocumentEnd(event.sender, controller)
    try {
      const checkConnection = async (expected: number) => {
        if (!Number.isSafeInteger(expected) || expected !== target.connectionGeneration ||
            !await isCurrentIos(key, expected) || find(key)?.connectionGeneration !== expected) {
          throw Error('iPhone connection changed')
        }
        controller.signal.throwIfAborted()
      }
      if (generation !== undefined) await checkConnection(generation)
      const snapshot = await nativeMirrors.iosWorkspaceSnapshot(target, panel, controller.signal, panel === 'layout')
      if (generation !== undefined) await checkConnection(generation)
      return snapshot
    } finally {
      calls.delete(requestId)
      cleanup()
    }
  })
  ipcMain.handle('ios:cancelWdaSnapshot', (event, requestId: string) => {
    checkOwner(event)
    calls.get(requestId)?.controller.abort()
    if (saving?.id === requestId) saving.controller.abort()
  })
  ipcMain.handle('ios:saveWdaScreenshot', async (event, png: string, id: string, variant?: 'annotated' | 'scroll') => {
    checkOwner(event)
    if ((variant !== undefined && variant !== 'annotated' && variant !== 'scroll') || saving || typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) || calls.has(id) ||
        typeof png !== 'string' || png.length > 44 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(png)) {
      throw Error('Invalid iOS screenshot save request')
    }
    const bytes = Buffer.from(png, 'base64')
    pngSize(bytes)
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw Error('iOS tool window unavailable')
    const controller = new AbortController()
    const { signal } = controller
    const cleanup = cancelOnDocumentEnd(event.sender, controller)
    saving = { id, controller }
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        defaultPath: variant ? `screenshot-${variant}.png` : 'screenshot.png',
        properties: ['showOverwriteConfirmation'],
        filters: [{ name: 'PNG', extensions: ['png'] }],
      })
      if (canceled || !filePath || signal.aborted) return false
      await writeFileAtomically(filePath, bytes, signal)
      return true
    } finally {
      saving = undefined
      cleanup()
    }
  })
  return (targets: ITarget[]) => {
    const ready = new Set(targets.filter(target => target.transport === 'usb' && target.state === 'ready').map(target => target.key))
    for (const { key, controller } of calls.values()) if (!ready.has(key)) controller.abort()
  }
}
