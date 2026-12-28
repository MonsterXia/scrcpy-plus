// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import type { WorkflowCheckpoint } from './desktopWorkflow'
import type { FrameMetadata } from './frames'

export type BaselineCommand =
  | { command: 'baseline-list' }
  | { command: 'baseline-read' | 'baseline-delete'; id: string }
  | { command: 'baseline-save'; runId: number; frame: number; note: string; replace?: string }
  | { command: 'baseline-regions'; id: string; revision: string; regions: IgnoreRegion[] }
  | { command: 'checkpoint-discard'; runId: number }

export interface IgnoreRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface BaselineInfo extends Pick<FrameMetadata, 'width' | 'height' | 'rotation' | 'capturedAt'> {
  identity: string
  index: number
  platform: PhonePlatform
  note: string
  regions?: IgnoreRegion[]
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
