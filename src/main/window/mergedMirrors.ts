import { screen } from 'electron'
import type { IpcMainInvokeEvent, WebContents, WebContentsView } from 'electron'
import type { MergedPaneRequest, PaneArrangement, PaneLayout } from 'common/mergedPane'
import type { MirrorHeading, MirrorPlatform } from 'common/types'
import { mirrorTileGap as gap } from 'common/mirrorFrame'
import { paneGeometry } from './paneGeometry'
import * as windows from 'share/main/lib/window'

export interface MirrorSource {
  window: windows.MirrorWindow
  platform: MirrorPlatform
  deviceKey: string
  heading: MirrorHeading
  live?(): boolean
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
// A display choice only. This never selects the leader of a tap group.
let spotlight: Tile | undefined
let requestedFocus: Tile | undefined
const tiles = new Map<number, Tile>()
let manualOrder: Tile[] | undefined
let layout: PaneLayout = 'row'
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
          sortedTiles().indexOf(tile) + 1, tiles.size, revision, layout,
          spotlight && (spotlight === tile ? 'primary' : 'thumbnail'), source.live?.() !== false)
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
    if (requestedFocus === tile && !tile.contents.isDestroyed()) {
      if (spotlight && spotlight !== tile) {
        spotlight = tile.source.live?.() === false ? undefined : tile
        sync(false, true)
      }
      tile.contents.focus()
    }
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
  if (spotlight === tile) spotlight = undefined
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
  child.syncMirrorDisplay?.()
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
  if (request.action === 'spotlight' || request.action === 'restore' || request.action === 'cycle') {
    let focus = tile
    if (request.action === 'restore') {
      if (spotlight !== tile) return
      spotlight = undefined
    } else if (request.action === 'cycle') {
      if (tile !== spotlight || (request.delta !== 1 && request.delta !== -1)) return
      const live = ordered.filter(member => member.source.live?.() !== false)
      if (live.length < 2) return
      focus = live[(live.indexOf(tile) + request.delta + live.length) % live.length]
      spotlight = focus
    } else {
      if (ordered.length < 2 || tile.source.live?.() === false) return
      spotlight = tile
    }
    sync(false, true)
    if (tiles.get(focus.id) === focus && !focus.contents.isDestroyed()) {
      requestedFocus = focus
      focus.contents.focus()
    }
    return
  }
  if (spotlight && spotlight !== tile) return
  if (request.action === 'layout') {
    if (request.layout === 'row' || request.layout === 'column' || request.layout === 'grid') {
      spotlight = undefined
      layout = request.layout
      sync(false, true)
    }
    return
  }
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
      return x >= r.x && x < r.x + r.width && y >= r.y + (host?.presentation ? 0 : toolInset) && y < r.y + r.height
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
  if (!sorted.length) return
  const primary = spotlight ? sorted.indexOf(spotlight) : -1
  const rects = paneGeometry(layout, sorted.map(ratio), inset, primary).rectangles(width, height)
  sorted.forEach((tile, i) => {
    if (tile.contents.isDestroyed()) return
    const visible = !fullscreenTile || fullscreenTile === tile
    tile.view.setVisible(visible)
    if (visible) tile.view.setBounds(fullscreenTile ? { x: 0, y: 0, width, height } : rects[i])
  })
}

interface PreparedPreset { layout: PaneLayout; members: MirrorSource[] }

