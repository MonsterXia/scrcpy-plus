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
  | { op: 'delete' | 'mkdir'; name: string }
  | { op: 'rename'; name: string; newName: string }
)

export type DeviceFileError =
  | 'invalid' | 'unavailable' | 'busy' | 'permission' | 'exists'
  | 'missing' | 'directoryMissing' | 'notDirectory' | 'directoryPermission' | 'directoryIncomplete'
  | 'notFile' | 'notEmpty' | 'incomplete' | 'timeout' | 'failed' | 'digestUnsupported'
  | 'renameUnsupported' | 'renameRecovery' | 'transferPath' | 'publishUnsupported' | 'publishRecovery'
  | 'downloadRecovery' | 'downloadSaveUnsupported' | 'cleanupFailed'

export type DeviceFileResult =
  | { status: 'listed'; entries: DeviceFileEntry[] }
  | { status: 'done' | 'cancelled' }
  | { status: 'error'; error: DeviceFileError; recoveryPath?: string }

export type DeviceFileRecovery = Extract<DeviceFileResult, { status: 'error' }> & {
  id: string
  deviceKey: string
  deviceLabel: string
  recoveryPath: string
}

export type RunDeviceFiles = (key: string, request: DeviceFileRequest, id: string, connectionGeneration?: number) => Promise<DeviceFileResult>

export function isDeviceFileName(value: unknown): value is string {
  return typeof value === 'string' && value.isWellFormed() && value.length > 0 && value !== '.' && value !== '..' &&
    !/[/\p{Cc}\uFFFD]/u.test(value) && new TextEncoder().encode(value).length <= 255
}

export function deviceFilePath(directory: string, name: string) {
  return directory === '/' ? '/' + name : directory + '/' + name
}
