// SPDX-License-Identifier: MIT
import { noteLimit, regionLimit, type IgnoreRegion } from './checkpointBaseline'
import type { PhonePlatform } from './phone'
import { isRecord } from './protocol'
import { maxSteps } from './workflow'

export const visualHistoryLimit = 50
export const maxVisualPixels = 16 * 1024 * 1024
export const versionLimit = 48
export const mapSide = 64

export interface PixelCounts {
  changed: number
  total: number
}

export function visualVerdict(counts: PixelCounts, threshold: string) {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(threshold)) return
  const limit = Math.round(Number(threshold) * 100)
  const { changed, total } = counts
  if (limit > 10000 || !Number.isSafeInteger(total) || total < 1 ||
    !Number.isSafeInteger(changed) || changed < 0 || changed > total) return
  // Never compare a rounded display value with the user's limit.
  return {
    // At the pixel cap, a difference from a two-decimal limit can be as
    // small as 0.01 / 16,777,216 percentage points. Keep it visible.
    percent: Number((100 * changed / total).toFixed(9)),
    passed: changed * 10000 <= total * limit,
  }
}

export interface VisualRecord extends PixelCounts {
  id: string
  version: string
  script: string
  index: number
  baselineId: string
  revision: string
  note: string
  platform: PhonePlatform
  width: number
  height: number
  rotation: number
  capturedAt: number
  threshold: string
  regions: IgnoreRegion[]
  cells?: number[]
}

export interface VisualChoice {
  id: string
  map: boolean
  note: boolean
}

export type VisualCommand =
  | { command: 'visual-list' }
  | { command: 'visual-delete'; id: string }
  | { command: 'visual-keep'; runId: number; frame: number; id: string; revision: string; version: string;
      threshold: string; changed: number; total: number; cells?: number[] }
  | { command: 'preview-visual-report'; choices: VisualChoice[] }
  | { command: 'save-visual-report'; token: string }

export function validVersion(version: unknown): version is string {
  return typeof version === 'string' && version.length <= versionLimit &&
    /^[\p{L}\p{N}][\p{L}\p{N}+._ -]*$/u.test(version) && version.trim() === version
}

export function validCells(record: VisualRecord) {
  const { cells, width, height, changed } = record
  const cols = Math.min(width, mapSide)
  const rows = Math.min(height, mapSide)
  if (!Array.isArray(cells) || cells.length !== cols * rows || Object.keys(cells).length !== cells.length) return false
  let sum = 0
  for (let i = 0; i < cells.length; i++) {
    const x = i % cols
    const y = Math.floor(i / cols)
    const left = Math.ceil(x * width / cols)
    const right = Math.ceil((x + 1) * width / cols)
    const top = Math.ceil(y * height / rows)
    const bottom = Math.ceil((y + 1) * height / rows)
    if (!Number.isInteger(cells[i]) || cells[i] < 0 || cells[i] > (right - left) * (bottom - top)) return false
    if (cells[i] && record.regions.length) {
      const clipped = record.regions.flatMap(r => {
        const x = Math.max(left, r.x)
        const y = Math.max(top, r.y)
        const w = Math.min(right, r.x + r.width) - x
        const h = Math.min(bottom, r.y + r.height) - y
        return w > 0 && h > 0 ? [{ x, y, width: w, height: h }] : []
      })
      if (cells[i] + area(clipped) > (right - left) * (bottom - top)) return false
    }
    sum += cells[i]
  }
  return sum === changed
}

// Count the union without allocating an image while browsing saved results.
function area(regions: IgnoreRegion[]) {
  const xs = [...new Set(regions.flatMap(r => [r.x, r.x + r.width]))].sort((a, b) => a - b)
  const ordered = [...regions].sort((a, b) => a.y - b.y)
  let sum = 0
  for (let i = 1; i < xs.length; i++) {
    let end = 0
    for (const r of ordered) {
      if (r.x >= xs[i] || r.x + r.width <= xs[i - 1]) continue
      sum += (xs[i] - xs[i - 1]) * Math.max(0, r.y + r.height - Math.max(end, r.y))
      end = Math.max(end, r.y + r.height)
    }
  }
  return sum
}

const keys = new Set(['id', 'version', 'script', 'index', 'baselineId', 'revision', 'note', 'platform',
  'width', 'height', 'rotation', 'capturedAt', 'changed', 'total', 'threshold', 'regions', 'cells'])
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const digest = /^[0-9a-f]{64}$/

export function validVisualRecord(value: unknown): value is VisualRecord {
  if (!isRecord(value) || Object.keys(value).some(key => !keys.has(key))) return false
  const record = value as unknown as VisualRecord
  const { id, version, script, index, baselineId, revision, note, platform, width, height, rotation,
    capturedAt, threshold, total, regions } = record
  if (typeof id !== 'string' || !uuid.test(id) || !validVersion(version) ||
      typeof script !== 'string' || !digest.test(script) || typeof revision !== 'string' || !digest.test(revision) ||
      typeof baselineId !== 'string' || !uuid.test(baselineId) ||
      !Number.isInteger(index) || index < 1 || index > maxSteps ||
      typeof note !== 'string' || !note.trim() || note.length > noteLimit || /[\r\n\0]/.test(note) ||
      !['android', 'ios', 'harmony'].includes(platform) || ![0, 90, 180, 270].includes(rotation) ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 16384 || height > 16384 || width * height > maxVisualPixels ||
      !Number.isSafeInteger(capturedAt) || capturedAt < 0 || capturedAt > 8640000000000000 ||
      typeof threshold !== 'string' || !visualVerdict(record, threshold) ||
      !Array.isArray(regions) || regions.length > regionLimit || Object.keys(regions).length !== regions.length) return false
  for (const r of regions) {
    if (!isRecord(r) || Object.keys(r).length !== 4 ||
        ![r.x, r.y, r.width, r.height].every(Number.isInteger) ||
        r.x < 0 || r.y < 0 || r.width < 1 || r.height < 1 ||
        r.x + r.width > width || r.y + r.height > height) return false
  }
  return total === width * height - area(regions) && (record.cells === undefined || validCells(record))
}
