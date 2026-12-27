// SPDX-License-Identifier: MIT
import type { AutomationContext, ErrorCode } from './protocol'
import type { ComparisonFrame, FrameMetadata } from './frames'
import type { Workflow, WorkflowReport } from './workflow'
import type { PhonePlatform } from './phone'
import type { BaselineCommand, BaselineEntry, BaselineImage } from './checkpointBaseline'
import type { HistoryLimit, WorkflowHistory } from './workflowHistory'
import type { WorkflowDraft } from './workflowDraft'

export interface SavedWorkflow {
  name: string
  script: Workflow
}
export const maxSaved = 30
export type WorkflowCommand =
  | BaselineCommand
  | { command: 'drafts' }
  | { command: 'reject-draft'; id: string }
  | ({ command: 'save-draft'; id: string } & SavedWorkflow)
  | { command: 'import-file' }
  | { command: 'export-file'; script: Workflow }
  | { command: 'history'; script?: Workflow }
  | { command: 'set-history-limit'; limit: HistoryLimit }
  | { command: 'clear-history' }
  | { command: 'preview-report' | 'save-report'; runId: number }
  | { command: 'status' | 'list' | 'finish' | 'discard' | 'cancel' }
  | { command: 'record'; device: string; capacity?: number }
  | ({ command: 'save'; replace?: boolean } & SavedWorkflow)
  | { command: 'delete'; name: string }
  | {
      command: 'run'
      devices: string[]
      script: Workflow
      parallelism: number
      captureFailures?: boolean
      checkpoint?: number
      retryOf?: number
      variables: Record<string, string>
    }

export interface RecordingStatus {
  device: string
  stopped: boolean
  count: number
  skipped: number
  pending: number
}
export interface RunStatus {
  progress: { device: string; completed: number }[]
  steps: number
  cancelling: boolean
}
// Zero-based indices refer only to the newly captured steps. Suggestions
// are transient editor hints, never part of a portable Workflow.
export interface TapSuggestion {
  index: number
  label: string
  role: string
}
export interface WorkflowResponse {
  baselines?: BaselineEntry[]
  baseline?: BaselineImage
  drafts?: WorkflowDraft[]
  imported?: Workflow
  history?: WorkflowHistory
  currentVersion?: string
  historyFailed?: boolean
  preview?: ReportPreview
  exportStatus?: 'saved' | 'cancelled' | 'failed'
  runInfo?: WorkflowRunInfo
  error?: ErrorCode
  recording?: RecordingStatus
  captured?: { skipped: number; script: Workflow; suggestions?: TapSuggestion[] }
  running?: RunStatus
  saved?: SavedWorkflow[]
  report?: WorkflowReport
  // Separate from the copyable report. An empty list means capture was
  // requested but there were no usable failure images.
  failureImages?: FailureImage[]
  checkpoint?: WorkflowCheckpoint
}
export type ReadCheckpoint = (id: string, context: AutomationContext) =>
  Promise<{ metadata: FrameMetadata; png: Uint8Array }>
export interface WorkflowCheckpoint {
  identity: string
  runId: number
  index: number
  frames: { device: string; platform?: PhonePlatform; shot: ComparisonFrame | { status: 'missed' | 'failed' } }[]
}
export interface ReportPreview {
  language: string
  title: string
  summary: string
  run: string
  devices: {
    name: string
    verdict: string
    time: string
    steps: { action: string; result: string; time: string; ok: boolean }[]
    notes: string[]
  }[]
}
export interface WorkflowRunInfo {
  id: number
  retryOf?: number
  eligible: { device: string; identity: string }[]
}
export interface FailureImage {
  device: string
  index: number
  png: Uint8Array<ArrayBuffer>
}
export type IpcPhoneWorkflow = (request: WorkflowCommand) => Promise<WorkflowResponse>
