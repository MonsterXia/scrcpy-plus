import type { MirrorDisplay } from '../types'
export interface FrameMetadata extends MirrorDisplay { sequence: number; capturedAt: number; generation: number }
export type FrameMethod = 'metadata' | 'capture' | 'video' | 'camera'
export type FrameState = { state: 'presented'; metadata: FrameMetadata } | { state: 'starting' | 'error' | 'disconnected' }
export type FrameResponse = { ok: true; metadata: FrameMetadata; png?: Uint8Array; rgba?: Uint8Array } | { ok: false; code: 'UNAVAILABLE' | 'INTERNAL' }

export type ComparisonFrame =
  | { status: 'captured'; metadata: FrameMetadata; png: Uint8Array }
  | { status: 'disconnected' | 'timeout' | 'unavailable' | 'cancelled' }
export type CompareMirror = (request: { requestId: string } & (
  | { command: 'capture'; deviceKey: string; mirrorId: string }
  | { command: 'cancel' }
)) => Promise<ComparisonFrame>
