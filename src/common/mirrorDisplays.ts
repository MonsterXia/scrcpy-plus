// SPDX-License-Identifier: MIT
export interface DisplayArea { x: number; y: number; width: number; height: number }
export interface MirrorDisplay {
  id: number
  label: string
  primary: boolean
  scale: number
  area: DisplayArea
}
export interface DisplayWindow {
  id: number
  names: string[]
  merged: boolean
  current: number
  saved?: { id: number; label: string }
  persistent: boolean
  locked: boolean
  previews: DisplayArea[]
}
export type DisplayRequest =
  | { action: 'read' }
  | { action: 'move'; token: string; window: number; display: number; remember: boolean }
  | { action: 'clear'; token: string; window: number }
export interface DisplayState {
  token: string
  displays: MirrorDisplay[]
  windows: DisplayWindow[]
  result?: 'moved' | 'saved' | 'cleared' | 'changed' | 'moveFailed' | 'saveFailed'
}
export type IpcMirrorDisplays = (request: DisplayRequest) => Promise<DisplayState>
