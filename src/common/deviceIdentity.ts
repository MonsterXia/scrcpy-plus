// SPDX-License-Identifier: MIT
import type { ITarget } from './types'

// A transport path, shared serial or network endpoint can describe another
// phone on the next connection. Scope every durable ID by platform.
export function deviceId(device: ITarget, targets: ITarget[]) {
  const { key, platform, transport, connectionId } = device
  if (!platform || !key || key.length > 256 || device.ambiguousIdentity || device.transientIdentity || transport === 'receiver' ||
      transport === 'network' || targets.filter(item => item.key === key).length !== 1) return
  const raw = platform === 'harmony' ? key : key.slice(platform.length + 1)
  if (connectionId && connectionId !== raw) return
  if (platform !== 'harmony' && key !== platform + ':' + raw) return
  if (/^\d+(?:\.\d+){3}$/.test(raw) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(raw) ||
      /^(?:unknown|undefined|null|none|0+|f+|0123456789abcdef0000|1234567890|emulator-\d+)$/i.test(raw)) return
  if (platform === 'android' && /^(?:0123456789ABCDEF|[\da-f]{4}x[\da-f]{4})$/i.test(raw)) return
  if (platform === 'ios' && (transport !== 'usb' || !/^[a-fA-F0-9-]{8,64}$/.test(raw))) return
  return platform + '/' + key
}
