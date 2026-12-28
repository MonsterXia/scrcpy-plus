// SPDX-License-Identifier: MIT
import { BrowserWindow, screen, WebContentsView } from 'electron'
import type { BrowserWindowConstructorOptions, Rectangle, WebContents, WebPreferences } from 'electron'
import defaults from '@scrcpy-plus/utilities/defaults'
import { join } from 'node:path'
import { platform } from 'node:process'
import { URLSearchParams } from 'node:url'
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main'
import { colorBgContainer, colorBgContainerDark } from 'common/theme'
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
}

interface WindowOptions {
  name: string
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
  const store = onSavePos ? undefined : getWindowStore()
  const saved: SavedWindow | undefined = store?.get(name)
  const webPreferences = preload ? {
    preload: join(__dirname, '../preload/index.js'),
    sandbox: false,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: config.webSecurity ?? false,
  } : undefined

  const size = restoredSize(saved?.bounds)
  const width = size.width ?? config.width ?? 1280
  const height = size.height ?? config.height ?? 850
  const nativeOptions: BrowserWindowConstructorOptions = {
    show: false,
    width,
    height,
    minWidth,
    minHeight,
    ...(validPosition(saved?.bounds?.x, saved?.bounds?.y, width, height) ?? validPosition(config.x, config.y, width, height)),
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
  if (win.customTitlebar) win.setMinimumSize(minWidth, minHeight)
  if (!menu) win.setMenu(null)
  win.on('focus', () => {
    if (win.isDestroyed()) return
    const contents = pageContents(win)
    if (!contents.isDestroyed()) contents.send('focusWin')
  })
  namedWindows.set(name, win)

  let pendingSave: ReturnType<typeof setTimeout> | undefined
  let pendingPosition: SavedWindow | undefined
  const capturePosition = () => {
    if (!store || win.isDestroyed() || win.isFullScreen()) return
    const position: SavedWindow = {}
    const maximized = win.isMaximized()
    if (platform === 'win32') position.maximized = maximized
    if (!maximized) position.bounds = win.getBounds()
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
      if (store && pendingPosition && namedWindows.get(name) === win) {
        store.set(name, { ...store.get<SavedWindow>(name), ...pendingPosition })
      }
    } catch (error) {
      console.warn('Window position could not be saved', error)
    } finally {
      pendingPosition = undefined
    }
  }
  const scheduleSave = () => {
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
