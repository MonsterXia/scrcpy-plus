// SPDX-License-Identifier: MIT
export const minimumMirrorOpacity = 40

export interface MirrorOpacity {
  windowId: number
  percent: number | null
}

export type IpcMirrorOpacity = (change?: { windowId: number, percent: number }) => void
