// SPDX-License-Identifier: MIT
import { deviceIdentityStatus } from './deviceIdentity'
import { memberKey, type MirrorGroup, type SavedLayout } from './mirrorGroup'
import type { ITarget } from './types'

export interface StartupRule {
  enabled: boolean
  groupId?: string
  layout: SavedLayout
  ids: string[]
}

export type StartupRequest =
  | { action: 'read' | 'disable' | 'delete' }
  | { action: 'save'; device: string }
  | { action: 'save'; group: MirrorGroup }

export type StartupStatus = 'missing' | 'ambiguous' | 'transient' | 'unauthorized' | 'unavailable' | 'occupied' | 'wdaUnavailable'
  | 'ready' | 'starting' | 'started' | 'failed' | 'stopped'

export interface StartupState {
  rule?: StartupRule
  phase: 'off' | 'invalid' | 'disabled' | 'next' | 'waiting' | 'changed' | 'starting' | 'attempted'
  members: { id: string; status: StartupStatus }[]
  layoutFailed: boolean
}

export type IpcMirrorStartup = (request: StartupRequest) => Promise<StartupState>

// A USB interface alone is sufficient for an interactive authorization prompt,
// but automatic startup needs a confirmed, already authorized connection.
export function startupStatus(id: string, targets: ITarget[], errors: string[]): StartupStatus {
  const target = targets.find(item => item.key === memberKey(id))
  if (errors.includes(id.split('/')[0])) return 'unavailable'
  if (!target) return 'missing'
  const identity = deviceIdentityStatus(target, targets)
  if (identity === 'transient' || identity === 'unstable') return 'transient'
  if (identity !== 'stable' || target.platform + '/' + target.key !== id) return 'ambiguous'
  if (target.state === 'unauthorized') return 'unauthorized'
  if (target.state !== 'ready' || !target.connectionId) return 'unavailable'
  if (target.platform === 'android') {
    if (target.androidUsbSource !== 'adb') return 'unauthorized'
    if (target.transport !== 'usb' || !Number.isSafeInteger(target.androidAttachment) ||
        (target.androidAttachment ?? 0) <= 0) return 'unavailable'
  } else if (!Number.isSafeInteger(target.connectionGeneration) || (target.connectionGeneration ?? 0) <= 0) return 'unavailable'
  return 'ready'
}
