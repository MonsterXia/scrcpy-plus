// SPDX-License-Identifier: MIT
export interface AndroidProcessTarget {
  generation: number
  user: string
  uid: string
  pid: number
  name: string
}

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
} | { state: 'changed' | 'gone' | 'unavailable' }

export type IpcProcessSample = (key: string, request: string, target?: AndroidProcessTarget) => Promise<AndroidProcessSample>
export type IpcAndroidDraws = (request: string, sequence: number, count: number) => Promise<void>
