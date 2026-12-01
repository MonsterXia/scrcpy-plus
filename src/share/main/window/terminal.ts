// SPDX-License-Identifier: MIT
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { create, loadPage, sendTo } from '../lib/window'

let logWindow: ReturnType<typeof create> | undefined
// Electron can keep a window alive between close and closed while the page
// runs beforeunload. A cancelled attempt still leaves the same window usable.
let closing: {
  event: Electron.Event
  unloadVeto?: Electron.Event
  requested: boolean
} | undefined
let history: string[] = []
let capturing = false
let handlersInstalled = false

export function showWin() {
  registerHandlers()
  if (logWindow && !logWindow.isDestroyed()) {
    if (closing) closing.requested = true
    if (logWindow.isMinimized?.()) logWindow.restore()
    logWindow.focus()
    return
  }
  const win = create({
    name: 'terminal',
    width: 960,
    height: 640,
    minWidth: 960,
    minHeight: 640,
    menu: false,
  })
  logWindow = win
  closing = undefined
  win.on('close', event => {
    closing = { event, requested: false }
  })
  win.webContents.on?.('will-prevent-unload', event => {
    if (closing) closing.unloadVeto = event
  })
  win.once('closed', () => {
    if (logWindow !== win) return
    const reopen = closing?.requested && !closing.event.defaultPrevented &&
      (!closing.unloadVeto || closing.unloadVeto.defaultPrevented)
    logWindow = undefined
    closing = undefined
    if (reopen) showWin()
  })
  loadPage(win, { page: 'terminal' })
}

function capture(stream: NodeJS.WriteStream) {
  const write = stream.write
  stream.write = function (this: NodeJS.WriteStream, ...args: any[]) {
    const accepted = Reflect.apply(write, this, args) as boolean
    const chunk = args[0]
    const text = typeof chunk === 'string'
      ? chunk
      : ArrayBuffer.isView(chunk)
        ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString()
        : undefined
    if (text !== undefined) {
      history.push(text)
      if (logWindow && !logWindow.isDestroyed()) {
        try {
          sendTo('terminal', 'addLog', text)
        } catch {
          // The renderer can disappear during delivery. Keep the stream's result.
        }
      }
    }
    return accepted
  }
}

// The opt-in marker shares the live stream's IPC ordering. Public callers
// still receive just an array (read) or zero (clear), with no event required.
function markBoundary(event: IpcMainInvokeEvent, requestId?: string) {
  if (typeof requestId !== 'string' || !logWindow || logWindow.isDestroyed()) return
  if (event.sender === logWindow.webContents && !event.sender.isDestroyed()) {
    event.sender.send('terminalLogBoundary', requestId)
  }
}

function registerHandlers() {
  if (handlersInstalled) return
  handlersInstalled = true
  ipcMain.handle('getLogs', (event, requestId?: string) => {
    markBoundary(event, requestId)
    return history.slice()
  })
  ipcMain.handle('clearLogs', (event, requestId?: string) => {
    history = []
    markBoundary(event, requestId)
    return 0
  })
}

export function init() {
  if (capturing) return
  capturing = true
  capture(process.stdout)
  capture(process.stderr)
  process.on('uncaughtException', error => console.error(error))
  process.on('unhandledRejection', reason => console.error(reason))
}
