// SPDX-License-Identifier: MIT
import type { ITarget } from './types'

// A provider may collapse duplicate serials into one row, and discovery
// remembers the conflict even once a single device remains connected.
export function deviceIdentityStatus(device: ITarget, targets: ITarget[]) {
  const { key, platform, transport, connectionId } = device
  if (targets.filter(item => item.key === key).length !== 1) return 'not-unique'
  if (device.ambiguousIdentity) return 'conflict'
  if (device.transientIdentity) return 'transient'
  if (!platform || !key || key.length > 256 || transport === 'receiver' || transport === 'network') return 'unstable'
  const raw = platform === 'harmony' ? key : key.slice(platform.length + 1)
  if (connectionId && connectionId !== raw) return 'unstable'
  if (platform !== 'harmony' && key !== platform + ':' + raw) return 'unstable'
  if (/^\d+(?:\.\d+){3}$/.test(raw) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(raw) ||
      /^(?:unknown|undefined|null|none|0+|f+|0123456789abcdef0000|1234567890|emulator-\d+)$/i.test(raw)) return 'unstable'
  if (platform === 'android' && /^(?:0123456789ABCDEF|[\da-f]{4}x[\da-f]{4})$/i.test(raw)) return 'unstable'
  if (platform === 'ios' && (transport !== 'usb' || !/^[a-fA-F0-9-]{8,64}$/.test(raw))) return 'unstable'
  return 'stable'
}

// Scope every durable ID by platform. A live connection can change without
// changing this key, so operations must check connection details separately.
export function deviceId(device: ITarget, targets: ITarget[]) {
  if (deviceIdentityStatus(device, targets) === 'stable') return device.platform + '/' + device.key
}

export function appFavoritesKey(platform: ITarget['platform'], key: string, user?: string) {
  return 'appFavorites/' + JSON.stringify([platform, key, user ?? null])
}

export interface HomeFavorite {
  owner: string
  id: string
  user?: string
}

// Project only local references, including pre-Home favorites for other Android users.
export function favoriteReferences(value: unknown, key: string): HomeFavorite[] {
  if (!Array.isArray(value) || !key.startsWith('appFavorites/')) return []
  try {
    const [platform, device, user] = JSON.parse(key.slice('appFavorites/'.length))
    if (!['android', 'ios', 'harmony'].includes(platform) || typeof device !== 'string' ||
        !/^[\w.:-]{1,256}$/.test(device) || key !== appFavoritesKey(platform, device, user) ||
        (platform === 'android' ? typeof user !== 'string' || !/^\d+$/.test(user) : user !== null)) return []
    const ids = value.filter((id): id is string => typeof id === 'string' && !!id.trim() && id.length <= 256)
    return [...new Set(ids)].map(id => ({ owner: platform + '/' + device, id, user: user ?? undefined }))
  } catch {
    return []
  }
}
