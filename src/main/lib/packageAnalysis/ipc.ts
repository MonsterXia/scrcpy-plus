// SPDX-License-Identifier: MIT
import { pathToFileURL } from 'node:url'
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { AnalysisResult } from 'common/packageAnalysis'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import { analyzePackage } from './analyze'

export function initPackageAnalysis(contents: WebContents) {
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  let active: { id: string; controller: AbortController; done: Promise<AnalysisResult> } | undefined
  let disposed = false
  function owner(event: IpcMainInvokeEvent) {
    return !disposed && event.sender === contents && event.senderFrame === contents.mainFrame &&
      event.senderFrame?.url === url
  }
  ipcMain.handle('analyzePackage', async (event, id: string, file: string): Promise<AnalysisResult> => {
    if (!owner(event) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) return { error: 'invalid' }
    if (active) return { error: 'busy' }
    const controller = new AbortController()
    const done = analyzePackage(file, controller.signal)
    active = { id, controller, done }
    try {
      const result = await done
      return controller.signal.aborted || !owner(event) ? { error: 'cancelled' } : result
    } finally {
      active = undefined
    }
  })
  const cancel = () => active?.controller.abort()
  ipcMain.handle('cancelPackageAnalysis', (event, id: string) => {
    if (owner(event) && active?.id === id) cancel()
  })
  contents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  })
  contents.on('render-process-gone', cancel)
  contents.once('destroyed', cancel)
  return async () => {
    disposed = true
    cancel()
    await active?.done
  }
}
