// SPDX-License-Identifier: MIT
import type { PageGrant, PageTrace } from './pageMap'
import type { AutomationContext, ErrorCode } from './protocol'
import type { ComparisonFrame, FrameMetadata } from './frames'
import type { RewindFrameResult } from '../runRewind'
import type { Point, Workflow, WorkflowReport } from './workflow'
import type { LayoutCommand, LayoutPage } from './layoutComparison'
import type { PhonePlatform } from './phone'
import type { BaselineCommand, BaselineEntry, BaselineImage } from './checkpointBaseline'
import type { ControlAnchors } from './checkpointAnchors'
import type { VisualCommand, VisualRecord } from './visualHistory'
import type { HistoryLimit, WorkflowHistory } from './workflowHistory'
import type { WorkflowDraft } from './workflowDraft'
import type { ProjectFileCommand, ProjectPreview } from './projectFiles'
import type { ProjectEnvironment } from './projectEnvironment'
import type { ProjectDataset } from './projectDataset'
import type { SuiteRun, WorkflowSuite } from './workflowSuite'
import type { EnvironmentCommand, EnvironmentCatalog, EnvironmentReview } from './environmentSuite'
import type { RepairPreview } from './workflowRepair'
import type { ReviewCommand, ReviewFinding, ReviewPreview } from './checkpointReview'
import type { AnalysisEvidence, FailureAnalysis } from './failureAnalysis'
import type { ReportLogs } from '../problemReport'
import type { AndroidProcessSample, AndroidProcessTarget } from '../androidPerformance'

// Only the desktop run request and its transient response carry these.
// Neither the portable script nor the shareable report includes process data.
export interface WorkflowSelection {
  device: string
  attachment: number
  bundle: string
  target: AndroidProcessTarget
  start: string
}

export interface WorkflowTimeline {
  runId: number
  device: string
  bundle: string
  process: { name: string; pid: number }
  foregroundChanged?: boolean
  steps: { index: number; start: number; end: number; state: 'ok' | 'failed' | 'cancelled' }[]
  samples: { time: number; end: number; sample: AndroidProcessSample }[]
}

export interface FailureApp {
  name: string
  index: number
}

