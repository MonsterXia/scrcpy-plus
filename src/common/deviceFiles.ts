// SPDX-License-Identifier: MIT

export const deviceFileHomes = {
  android: '/sdcard',
  harmony: '/data/local/tmp',
} as const

export interface DeviceFileEntry {
  name: string
  isDirectory: boolean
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
  | 'missing' | 'notFile' | 'notEmpty' | 'incomplete' | 'timeout' | 'failed'
  | 'renameUnsupported' | 'renameRecovery' | 'transferPath' | 'publishUnsupported' | 'publishRecovery'

export type DeviceFileResult =
  | { status: 'listed'; entries: DeviceFileEntry[] }
  | { status: 'done' | 'cancelled' }
  | { status: 'error'; error: DeviceFileError; recoveryPath?: string }

export type RunDeviceFiles = (key: string, request: DeviceFileRequest, id: string) => Promise<DeviceFileResult>

export function isDeviceFileName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value !== '.' && value !== '..' &&
    !/[/\p{Cc}\uFFFD]/u.test(value) && new TextEncoder().encode(value).length <= 255
}

export function deviceFilePath(directory: string, name: string) {
  return directory === '/' ? '/' + name : directory + '/' + name
}
