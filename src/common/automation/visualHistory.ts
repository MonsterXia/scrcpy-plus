// SPDX-License-Identifier: MIT
import { alignedMasks, sameRect } from './checkpointAnchors'
import { noteLimit, validRegions, validThreshold, type CriticalRegion, type IgnoreRegion } from './checkpointBaseline'
import type { PhonePlatform } from './phone'
import { isRecord } from './protocol'
import { maxSteps } from './workflow'

export const visualHistoryLimit = 50
export const maxVisualPixels = 16 * 1024 * 1024
export const versionLimit = 48
export const mapSide = 64

export interface ColorTolerance {
  red: number
  green: number
  blue: number
}

export function validTolerance(value: unknown): value is ColorTolerance {
  return isRecord(value) && Object.keys(value).length === 3 &&
    [value.red, value.green, value.blue].every(n => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255)
}

export interface PixelCounts {
  changed: number
  total: number
  rawChanged?: number
  position?: IgnoreRegion
}

export interface VisualCounts extends Omit<PixelCounts, 'position'> {
  local?: PixelCounts[]
  tolerance?: ColorTolerance
}

// At the pixel cap, a difference from a two-decimal limit can be as
// small as 0.01 / 16,777,216 percentage points. Keep it visible.
export function pixelPercent(changed: number, total: number) {
  return Number((100 * changed / total).toFixed(9))
}

export function visualVerdict(counts: PixelCounts, threshold: string) {
  if (!validThreshold(threshold)) return
  const limit = Math.round(Number(threshold) * 100)
  const { changed, total } = counts
  if (limit > 10000 || !Number.isSafeInteger(total) || total < 1 ||
    !Number.isSafeInteger(changed) || changed < 0 || changed > total) return
  // Never compare a rounded display value with the user's limit.
  return {
    percent: pixelPercent(changed, total),
    passed: changed * 10000 <= total * limit,
  }
}

export interface VisualRecord extends VisualCounts {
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
  critical?: CriticalRegion[]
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
  | ({ command: 'visual-keep'; runId: number; checkpointIndex?: number; frame: number; id: string; revision: string; version: string;
      threshold: string; cells?: number[] } & VisualCounts)
  | ({ command: 'visual-approval-preview'; runId: number; checkpointIndex: number; frame: number; id: string; revision: string;
      version: string; threshold: string; reason: string; expected: true } & VisualCounts)
  | { command: 'visual-approve' | 'visual-approval-cancel'; token: string }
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
      if (cells[i] > included(record.regions, { x: left, y: top, width: right - left, height: bottom - top })) return false
    }
    sum += cells[i]
  }
  return sum === changed
}

function included(masks: IgnoreRegion[], box: IgnoreRegion) {
  const clipped = masks.flatMap(r => {
    const x = Math.max(box.x, r.x)
    const y = Math.max(box.y, r.y)
    const width = Math.min(box.x + box.width, r.x + r.width) - x
    const height = Math.min(box.y + box.height, r.y + r.height) - y
    return width > 0 && height > 0 ? [{ x, y, width, height }] : []
  })
  return box.width * box.height - area(clipped)
}

// Pre-tolerance records contain only exact counts. New records must account
// for every pixel as unchanged, filtered or still changed.
function validRawCounts({ changed, total, rawChanged }: PixelCounts, tolerance?: ColorTolerance) {
  if (tolerance === undefined) return rawChanged === undefined
  return typeof rawChanged === 'number' && Number.isInteger(rawChanged) && rawChanged >= changed &&
    rawChanged <= total && (rawChanged === changed || tolerance.red + tolerance.green + tolerance.blue > 0)
}

function validLocalCounts(record: VisualRecord) {
  const { critical, local, regions, changed, total, tolerance, rawChanged = changed } = record
  if (critical === undefined) return local === undefined
  if (!validRegions(critical, record, true) || !Array.isArray(local) ||
    local.length !== critical.length || Object.keys(local).length !== local.length) return false
  return critical.every((rule, i) => {
    const counts = local[i]
    const fields = (tolerance ? 3 : 2) + (rule.control ? 1 : 0)
    if (!isRecord(counts) || Object.keys(counts).length !== fields ||
        !visualVerdict(counts, rule.threshold) || !validRawCounts(counts, tolerance)) return false
    if (rule.control) {
      const { position } = counts
      if (!position || !validRegions([position], record) ||
          position.width !== rule.width || position.height !== rule.height) return false
      // Aligned pixels no longer form a subset of the full-frame diff.
      if (!sameRect(rule, position))
        return counts.total === rule.width * rule.height - area(alignedMasks(regions, rule, position))
    }
    const raw = counts.rawChanged ?? counts.changed
    return counts.total === included(regions, rule) && counts.changed <= changed &&
      raw - counts.changed <= rawChanged - changed && counts.total - raw <= total - rawChanged
  })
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
  'width', 'height', 'rotation', 'capturedAt', 'changed', 'total', 'threshold', 'regions', 'critical', 'local', 'cells',
  'tolerance', 'rawChanged'])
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
      !visualVerdict(record, threshold) || !validRegions(regions, record) ||
      (record.tolerance !== undefined && !validTolerance(record.tolerance)) ||
      !validRawCounts(record, record.tolerance)) return false
  return total === width * height - area(regions) && validLocalCounts(record) &&
    (record.cells === undefined || validCells(record))
}
