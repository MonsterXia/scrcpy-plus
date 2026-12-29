import { screen } from 'electron'
import type { IpcMainInvokeEvent, WebContents, WebContentsView } from 'electron'
import type { MergedPaneRequest } from 'common/mergedPane'
import type { MirrorHeading, MirrorPlatform } from 'common/types'
import { minimumFrameTileWidth, mirrorTileGap as gap } from 'common/mirrorFrame'
import * as windows from 'share/main/lib/window'

export interface MirrorSource {
  window: windows.MirrorWindow
  platform: MirrorPlatform
  deviceKey: string
  heading: MirrorHeading
  claimGui?(): void
}

interface Tile {
  id: number
  source: MirrorSource
  view: WebContentsView
  contents: WebContents
  visible: boolean
  restorePlacement?: () => void
  hide(): void
  label(): void
  enterFullscreen(): void
  leaveFullscreen(): void
}

const order: MirrorPlatform[] = ['android', 'harmony', 'ios']
// Keep AppKit’s non-interactive strip above the visible content. The renderer
// offsets its header by the same amount so its buttons stay inside the hit area.
const toolInset = process.platform === 'darwin' ? 28 : 0
const header = 44
let host: windows.MirrorWindow | undefined
let arrangement = Symbol()
let sources: () => MirrorSource[] = () => []
let interval: ReturnType<typeof setInterval> | undefined
let layoutKey = ''
let fullscreenTile: Tile | undefined
let requestedFocus: Tile | undefined
const tiles = new Map<number, Tile>()
let manualOrder: Tile[] | undefined
let revision = 0

function attach(source: MirrorSource, parent: windows.MirrorWindow) {
  const child = source.window,
    view = child.mirrorView!
  child.restoreFrame?.(false)
  const tile: Tile = {
    id: child.id,
    source,
    view,
    contents: view.webContents,
    visible: !child.isMinimized(),
    restorePlacement: child.holdMirrorPlacement?.(),
    hide: () => child.hide(),
    label: () => {
      if (!tile.contents.isDestroyed())
        tile.contents.send('mergedMirrorLabel', source.heading, toolInset, header,
          sortedTiles().indexOf(tile) + 1, tiles.size, revision)
    },
    enterFullscreen: () => {
      fullscreenTile = tile
      position()
    },
    leaveFullscreen: () => {
      if (fullscreenTile === tile) fullscreenTile = undefined
      position()
    },
  }
  tiles.set(child.id, tile)
  manualOrder?.push(tile)
  child.mirrorHost = parent
  child.focusMirrorTile = async () => {
    requestedFocus = tile
    const current = parent.presentation ?? parent
    if (current.isMinimized()) current.restore()
    current.show()
    current.focus()
    if (fullscreenTile && fullscreenTile !== tile) {
      await fullscreenTile.contents.executeJavaScript(
        'document.fullscreenElement && document.exitFullscreen()',
      )
    }
    if (requestedFocus === tile && !tile.contents.isDestroyed()) tile.contents.focus()
  }
  child.on('show', tile.hide)
  view.webContents.on('did-finish-load', tile.label)
  view.webContents.on('enter-html-full-screen', tile.enterFullscreen)
  view.webContents.on('leave-html-full-screen', tile.leaveFullscreen)
  child.contentView.removeChildView(view)
  parent.contentView.addChildView(view)
  child.hide()
  child.syncMirrorPin?.()
  child.syncMirrorFrame?.()
}

function release(tile: Tile) {
  const { window: child } = tile.source
  tiles.delete(tile.id)
  if (manualOrder) manualOrder = manualOrder.filter(member => member !== tile)
  if (fullscreenTile === tile) fullscreenTile = undefined
  if (requestedFocus === tile) requestedFocus = undefined
  child.removeListener('show', tile.hide)
  const { view, contents } = tile
  contents.removeListener('did-finish-load', tile.label)
  contents.removeListener('enter-html-full-screen', tile.enterFullscreen)
  contents.removeListener('leave-html-full-screen', tile.leaveFullscreen)
  const parent = child.mirrorHost
  child.mirrorHost = undefined
  child.focusMirrorTile = undefined
  if (parent && !parent.isDestroyed()) parent.contentView.removeChildView(view)
  if (child.isDestroyed() || contents.isDestroyed()) return
  view.setVisible(true)
  child.contentView.addChildView(view)
  tile.restorePlacement?.()
  const [width, height] = child.getContentSize()
  view.setBounds({ x: 0, y: 0, width, height })
  contents.send('mergedMirrorLabel', null)
  child.syncMirrorPin?.()
  child.syncMirrorFrame?.()
  if (tile.visible) child.showInactive()
  child.syncMirrorTitlebar?.()
}

