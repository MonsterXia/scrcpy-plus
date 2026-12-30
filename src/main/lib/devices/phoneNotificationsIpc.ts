// SPDX-License-Identifier: MIT
import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import { pathToFileURL } from 'node:url'
import { isDev } from 'share/common/util'
import { resolve } from 'share/main/lib/util'
import type { ITarget } from 'common/types'
import type { NotificationView } from 'common/phoneNotifications'
import { streamAndroidNotifications } from './androidNotificationSocket'
import { PhoneNotifications } from './phoneNotifications'

export function initPhoneNotifications(contents: WebContents, find: (key: string) => ITarget | undefined) {
  const url = isDev() ? 'http://localhost:8080/' : pathToFileURL(resolve('renderer/index.html')).href
  const workspace = BrowserWindow.fromWebContents(contents)
  const inbox = new PhoneNotifications(find, streamAndroidNotifications)
  const clear = () => inbox.stop()
  workspace?.on('hide', clear)
  workspace?.on('minimize', clear)
  contents.on('did-start-navigation', clear)
  contents.on('render-process-gone', clear)
  contents.on('destroyed', clear)
  ipcMain.handle('phoneNotifications', (event, value: unknown): NotificationView => {
    if (
      contents.isDestroyed() ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame?.url !== url ||
      !workspace?.isVisible() ||
      workspace.isMinimized()
    )
      return { state: 'unavailable' }
    return inbox.request(value)
  })
  return () => {
    clear()
    ipcMain.removeHandler('phoneNotifications')
    workspace?.off('hide', clear)
    workspace?.off('minimize', clear)
    contents.off('did-start-navigation', clear)
    contents.off('render-process-gone', clear)
    contents.off('destroyed', clear)
  }
}
