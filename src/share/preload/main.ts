// SPDX-License-Identifier: MIT
import { ipcRenderer } from 'electron'
import type * as Contract from '../common/types'
import { invoke } from './util'

function on(channel: string, receive: (...payload: any[]) => void) {
  const forward = (_event: Electron.IpcRendererEvent, ...payload: any[]) => receive(...payload)
  ipcRenderer.on(channel, forward)
  return () => { ipcRenderer.removeListener(channel, forward) }
}

export default {
  on,
  clearLogs: invoke<(requestId?: string) => number>('clearLogs'),
  debugMainProcess: invoke<() => void>('debugMainProcess'),
  getCpuAndMem: invoke<Contract.IpcGetCpuAndMem>('getCpuAndMem'),
  getFileIcon: invoke<Contract.IpcGetFileIcon>('getFileIcon'),
  getLanguage: invoke<Contract.IpcGetLanguage>('getLanguage'),
  getLogs: invoke<Contract.IpcGetLogs>('getLogs'),
  getMemStore: invoke<Contract.IpcGetStore>('getMemStore'),
  getOpenFile: invoke<Contract.IpcGetOpenFile>('getOpenFile'),
  getProcessData: invoke<Contract.IpcGetProcessData>('getProcessData'),
  getTheme: invoke<Contract.IpcGetTheme>('getTheme'),
  isCustomTitlebar: invoke<Contract.IpcIsCustomTitlebar>('isCustomTitlebar'),
  killProcess: invoke<Contract.IpcKillProcess>('killProcess'),
  openDevtools: invoke<Contract.IpcOpenDevtools>('openDevtools'),
  openExternal: invoke<Contract.IpcOpenExternal>('openExternal'),
  openPath: invoke<Contract.IpcOpenPath>('openPath'),
  openWindow: invoke<Contract.IpcOpenWindow>('openWindow'),
  relaunch: invoke<() => void>('relaunch'),
  resolveResources: invoke<Contract.IpcResolveResources>('resolveResources'),
  saveApplicationLogs: invoke<(text: string) => boolean>('saveApplicationLogs'),
  sendToWindow: invoke<Contract.IpcSendToWindow>('sendToWindow'),
  setMemStore: invoke<Contract.IpcSetStore>('setMemStore'),
  showContextMenu: invoke<Contract.IpcShowContextMenu>('showContextMenu'),
  showItemInFolder: invoke<Contract.IpcShowItemInFolder>('showItemInFolder'),
  showOpenDialog: invoke<Contract.IpcShowOpenDialog>('showOpenDialog'),
  showProcess: invoke<() => void>('showProcess'),
  showSaveDialog: invoke<Contract.IpcShowSaveDialog>('showSaveDialog'),
  showTerminal: invoke<() => void>('showTerminal'),
  toggleDevTools: invoke<() => void>('toggleDevTools'),
  showVideo: invoke<Contract.IpcShowVideo>('showVideo'),
}
