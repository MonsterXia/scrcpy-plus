// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './phone'
import type { WorkflowProject } from './workflowProject'

export type LayoutCommand =
  | { command: 'cancel-layout'; requestId: string }
  | {
      command: 'check-entries'
      requestId: string
      project: WorkflowProject
      page: string
      devices: string[]
      connections: string[]
    }
  | {
      command: 'compare-layout'
      requestId: string
      project: WorkflowProject
      app: string
      anchor: string
      controls: string[]
      devices: string[]
      connections: string[]
    }

export type LayoutReason = 'unmapped' | 'page' | 'unavailable' | 'ambiguous' |
  'orientation' | 'truncated' | 'unsafe' | 'changed'

export type LayoutCell =
  | { status: 'found'; label?: string; x: number; y: number }
  | { status: 'missing' }
  | { status: 'verify'; reason: LayoutReason }

export interface LayoutSnapshot {
  orientation?: 'portrait' | 'landscape'
  cells: Record<string, LayoutCell>
}

export interface LayoutPage extends LayoutSnapshot {
  device: string
  platform?: PhonePlatform
}

export function verifyLayout(keys: Iterable<string>, reason: LayoutReason): LayoutSnapshot {
  return { cells: Object.fromEntries(Array.from(keys, key => [key, { status: 'verify', reason } as const])) }
}
