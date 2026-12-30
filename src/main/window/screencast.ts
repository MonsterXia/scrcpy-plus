// SPDX-License-Identifier: MIT
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { DiagnosticStep, HarmonyTarget, IpcHarmonyQuality, ITarget, MirrorSession, MirrorTarget, ScreencastState, ScreencastTarget } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { create, getWin, loadPage, type MirrorWindow } from 'share/main/lib/window'
import type { AutomationWindowHooks, AutomationWindowObserver } from '../automation/windowHooks'
import { closeCaptureWindow, readCaptureEvidence, registerCaptureWindow, setCaptureServerPort } from '../lib/hdc/captureSessions'
import { captureTrace } from '../lib/hdc/captureTrace'
import { getScreencastStore } from '../lib/store'
import { closingForUpdate } from '../lib/updateQuit'
import { reportActions } from '../automation/reportActions'
import type { ReportSource } from './problemReport'
import { createMirrorTarget } from './mirrorTitle'
import { restoreHarmonyPin } from './mirrorPin'
import { canRememberMirrorPreference, readMirrorPreference, writeMirrorPreference } from './mirrorPreferences'
import { fitScreencast, restoreScreencastBounds } from './screencastBounds'

interface Screencast {
  window: MirrorWindow
  document: WebContents
  target: MirrorTarget<HarmonyTarget>
  documentGeneration: number
  ready: boolean
  state: ScreencastState | 'stopping'
  observer?: AutomationWindowObserver
  gui: boolean
  firstMirror?: {
    capture: NonNullable<ReturnType<typeof readCaptureEvidence>>
    generation: number
    operated?: boolean
    gesture?: { pending: number }
  }
  resuming?: boolean
  reconnect?: {
    expiry: ReturnType<typeof setTimeout>
    candidateGeneration?: number
  }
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

function activeDocument(event: IpcMainInvokeEvent, allowWaiting = false) {
  const entry = sender(event)
  if (!event.senderFrame || entry.document.isDestroyed() || (!entry.ready && !(allowWaiting && entry.reconnect))) {
    throw new Error('Invalid capture document')
  }
  return entry
}

export function reportSource(event: IpcMainInvokeEvent): ReportSource {
  const entry = activeDocument(event, true)
  const { target, documentGeneration } = entry
  return {
    guiSignal: entry.observer?.guiSignal,
    connected: () => (entry.observer?.hasGui?.() ?? entry.gui) && entry.ready && !entry.reconnect && entry.state === 'running' &&
      entry.documentGeneration === documentGeneration && entry.target === target,
    target,
  }
}

function retireDocument(entry: Screencast, state: Screencast['state']) {
  reportActions.stop(entry.document)
  entry.firstMirror = undefined
  entry.ready = false
  entry.documentGeneration++
  entry.state = state
}

// The renderer reports running only after drawing. Pair that report with
// the specific capture run, which can restart within the same document.
function notePaint(entry: Screencast) {
  const { connectionGeneration: generation, key, state } = entry.target
  if (state !== 'ready' || generation === undefined || !Number.isSafeInteger(generation) || generation <= 0) return
  const capture = readCaptureEvidence(entry.document, key, generation)
  if (capture?.received && !capture.failed && capture !== entry.firstMirror?.capture)
    entry.firstMirror = { capture, generation }
}

function activePaint(entry: Screencast) {
  const first = entry.firstMirror
  if (!first || entry.state !== 'running' || !entry.ready || entry.reconnect || entry.window.isDestroyed() ||
      !inUse(entry) || !(entry.observer?.hasGui?.() ?? entry.gui) || first.capture.failed ||
      readCaptureEvidence(entry.document, entry.target.key, first.generation) !== first.capture) return
  return first
}

export function firstMirrorInput(event: IpcMainInvokeEvent, phase?: 'down' | 'move' | 'up' | 'cancel') {
  const entry = findDocument(event.sender)
  if (!entry || entry.document.isDestroyed() || event.senderFrame !== entry.document.mainFrame) return
  const first = activePaint(entry)
  if (!first || first.operated) return
  // Count submitted contacts before dispatch. Missing acknowledgements
  // prevent a cleanup up from confirming a failed press or move.
  if (phase === 'down') first.gesture = { pending: 0 }
  const gesture = first.gesture
  if (phase === 'up' || phase === 'cancel') first.gesture = undefined
  if (phase && (!gesture || phase === 'cancel')) return
  if (gesture && (phase === 'down' || phase === 'move')) {
    gesture.pending++
    return () => { gesture.pending-- }
  }
  return () => {
    if (phase === 'up' && gesture?.pending) return
    if (activePaint(entry) === first) first.operated = true
  }
}

function registerIpc() {
  const store = getScreencastStore()
  handleEvent('getScreencastStore', key => store.get(key))
  handleEvent('setScreencastStore', (key, value) => store.set(key, value))
  ipcMain.handle('getScreencastTarget', (event): ScreencastTarget => {
    const entry = activeDocument(event, true)
    return { ...entry.target, state: entry.reconnect ? 'offline' : entry.target.state, documentGeneration: entry.documentGeneration }
  })
  ipcMain.handle('harmonyQuality', (event, generation: unknown, scale: unknown): Awaited<ReturnType<IpcHarmonyQuality>> => {
    const entry = activeDocument(event)
    if (generation !== entry.documentGeneration) throw new Error('Invalid capture document generation')
    if (scale !== undefined && scale !== null && scale !== 1 && scale !== 0.5) throw new Error('Invalid capture quality')
    // Older installations have one shared ratio. Keep it as a read-only
    // default for this page, including after a single-device reset.
    const legacy = store.get('scale')
    const fallback = typeof legacy === 'number' ? legacy : 1
    if (scale === undefined) {
      if (!canRememberMirrorPreference(entry.target)) return { scale: fallback, status: 'temporary' }
      const saved = readMirrorPreference(entry.target)
      return { scale: typeof saved === 'number' ? saved : fallback, status: 'saved' }
    }
    return { scale: scale ?? fallback, status: writeMirrorPreference(entry.target, scale) }
  })
  ipcMain.handle('reportScreencastState', (event, generation: unknown, state: unknown) => {
    const entry = activeDocument(event)
    if (generation !== entry.documentGeneration) throw new Error('Invalid capture document generation')
    if (state !== 'starting' && state !== 'running' && state !== 'error') throw new Error('Invalid screencast state')
    if (state === 'running') notePaint(entry)
    else {
      entry.firstMirror = undefined
      reportActions.stop(entry.document)
    }
    entry.state = state
    if (state === 'running' && entry.resuming) {
      entry.resuming = false
      captureTrace('resume.running')
    }
  })
  ipcMain.handle('fitScreencast', (event, width, height, inset) => fitScreencast(sender(event).window, width, height, inset))
  ipcMain.handle('closeScreencast', event => requestClose(sender(event)))
  ipcReady = true
}

function liveWindows() {
  return Array.from(devices.values()).filter(entry => !entry.window.isDestroyed())
}

function inUse(entry: Screencast) {
  return entry.state !== 'stopping' && entry.observer?.inUse?.() !== false
}

export function getWindows() {
  return liveWindows().filter(inUse).map(entry => entry.window)
}

export function getSources() {
  return liveWindows().filter(inUse).map(entry => ({
    window: entry.window, deviceKey: entry.target.key, heading: entry.target.mirrorHeading,
    live: () => entry.state === 'running' && !entry.reconnect,
    platform: 'harmony' as const, claimGui: () => entry.observer?.guiOpened(false),
  }))
}

export function diagnoseCapture(key: string, generation?: number): DiagnosticStep[] {
  const entry = devices.get(key)
  if (entry?.reconnect) return [{ stage: 'capture', key, result: 'reconnecting' }]
  const evidence = entry && entry.target.connectionGeneration === generation && entry.state !== 'stopping'
    ? readCaptureEvidence(entry.document, key) : undefined
  const failed = entry?.state === 'error'
  return [
    { stage: 'control', key, result: evidence?.control === undefined ? 'unchecked'
      : evidence.control ? 'confirmed' : 'controlFailed' },
    { stage: 'capture', key, result: !evidence?.control ? 'unchecked'
      : evidence.failed || (failed && !evidence.received) ? 'captureFailed'
        : !evidence.received ? 'unchecked' : evidence.video?.jpegFallback ? 'jpegFallback' : 'confirmed' },
    { stage: 'paint', key, result: !evidence?.received ? 'unchecked'
      : entry?.state === 'running' ? 'confirmed' : failed ? 'noPaint' : 'awaitingPaint' },
  ]
}

export function listSessions(): MirrorSession[] {
  return liveWindows().map((entry): MirrorSession => {
    const first = activePaint(entry)
    return {
      id: 'harmony:' + entry.window.id, deviceKey: entry.target.key, platform: 'harmony',
      name: entry.target.name, brand: entry.target.brand, state: entry.reconnect ? 'waiting' : entry.state,
      ...(!inUse(entry) && { cleanupOnly: true as const }),
      ...(first && { firstMirror: { generation: first.generation, phase: first.operated ? 'operated' : 'painted' } }),
    }
  })
}

function reload(entry: Screencast, target: HarmonyTarget) {
  const { mirrorTitle, mirrorHeading } = entry.target
  retireDocument(entry, 'starting')
  entry.target = { ...target, mirrorTitle, mirrorHeading }
  void Promise.resolve(loadPage(entry.window, { page: 'screencast' })).catch(() => {
    // A newer navigation can supersede this one. did-fail-load handles
    // failures of the document which is still current.
  })
}

// An unplug and a subsequent USB mode change can produce two different HDC
// lifetimes. Keep only the user's window, never the document or its leases.
export function reconcileConnection(key: string, target?: ITarget) {
  const entry = devices.get(key)
  if (!entry || entry.window.isDestroyed() || !inUse(entry)) return
  const old = entry.target
  const generation = target?.connectionGeneration
  if (generation !== undefined && old.connectionGeneration !== undefined && generation < old.connectionGeneration) return
  if (!entry.reconnect) {
    if (target && target.state !== 'offline' &&
        (generation === undefined || generation === old.connectionGeneration)) return
    if (!(entry.observer?.hasGui() ?? entry.gui) || old.connectionGeneration === undefined ||
        (old.transport && old.transport !== 'usb') || key.includes(':') || closingForUpdate) {
      entry.window.destroy()
      return
    }
    entry.gui = true
    entry.resuming = true
    captureTrace('resume.waiting')
    entry.observer?.closed()
    entry.observer = undefined
    entry.reconnect = {
      expiry: setTimeout(() => {
        if (devices.get(key) === entry && entry.reconnect) entry.window.destroy()
      }, 60000),
    }
    reload(entry, old)
  }
  const waiting = entry.reconnect
  if (!target || target.state !== 'ready' || generation === undefined || !Number.isSafeInteger(generation) ||
      generation === old.connectionGeneration) {
    waiting.candidateGeneration = undefined
    return
  }
  if (target.key !== key || target.platform !== 'harmony' || target.transport !== old.transport ||
      target.model !== old.model || target.brand !== old.brand) {
    entry.window.destroy()
    return
  }
  if (waiting.candidateGeneration !== generation) {
    waiting.candidateGeneration = generation
    captureTrace('resume.candidate')
    return
  }
  // The second independent ready snapshot confirms this USB lifetime.
  clearTimeout(waiting.expiry)
  entry.reconnect = undefined
  captureTrace('resume.reload')
  reload(entry, target)
}

// Let the owner hide a still-borrowed window or confirm backend cleanup
// before destroying the last GUI. A failed close keeps the original ID.
function closeObserved(entry: Screencast) {
  if (closingForUpdate || !entry.observer) return
  reportActions.stop(entry.document)
  // Automation may retain the painted canvas across GUI ownership changes.
  const first = entry.firstMirror
  if (first) entry.firstMirror = { capture: first.capture, generation: first.generation }
  if (inUse(entry) && entry.observer.closeRequested()) return Promise.resolve()
  return entry.observer.closeBackend()
}

function requestClose(entry: Screencast) {
  return closeObserved(entry) ?? entry.window.close()
}

export async function closeSession(id: string, force = false) {
  for (const entry of devices.values()) {
    if (id !== 'harmony:' + entry.window.id) continue
    if (force) entry.window.destroy()
    else await requestClose(entry)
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

export function showWin(target: HarmonyTarget, gui = true) {
  const current = devices.get(target.key)
  if (current) {
    if (!gui) return
    if (current.reconnect) return focus(current)
    if (!inUse(current)) throw new Error('Screencast is stopping')
    if (current.state === 'error') {
      current.resuming = false
      reload(current, target)
    }
    return focus(current)
  }
  if (!ipcReady) registerIpc()

  const details = createMirrorTarget(target, Array.from(devices.values(), entry => entry.target.mirrorTitle))
  const win = create({
    name: 'screencast-' + encodeURIComponent(target.key),
    mirrorTarget: target,
    width: 500, height: 640, minWidth: 320, minHeight: 320, detachable: true,
  })
  restoreHarmonyPin(win)
  const document = win.mirrorView?.webContents ?? win.webContents
  const entry: Screencast = { window: win, document, target: details, documentGeneration: 1, ready: false, state: 'starting', gui }
  document.on('did-start-navigation', navigation => {
    if (inUse(entry) && navigation.isMainFrame && !navigation.isSameDocument) retireDocument(entry, 'starting')
  })
  document.on('did-navigate', () => {
    entry.ready = !entry.reconnect && inUse(entry)
    if (entry.ready && !entry.observer && devices.get(details.key) === entry) attach()
  })
  document.on('render-process-gone', () => {
    if (entry.state !== 'stopping') retireDocument(entry, 'error')
  })
  document.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (entry.state !== 'stopping' && isMainFrame && code !== -3) retireDocument(entry, 'error')
  })
  let release: ReturnType<typeof registerCaptureWindow> | undefined
  function detach(closing = false) {
    release?.(closing)
    release = undefined
  }
  win.on('close', event => {
    const closing = closeObserved(entry)
    if (closing) {
      event.preventDefault()
      void closing.catch(() => console.error('Screencast cleanup unconfirmed'))
      return
    }
    reportActions.stop(document)
    detach(!closingForUpdate)
    win.destroy()
  })
  win.on('closed', () => {
    reportActions.stop(document)
    clearTimeout(entry.reconnect?.expiry)
    detach()
    devices.delete(details.key)
    if (entry.observer?.closed() ?? true) getWin('main')?.show()
  })

  function attach() {
    const observer: AutomationWindowObserver | undefined = observe?.({
      target: { ...entry.target, platform: 'harmony' }, mirrorId: 'harmony:' + win.id, window: win, contents: document, gui: entry.gui,
      cleanupState(state) {
        if (entry.observer === observer && !win.isDestroyed()) entry.state = state
      },
      async close() {
        // A queued close belongs to the old session even if the same
        // BrowserWindow has since acquired a new USB connection.
        if (entry.observer !== observer || win.isDestroyed()) return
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
    entry.observer = observer
  }
  devices.set(details.key, entry)
  try {
    release = registerCaptureWindow(document, () => entry.ready ? entry.target : undefined,
      () => entry.resuming ? entry.target.key : undefined,
      () => !closingForUpdate && !win.isDestroyed() && (entry.observer?.hasGui() ?? entry.gui))
    attach()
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
