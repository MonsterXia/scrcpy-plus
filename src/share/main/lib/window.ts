// SPDX-License-Identifier: MIT
import { BrowserWindow, screen, WebContentsView } from 'electron'
import type { BrowserWindowConstructorOptions, Rectangle, WebContents, WebPreferences } from 'electron'
import defaults from '@scrcpy-plus/utilities/defaults'
import { join } from 'node:path'
import { platform } from 'node:process'
import { URLSearchParams } from 'node:url'
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main'
import { colorBgContainer, colorBgContainerDark } from 'common/theme'
import { deviceId } from 'common/deviceIdentity'
import type { ITarget } from 'common/types'
import { isDev } from '../../common/util'
import { getWindowStore } from './store'
import { getTheme } from './util'

export interface MirrorWindow extends BrowserWindow {
  customTitlebar?: boolean
  mirrorView?: WebContentsView
  mirrorHost?: BrowserWindow
  mirrorRatio?: number
  focusMirrorTile?: () => Promise<void>
  syncMirrorTitlebar?: () => void
  syncMirrorPin?: () => void
  syncMirrorFrame?: () => void
  presentation?: BrowserWindow
  restoreFrame?: (show?: boolean, focus?: WebContents) => void
  layoutViews?: () => void
  holdMirrorPlacement?: () => () => void
  useMirrorPlacement?: (ratio: number) => boolean
  mirrorIdentity?: () => string | undefined
  syncMirrorDisplay?: (change?: 'regroup') => void
  skipSharedPosition?: boolean
}

interface WindowOptions {
  name: string
  mirrorTarget?: ITarget
  hasMirrorConflict?: (id: string) => boolean
  watchMirrorDisplay?: (win: MirrorWindow, merged: boolean) => void
  width?: number
  height?: number
  minWidth?: number
  minHeight?: number
  x?: number
  y?: number
  resizable?: boolean
  maximized?: boolean
  acceptFirstMouse?: boolean
  titlebar?: boolean
  customTitlebar?: boolean
  preload?: boolean
  webSecurity?: boolean
  menu?: boolean
  detachable?: boolean
  onSavePos?: () => void
}

const namedWindows = new Map<string, MirrorWindow>()
const owners = new WeakMap<WebContents, MirrorWindow>()
const defaultOptions: Omit<WindowOptions, 'name'> = {}

export function setDefaultOptions(options: Omit<WindowOptions, 'name'>) {
  Object.assign(defaultOptions, options)
}

export function getWin(name: string) {
  const win = namedWindows.get(name)
  return win && !win.isDestroyed() ? win : undefined
}

export function pageContents(win: MirrorWindow) {
  return win.mirrorView?.webContents ?? win.webContents
}

export function mirrorOwner(contents: WebContents) {
  const win = owners.get(contents)
  return win && !win.isDestroyed() && !contents.isDestroyed() ? win : undefined
}

export function sendTo(name: string, channel: string, ...args: unknown[]) {
  const win = getWin(name)
  if (!win) return
  const contents = pageContents(win)
  if (!contents.isDestroyed()) contents.send(channel, ...args)
}

export function sendAll(channel: string, ...args: unknown[]) {
  for (const name of namedWindows.keys()) sendTo(name, channel, ...args)
}

export function mirrorsIn(host: BrowserWindow) {
  return [...namedWindows.values()].filter(win =>
    win.mirrorView && !win.isDestroyed() && (win.mirrorHost ?? win) === host)
}

export function sendToMirrors(host: BrowserWindow, channel: string, ...args: unknown[]) {
  for (const win of mirrorsIn(host)) {
    const contents = pageContents(win)
    if (!contents.isDestroyed()) contents.send(channel, ...args)
  }
}