function sync(initial = false, keepBounds = false, preset?: PreparedPreset) {
  if (!host || host.isDestroyed()) return
  const active = preset?.members ?? sources().filter(
    (s) => !s.window.isDestroyed() && s.window.mirrorView,
  )
  const ids = new Set(active.map((s) => s.window.id))
  const membershipChanged = tiles.size !== ids.size || active.some(s => !tiles.has(s.window.id))
  if (membershipChanged) host.restoreFrame?.()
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
  if (membershipChanged) host.syncMirrorDisplay?.('regroup')
  if (preset) {
    // Never match a replacement by its provider order or current title.
    manualOrder = preset.members.map(source => tiles.get(source.window.id)!)
    layout = preset.layout
  }
  const sorted = sortedTiles()
  if (sorted.length < 2 || spotlight?.source.live?.() === false) spotlight = undefined
  const key = layout + ':' + (spotlight?.id ?? '') + ':' + sorted
    .map((tile) => [tile.id, ratio(tile), tile.source.live?.()].join('/'))
    .join(',')
  if (key === layoutKey) return
  layoutKey = key
  revision++
  for (const tile of sorted) tile.label()
  const current = host.presentation ?? host
  const frame = current.getBounds(), content = current.getContentBounds()
  const area = screen.getDisplayMatching(frame).workArea
  // Keep the normal host's constraints current even when its views live in a
  // borderless presentation. Restoring or resizing must honor the new rows.
  const dimensions = paneGeometry(layout, sorted.map(ratio), toolInset, spotlight ? sorted.indexOf(spotlight) : -1)
  const normal = host.getBounds(), inner = host.getContentBounds()
  const minWidth = Math.min(area.width, Math.max(320, dimensions.minimumWidth + normal.width - inner.width))
  const minHeight = Math.min(area.height, Math.max(200, dimensions.minimumHeight + normal.height - inner.height))
  if (current !== host) host.setMinimumSize(minWidth, minHeight)
  current.setMinimumSize(minWidth, minHeight)
  let width = frame.width, height = frame.height
  if (!spotlight && layout === 'row' && !keepBounds && !host.presentation) {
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
    width = Math.max(minWidth, Math.round(picture + horizontal))
    height = Math.round((width - horizontal) / total + vertical)
  }
  if (!current.isFullScreen() && !current.isMaximized()) {
    width = Math.max(minWidth, Math.min(area.width, width))
    height = Math.max(minHeight, Math.min(area.height, height))
    current.setBounds({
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
export function pinMergedTile(key: string, purpose: 'input' | 'video' | 'selection' = 'input') {
  const parent = getMergedMirrorWindow(key)
  const tile = [...tiles.values()].find(t => t.source.deviceKey === key)
  if (!parent || !tile) return
  const original = arrangement
  const paneRevision = revision
  // Recording reads the original document. An input preview additionally
  // belongs to the physical window in which the user confirmed it.
  return () => (purpose === 'video' || ((host?.presentation ?? host) === parent && !parent.isDestroyed())) &&
    (purpose !== 'selection' || (revision === paneRevision && (!spotlight || spotlight === tile) &&
      (!fullscreenTile || fullscreenTile === tile))) &&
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
  layout = 'row'
  layoutKey = ''
}

export function closeMergedMirrors() {
  const parent = host
  if (parent) {
    detachAll(parent)
    if (!parent.isDestroyed()) parent.close()
  }
}

export function getMergedArrangement(): PaneArrangement | undefined {
  if (!getMergedMirrorWindow()) return
  const active = sources()
  const ordered = sortedTiles()
  if (!ordered.length || ordered.length !== active.length || ordered.some(({ source }) =>
    source.window.isDestroyed() || source.live?.() === false ||
    !active.some(s => s.window === source.window && s.deviceKey === source.deviceKey))) return
  return { layout, deviceKeys: ordered.map(t => t.source.deviceKey) }
}

function preparePreset(active: MirrorSource[], preset: PaneArrangement): PreparedPreset {
  const byKey = new Map(active.map(s => [s.deviceKey, s]))
  const keys = preset.deviceKeys
  if (!keys.length || byKey.size !== active.length || keys.length !== active.length ||
      new Set(keys).size !== keys.length || new Set(active.map(s => s.window.id)).size !== keys.length)
    throw new Error('Mirror windows changed')
  const members = keys.map(key => {
    const source = byKey.get(key)
    if (!source || source.window.isDestroyed() || !source.window.mirrorView) throw new Error('Mirror windows changed')
    return source
  })
  return { layout: preset.layout, members }
}

export function showMergedMirrors(provider: () => MirrorSource[], requested?: PaneArrangement) {
  const preset = requested && preparePreset(provider(), requested)
  arrangement = Symbol()
  spotlight = undefined
  sources = provider
  if (host && !host.isDestroyed()) {
    sync(false, false, preset)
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
  sync(true, false, preset)
  if (host) parent.show()
}
