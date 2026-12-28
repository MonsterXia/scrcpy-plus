// SPDX-License-Identifier: MIT
import { ipcMain } from 'electron'
import { mirrorOwner, type MirrorWindow } from 'share/main/lib/window'
import { getScreencastStore } from '../lib/store'

const harmony = new WeakSet<MirrorWindow>()

// Restore once per independent window, including when its page later reloads
// inside a merged window. Other Harmony windows keep their own current state.
export function restoreHarmonyPin(win: MirrorWindow) {
  harmony.add(win)
  if (getScreencastStore().get('alwaysOnTop') === true) win.setAlwaysOnTop(true)
}

export function initMirrorPin() {
  ipcMain.handle('mirrorPin', (event, expectedWindowId?: unknown) => {
    const owner = mirrorOwner(event.sender)
    if (!owner || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid mirror document')
    }
    const current = owner.mirrorHost ?? owner
    if (current.isDestroyed()) return
    // Never redirect a delayed click to a newly merged or split window.
    if (expectedWindowId === current.id) {
      current.setAlwaysOnTop(!current.isAlwaysOnTop())
      if ((current === owner || current === owner.presentation) && harmony.has(owner)) {
        getScreencastStore().set('alwaysOnTop', current.isAlwaysOnTop())
      }
    }
    owner.syncMirrorPin?.()
  })
}
