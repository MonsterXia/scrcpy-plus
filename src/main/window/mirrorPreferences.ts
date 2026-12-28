// SPDX-License-Identifier: MIT
import { androidPresets, type AndroidPreset } from 'common/androidQuality'
import { deviceId } from 'common/deviceIdentity'
import type { ITarget, MirrorPreferenceStatus } from 'common/types'
import { getMirrorPreferenceStore } from '../lib/store'

type Preference = AndroidPreset | 'video' | 'screenshot' | 1 | 0.5
let currentDevice: (key: string) => ITarget | undefined = () => undefined

export function initMirrorPreferences(current: typeof currentDevice) {
  currentDevice = current
}

// Persist by stable identity only. The active transport must still belong to this window.
function ownerId(target: ITarget) {
  const id = deviceId(target, [target])
  const live = currentDevice(target.key)
  if (!id || !live || live.state !== 'ready' || deviceId(live, [live]) !== id) return
  if (target.platform === 'android') {
    if (target.androidAttachment === undefined || target.androidAttachment !== live.androidAttachment) return
  } else if (target.connectionGeneration === undefined || target.connectionGeneration !== live.connectionGeneration) return
  return id
}

export function canRememberMirrorPreference(target: ITarget) {
  return !!ownerId(target)
}

function valid(target: ITarget, value: unknown): value is Preference {
  if (target.platform === 'harmony') return value === 1 || value === 0.5
  if (target.platform === 'ios') return value === 'video' || value === 'screenshot'
  return typeof value === 'string' && Object.hasOwn(androidPresets, value)
}

export function readMirrorPreference(target: ITarget) {
  const id = ownerId(target)
  if (!id) return
  const value = getMirrorPreferenceStore().get<unknown>(id)
  if (valid(target, value)) return value
}

export function writeMirrorPreference(target: ITarget, value: Preference | null): MirrorPreferenceStatus {
  const id = ownerId(target)
  if (!id) return 'temporary'
  if (value !== null && !valid(target, value)) throw new TypeError('Invalid mirror preference')
  try {
    getMirrorPreferenceStore().set(id, value)
    return 'saved'
  } catch {
    return 'failed'
  }
}
