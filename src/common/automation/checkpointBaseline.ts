// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import type { WorkflowCheckpoint } from './desktopWorkflow'
import type { FrameMetadata } from './frames'
import { isRecord } from './protocol'

export type BaselineCommand =
  | { command: 'baseline-list' }
  | { command: 'baseline-read' | 'baseline-delete'; id: string }
  | { command: 'baseline-save'; runId: number; checkpointIndex?: number; frame: number; note: string; replace?: string }
  | { command: 'baseline-regions'; id: string; revision: string; regions: IgnoreRegion[]; critical?: CriticalRegion[] }
  | { command: 'checkpoint-discard'; runId: number; checkpointIndex?: number }

export interface IgnoreRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface CriticalRegion extends IgnoreRegion {
  name: string
  threshold: string
}

export interface BaselineInfo extends Pick<FrameMetadata, 'width' | 'height' | 'rotation' | 'capturedAt'> {
  identity: string
  index: number
  platform: PhonePlatform
  note: string
  regions?: IgnoreRegion[]
  critical?: CriticalRegion[]
}
export interface BaselineEntry {
  id: string
  info?: BaselineInfo
}
export interface BaselineImage extends BaselineEntry {
  info: BaselineInfo
  revision: string
  png: Uint8Array
}

export const baselineLimit = 30
export const noteLimit = 120
export const regionLimit = 16
export const regionNameLimit = 48

export function validThreshold(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,3}(?:\.\d{1,2})?$/.test(value) && Number(value) <= 100
}

export function validRegionName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= regionNameLimit && !!value.trim() && !/[\p{Cc}]/u.test(value)
}

type Bounds = Pick<IgnoreRegion, 'width' | 'height'>

export function validRegions(value: unknown, bounds: Bounds, critical: true): value is CriticalRegion[]
export function validRegions(value: unknown, bounds: Bounds, critical?: false): value is IgnoreRegion[]
export function validRegions(value: unknown, bounds: Bounds, critical = false) {
  if (!Array.isArray(value) || value.length > regionLimit || Object.keys(value).length !== value.length) return false
  for (const r of value) {
    if (!isRecord(r) || Object.keys(r).length !== (critical ? 6 : 4)) return false
    const { x, y, width, height } = r
    if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 ||
        typeof y !== 'number' || !Number.isInteger(y) || y < 0 ||
        typeof width !== 'number' || !Number.isInteger(width) || width < 1 || x + width > bounds.width ||
        typeof height !== 'number' || !Number.isInteger(height) || height < 1 || y + height > bounds.height ||
        (critical && (!validRegionName(r.name) || !validThreshold(r.threshold)))) return false
  }
  return true
}

export function baselineMatch(saved: BaselineInfo, checkpoint: WorkflowCheckpoint, frame: number) {
  const row = checkpoint.frames[frame]
  if (row?.shot.status !== 'captured') return 'missing'
  if (saved.identity !== checkpoint.identity || saved.index !== checkpoint.index) return 'checkpoint'
  if (saved.platform !== row.platform) return 'platform'
  const { width, height, rotation } = row.shot.metadata
  if (saved.rotation !== rotation || (saved.width > saved.height) !== (width > height)) return 'orientation'
  if (saved.width !== width || saved.height !== height) return 'size'
  return 'compatible'
}