function sortedTiles() {
  return manualOrder ?? [...tiles.values()].sort(
    (a, b) =>
      order.indexOf(a.source.platform) - order.indexOf(b.source.platform),
  )
}

// Reorder views only. Keep the WebContents, input leases, confirmed video
// columns and current synchronization group bound to their original owners.
export function requestMergedPane(event: IpcMainInvokeEvent, request: MergedPaneRequest) {
  if (!host || host.isDestroyed() || fullscreenTile || !request || event.sender.isDestroyed() ||
      !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return
  sync()
  if (!host || request.revision !== revision) return
  const ordered = sortedTiles().slice()
  const from = ordered.findIndex(t => t.contents === event.sender)
  if (from < 0) return
  const tile = ordered[from]
  let to: number
  if (request.action === 'move' && (request.delta === -1 || request.delta === 1)) {
    to = from + request.delta
  } else if (request.action === 'drop' && Number.isFinite(request.x) && Number.isFinite(request.y)) {
    const origin = tile.view.getBounds()
    const zoom = tile.contents.getZoomFactor()
    const x = origin.x + request.x * zoom
    const y = origin.y + request.y * zoom
    if (x < 0 || y < 0) return
    to = ordered.findIndex(other => {
      const r = other.view.getBounds()
      return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
    })
  } else return
  if (to === from || to < 0 || to >= ordered.length) return
  ordered.splice(from, 1)
  ordered.splice(to, 0, tile)
  manualOrder = ordered
  sync(false, true)
  if (tiles.get(tile.id) === tile && !tile.contents.isDestroyed()) tile.contents.focus()
}

function ratio(tile: Tile) {
  return tile.source.window.mirrorRatio || 9 / 19.5
}

function position() {
  if (!host || host.isDestroyed()) return
  const [width, height] = (host.presentation ?? host).getContentSize()
  const inset = host.presentation ? 0 : toolInset
  const sorted = sortedTiles()
  const total = sorted.reduce((sum, tile) => sum + ratio(tile), 0)
  const available = Math.max(1, width - (sorted.length - 1) * gap)
  // A landscape neighbour must not squeeze another view's exit controls out.
  const minimum = host.presentation && sorted.some(tile => available * ratio(tile) / total < minimumFrameTileWidth)
    ? Math.min(minimumFrameTileWidth, available / sorted.length) : 0
  const extra = available - minimum * sorted.length
  let sum = 0
  const edge = (count: number) => Math.round(minimum * count + extra * sum / total)
  sorted.forEach((tile, i) => {
    if (tile.contents.isDestroyed()) return
    const left = edge(i)
    sum += ratio(tile)
    const visible = !fullscreenTile || fullscreenTile === tile
    tile.view.setVisible(visible)
    if (visible)
      tile.view.setBounds(
        fullscreenTile
          ? { x: 0, y: 0, width, height }
          : {
              x: i * gap + left,
              y: -inset,
              width: Math.max(1, edge(i + 1) - left),
              height: Math.max(1, height) + inset,
            },
      )
  })
}

function sync(initial = false, keepBounds = false) {
  if (!host || host.isDestroyed()) return
  const active = sources().filter(
    (s) => !s.window.isDestroyed() && s.window.mirrorView,
  )
  const ids = new Set(active.map((s) => s.window.id))
  if (tiles.size !== ids.size || active.some(s => !tiles.has(s.window.id))) host.restoreFrame?.()
  if (initial && active.some((source) => source.window.isAlwaysOnTop())) {
    host.setAlwaysOnTop(true)
  }
  for (const [id, tile] of tiles) if (!ids.has(id)) release(tile)
  for (const source of active)
    if (!tiles.has(source.window.id)) attach(source, host)
  if (!tiles.size) {
    closeMergedMirrors()
    return
  }
  const sorted = sortedTiles()
  const key = sorted
    .map((tile) => [tile.source.window.id, ratio(tile)].join('/'))
    .join(',')
  if (key === layoutKey) return
  layoutKey = key
  revision++
  for (const tile of sorted) tile.label()
  if (!keepBounds && !host.presentation && !host.isFullScreen() && !host.isMaximized()) {
    const frame = host.getBounds(),
      content = host.getContentBounds()
    const area = screen.getDisplayMatching(frame).workArea
    const total = sorted.reduce((sum, tile) => sum + ratio(tile), 0)
    const horizontal =
      frame.width - content.width + (sorted.length - 1) * gap
    const vertical = frame.height - content.height + header
    const picture = Math.max(
      1,
      Math.min(
        frame.width - horizontal,
        area.width - horizontal,
        (area.height - vertical) * total,
      ),
    )
    const width = Math.round(picture + horizontal),
      height = Math.round(picture / total + vertical)
    host.setMinimumSize(Math.min(320, width), Math.min(200, height))
    host.setBounds({
      x: Math.max(area.x, Math.min(frame.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(frame.y, area.y + area.height - height)),
      width,
      height,
    })
  }
  position()
}

// Reloading a saved combination can reuse the host, the same device keys and
// even the same views. It never inherits a previously confirmed input.
export function pinMergedTile(key: string, purpose: 'input' | 'video' = 'input') {
  const parent = getMergedMirrorWindow(key)
  const tile = [...tiles.values()].find(t => t.source.deviceKey === key)
  if (!parent || !tile) return
  const original = arrangement
  // Recording reads the original document. An input preview additionally
  // belongs to the physical window in which the user confirmed it.
  return () => (purpose === 'video' || ((host?.presentation ?? host) === parent && !parent.isDestroyed())) &&
    original === arrangement &&
    tiles.get(tile.id) === tile && !tile.contents.isDestroyed() &&
    sources().some(s => s.window === tile.source.window && s.deviceKey === key)
}

export function mergedTapChoices() {
  if (!getMergedMirrorWindow()) return []
  sync()
  return sortedTiles().map(({ source: { deviceKey, heading } }) =>
    ({ key: deviceKey, name: [heading.name, heading.detail].filter(Boolean).join(' · ') }))
}

export function mergedDeviceKey(contents: WebContents) {
  if (!host || host.isDestroyed()) return
  return [...tiles.values()].find(tile => tile.contents === contents)?.source.deviceKey
}

export function getMergedMirrorWindow(deviceKey?: string) {
  if (!host || host.isDestroyed()) return undefined
  if (deviceKey) {
    sync()
    if (![...tiles.values()].some(tile => tile.source.deviceKey === deviceKey)) return undefined
  }
  return host?.presentation ?? host
}

function detachAll(parent: windows.MirrorWindow) {
  if (host !== parent) return
  parent.restoreFrame?.(false)
  clearInterval(interval)
  host = undefined
  for (const tile of tiles.values()) release(tile)
  manualOrder = undefined
  layoutKey = ''
}

export function closeMergedMirrors() {
  const parent = host
  if (parent) {
    detachAll(parent)
    if (!parent.isDestroyed()) parent.close()
  }
}

export function showMergedMirrors(provider: () => MirrorSource[]) {
  arrangement = Symbol()
  sources = provider
  if (host && !host.isDestroyed()) {
    sync()
    const current = host?.presentation ?? host
    current?.show()
    current?.focus()
    return
  }
  const parent = windows.create({
    name: 'merged-mirrors',
    width: 1200,
    height: 850,
    minWidth: 320,
    minHeight: 200,
    customTitlebar: false,
    acceptFirstMouse: true,
    preload: false,
  })
  parent.setTitle('Scrcpy Plus')
  host = parent
  parent.layoutViews = position
  parent.on('always-on-top-changed', () => {
    if (host === parent) {
      for (const tile of tiles.values()) tile.source.window.syncMirrorPin?.()
    }
  })
  parent.on('resize', position)
  parent.on('close', () => detachAll(parent))
  parent.on('closed', () => detachAll(parent))
  interval = setInterval(sync, 250)
  sync(true)
  if (host) parent.show()
}
