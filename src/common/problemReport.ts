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
}

export type IpcReportDetails = () => Promise<ReportDetails>
export type IpcSaveProblemReport = (preview: ReportPreview) => Promise<boolean>
