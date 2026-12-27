// SPDX-License-Identifier: MIT
import { ipcRenderer } from 'electron'
import type * as Device from 'common/types'

// The first argument is either a target key or a handle returned for that target.
type Request<Key extends string> = (key: Key, ...payload: any[]) => unknown
type RoutedRequest = Request<string> | Request<Device.ShellSessionId> | Request<Device.DeviceLogStreamId>

function route<Operation extends RoutedRequest>(channel: string) {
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
  activateShell: route<Device.IpcActivateShell>('activateShell'),
  writeShell: route<Device.IpcWriteShell>('writeShell'),
  killShell: route<Device.IpcKillShell>('killShell'),
  openDeviceLogs: route<Device.IpcOpenDeviceLogs>('openDeviceLogs'),
  pauseDeviceLogs: route<Device.IpcControlDeviceLogs>('pauseDeviceLogs'),
  resumeDeviceLogs: route<Device.IpcControlDeviceLogs>('resumeDeviceLogs'),
  closeDeviceLogs: route<Device.IpcControlDeviceLogs>('closeDeviceLogs'),
}
