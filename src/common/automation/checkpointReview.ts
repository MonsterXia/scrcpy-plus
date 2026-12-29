// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import { isRecord } from './protocol'

export interface ReviewRect {
  x: number
  y: number
  width: number
  height: number
}
export interface ReviewFrame {
  platform: PhonePlatform
  png: Uint8Array
}
export interface ReviewPreview {
  id: string
  expiresAt: number
  checks: string[]
  frames: ReviewFrame[]
}
export interface ReviewFinding {
  frame: number
  check: number
  verdict: 'match' | 'different' | 'uncertain'
  location: string
  evidence: string
  doubt: string
}

// Only checkpoint row numbers and masks come from the renderer. The desktop
// owns the original images and the immutable preview a user can approve.
export type ReviewCommand =
  | {
      command: 'review-preview'
      runId: number
      checkpointIndex?: number
      code: string
      checks: string[]
      frames: { row: number; masks: ReviewRect[] }[]
    }
  | { command: 'review-share' | 'review-result' | 'review-cancel'; runId: number; id: string }

export const checkLimit = 6
export const checkLength = 120
export const maskLimit = 12
export const reviewPixelLimit = 12_000_000

export function validMask(value: unknown, width: number, height: number): value is ReviewRect {
  if (!isRecord(value) || Object.keys(value).length !== 4) return false
  const { x, y, width: w, height: h } = value
  return typeof x === 'number' && typeof y === 'number' && typeof w === 'number' && typeof h === 'number' &&
    [x, y, w, h].every(Number.isSafeInteger) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
    x + w <= width && y + h <= height
}
