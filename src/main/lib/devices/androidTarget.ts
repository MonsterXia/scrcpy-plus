// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'

// A service instance can also look like a conventional USB serial. Never
// open a network row on a key-only USB request, including the fallback path.
export function isLocalAdbUsbSerial(serial: string) {
  return /^[a-zA-Z0-9_.-]{1,128}$/.test(serial) && !/\._(?:tcp|udp|adb-)|^emulator-\d+$/i.test(serial)
}

export const emulatorPrefix = 'android:emulator:'
const wirelessPrefix = 'android:wireless:'
export function temporaryPrefix(key: string) {
  if (key.startsWith(emulatorPrefix)) return emulatorPrefix
  if (key.startsWith(wirelessPrefix)) return wirelessPrefix
}

export function temporaryAndroidKey(emulator: boolean, serial: string) {
  return (emulator ? emulatorPrefix : wirelessPrefix) + serial
}

// An ADB server restart can reuse a transport ID and a serial or endpoint.
// A change to any available device descriptor breaks continuity.
export interface AdbIdentity {
  model?: string
  product?: string
  device?: string
}
export function sameAdbIdentity(a?: AdbIdentity, b?: AdbIdentity) {
  return a?.model === b?.model && a?.product === b?.product && a?.device === b?.device
}

// A catalog operation borrows the exact live ADB client. A workflow may
// reopen a client between runs, only on the same observed USB attachment.
export type AndroidTarget = string | { key: string; connectionGeneration: number } | { key: string; androidAttachment: number }

export class AndroidConnectionChanged extends Error {
  constructor() { super('Android connection changed') }
}

export function androidAttachmentTarget({ key, androidAttachment }: Pick<ITarget, 'key' | 'androidAttachment'>): AndroidTarget {
  return androidAttachment === undefined ? key : { key, androidAttachment }
}
