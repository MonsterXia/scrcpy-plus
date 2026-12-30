// SPDX-License-Identifier: MIT
import type { MirrorDisplay } from './types'

export interface TouchBinding { code: string; x: number; y: number }
export type KeyMappingRequest =
  | { action: 'inspect'; display: MirrorDisplay }
  | { action: 'enable'; display: MirrorDisplay; app: string; bindings: TouchBinding[] }
  | { action: 'down' | 'up'; id: string; code: string }
  | { action: 'stop'; id: string }

export type MappingFailure = 'unavailable' | 'busy' | 'changed' | 'timeout' | 'invalid' | 'stopped' | 'editing'
export type KeyMappingReply = { status: 'app'; app: string } | { status: 'enabled'; id: string }
  | { status: MappingFailure | 'pressed' | 'released' }
export type IpcMappedKeys = (request: KeyMappingRequest) => Promise<KeyMappingReply>

export const mappingLimit = 16
// Physical, unmodified letter and digit keys leave existing navigation, IME
// handling and desktop shortcut chords alone.
export function mappingCode(code: unknown): code is string {
  return typeof code === 'string' && /^(?:Key[A-Z]|Digit[0-9])$/.test(code)
}

export function bindingProblem(rows: TouchBinding[]) {
  if (!Array.isArray(rows) || !rows.length || rows.length > mappingLimit) return 'count'
  const codes = new Set<string>()
  for (const row of rows) {
    if (!row || !mappingCode(row.code)) return 'key'
    if (codes.has(row.code)) return 'duplicate'
    if (![row.x, row.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) return 'point'
    codes.add(row.code)
  }
}

export function mappedDisplay(value: MirrorDisplay | undefined): value is MirrorDisplay & { geometryEpoch: number } {
  return !!value && [value.width, value.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) &&
    [0, 90, 180, 270].includes(value.rotation) && Number.isSafeInteger(value.geometryEpoch) && value.geometryEpoch! > 0
}

export function sameMappedDisplay(left: MirrorDisplay, right?: MirrorDisplay) {
  return !!right && left.width === right.width && left.height === right.height &&
    left.rotation === right.rotation && left.geometryEpoch === right.geometryEpoch
}
