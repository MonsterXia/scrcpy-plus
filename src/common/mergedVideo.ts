// SPDX-License-Identifier: MIT
export const columnWidth = 360
export const columnHeight = 640
export const columnBytes = columnWidth * columnHeight * 4
export const frameInterval = 100

export interface VideoColumn { key: string; id: string }
export type VideoRequest = { token: string } & (
  | { command: 'start'; columns: VideoColumn[] }
  | { command: 'read' | 'cancel' }
  | { command: 'finish'; elapsed: number }
  | { command: 'write'; vp8: Uint8Array; timestamp: number; keyFrame: boolean }
)
export type IpcMergedVideo = (request: VideoRequest) => Promise<{
  cancelled?: true
  frames?: (Uint8Array | null)[]
  ended?: true
}>