export function loadPage(win: MirrorWindow, query: Record<string, string> = {}): Promise<void> {
  const contents = pageContents(win)
  if (isDev()) {
    // Renderer getUrlParam uses decodeURIComponent and expects spaces as %20.
    const search = new URLSearchParams(query).toString().replace(/\+/g, '%20')
    return contents.loadURL('http://localhost:8080/' + (search ? '?' + search : ''))
  }
  return contents.loadFile(join(__dirname, '../renderer/index.html'), { query })
}

interface SavedWindow {
  bounds?: Rectangle
  maximized?: boolean
  mirrorRatio?: number
}

function visibleMirrorBounds(rect: Rectangle | undefined, defaultWidth: number, defaultHeight: number) {
  // Reject invalid profile values before handing coordinates to Electron.
  const coordinate = (n: number) => Number.isInteger(n) && Math.abs(n) <= 1_000_000
  const prior = rect && coordinate(rect.x) && coordinate(rect.y) && coordinate(rect.width) &&
    coordinate(rect.height) && rect.width > 0 && rect.height > 0 ? rect : undefined
  const area = (prior ? screen.getDisplayMatching(prior) : screen.getPrimaryDisplay()).workArea
  const width = Math.min(area.width, Math.max(240, prior?.width ?? defaultWidth))
  const height = Math.min(area.height, Math.max(240, prior?.height ?? defaultHeight))
  const x = prior?.x ?? area.x + Math.floor((area.width - width) / 2)
  const y = prior?.y ?? area.y + Math.floor((area.height - height) / 2)
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width, height,
  }
}

function trackMirrorPlacement(win: MirrorWindow, ratio?: number) {
  // A saved group can merge or move these windows before its first frame.
  if (typeof ratio === 'number' && ratio >= 1 / 16384 && ratio <= 16384) win.mirrorRatio = ratio
  else ratio = undefined
  // On the first fit after reopening or splitting, keep the user's dimensions
  // for an unchanged frame shape. A rotation still goes through normal fitting.
  win.useMirrorPlacement = next => {
    const prior = ratio
    ratio = undefined
    return typeof prior === 'number' && Math.abs(next - prior) / next < 0.002
  }
  const place = (bounds: Rectangle) => {
    if (win.mirrorHost || win.isDestroyed() || win.isMaximized() || win.isFullScreen()) return
    const target = visibleMirrorBounds(bounds, bounds.width, bounds.height)
    const current = win.getBounds()
    if (current.x === target.x && current.y === target.y &&
        current.width === target.width && current.height === target.height) return
    const [width, height] = win.getMinimumSize()
    win.setMinimumSize(Math.min(width, target.width), Math.min(height, target.height))
    win.setBounds(target)
  }
  win.holdMirrorPlacement = () => {
    const bounds = win.getBounds(), before = win.mirrorRatio
    return () => {
      ratio = before
      place(bounds)
    }
  }
  const recover = () => {
    if (!win.isDestroyed() && !win.mirrorHost && !win.isMinimized()) place(win.getBounds())
  }
  screen.on('display-removed', recover)
  screen.on('display-metrics-changed', recover)
  win.on('restore', recover)
  win.on('unmaximize', recover)
  win.on('leave-full-screen', recover)
  win.once('closed', () => {
    screen.off('display-removed', recover)
    screen.off('display-metrics-changed', recover)
  })
}

export function savePos(win: BrowserWindow | null, store: { set(key: string, value: Rectangle | boolean): void }, recordMaximized = false) {
  if (!win || win.isDestroyed()) return
  const maximized = win.isMaximized()
  if (platform !== 'win32' || !maximized) store.set('bounds', win.getBounds())
  if (platform === 'win32' && recordMaximized) store.set('maximized', maximized)
}

function validPosition(x: number | undefined, y: number | undefined, width: number, height: number) {
  if (x === undefined || y === undefined || !Number.isInteger(x) || !Number.isInteger(y)) return
  const area = screen.getDisplayMatching({ x, y, width, height }).workArea
  if (x >= area.x && x + width <= area.x + area.width && y >= area.y && y + height <= area.y + area.height) {
    return { x, y }
  }
}

