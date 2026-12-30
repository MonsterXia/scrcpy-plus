// SPDX-License-Identifier: MIT
import { BrowserWindow, ipcMain, screen, type Rectangle, type WebContents } from 'electron'
import type { MirrorFrameRequest, MirrorFrameState } from 'common/mirrorFrame'
import { minimumMirrorOpacity } from 'common/mirrorOpacity'
import { mirrorOwner, mirrorsIn, pageContents, type MirrorWindow } from 'share/main/lib/window'

interface Gesture {
  owner: MirrorWindow
  action: 'move' | 'resize'
  x: number
  y: number
  bounds: Rectangle
}

interface Presentation {
  original: MirrorWindow
  minimum(): [number, number]
  gesture?: Gesture
}

const presentations = new WeakMap<BrowserWindow, Presentation>()

function place(win: BrowserWindow, bounds: Rectangle, minWidth: number, minHeight = 320) {
  const area = screen.getDisplayMatching(bounds).workArea
  const width = Math.min(area.width, Math.max(minWidth, bounds.width))
  const height = Math.min(area.height, Math.max(minHeight, bounds.height))
  win.setMinimumSize(Math.min(minWidth, width), Math.min(minHeight, height))
  win.setBounds({
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
    width, height,
  })
}

function copyAppearance(from: BrowserWindow, to: BrowserWindow) {
  if (from.isAlwaysOnTop() !== to.isAlwaysOnTop()) to.setAlwaysOnTop(from.isAlwaysOnTop())
  try {
    const opacity = from.getOpacity()
    if (opacity >= minimumMirrorOpacity / 100 && opacity <= 1 && opacity !== to.getOpacity()) to.setOpacity(opacity)
  } catch {
    // A system without opacity support still allows returning to the normal frame.
  }
}

// Electron's frame option is fixed at construction. Keep both the original
// window (including its saved placement) and the live views throughout.
function present(original: MirrorWindow, sender: WebContents) {
  const members = mirrorsIn(original)
  if (!members.length || original.presentation) return
  const bounds = original.getBounds()
  const frame = new BrowserWindow({
    ...bounds, frame: false, show: false, resizable: true, acceptFirstMouse: true,
    title: original.getTitle(), backgroundColor: '#101114',
  })
  const independent = original === members[0]
  const session: Presentation = {
    original,
    minimum: () => {
      if (independent) return [280, 320]
      const [width, height] = original.getMinimumSize()
      return [width, height]
    },
  }
  const layout = () => {
    if (!independent) return original.layoutViews?.()
    const [width, height] = frame.getContentSize()
    original.mirrorView!.setBounds({ x: 0, y: 0, width, height })
  }
  const pin = () => {
    for (const member of members) member.syncMirrorPin?.()
  }
  const recover = () => {
    session.gesture = undefined
    if (!frame.isDestroyed()) place(frame, frame.getBounds(), ...session.minimum())
  }
  const hide = () => original.hide()
  const closing = (event?: Electron.Event) => {
    if (!event?.defaultPrevented) restore(false)
  }
  const restore = (show = true, focus?: WebContents) => {
    if (!presentations.delete(frame)) return
    if (show && !focus) focus = members.map(pageContents).find(c => !c.isDestroyed() && c.isFocused())
    original.restoreFrame = undefined
    original.presentation = undefined
    original.off('show', hide)
    original.off('close', closing)
    original.off('closed', closing)
    frame.off('resize', layout)
    frame.off('always-on-top-changed', pin)
    screen.off('display-removed', recover)
    screen.off('display-metrics-changed', recover)
    if (independent) original.focusMirrorTile = undefined
    const alive = !original.isDestroyed()
    for (const member of members) {
      const view = member.mirrorView!
      if (member.mirrorHost !== frame) continue
      member.mirrorHost = independent ? undefined : original
      if (member.isDestroyed() || view.webContents.isDestroyed()) continue
      if (!frame.isDestroyed()) frame.contentView.removeChildView(view)
      if (alive) original.contentView.addChildView(view)
    }
    if (alive) {
      if (!frame.isDestroyed()) copyAppearance(frame, original)
      if (!original.isMaximized() && !original.isFullScreen()) {
        const [width, height] = original.getMinimumSize()
        place(original, original.getBounds(), width, height)
      }
      original.syncMirrorDisplay?.()
      original.layoutViews?.()
      for (const member of members) {
        member.syncMirrorFrame?.()
        member.syncMirrorPin?.()
        if (independent) member.syncMirrorTitlebar?.()
      }
      if (show) {
        original.show()
        if (focus && !focus.isDestroyed()) focus.focus()
      }
    }
    if (!frame.isDestroyed()) frame.destroy()
  }
  presentations.set(frame, session)
  original.presentation = frame
  original.restoreFrame = restore
  try {
    frame.setMenu(null)
    copyAppearance(original, frame)
    place(frame, bounds, ...session.minimum())
    original.on('show', hide)
    original.on('close', closing)
    original.on('closed', closing)
    frame.on('close', () => restore())
    frame.on('closed', () => restore())
    frame.on('resize', layout)
    frame.on('always-on-top-changed', pin)
    frame.on('blur', () => { session.gesture = undefined })
    screen.on('display-removed', recover)
    screen.on('display-metrics-changed', recover)
    if (independent) original.focusMirrorTile = async () => {
      if (frame.isMinimized()) frame.restore()
      frame.show()
      sender.focus()
    }
    for (const member of members) {
      const view = member.mirrorView!
      member.mirrorHost = frame
      original.contentView.removeChildView(view)
      frame.contentView.addChildView(view)
      member.syncMirrorFrame?.()
      member.syncMirrorPin?.()
    }
    layout()
    frame.show()
    original.hide()
    sender.focus()
  } catch (error) {
    restore()
    throw error
  }
}

