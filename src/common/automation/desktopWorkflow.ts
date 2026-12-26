// SPDX-License-Identifier: MIT
import type { ErrorCode } from './protocol'
import type { Workflow, WorkflowReport } from './workflow'

export interface SavedWorkflow {
  name: string
  script: Workflow
}
export const maxSaved = 30
export type WorkflowCommand =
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
