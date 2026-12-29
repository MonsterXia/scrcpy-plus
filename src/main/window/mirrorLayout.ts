import type { Rectangle } from 'electron'
import type { MirrorLayout, MirrorLayoutRequest } from 'common/types'
import type { PaneLayout } from 'common/mergedPane'
import type { MirrorSource } from './mergedMirrors'
import { closeMergedMirrors, showMergedMirrors, getMergedMirrorWindow } from './mergedMirrors'
import { arrangeMirrors, assertMirrorsCanArrange } from './arrangeMirrors'

let arranged: Map<number, Rectangle> | undefined
function geometry(provider: () => MirrorSource[]) {
  const bounds = new Map<number, Rectangle>()
  for (const { window } of provider()) {
    if (!window.isDestroyed()) bounds.set(window.id, window.getBounds())
  }
  return bounds
}
export function getMirrorLayout(provider: () => MirrorSource[]): MirrorLayout {
  if (getMergedMirrorWindow()) return 'merged'
  if (!arranged) return 'independent'
  const current = geometry(provider)
  if (!current.size || current.size !== arranged.size) return 'independent'
  for (const [id, bounds] of current) {
    const expected = arranged.get(id)
    // After reparenting, the renderer fits the video aspect ratio again.
    // Allow one DIP of size rounding against the original, never cumulative drift.
    if (!expected || bounds.x !== expected.x || bounds.y !== expected.y ||
      Math.abs(bounds.width - expected.width) > 1 || Math.abs(bounds.height - expected.height) > 1) return 'independent'
  }
  return 'side-by-side'
}
export function focusMirror(deviceKey: string, provider: () => MirrorSource[]) {
  if (typeof deviceKey !== 'string' || !deviceKey || deviceKey.length > 256) throw new Error('Invalid device key')
  const source = provider().find(source => source.deviceKey === deviceKey && !source.window.isDestroyed())
  if (!source) throw new Error('No active mirror')
  source.claimGui?.()
  const window = getMergedMirrorWindow(deviceKey) || source.window
  if (source.window.focusMirrorTile) return source.window.focusMirrorTile()
  if (window.isMinimized()) window.restore()
  window.show(); window.focus()
}

export function applyMirrorLayout(request: MirrorLayoutRequest, provider: () => MirrorSource[], area: Rectangle,
  paneLayout?: PaneLayout) {
  if (!request || !['independent', 'side-by-side', 'merged'].includes(request.layout) ||
    (request.deviceKeys !== undefined && (!Array.isArray(request.deviceKeys) || request.deviceKeys.length > 64 ||
      !request.deviceKeys.every(key => typeof key === 'string' && key.length > 0 && key.length <= 256))))
    throw new Error('Invalid mirror layout request')
  const keys = request.deviceKeys === undefined ? undefined : new Set(request.deviceKeys)
  const selected = () => provider().filter(source => !source.window.isDestroyed() && (!keys || keys.has(source.deviceKey)))
  const windows = selected().map(source => source.window)
  if (!windows.length) throw new Error('No active mirrors selected')
  if (request.layout === 'side-by-side') assertMirrorsCanArrange(windows)
  arranged = undefined
  if (request.layout === 'merged') {
    const preset = paneLayout && request.deviceKeys ? { layout: paneLayout, deviceKeys: request.deviceKeys } : undefined
    showMergedMirrors(selected, preset)
    return
  }
  closeMergedMirrors()
  for (const window of windows) window.restoreFrame?.(false)
  if (request.layout === 'side-by-side') {
    arrangeMirrors(windows, area)
    if (!keys) arranged = geometry(provider)
  }
  else {
    // Reveal the group, then activate just the front window.
    const front = windows[windows.length - 1]
    for (const window of windows) {
      if (window.isMinimized()) window.restore()
      if (window !== front && !window.isVisible()) window.showInactive()
    }
    front?.show()
  }
}