function watch(owner: MirrorWindow) {
  if (owner.syncMirrorFrame) return
  const contents = pageContents(owner)
  owner.syncMirrorFrame = () => {
    const current = owner.mirrorHost ?? owner
    if (current.isDestroyed() || contents.isDestroyed()) return
    const state: MirrorFrameState = { windowId: current.id, borderless: presentations.has(current) }
    contents.send('mirrorFrameChanged', state)
  }
  contents.on('before-input-event', (event, key) => {
    if (!key.shift || !(key.control || key.meta) || key.code !== 'KeyB') return
    const current = owner.mirrorHost
    const session = current && presentations.get(current)
    if (!session) return
    event.preventDefault()
    if (key.type === 'keyDown') session.original.restoreFrame?.(true, contents)
  })
}

export function initMirrorFrame() {
  ipcMain.handle('mirrorFrame', (event, request?: MirrorFrameRequest) => {
    const owner = mirrorOwner(event.sender)
    if (!owner || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid mirror document')
    }
    watch(owner)
    const current = owner.mirrorHost ?? owner
    if (current.isDestroyed()) return
    if (!request || request.windowId !== current.id) return owner.syncMirrorFrame?.()
    const session = presentations.get(current)
    if (request.action === 'enter') {
      if (!session) present(current, event.sender)
      return
    }
    if (!session) return
    if (request.action === 'exit') return session.original.restoreFrame?.(true, event.sender)
    if (request.action === 'end') {
      if (session.gesture?.owner === owner) session.gesture = undefined
      return
    }
    if (request.action === 'grow' || request.action === 'shrink') {
      const bounds = current.getBounds()
      const scale = request.action === 'grow' ? 1.1 : 0.9
      place(current, { ...bounds, width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) },
        ...session.minimum())
      return
    }
    if (!('x' in request) || !Number.isFinite(request.x) || !Number.isFinite(request.y) ||
      Math.abs(request.x) > 100000 || Math.abs(request.y) > 100000) throw new Error('Invalid pointer')
    const x = Math.round(request.x), y = Math.round(request.y)
    if (request.action === 'move' || request.action === 'resize') {
      session.gesture = { action: request.action, x, y, bounds: current.getBounds(), owner }
    } else if (request.action === 'drag' && session.gesture?.owner === owner) {
      const start = session.gesture
      const b = start.bounds, dx = x - start.x, dy = y - start.y
      place(current, start.action === 'move' ? { ...b, x: b.x + dx, y: b.y + dy } :
        { ...b, width: b.width + dx, height: b.height + dy }, ...session.minimum())
    }
  })
}
