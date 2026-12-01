// SPDX-License-Identifier: MIT
import { create, getWin, loadPage } from '../lib/window'

interface VideoSession {
  url: string
  closing?: { reopen: boolean }
}

const sessions = new WeakMap<ReturnType<typeof create>, VideoSession>()

export function showWin(url: string) {
  const current = getWin('video')
  const session = current && sessions.get(current)
  if (current && session) {
    session.url = url
    if (session.closing) {
      // close is cancellable and closed can arrive after this IPC call.
      session.closing.reopen = true
    } else {
      if (current.isMinimized()) current.restore()
      current.focus()
      current.webContents.send('setVideoUrl', url)
    }
    return
  }

  const win = create({ name: 'video', width: 640, height: 480, minWidth: 480, minHeight: 320 })
  const state: VideoSession = { url }
  sessions.set(win, state)

  function cancelClose() {
    const requested = state.closing?.reopen
    state.closing = undefined
    if (requested && getWin('video') === win) showWin(state.url)
  }
  win.on('close', event => {
    const closing = { reopen: false }
    state.closing = closing
    // A later listener may cancel the native close event.
    queueMicrotask(() => {
      if (event.defaultPrevented && state.closing === closing) cancelClose()
    })
  })
  win.webContents.on('will-prevent-unload', event => {
    // Electron interprets preventDefault on this event as allowing the unload.
    queueMicrotask(() => { if (!event.defaultPrevented) cancelClose() })
  })
  win.once('closed', () => {
    if (state.closing?.reopen && !getWin('video')) showWin(state.url)
  })
  // Replay the latest selection after the route has subscribed, including on reload.
  win.webContents.on('did-finish-load', () => {
    if (getWin('video') === win && !win.webContents.isDestroyed()) {
      win.webContents.send('setVideoUrl', state.url)
    }
  })
  loadPage(win, { page: 'video', videoUrl: url })
}
