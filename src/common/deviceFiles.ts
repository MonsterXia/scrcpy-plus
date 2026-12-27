// SPDX-License-Identifier: MIT
import type { MirrorPlatform } from './types'

export const deviceFileHomes = {
  android: '/sdcard',
  harmony: '/data/local/tmp',
} as const

export function deviceFilePlatform(platform: MirrorPlatform | undefined): MirrorPlatform {
  return platform ?? 'harmony'
}

export const deviceFilePhaseEvent = 'deviceFilePhase'
export const deviceFileBatchEvent = 'deviceFileBatch'
export type DeviceFilePhase = 'transfer' | 'committing'

export interface DeviceFileEntry {
  name: string
  // Includes symbolic links that resolve to directories.
  isDirectory: boolean
  kind: 'directory' | 'file' | 'symlink' | 'other'
}

export type DeviceFileRequest = { path: string } & (
  | { op: 'list' }
  | { op: 'upload' }
  | { op: 'download'; name: string }
  | { op: 'batchUpload' }
  | { op: 'batchDownload'; names: string[] }
  | { op: 'delete' | 'mkdir'; name: string }
  | { op: 'rename'; name: string; newName: string }
)

export type DeviceFileError =
  | 'invalid' | 'unavailable' | 'busy' | 'permission' | 'exists'
  | 'missing' | 'directoryMissing' | 'notDirectory' | 'directoryPermission' | 'directoryIncomplete'
  | 'notFile' | 'notEmpty' | 'incomplete' | 'timeout' | 'failed' | 'digestUnsupported' | 'localFolderChanged'
  | 'renameUnsupported' | 'renameRecovery' | 'transferPath' | 'publishUnsupported' | 'publishRecovery'
  | 'downloadRecovery' | 'downloadSaveUnsupported' | 'cleanupFailed'

export type DeviceFileResult =
  | { status: 'listed'; entries: DeviceFileEntry[]; connectionGeneration?: number }
  | { status: 'done' | 'cancelled' }
  | { status: 'error'; error: DeviceFileError; recoveryPath?: string }
  | { status: 'batch'; batch: DeviceFileBatch }

export interface DeviceFileBatchItem {
  name: string
  local: string
  status: 'queued' | 'transfer' | 'committing' | 'done' | 'failed' | 'skipped' | 'recovery'
  error?: DeviceFileError | 'cancelled'
  recoveryPath?: string
}

export interface DeviceFileBatch {
  direction: 'upload' | 'download'
  deviceKey: string
  deviceLabel: string
  path: string
  items: DeviceFileBatchItem[]
}

export type DeviceFileBatchUpdate =
  | { stage: 'confirm'; batch: DeviceFileBatch }
  | { stage: 'progress'; index: number; item: DeviceFileBatchItem }

export type DeviceFileRecovery = Extract<DeviceFileResult, { status: 'error' }> & {
  id: string
  deviceKey: string
  deviceLabel: string
  recoveryPath: string
}

export type RunDeviceFiles<Drop = File> = (key: string, request: DeviceFileRequest, id: string,
  connectionGeneration?: number, dropped?: Drop[]) => Promise<DeviceFileResult>

export function isDeviceFileName(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && value.length > 0 && value !== '.' && value !== '..' &&
    !/[/\p{Cc}\uFFFD]/u.test(value) && new TextEncoder().encode(value).length <= 255
}

export function deviceFilePath(directory: string, name: string) {
  return directory === '/' ? '/' + name : directory + '/' + name
}
