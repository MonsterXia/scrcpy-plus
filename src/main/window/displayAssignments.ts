// SPDX-License-Identifier: MIT
import type { Rectangle, Screen } from 'electron'
import { randomUUID } from 'node:crypto'
import type { DisplayRequest, DisplayState, DisplayWindow, MirrorDisplay } from 'common/mirrorDisplays'
import type { MirrorWindow } from 'share/main/lib/window'
import type { ToolDocument } from '../lib/hdc/toolDocument'
import type JsonFileStore from '../lib/JsonFileStore'

// Electron supplies both window coordinates and display work areas in DIPs.
// Keep a window's existing position on its own screen, center it on a new one.
function preview(bounds: Rectangle, area: Rectangle, center: boolean): Rectangle {
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  const offset = (value: number, space: number) => center ? Math.floor(space / 2) : Math.min(Math.max(0, value), space)
  return {
    x: area.x + offset(bounds.x - area.x, area.width - width),
    y: area.y + offset(bounds.y - area.y, area.height - height),
    width, height,
  }
}

function place(win: MirrorWindow, next: Rectangle) {
  const previous = win.getBounds()
  if (previous.x === next.x && previous.y === next.y &&
    previous.width === next.width && previous.height === next.height) return
  const [width, height] = win.getMinimumSize()
  if (width > next.width || height > next.height) win.setMinimumSize(Math.min(width, next.width), Math.min(height, next.height))
  win.setBounds(next)
}

function assignment(merged: boolean, members: MirrorWindow[]) {
  const ids = members.map(m => m.mirrorIdentity?.())
  if (!ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length) return
  return 'display/' + (merged ? 'merged/' : 'single/') + JSON.stringify(ids.sort())
}

function locked(win: MirrorWindow) {
  return !!win.presentation || win.isFullScreen() || win.isMaximized() || win.isMinimized()
}

interface Host {
  win: MirrorWindow
  merged: boolean
  prior?: Rectangle
  regroup?: boolean
}

function eligible(win: MirrorWindow) {
  return !win.isDestroyed() && (!win.mirrorHost || !!win.presentation)
}