export type HomeProject = { name: string; folder: string; version: string }
export function currentHomeProject(projects: readonly HomeProject[], jump: HomeProject) {
  const matches = projects.filter(item => item.name === jump.name)
  return matches.length === 1 && matches[0].folder === jump.folder && matches[0].version === jump.version
}
export interface SavedWorkflow {
  name: string
  script: Workflow
  folder?: string
  // This reference belongs to the local library, outside the portable script.
  groupId?: string
}
export interface WorkflowFolder {
  id: string
  name: string
  parent?: string
}
// The root has the empty ID. Use the same set for the deletion preview
// and the actual removal, regardless of storage order or nesting depth.
export function folderSubtree(folders: readonly WorkflowFolder[], id: string) {
  const children = new Map<string, string[]>()
  for (const folder of folders) {
    const parent = folder.parent ?? ''
    const group = children.get(parent)
    if (group) group.push(folder.id)
    else children.set(parent, [folder.id])
  }
  const result = new Set([id])
  for (const current of result) {
    for (const child of children.get(current) ?? []) result.add(child)
  }
  return result
}
export const maxSaved = 30
export type WorkflowVariableRow = {
  name: string
  device: string
  values: Record<string, string>
}
export type LibraryCommand = { includeProjects?: true } & (
  | { command: 'list' }
  | ({ command: 'save'; replace?: boolean } & SavedWorkflow)
  | { command: 'delete'; name: string; folder?: string }
  | { command: 'edit-script'; name: string; folder: string; newName: string; destination: string }
  | { command: 'new-folder'; name: string; parent: string }
  | { command: 'edit-folder'; id: string; name: string; parent: string }
  | { command: 'delete-folder'; id: string; confirm: true }
)
export type WorkflowCommand =
  | LibraryCommand
  | EnvironmentCommand
  | { command: 'suite-list' }
  | { command: 'suite-save'; suite: WorkflowSuite; previous?: WorkflowSuite }
  | { command: 'home-projects' }
  | { command: 'environment-list' }
  | { command: 'environment-save'; environment: ProjectEnvironment; previous?: ProjectEnvironment; dataset?: ProjectDataset }
  | LayoutCommand
  | ReviewCommand
  | {
      command: 'analysis-preview'
      runId: number
      row: number
      code: string
      steps: number[]
      logs?: { token: string; text: string; originals: string[] }
    }
  | { command: 'analysis-share' | 'analysis-result' | 'analysis-cancel'; runId: number; row: number; id: string }
  | ProjectFileCommand
  | { command: 'preview-repair'; runId: number; row: number; script: Workflow }
  | { command: 'save-repair'; runId: number; row: number; script: Workflow; id: string; name: string }
  | { command: 'reject-repair'; runId: number; row: number }
  | BaselineCommand
  | VisualCommand
  | { command: 'drafts' }
  | { command: 'reject-draft'; id: string }
  | { command: 'save-draft'; id: string; name: string; script: Workflow }
  | { command: 'import-file' }
  | { command: 'export-file'; script: Workflow }
  | { command: 'history'; script?: Workflow }
  | { command: 'regression-library' }
  | { command: 'set-history-limit'; limit: HistoryLimit }
  | { command: 'clear-history' }
  | { command: 'issue-logs'; runId: number; row: number }
  | { command: 'run-logs'; runId: number; row: number; index: number }
  | { command: 'show-run-rewind' | 'close-run-rewind'; runId: number; row: number; index: number }
  | { command: 'check-run-logs'; runId: number; row: number; index: number; token: string }
  | {
      command: 'preview-issue' | 'save-issue'
      runId: number
      row: number
      description: string
      logs?: { token: string; text: string }
      screenshot?: string
      omitted?: 'released' | 'broken'
    }
  | { command: 'preview-report' | 'save-report'; runId: number }
  | { command: 'status' | 'discard' }
  | { command: 'cancel'; suiteToken?: string }
  | { command: 'finish'; prefix?: Workflow }
  | { command: 'record'; device: string; capacity?: number; suggestAssertions?: boolean; pageMap?: PageGrant }
  | { command: 'tap-orientations'; devices: string[] }
  | {
      command: 'run'
      suite?: SuiteRun
      pageMap?: PageGrant
      deploymentId?: string
      devices: string[]
      groupConnections?: string[]
      script: Workflow
      parallelism: number
      requireAssertions?: boolean
      linkConfirmed?: boolean
      captureFailures?: boolean
      performance?: WorkflowSelection[]
      checkpoint?: number
      checkpoints?: number[]
      retryOf?: number
      variables: Record<string, string>
      variableRows?: WorkflowVariableRow[]
      // Required with variableRows, in devices order. Optional for legacy single-group calls.
      variableTargets?: string[]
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
export interface AssertionSuggestion {
  index: number
  text: string
  delayMs: number
}
// Volatile host-clock observations for one desktop run. Never part of the
// copyable report, JUnit, shared scripts or history. Rows follow report order.
export interface StepTiming {
  index: number
  start: number
  delayStart?: number
  delayEnd?: number
  actionStart?: number
  end: number
}
export interface DeviceTiming {
  queued: number
  start: number
  cancelledInQueue?: boolean
  end?: number
  steps: StepTiming[]
}
export interface RunTiming {
  runId: number
  checkpoints?: number[]
  start: number
  end: number
  rows: (DeviceTiming | null)[]
}
export interface WorkflowResponse {
  environmentSuite?: EnvironmentCatalog
  environmentReview?: EnvironmentReview
  suiteMissingControls?: number[]
  suites?: WorkflowSuite[]
  environments?: ProjectEnvironment[]
  datasets?: ProjectDataset[]
  pageTrace?: PageTrace
  timing?: RunTiming
  orientations?: (NonNullable<Point['orientation']> | null)[]
  comparison?: LayoutPage[]
  performance?: WorkflowTimeline[]
  review?: ReviewPreview
  findings?: ReviewFinding[]
  analysisPreview?: { id: string; expiresAt: number; evidence: AnalysisEvidence[] }
  analysis?: FailureAnalysis
  projectPreview?: ProjectPreview
  repair?: RepairPreview
  baselines?: BaselineEntry[]
  baseline?: BaselineImage
  approvalToken?: string
  visuals?: (VisualRecord & { replaced: boolean })[]
  visualPreview?: { html: string; token: string }
  retained?: boolean
  drafts?: WorkflowDraft[]
  imported?: Workflow
  history?: WorkflowHistory
  currentVersion?: string
  versions?: string[]
  historyFailed?: boolean
  issueText?: string
  issueId?: string
  issueLogs?: (ReportLogs & { start: number; end: number; application?: FailureApp }) | 'unavailable' | 'tooLarge'
  runLogs?: WorkflowResponse['issueLogs']
  logsCurrent?: boolean
  rewindFrame?: RewindFrameResult
  preview?: ReportPreview
  exportStatus?: 'saved' | 'cancelled' | 'failed'
  runInfo?: WorkflowRunInfo
  error?: ErrorCode
  recording?: RecordingStatus
  captured?: { skipped: number; script: Workflow; suggestions?: TapSuggestion[]; assertions?: AssertionSuggestion[] }
  running?: RunStatus
  saved?: SavedWorkflow[]
  projects?: HomeProject[]
  folders?: WorkflowFolder[]
  report?: WorkflowReport
  // Separate from the copyable report. An empty list means capture was
  // requested but there were no usable failure images.
  failureImages?: FailureImage[]
  checkpoint?: WorkflowCheckpoint
  checkpoints?: WorkflowCheckpoint[]
}
export type CheckpointGuard = (frame: FrameMetadata) => boolean | Promise<boolean>
export interface ReadCheckpoint {
  (id: string, context: AutomationContext): Promise<{ metadata: FrameMetadata; png: Uint8Array }>
  pin?: (id: string, context: AutomationContext, target: {
    device: string; platform: PhonePlatform; checkAttachment?: (inventory: unknown) => void
  }) => CheckpointGuard | undefined | Promise<CheckpointGuard | undefined>
}
export interface WorkflowCheckpoint {
  identity: string
  runId: number
  index: number
  frames: {
    device: string
    platform?: PhonePlatform
    anchors?: ControlAnchors
    shot: ComparisonFrame | { status: 'missed' | 'failed' | 'platform' } | { status: 'unavailable'; reason: 'limit' | 'generation' }
  }[]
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
    steps: { action: string; result: string; time: string; ok?: boolean }[]
    notes: string[]
  }[]
}
export interface WorkflowRunInfo {
  id: number
  issueId?: string
  repairRows?: number[]
  retryOf?: number
  // Present when capture was requested, even after the renderer drops its
  // images. Indexed by result position, outside the copyable device report.
  missingImages?: Record<number, MissingImage>
  eligible: { device: string; identity: string }[]
}
export type MissingImage = 'timeout' | 'cancelled' | 'disconnected' | 'limit' | 'unavailable' | 'sessionUnavailable'
export interface FailureImage {
  device: string
  index: number
  png: Uint8Array<ArrayBuffer>
}
export type IpcPhoneWorkflow = (request: WorkflowCommand) => Promise<WorkflowResponse>
