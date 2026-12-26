// SPDX-License-Identifier: MIT
import type { AutomationContext, ErrorCode } from './protocol'
import type { ComparisonFrame, FrameMetadata } from './frames'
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
      checkpoint?: number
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
  // Separate from the copyable report. An empty list means capture was
  // requested but there were no usable failure images.
  failureImages?: FailureImage[]
  checkpoint?: WorkflowCheckpoint
}
export type ReadCheckpoint = (id: string, context: AutomationContext) =>
  Promise<{ metadata: FrameMetadata; png: Uint8Array }>
export interface WorkflowCheckpoint {
  runId: string
  index: number
  frames: { device: string; shot: ComparisonFrame | { status: 'missed' | 'failed' } }[]
}
export interface FailureImage {
  device: string
  index: number
  png: Uint8Array<ArrayBuffer>
}
export type IpcPhoneWorkflow = (request: WorkflowCommand) => Promise<WorkflowResponse>
