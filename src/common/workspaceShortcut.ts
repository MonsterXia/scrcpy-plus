// SPDX-License-Identifier: MIT
import type { ITarget, WorkspaceShortcut } from './types'
import { deviceId } from './deviceIdentity'

export const shortcutsKey = 'workspaceShortcuts'
// Electron assigns this accelerator to the toggleDevTools menu role.
export const developerToolsChord = 'Ctrl+Shift+I'

export function targetKey(binding: WorkspaceShortcut) {
  return JSON.stringify([binding.deviceId, binding.kind, binding.androidUserId, binding.bundleId])
}

export function shortcutDevice(id: string, targets: ITarget[], errors: string[]) {
  const device = targets.find(item => deviceId(item, targets) === id)
  if (!device || errors.includes(device.platform) || device.state !== 'ready') return
  const generation = device.platform === 'android' ? device.androidAttachment : device.connectionGeneration
  if (generation !== undefined && Number.isSafeInteger(generation) && generation > 0) return device
}

const supported = /^Ctrl\+Shift\+[A-Z0-9]$/
export function currentShortcut(value: unknown): value is WorkspaceShortcut {
  if (!value || typeof value !== 'object') return false
  const { chord, kind, deviceId: id, deviceLabel, bundleId, appLabel, androidUserId } = value as WorkspaceShortcut
  if (typeof chord !== 'string' || !supported.test(chord) || chord === developerToolsChord || typeof deviceLabel !== 'string' || !deviceLabel ||
      typeof id !== 'string' || !/^(?:android\/android:|ios\/ios:|harmony\/)[a-zA-Z0-9_.-]{1,128}$/.test(id)) return false
  if (kind === 'mirror') return bundleId === undefined && androidUserId === undefined
  return kind === 'app' && typeof bundleId === 'string' && !!bundleId.trim() &&
    (appLabel === undefined || typeof appLabel === 'string') &&
    (id.startsWith('android/') ? typeof androidUserId === 'string' && /^\d+$/.test(androidUserId) : androidUserId === undefined)
}
