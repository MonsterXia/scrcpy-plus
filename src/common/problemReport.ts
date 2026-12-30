// SPDX-License-Identifier: MIT
import type { PhonePlatform } from './automation/phone'

export interface ReportEnvironment {
  os?: string
  model?: string
  application?: string
  version?: string
}

export type ReportAction = {
  ms: number
  kind: 'tap' | 'swipe' | 'gesture' | 'scroll' | 'input' | 'keys' | 'home' | 'back' | 'volumeUp' | 'volumeDown' | 'power'
  geometry?: number[]
}
export interface ReportHistory {
  token: string
  steps: ReportAction[]
  truncated?: boolean
  platform?: PhonePlatform
}
export type IpcSetReportRecording = (enabled: boolean) => Promise<boolean>
export type IpcSetReportRewind = (enabled: boolean) => Promise<string | undefined>

export interface ReportDetails extends ReportEnvironment {
  client: string
  disconnected: boolean
  history?: ReportHistory
}

// The renderer sends only the final preview. No target, arbitrary HTML or path.
export interface ReportPreview {
  text: string
  screenshot?: string
  logToken?: string
  actionToken?: string
  rewind?: { token: string; webm: Uint8Array }
}

export type IpcReportDetails = () => Promise<ReportDetails>
export type IpcSaveProblemReport = (preview: ReportPreview) => Promise<boolean | 'expired'>

// Only session metadata crosses into the workspace. Saved paths stay in the main process.
export interface QualityExport {
  source: 'mirror' | 'workflow' | 'visual'
  at: number
  available: boolean
}
export type IpcGetQualityExports = () => Promise<QualityExport[]>

export interface ReportTrace {
  time: number
  end: number
  processName: string
  kind: 'crash' | 'stack'
  lines: string[]
}

// Snapshots contain complete messages, never references to a live log stream.
export interface ReportLogSnapshot {
  evicted?: boolean
  clockSample?: { device: number; received: number }
  conditions: string
  rows: { time: number; text: string }[]
  traces?: ReportTrace[]
}
export type ReportLogReply = ReportLogSnapshot & { stream: string }
export type ReportLogs = ReportLogSnapshot & { token: string; source: 'HiLog' | 'Logcat' }
export type IpcReportLogs = () => Promise<ReportLogs | 'unavailable' | 'tooLarge'>
export type IpcReplyReportLogs = (request: string, data: ReportLogReply | 'unavailable' | 'tooLarge') => Promise<void>