function restoredSize(bounds?: Rectangle): Partial<Rectangle> {
  if (!bounds) return {}
  const { x, y, width, height } = bounds
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return {}
  const display = Number.isInteger(x) && Number.isInteger(y)
    ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()
  if (width > display.workArea.width || height > display.workArea.height) return {}
  return { width, height }
}

function attachMirror(win: MirrorWindow, webPreferences?: WebPreferences) {
  const view = new WebContentsView({ webPreferences })
  const contents = view.webContents
  win.mirrorView = view
  owners.set(contents, win)
  win.contentView.addChildView(view)
  const independent = () => !win.mirrorHost && !win.isDestroyed() && !contents.isDestroyed()
  const resize = () => {
    if (!independent()) return
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  resize()
  win.layoutViews = resize
  win.on('resize', resize)
  contents.on('page-title-updated', (_event, title) => {
    if (!win.isDestroyed()) win.setTitle(title)
  })
  win.once('closed', () => {
    owners.delete(contents)
    if (!contents.isDestroyed()) contents.close()
  })
  win.syncMirrorPin = () => {
    const current = win.mirrorHost ?? win
    if (!current.isDestroyed() && !contents.isDestroyed()) {
      contents.send('mirrorPinChanged', { windowId: current.id, pinned: current.isAlwaysOnTop() })
    }
  }
  win.on('always-on-top-changed', win.syncMirrorPin)
  if (!win.customTitlebar) return
  const notify = (channel: string, value: boolean) => {
    if (independent()) contents.send(channel, value)
  }
  win.on('enter-full-screen', () => notify('window-fullscreen', true))
  win.on('leave-full-screen', () => notify('window-fullscreen', false))
  win.on('maximize', () => notify('window-maximize', true))
  win.on('unmaximize', () => notify('window-maximize', false))
  win.on('focus', () => notify('window-focus', true))
  win.on('blur', () => notify('window-focus', false))
  win.syncMirrorTitlebar = () => {
    if (!independent()) return
    contents.send('window-fullscreen', win.isFullScreen())
    contents.send('window-maximize', win.isMaximized())
    contents.send('window-focus', win.isFocused())
  }
  contents.on('did-finish-load', win.syncMirrorTitlebar)
}

export function create(options: WindowOptions): MirrorWindow {
  if (!options.name) throw new Error('Window name is required')
  const config = defaults({ ...options }, defaultOptions)
  const {
    name, onSavePos, detachable, menu, resizable = true, preload = true,
    titlebar = true, customTitlebar = true, minWidth = 1280, minHeight = 850,
  } = config
  // Both mirror factories already name their windows with a platform-specific
  // encoded key. Keep those legacy entries only for verified identities.
  const { mirrorTarget, hasMirrorConflict } = config
  const identity = mirrorTarget && deviceId(mirrorTarget, [mirrorTarget])
  const trusted = () => !mirrorTarget || !!identity && !hasMirrorConflict?.(identity) &&
    deviceId(mirrorTarget, [mirrorTarget]) === identity
  const store = onSavePos || !trusted() ? undefined : getWindowStore()
  const saved: SavedWindow | undefined = store?.get(name)
  const webPreferences = preload ? {
    preload: join(__dirname, '../preload/index.js'),
    sandbox: false,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: config.webSecurity ?? false,
  } : undefined

  const placement = mirrorTarget && visibleMirrorBounds(saved?.bounds, config.width ?? 480, config.height ?? 800)
  const size = placement ?? restoredSize(saved?.bounds)
  const width = size.width ?? config.width ?? 1280
  const height = size.height ?? config.height ?? 850
  const nativeOptions: BrowserWindowConstructorOptions = {
    show: false,
    width,
    height,
    minWidth: placement ? Math.min(minWidth, width) : minWidth,
    minHeight: placement ? Math.min(minHeight, height) : minHeight,
    ...(placement ?? validPosition(saved?.bounds?.x, saved?.bounds?.y, width, height) ?? validPosition(config.x, config.y, width, height)),
    resizable,
    acceptFirstMouse: config.acceptFirstMouse,
    backgroundColor: getTheme() === 'dark' ? colorBgContainerDark : colorBgContainer,
  }
  if (!resizable) {
    nativeOptions.maximizable = false
    nativeOptions.minimizable = false
  }
  if (!titlebar) nativeOptions.frame = false
  else if (customTitlebar) {
    nativeOptions.titleBarStyle = 'hidden'
    nativeOptions.titleBarOverlay = true
  }
  if (!detachable && webPreferences) nativeOptions.webPreferences = webPreferences

  const win: MirrorWindow = new BrowserWindow(nativeOptions)
  win.customTitlebar = titlebar && customTitlebar
  if (detachable) attachMirror(win, webPreferences)
  else if (win.customTitlebar) attachTitlebarToWindow(win)
  if (win.customTitlebar) win.setMinimumSize(nativeOptions.minWidth!, nativeOptions.minHeight!)
  if (mirrorTarget) trackMirrorPlacement(win, saved?.mirrorRatio)
  if (!menu) win.setMenu(null)
  win.on('focus', () => {
    if (win.isDestroyed()) return
    const contents = pageContents(win)
    if (!contents.isDestroyed()) contents.send('focusWin')
  })
  namedWindows.set(name, win)
  if (mirrorTarget) win.mirrorIdentity = () => trusted() ? identity : undefined
  if (mirrorTarget || name === 'merged-mirrors') config.watchMirrorDisplay?.(win, !mirrorTarget)

  let pendingSave: ReturnType<typeof setTimeout> | undefined
  let pendingPosition: SavedWindow | undefined
  const capturePosition = () => {
    if (!store || win.isDestroyed() || win.isFullScreen() || win.mirrorHost || win.skipSharedPosition) return
    const position: SavedWindow = {}
    const maximized = win.isMaximized()
    if (platform === 'win32') position.maximized = maximized
    if (!maximized) {
      position.bounds = win.getBounds()
      if (mirrorTarget && win.mirrorRatio !== undefined) position.mirrorRatio = win.mirrorRatio
    }
    return position
  }
  const rememberPosition = () => {
    const position = capturePosition()
    if (position) pendingPosition = { ...pendingPosition, ...position }
  }
  const savePosition = () => {
    if (pendingSave === undefined) return
    clearTimeout(pendingSave)
    pendingSave = undefined
    try {
      if (onSavePos && !win.isDestroyed() && !win.isFullScreen()) onSavePos()
      if (store && pendingPosition && namedWindows.get(name) === win && trusted()) {
        store.set(name, { ...store.get<SavedWindow>(name), ...pendingPosition })
      }
    } catch (error) {
      console.warn('Window position could not be saved', error)
    } finally {
      pendingPosition = undefined
    }
  }
  const scheduleSave = () => {
    if (win.mirrorHost || win.skipSharedPosition || (!store && !onSavePos)) return
    rememberPosition()
    clearTimeout(pendingSave)
    pendingSave = setTimeout(savePosition, 1000)
  }
  let shown = false
  const show = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    clearTimeout(fallback)
    if (platform === 'win32' && (saved?.maximized || config.maximized)) win.maximize()
    win.show()
    win.on('resize', scheduleSave)
    win.on('moved', scheduleSave)
    win.on('move', scheduleSave)
    if (platform === 'win32') {
      win.on('maximize', scheduleSave)
      win.on('unmaximize', scheduleSave)
    }
  }
  const fallback = setTimeout(show, 1000)
  win.once('ready-to-show', show)
  win.on('close', () => {
    if (pendingSave !== undefined) rememberPosition()
    savePosition()
  })
  win.once('closed', () => {
    clearTimeout(fallback)
    // Programmatic destruction bypasses close. Flush the last captured bounds
    // without reading properties from a destroyed BrowserWindow.
    savePosition()
    if (namedWindows.get(name) === win) namedWindows.delete(name)
  })
  return win
}
