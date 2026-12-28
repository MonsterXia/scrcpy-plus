// SPDX-License-Identifier: MIT
// Room for the compact title strip, recording status and toolbar per view.
export const minimumFrameTileWidth = 184
export const mirrorTileGap = 12

export interface MirrorFrameState {
  windowId: number
  borderless: boolean
}

export type MirrorFrameRequest = { windowId: number } & (
  | { action: 'enter' | 'exit' | 'end' | 'grow' | 'shrink' }
  | { action: 'move' | 'resize' | 'drag', x: number, y: number }
)
export type IpcMirrorFrame = (request?: MirrorFrameRequest) => void
