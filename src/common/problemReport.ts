// SPDX-License-Identifier: MIT
export interface ReportEnvironment {
  os?: string
  model?: string
  application?: string
  version?: string
}

export interface ReportDetails extends ReportEnvironment {
  client: string
  disconnected: boolean
}

// The renderer sends only the final preview. No target, arbitrary HTML or path.
export interface ReportPreview {
  text: string
  screenshot?: string
  logToken?: string
}

export type IpcReportDetails = () => Promise<ReportDetails>
export type IpcSaveProblemReport = (preview: ReportPreview) => Promise<boolean | 'expired'>

// Snapshots contain complete messages, never references to a live log stream.
export interface ReportLogSnapshot {
  conditions: string
  rows: { time: number; text: string }[]
}
export type ReportLogReply = ReportLogSnapshot & { stream: string }
export type ReportLogs = ReportLogSnapshot & { token: string; source: 'HiLog' | 'Logcat' }
export type IpcReportLogs = () => Promise<ReportLogs | 'unavailable' | 'tooLarge'>
export type IpcReplyReportLogs = (request: string, data: ReportLogReply | 'unavailable' | 'tooLarge') => Promise<void>
