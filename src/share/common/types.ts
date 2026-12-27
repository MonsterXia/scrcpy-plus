// SPDX-License-Identifier: MIT
import type * as Electron from 'electron'

export interface IModalProps {
  visible: boolean
  onClose: () => void
}

// IPC signatures describe the main side. Preload's invoke wraps synchronous results.
type Command<Args extends unknown[]> = (...args: Args) => void
type FileDialog<Options, Selection> = (options: Options) => Promise<Selection>

export type IpcGetLanguage = () => string
export type IpcGetTheme = () => string
export type IpcIsCustomTitlebar = () => boolean
// The marker orders the snapshot relative to live output. Filtering happens in the viewer.
export type IpcGetLogs = (requestId?: string) => string[]

// The same store bridge serves multiple windows with different value schemas.
export type IpcGetStore = (key: string) => any
export type IpcSetStore = Command<[key: string, value: any]>

type WindowDimensions = Pick<
  Electron.BrowserWindowConstructorOptions,
  'width' | 'height' | 'minWidth' | 'minHeight'
>

export type IpcOpenWindow = Command<[url: string, name?: string, dimensions?: WindowDimensions]>
export type IpcSendToWindow = Command<[name: string, channel: string, ...payload: any[]]>
export type IpcShowContextMenu = Command<[x: number, y: number, template: any]>
export type IpcShowVideo = Command<[url: string]>
export type IpcOpenExternal = Command<[url: string]>

export type IpcShowOpenDialog = FileDialog<Electron.OpenDialogOptions, Electron.OpenDialogReturnValue>
export type IpcShowSaveDialog = FileDialog<Electron.SaveDialogOptions, Electron.SaveDialogReturnValue>
export type IpcGetOpenFile = (extension: string) => string | void
export type IpcGetFileIcon = (extension: string) => Promise<string>
export type IpcResolveResources = (relativePath: string) => string
export type IpcOpenPath = Command<[file: string]>
export type IpcShowItemInFolder = Command<[file: string]>

// Desktop process monitor. Extra samplers may supply only identity and usage.
type ProcessUsage = {
  cpu: number
  memory: number
}

export interface DesktopProcess extends ProcessUsage {
  pid: number
  type: string
  name: string
  managed?: boolean
  creationTime?: number
  webContentsId?: number
}

export type IpcGetCpuAndMem = () => Promise<ProcessUsage>
export type IpcGetProcessData = () => Promise<DesktopProcess[]>
export type IpcKillProcess = Command<[pid: number, creationTime?: number]>
export type IpcOpenDevtools = Command<[webContentsId: number]>
