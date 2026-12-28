// SPDX-License-Identifier: MIT
export interface AndroidProcessTarget {
  generation: number
  user: string
  uid: string
  pid: number
  name: string
  // Present only when the user opts into reading gfxinfo for this package.
  bundle?: string
  network?: boolean
}

export type NetworkSnapshot =
  | { state: 'ok'; uid: string; rx: number; tx: number }
  | { state: 'denied' | 'unavailable' }

export type FrameSnapshot =
  | { state: 'ok'; uptime: number; rows: { start: string; end: string }[] }
  | { state: 'denied' | 'unavailable' | 'unlinked' }

export interface MirrorDraws {
  stream: string
  count: number
  at: number
}

export type AndroidProcessSample = {
  state: 'ok'
  start: string
  ticks: number
  hz?: number
  uptime?: number
  rss?: number
  draws?: MirrorDraws
  frames?: FrameSnapshot
  network?: NetworkSnapshot
} | { state: 'changed' | 'gone' | 'unavailable' }

export type IpcProcessSample = (key: string, request: string, target?: AndroidProcessTarget) => Promise<AndroidProcessSample>
export type IpcAndroidDraws = (request: string, sequence: number, count: number) => Promise<void>

export type LabRequest =
  | { command: 'read'; id: string; key: string; attachment: number }
  | { command: 'stop'; id: string }

export interface LabReading {
  sample: AndroidProcessSample
  bundle?: string
  target?: AndroidProcessTarget
}

export type IpcAndroidLab = (request: LabRequest) => Promise<LabReading>
