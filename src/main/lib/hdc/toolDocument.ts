// SPDX-License-Identifier: MIT
import { ipcMain, type WebContents, type WebFrameMain } from 'electron'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'

export interface ToolDocument {
  signal: AbortSignal
  send(channel: string, ...args: unknown[]): void
}

let workspace: WebContents | undefined
let ready = false
let document: ToolDocument | undefined
let retire: (() => void) | undefined

export function initHarmonyToolDocument(contents: WebContents) {
  workspace = contents
  ready = false
  const invalidate = () => {
    if (workspace !== contents) return
    ready = false
    retire?.()
    retire = undefined
    document = undefined
  }
  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) invalidate()
  })
  contents.on('render-process-gone', invalidate)
  contents.on('did-navigate', () => {
    if (workspace === contents) ready = true
  })
  contents.once('destroyed', () => {
    invalidate()
    if (workspace === contents) workspace = undefined
  })
}

function own(frame: WebFrameMain, contents: WebContents): ToolDocument {
  const lifetime = new AbortController()
  retire = () => lifetime.abort(new Error('HarmonyOS tool document closed'))
  return {
    signal: lifetime.signal,
    send(channel, ...args) {
      if (!lifetime.signal.aborted && !contents.isDestroyed() && contents.mainFrame === frame) {
        frame.send(channel, ...args)
      }
    },
  }
}

export function registerHarmonyToolHandler<Args extends unknown[], Result>(
  channel: string, handle: (owner: ToolDocument, ...args: Args) => Result,
) {
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  ipcMain.handle(channel, (event, ...args: Args) => {
    if (!ready || workspace !== event.sender || event.senderFrame !== workspace.mainFrame || event.senderFrame?.url !== url) {
      throw new Error('HarmonyOS tool workspace unavailable')
    }
    document ??= own(event.senderFrame, workspace)
    return handle(document, ...args)
  })
}
