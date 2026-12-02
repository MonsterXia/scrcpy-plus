// SPDX-License-Identifier: MIT
import { ipcRenderer } from 'electron'
import type * as Device from 'common/types'

// The first argument is either a target key or a handle returned for that target.
function route<Operation extends (key: string, ...payload: any[]) => unknown>(channel: string) {
  return (...args: Parameters<Operation>): Promise<Awaited<ReturnType<Operation>>> => {
    const [key] = args
    const destination = key.startsWith('android:') ? `android:${channel}` : channel
    return ipcRenderer.invoke(destination, ...args)
  }
}

export const deviceTools = {
  getBundles: route<Device.IpcGetBundles>('getBundles'),
  getBundleInfos: route<Device.IpcGetBundleInfos>('getBundleInfos'),
  getTopBundle: route<Device.IpcGetTopBundle>('getTopBundle'),
  startBundle: route<Device.IpcStartBundle>('startBundle'),
  stopBundle: route<Device.IpcStopBundle>('stopBundle'),
  installBundle: route<Device.IpcInstallBundle>('installBundle'),
  uninstallBundle: route<Device.IpcUninstallBundle>('uninstallBundle'),
  cleanBundleCache: route<Device.IpcCleanBundleCache>('cleanBundleCache'),
  cleanBundleData: route<Device.IpcCleanBundleData>('cleanBundleData'),
  getProcesses: route<Device.IpcGetProcesses>('getProcesses'),
  getWebviews: route<Device.IpcGetWebviews>('getWebviews'),
  dumpLayout: route<Device.IpcDumpWindowHierarchy>('dumpWindowHierarchy'),
  screencap: route<Device.IpcScreencap>('screencap'),
  createShell: route<Device.IpcCreateShell>('createShell'),
  writeShell: route<Device.IpcWriteShell>('writeShell'),
  killShell: route<Device.IpcKillShell>('killShell'),
  openHilog: route<Device.IpcOpenHilog>('openHilog'),
  pauseHilog: route<Device.IpcPauseHilog>('pauseHilog'),
  resumeHilog: route<Device.IpcResumeHilog>('resumeHilog'),
  closeHilog: route<Device.IpcCloseHilog>('closeHilog'),
}
