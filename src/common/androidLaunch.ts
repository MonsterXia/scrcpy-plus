// SPDX-License-Identifier: MIT
import type { AndroidAppScope } from './types'

export interface LaunchRequest {
  scope: AndroidAppScope
  name: string
  activity: string
  field: 'text' | 'resource-id'
  value: string
}

export type LaunchResult = {
  before: 'stopped' | 'running' | 'unknown'
  release: string
} & (
  | { state: 'ready'; elapsedMs: number }
  | { state: 'timeout' | 'unavailable' | 'failed' }
)

export type MeasureAndroidLaunch = (key: string, id: string, request: LaunchRequest) => Promise<LaunchResult>