export function createDisplayAssignments(screen: Screen, mirrorsIn: (host: Electron.BrowserWindow) => MirrorWindow[],
  store: Pick<JsonFileStore, 'get' | 'set'>) {
  const hosts = new Set<Host>()
  const previews = new WeakMap<ToolDocument, { token: string; signature: string }>()
  let revision = 0

  function monitors(): MirrorDisplay[] {
    const primary = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map(({ id, label, workArea, scaleFactor }) =>
      ({ id, label, primary: id === primary, area: workArea, scale: scaleFactor }))
  }

  function preference(key?: string) {
    if (!key) return
    const value: unknown = store.get(key)
    if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'number' &&
      Number.isSafeInteger(value.id) && 'label' in value && typeof value.label === 'string') {
      return { id: value.id, label: value.label }
    }
  }

  function recover(host: Host) {
    const { win, merged } = host
    if (!eligible(win) || locked(win)) return
    const members = mirrorsIn(win)
    if (!members.length) return
    const saved = preference(assignment(merged, members))
    const choices = saved ? monitors().filter(d => d.id === saved.id) : []
    const preferred = choices.length === 1 && choices[0].label === saved?.label ? choices[0] : undefined
    // Never feed the coordinates of a particular combination into the shared
    // merged-window entry. A different set of panes has its own preference.
    const bounds = host.regroup && host.prior ? host.prior : win.getBounds()
    const current = screen.getDisplayMatching(bounds)
    if (host.regroup) {
      host.prior = undefined
      host.regroup = false
      win.skipSharedPosition = false
    }
    if (saved && merged) {
      host.prior ??= bounds
      win.skipSharedPosition = true
    }
    if (preferred || merged || saved) {
      place(win, preview(bounds, preferred?.area ?? current.workArea, !!preferred && current.id !== preferred.id))
    }
  }

  function describe({ win, merged }: Host, displays: MirrorDisplay[]) {
    const current = win.presentation ?? win
    const bounds = current.getBounds()
    const id = screen.getDisplayMatching(bounds).id
    const members = mirrorsIn(current)
    const key = assignment(merged, members)
    const row: DisplayWindow = {
      id: current.id, names: members.map(m => m.getTitle()), merged,
      current: id, saved: preference(key), persistent: !!key, locked: locked(win),
      previews: displays.map(d => preview(bounds, d.area, d.id !== id)),
    }
    return { row, key, members: members.map(m => m.id) }
  }

  const refresh = () => {
    const displays = monitors()
    const rows = [...hosts].filter(h => eligible(h.win)).map(host => ({ host, ...describe(host, displays) }))
      .filter(item => item.members.length)
    return { displays, rows }
  }
  function request(owner: ToolDocument, change: DisplayRequest): DisplayState {
    const snapshot = refresh()
    const signature = ({ displays, rows }: typeof snapshot) =>
      JSON.stringify([revision, displays, rows.map(({ row, members, key }) => [row, members, key])])
    const respond = (result?: DisplayState['result']) => {
      const data = result ? refresh() : snapshot
      const token = randomUUID()
      previews.set(owner, { token, signature: signature(data) })
      return { token, displays: data.displays, windows: data.rows.map(item => item.row), result }
    }
    const prior = previews.get(owner)
    previews.delete(owner)
    if (change?.action === 'read') return respond()
    if (!prior || prior.token !== change?.token || prior.signature !== signature(snapshot)) return respond('changed')
    const target = snapshot.rows.find(item => item.row.id === change.window)
    if (!target) return respond('changed')
    const { key, row, host } = target
    const { win } = host
    if (change.action === 'clear' && key && row.saved) {
      try { store.set(key, null) } catch { return respond('saveFailed') }
      win.skipSharedPosition = false
      return respond('cleared')
    }
    if (change.action !== 'move' || row.locked || typeof change.remember !== 'boolean' ||
      (change.remember && !key)) return respond('changed')
    const index = snapshot.displays.findIndex(d => d.id === change.display)
    const display = snapshot.displays[index]
    if (!display || snapshot.displays.some((d, i) => i !== index && d.id === display.id)) return respond('changed')
    const expected = row.previews[index]
    const before = win.getBounds()
    const skip = win.skipSharedPosition
    // Suppress the legacy debounced move/resize writer before setBounds,
    // including synchronous resize notifications from the window manager.
    if (host.merged) host.prior ??= before
    win.skipSharedPosition = true
    try {
      place(win, expected)
      const actual = win.getBounds()
      // Allow a single DIP of rounding between displays with different scaling.
      if (screen.getDisplayMatching(actual).id !== display.id ||
        Math.abs(actual.x - expected.x) > 1 || Math.abs(actual.y - expected.y) > 1 ||
        Math.abs(actual.width - expected.width) > 1 || Math.abs(actual.height - expected.height) > 1) {
        if (actual.x === before.x && actual.y === before.y && actual.width === before.width &&
          actual.height === before.height) win.skipSharedPosition = skip
        return respond('moveFailed')
      }
    } catch { return respond('moveFailed') }
    if (change.remember && key) {
      try { store.set(key, { id: display.id, label: display.label }) } catch { return respond('saveFailed') }
      if (!host.merged) win.skipSharedPosition = false
      return respond('saved')
    }
    return respond('moved')
  }
  const recoverAll = () => {
    ++revision
    for (const host of hosts) safelyRecover(host)
  }
  function safelyRecover(host: Host) {
    // A compositor rejecting one move must not block recovery of the next window.
    try { recover(host) } catch { console.warn('Unable to restore the mirror display') }
  }
  screen.on('display-added', recoverAll)
  screen.on('display-removed', recoverAll)
  screen.on('display-metrics-changed', recoverAll)
  function watch(win: MirrorWindow, merged: boolean) {
    const host: Host = { win, merged }
    hosts.add(host)
    win.once('closed', () => hosts.delete(host))
    win.syncMirrorDisplay = change => {
      ++revision
      // Keep a pending membership change across full screen and minimize.
      if (change === 'regroup') host.regroup = true
      safelyRecover(host)
    }
    const restore = () => safelyRecover(host)
    win.on('restore', restore)
    win.on('unmaximize', restore)
    win.on('leave-full-screen', restore)
    const manual = () => {
      if (merged && preference(assignment(true, mirrorsIn(win)))) return
      host.prior = undefined
      win.skipSharedPosition = false
    }
    win.on('will-move', manual)
    win.on('will-resize', manual)
    if (!merged) restore()
  }
  return { watch, request }
}
