// SPDX-License-Identifier: MIT
export interface TapMirror {
  key: string
  id: string
}
export interface TapPoint {
  x: number
  y: number
}
export type TapMode = 'display' | 'control'
export interface TapCandidate {
  label: string
  role: string
}
export type TapRequest = { group: string } & (
  | { command: 'start'; members: TapMirror[] }
  | { command: 'refresh'; mode?: TapMode }
  | { command: 'pause' | 'stop' | 'status' }
  | { command: 'leave'; key: string }
  | { command: 'preview'; observation: string; point: TapPoint }
  | { command: 'confirm'; token: string }
)
export type TapStatus = 'waiting' | 'ready' | 'sent' | 'unknown' | 'unavailable' | 'taken' |
  'disconnected' | 'geometry' | 'changed' | 'busy' | 'left' | 'cancelled' | 'expired' |
  'missing' | 'ambiguous' | 'ineligible' | 'truncated'
export interface TapRow {
  key: string
  status: TapStatus
  point?: TapPoint
  candidate?: TapCandidate
  disabled?: boolean
}
export interface TapReply {
  rows: TapRow[]
  mode?: TapMode
  marker?: TapPoint
  choices?: { key: string; name: string }[]
  busy?: boolean
  paused?: boolean
  stopped?: boolean
  observation?: string
  token?: string
  image?: { png: Uint8Array; width: number; height: number }
}
export type IpcSyncTap = (request: TapRequest | { command: 'choices' }) => Promise<TapReply>
