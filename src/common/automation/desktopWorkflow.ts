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
export interface WorkflowResponse {
  error?: ErrorCode
  recording?: RecordingStatus
  captured?: { skipped: number; script: Workflow }
  running?: RunStatus
  saved?: SavedWorkflow[]
  report?: WorkflowReport
}
export type IpcPhoneWorkflow = (request: WorkflowCommand) => Promise<WorkflowResponse>
