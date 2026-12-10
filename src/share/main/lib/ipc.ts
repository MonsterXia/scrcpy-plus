// SPDX-License-Identifier: MIT
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { IpcMainInvokeEvent, OpenDialogOptions, SaveDialogOptions } from 'electron'
import { argv, platform } from 'node:process'
import type { IpcGetOpenFile, IpcOpenWindow } from '../../common/types'
import { isDev } from '../../common/util'
import { showWin as showTerminal } from '../window/terminal'
import { showWin as showVideo } from '../window/video'
import { getCpuAndMem, showWin as showProcess } from '../window/process'
import { showContextMenu } from './contextMenu'
import { getFileIcon } from './fileIcon'
import { getMemStore } from './store'
import { getOpenFileFromArgv, handleEvent, resolveResources } from './util'
import { create, mirrorOwner, pageContents, sendAll, sendTo } from './window'
import type { MirrorWindow } from './window'

const openWindow: IpcOpenWindow = (url, name, dimensions) => {
  const { width, height, minWidth, minHeight } = dimensions ?? {}
  const win = create({
    name: name || url,
    width,
    height,
    minWidth,
    minHeight,
    preload: false,
    customTitlebar: false,
    menu: false,
  })
  // Loading is independent of the IPC response, as for the other tool windows.
  void win.loadURL(url).catch(() => {})
}

let openedFile = ''
// macOS can deliver this event before the app's ready-time IPC registration.
if (platform === 'darwin') {
  app.on('open-file', (_event, file) => { openedFile = file })
}

const getOpenFile: IpcGetOpenFile = extension => {
  if (typeof extension !== 'string') return ''
  if (platform === 'darwin' && openedFile.endsWith(extension)) return openedFile
  return getOpenFileFromArgv(argv, extension)
}

function openExternal(url: unknown) {
  if (typeof url !== 'string' || !URL.canParse(url)) return
  const target = new URL(url)
  if (target.protocol === 'https:' || target.protocol === 'http:') {
    return shell.openExternal(target.href)
  }
}

function resolveResourcePath(resource: unknown) {
  // The renderer can name shipped resources, including from a Windows path.
  if (typeof resource !== 'string' || /^[\\/]/.test(resource) || resource.includes(':') ||
      [...resource].some(character => character < ' ') ||
      resource.split(/[\\/]/).some(part => /[. ]$/.test(part))) {
    throw new Error('Invalid resource path')
  }
  return resolveResources(resource)
}

function senderWindow({ sender, senderFrame }: IpcMainInvokeEvent): MirrorWindow | undefined {
  if (sender.isDestroyed() || !senderFrame || senderFrame !== sender.mainFrame) return
  const owner = mirrorOwner(sender) ?? BrowserWindow.fromWebContents(sender)
  if (owner && !owner.isDestroyed() && pageContents(owner) === sender) return owner
}

export function init() {
  const memory = getMemStore()
  const requests = {
    showOpenDialog: (options: OpenDialogOptions) => dialog.showOpenDialog(options),
    showSaveDialog: (options: SaveDialogOptions) => dialog.showSaveDialog(options),
    openExternal,
    openPath: (file: string) => { void shell.openPath(file) },
    showItemInFolder: (file: string) => shell.showItemInFolder(file),
    openWindow,
    sendToWindow: sendTo,
    getMemStore: (key: string) => memory.get(key),
    setMemStore: (key: string, value: unknown) => memory.set(key, value),
    relaunch: () => {
      app.relaunch()
      app.quit()
    },
    getOpenFile,
    resolveResources: resolveResourcePath,
    getFileIcon,
    showTerminal: () => { showTerminal() },
    showVideo: (url: string) => { showVideo(url) },
    showProcess: () => { showProcess() },
    getCpuAndMem,
  }

  for (const [channel, handler] of Object.entries(requests)) handleEvent(channel, handler)
  ipcMain.handle('isCustomTitlebar', event => senderWindow(event)?.customTitlebar ?? true)
  ipcMain.handle('toggleDevTools', event => {
    if (isDev() && senderWindow(event)) event.sender.toggleDevTools()
  })
  ipcMain.handle('showContextMenu', showContextMenu)
  memory.on('change', (key, value) => sendAll('changeMemStore', key, value))
}
