// SPDX-License-Identifier: MIT
import { ipcMain, type BrowserWindow } from 'electron'
import { minimumMirrorOpacity, type MirrorOpacity } from 'common/mirrorOpacity'
import { mirrorOwner, sendToMirrors } from 'share/main/lib/window'

const unavailable = new WeakSet<BrowserWindow>()

function preview(win: BrowserWindow, percent?: number) {
  if (unavailable.has(win)) return null
  try {
    if (percent !== undefined) win.setOpacity(percent / 100)
    // Windows rounds to an 8-bit alpha. Detect platforms that ignore writes.
    const actual = Math.round(win.getOpacity() * 100)
    if (actual >= minimumMirrorOpacity && actual <= 100 &&
      (percent === undefined || actual === percent)) return actual
  } catch {
    // A compositor may reject changes even when the API exists.
  }
  try { win.setOpacity(1) } catch { /* Unsupported window. */ }
  unavailable.add(win)
  return null
}

export function initMirrorOpacity() {
  ipcMain.handle('mirrorOpacity', (event, change?: unknown) => {
    const owner = mirrorOwner(event.sender)
    if (!owner || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid mirror document')
    }
    const current = owner.mirrorHost ?? owner
    if (current.isDestroyed()) return
    let percent: number | undefined
    if (change !== undefined) {
      if (!change || typeof change !== 'object' || !('windowId' in change) ||
        !('percent' in change) || typeof change.percent !== 'number' ||
        !Number.isInteger(change.percent) || change.percent < minimumMirrorOpacity || change.percent > 100) {
        throw new Error('Invalid mirror opacity')
      }
      if (change.windowId === current.id) percent = change.percent
    }
    const state: MirrorOpacity = { windowId: current.id, percent: preview(current, percent) }
    if (percent === undefined) event.sender.send('mirrorOpacityChanged', state)
    else sendToMirrors(current, 'mirrorOpacityChanged', state)
  })
}
