// SPDX-License-Identifier: MIT
import { create, getWin, loadPage } from 'share/main/lib/window'

interface CloseAttempt {
  event: Electron.Event
  unloadVeto?: Electron.Event
  reopen: boolean
}

const attempts = new WeakMap<ReturnType<typeof create>, CloseAttempt>()

export function showWin() {
  const existing = getWin('about')
  if (existing) {
    const attempt = attempts.get(existing)
    if (attempt) attempt.reopen = true
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return
  }

  const win = create({
    name: 'about',
    width: 360,
    height: 240,
    minWidth: 360,
    minHeight: 240,
    resizable: false,
  })
  win.on('close', event => attempts.set(win, { event, reopen: false }))
  win.webContents.on('will-prevent-unload', event => {
    const attempt = attempts.get(win)
    if (attempt) attempt.unloadVeto = event
  })
  win.once('closed', () => {
    // A cancelled close can be followed by destroy(), which skips the close event.
    const attempt = attempts.get(win)
    if (!attempt?.reopen || attempt.event.defaultPrevented) return
    if (attempt.unloadVeto && !attempt.unloadVeto.defaultPrevented) return
    if (!getWin('about')) showWin()
  })
  loadPage(win, { page: 'about' })
}
