// SPDX-License-Identifier: MIT
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { ITarget, MirrorSession, MirrorTarget, ScreencastState, ScreencastTarget } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { create, getWin, loadPage, type MirrorWindow } from 'share/main/lib/window'
import type { AutomationWindowHooks, AutomationWindowObserver } from '../automation/windowHooks'
import { closeCaptureWindow, registerCaptureWindow, setCaptureServerPort } from '../lib/hdc/captureSessions'
import { getScreencastStore } from '../lib/store'
import { closingForUpdate } from '../lib/updateQuit'
import { createMirrorTarget } from './mirrorTitle'
import { fitScreencast, restoreScreencastBounds } from './screencastBounds'

interface Screencast {
  window: MirrorWindow
  document: WebContents
  target: MirrorTarget
  documentGeneration: number
  ready: boolean
  state: ScreencastState | 'stopping'
  observer?: AutomationWindowObserver
}

const devices = new Map<string, Screencast>()
let observe: AutomationWindowHooks | undefined
let ipcReady = false

export function setAutomationHooks(hooks: AutomationWindowHooks) {
  observe = hooks
}

export function hasWindows() {
  return devices.size > 0
}

function findDocument(document: WebContents) {
  for (const entry of devices.values()) {
    if (entry.document === document) return entry
  }
}

export function isCaptureDocument(document: WebContents) {
  return !!findDocument(document)
}

function sender(event: IpcMainInvokeEvent) {
  const entry = findDocument(event.sender)
  if (!entry || event.senderFrame !== entry.document.mainFrame) throw new Error('Invalid capture document')
  return entry
}

function activeDocument(event: IpcMainInvokeEvent) {
  const entry = sender(event)
  if (!entry.ready || !event.senderFrame || entry.document.isDestroyed()) throw new Error('Invalid capture document')
  return entry
}

function retireDocument(entry: Screencast, state: Screencast['state']) {
  entry.ready = false
  entry.documentGeneration++
  entry.state = state
}

function registerIpc() {
  const store = getScreencastStore()
  handleEvent('getScreencastStore', key => store.get(key))
  handleEvent('setScreencastStore', (key, value) => store.set(key, value))
  ipcMain.handle('getScreencastTarget', (event): ScreencastTarget => {
    const entry = activeDocument(event)
    return { ...entry.target, documentGeneration: entry.documentGeneration }
  })
  ipcMain.handle('reportScreencastState', (event, generation: unknown, state: unknown) => {
    const entry = activeDocument(event)
    if (generation !== entry.documentGeneration) throw new Error('Invalid capture document generation')
    if (state !== 'starting' && state !== 'running' && state !== 'error') throw new Error('Invalid screencast state')
    entry.state = state
  })
  ipcMain.handle('fitScreencast', (event, width, height, inset) => fitScreencast(sender(event).window, width, height, inset))
  ipcMain.handle('closeScreencast', event => sender(event).window.close())
  ipcMain.handle('setScreencastAlwaysOnTop', (event, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid always-on-top value')
    sender(event).window.setAlwaysOnTop(enabled)
  })
  ipcReady = true
}

function liveWindows() {
  return Array.from(devices.values()).filter(entry => !entry.window.isDestroyed())
}

export function getWindows() {
  return liveWindows().map(entry => entry.window)
}

export function getSources() {
  return liveWindows().map(({ window, target, observer }) => ({
    window, deviceKey: target.key, heading: target.mirrorHeading,
    platform: 'harmony' as const, claimGui: () => observer?.guiOpened(false),
  }))
}

export function listSessions(): MirrorSession[] {
  return liveWindows().map(({ window, target, state }) => ({
    id: 'harmony:' + window.id, deviceKey: target.key, platform: 'harmony',
    name: target.name, brand: target.brand, state,
  }))
}

export function closeSession(id: string, force = false) {
  for (const entry of devices.values()) {
    if (id !== 'harmony:' + entry.window.id) continue
    if (force) entry.window.destroy()
    else entry.window.close()
    return true
  }
  return false
}

function focus({ window, observer }: Screencast) {
  if (window.focusMirrorTile) {
    observer?.guiOpened(false)
    return window.focusMirrorTile()
  }
  if (observer) observer.guiOpened()
  else window.focus()
}

export function showWin(target: ITarget, gui = true) {
  const current = devices.get(target.key)
  if (current) {
    if (!gui) return
    if (current.state === 'stopping') throw new Error('Screencast is stopping')
    if (current.state === 'error') {
      const { mirrorTitle, mirrorHeading } = current.target
      retireDocument(current, 'starting')
      current.target = { ...target, mirrorTitle, mirrorHeading }
      loadPage(current.window, { page: 'screencast' })
    }
    return focus(current)
  }
  if (!ipcReady) registerIpc()

  const details = createMirrorTarget(target, Array.from(devices.values(), entry => entry.target.mirrorTitle))
  const win = create({
    name: 'screencast-' + encodeURIComponent(target.key),
    width: 500, height: 640, minWidth: 320, minHeight: 320, detachable: true,
  })
  const document = win.mirrorView?.webContents ?? win.webContents
  const entry: Screencast = { window: win, document, target: details, documentGeneration: 1, ready: false, state: 'starting' }
  document.on('did-start-navigation', navigation => {
    if (entry.state !== 'stopping' && navigation.isMainFrame && !navigation.isSameDocument) retireDocument(entry, 'starting')
  })
  document.on('did-navigate', () => { entry.ready = entry.state !== 'stopping' })
  document.on('render-process-gone', () => {
    if (entry.state !== 'stopping') retireDocument(entry, 'error')
  })
  document.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (entry.state !== 'stopping' && isMainFrame && code !== -3) retireDocument(entry, 'error')
  })
  let release: (() => void) | undefined
  function detach() {
    release?.()
    release = undefined
  }
  win.on('close', event => {
    if (!closingForUpdate && entry.observer?.closeRequested()) {
      event.preventDefault()
      return
    }
    detach()
    win.destroy()
  })
  win.on('closed', () => {
    detach()
    devices.delete(details.key)
    if (entry.observer?.closed() ?? true) getWin('main')?.show()
  })

  devices.set(details.key, entry)
  try {
    release = registerCaptureWindow(document, () => entry.ready ? entry.target : undefined)
    entry.observer = observe?.({
      target: { ...target, platform: 'harmony' }, window: win, contents: document, gui,
      async close() {
        retireDocument(entry, 'stopping')
        try {
          await closeCaptureWindow(document)
        } catch (error) {
          retireDocument(entry, 'error')
          throw error
        }
        if (!win.isDestroyed()) win.destroy()
      },
    })
    restoreScreencastBounds(win)
    loadPage(win, { page: 'screencast' })
  } catch (error) {
    win.destroy()
    throw error
  }
}

export function closeWin() {
  for (const entry of devices.values()) entry.window.close()
}

export function dispose() {
  for (const entry of devices.values()) entry.window.destroy()
}

export function changeServer(port: number) {
  dispose()
  setCaptureServerPort(port)
}
