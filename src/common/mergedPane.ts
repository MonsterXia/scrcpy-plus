// SPDX-License-Identifier: MIT
export type PaneLayout = 'row' | 'column' | 'grid'
export interface PaneArrangement { layout: PaneLayout; deviceKeys: string[] }
export type IpcGetMergedArrangement = () => Promise<PaneArrangement | undefined>

// The sender identifies the live view. Never accept a device key or an input.
export type MergedPaneRequest = { revision: number } & (
  | { action: 'move'; delta: 1 | -1 }
  | { action: 'drop'; x: number; y: number }
  | { action: 'layout'; layout: PaneLayout }
  | { action: 'spotlight' | 'restore' }
  | { action: 'cycle'; delta: 1 | -1 }
)
export type IpcMergedPane = (request: MergedPaneRequest) => void
