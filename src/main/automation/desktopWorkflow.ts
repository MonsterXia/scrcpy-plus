// SPDX-License-Identifier: MIT
import type {
  FailureImage,
  MissingImage,
  ReadCheckpoint,
  RunStatus,
  SavedWorkflow,
  DeviceTiming,
  WorkflowResponse,
} from '../../common/automation/desktopWorkflow'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import type { McpAccess } from '../../common/automation/mcp'
import { maxSteps, parseDevices, parseRun, parseWorkflow, type Point } from '../../common/automation/workflow'
import type { PhoneRequest } from '../../automation/phoneSession'
import { runWorkflow } from '../../automation/workflowRunner'
import { runSmoke } from './deploymentSmoke'
import type { ProjectDeployment } from '../lib/deployment/deployment'
import { createPhoneIdentity } from '../../automation/clientIdentity'
import { LayoutComparison } from './layoutComparison'
import type { MirrorRecording } from './mirrorRecording'
import { RecordingLayouts, type RecordingSource } from './recordingLayout'
import { WorkflowRetry } from './workflowRetry'
import { pageGrant, recordedPages, WorkflowPages, type PageReaderFactory } from './workflowPages'
import { appendRecording } from '../../common/automation/pageMap'
import { RunRewinds, type PinRewind } from './runRewinds'
import { parseSelections, WorkflowPerformance, type WorkflowSampler } from './workflowPerformance'
import { WorkflowRepair } from './workflowRepair'
import { CheckpointReview } from './checkpointReview'
import { IssueAnalysis } from './issueAnalysis'
import { analysisScope } from './analysisEvidence'
import type { PhonePlatform } from '../../common/automation/phone'
import { WorkflowExport, type LogScope, type WorkflowLogSource, type SaveReport } from './workflowExport'
import { CheckpointBaselines } from './checkpointBaselines'
import { checkpointSteps, discardStep, RunCheckpoints } from './workflowCheckpoints'
import { VisualReports } from './visualReports'
import { WorkflowDrafts } from './workflowDraft'
import type { workflowFiles } from './workflowFiles'
import { ProjectTransfer } from './projectTransfer'
import { LocalWorkflowHistory, scriptVersion, type HistoryStore } from './workflowHistory'
import { workflowLibrary, type LibraryStore } from './workflowLibrary'
import { projectEnvironments } from './projectEnvironments'
import { parseEnvironment } from '../../common/automation/projectEnvironment'
import { EnvironmentSuites } from './environmentSuites'
import { suiteId, suiteRun, workflowSuites } from './workflowSuites'

interface Dependencies {
  deployment?: ProjectDeployment
  createSampler?: () => WorkflowSampler
  reviewPlatforms?: () => readonly PhonePlatform[]
  logs?: WorkflowLogSource
  pinRewind?: PinRewind
  draftAccess?: () => readonly McpAccess[]
  historyStore?: HistoryStore
  baselineDirectory?: string
  call: PhoneRequest
  readCheckpoint?: ReadCheckpoint
  ready(): Promise<boolean>
  canRecord(device: string): boolean
  orientation?(device: string): Point['orientation']
  recordingSource?(device: string, forPages?: boolean): RecordingSource | undefined
  pageReader?: PageReaderFactory
  recorder: MirrorRecording
  store: LibraryStore
}
function fields(value: Record<string, unknown>, ...keys: string[]) {
  if (Object.keys(value).some((key) => key !== 'command' && !keys.includes(key))) invalid()
}

// Resolve names and revisions from one validated snapshot, without bindings,
// group selections or run history. Only the editor receives the scripts.
function projectReferences(saved: SavedWorkflow[]) {
  return saved.map(({ name, folder = '', script }) => ({ name, folder, version: scriptVersion(script) }))
}

export class DesktopWorkflow {
  readonly reviews: CheckpointReview
  readonly analyses: IssueAnalysis
  private comparison = new LayoutComparison()
  private transfer = new ProjectTransfer()
  private baselines?: CheckpointBaselines
  private checkpoints?: RunCheckpoints
  private visuals?: VisualReports
  private drafts: WorkflowDrafts
  private exports = new WorkflowExport()
  private rewind?: RunRewinds
  private retries = new WorkflowRetry()
  private repairs: WorkflowRepair
  private running?: { status: RunStatus; abort: AbortController; suiteToken?: string }
  private history?: LocalWorkflowHistory
  private environmentSuites: EnvironmentSuites
  constructor(private deps: Dependencies) {
    this.reviews = new CheckpointReview(deps.reviewPlatforms)
    this.analyses = new IssueAnalysis(deps.reviewPlatforms)
    if (deps.historyStore) this.history = new LocalWorkflowHistory(deps.historyStore)
    if (deps.baselineDirectory) {
      this.baselines = new CheckpointBaselines(deps.baselineDirectory)
      this.visuals = new VisualReports(deps.baselineDirectory, this.baselines)
    }
    this.drafts = new WorkflowDrafts(deps.draftAccess)
    this.environmentSuites = new EnvironmentSuites(deps.store, deps.call, this.baselines)
    this.repairs = new WorkflowRepair(deps.call, deps.store)
  }

  submitDraft(params: Record<string, unknown>, clientId: string) {
    return this.drafts.submit(params, clientId)
  }

  get pendingDrafts() {
    return this.drafts.size
  }

  reset() {
    this.environmentSuites.reset()
    this.visuals?.reset()
    this.comparison.reset()
    this.reviews.reset()
    this.analyses.reset()
    this.transfer.clear()
    this.drafts.clear()
    this.checkpoints = undefined
    this.exports.clear()
    this.rewind?.clear()
    this.rewind = undefined
    this.exports = new WorkflowExport()
    this.retries.clear()
    this.repairs.clear()
    this.deps.recorder.finish()
    this.running?.abort.abort()
  }

  async handle(
    value: unknown,
    saveReport?: SaveReport,
    files?: ReturnType<typeof workflowFiles>,
  ): Promise<WorkflowResponse> {
    const { recorder } = this.deps
    try {
      if (!isRecord(value)) invalid()
      switch (value.command) {
        case 'tap-orientations':
          fields(value, 'devices')
          return { orientations: parseDevices(value.devices).map(key => this.deps.orientation?.(key) ?? null) }
        case 'analysis-preview':
          fields(value, 'runId', 'row', 'steps', 'logs', 'code')
          return this.analyses.preview(value, this.exports.analysisEvidence(value))
        case 'analysis-share':
        case 'analysis-result':
        case 'analysis-cancel':
          fields(value, 'runId', 'row', 'id')
          if (value.command === 'analysis-share') return this.analyses.share(value)
          if (value.command === 'analysis-result') return this.analyses.result(value)
          return this.analyses.cancel(value)
        case 'compare-layout':
        case 'check-entries':
          if (value.command === 'check-entries')
            fields(value, 'requestId', 'project', 'page', 'devices', 'connections')
          else fields(value, 'requestId', 'project', 'app', 'anchor', 'controls', 'devices', 'connections')
          if (this.running || recorder.status) throw new AutomationFault('BUSY', 'Busy')
          return { comparison: await this.comparison.read(value, this.deps.call, () => this.deps.ready()) }
        case 'cancel-layout':
          fields(value, 'requestId')
          this.comparison.cancel(value.requestId)
          return {}
        case 'review-preview':
          fields(value, 'runId', 'checkpointIndex', 'code', 'checks', 'frames')
          return await this.reviews.preview(value, this.checkpoints?.get(value))
        case 'review-share':
        case 'review-result':
        case 'review-cancel':
          fields(value, 'runId', 'id')
          if (value.command === 'review-share') return this.reviews.share(value)
          if (value.command === 'review-result') return this.reviews.result(value)
          return this.reviews.cancel(value)
        case 'project-preview-export':
        case 'project-preview-import':
        case 'project-save-export':
        case 'project-save-import':
        case 'project-discard': {
          const result = await this.transfer.handle(value, this.deps.store, files)
          if (result.saved) result.projects = projectReferences(result.saved)
          return result
        }
        case 'preview-repair':
          fields(value, 'runId', 'row', 'script')
          return await this.repairs.preview(value)
        case 'save-repair':
          fields(value, 'runId', 'row', 'script', 'id', 'name')
          return await this.repairs.save(value)
        case 'reject-repair':
          fields(value, 'runId', 'row')
          return this.repairs.reject(value)
        case 'checkpoint-discard': {
          fields(value, 'runId', 'checkpointIndex')
          const step = discardStep(value)
          if (this.checkpoints && value.runId === this.checkpoints.runId) {
            this.reviews.discard(step)
            this.visuals?.discardApproval(step)
            if (step !== undefined) this.checkpoints.groups.delete(step)
            if (step === undefined || !this.checkpoints.groups.size) this.checkpoints = undefined
          }
          return {}
        }
        case 'visual-keep':
        case 'visual-approval-preview':
        case 'visual-approve':
        case 'visual-approval-cancel':
        case 'visual-list':
        case 'visual-delete':
        case 'preview-visual-report':
        case 'save-visual-report':
          if (!this.visuals) invalid()
          return await this.visuals.handle(value, () => this.checkpoints?.get(value), saveReport)
        case 'baseline-list':
          fields(value)
          if (!this.baselines) invalid()
          return { baselines: await this.baselines.list() }
        case 'baseline-read':
          fields(value, 'id')
          if (!this.baselines) invalid()
          return { baseline: await this.baselines.read(value.id) }
        case 'baseline-regions':
          fields(value, 'id', 'revision', 'regions', 'critical')
          if (!this.baselines) invalid()
          return { baseline: await this.baselines.updateRegions(value.id, value.revision, value.regions, value.critical) }
        case 'baseline-delete':
          fields(value, 'id')
          if (!this.baselines) invalid()
          await this.baselines.delete(value.id)
          return {}
        case 'baseline-save': {
          fields(value, 'runId', 'checkpointIndex', 'frame', 'note', 'replace', 'revision')
          const checkpoint = this.checkpoints?.get(value)
          if (!this.baselines || !checkpoint) invalid()
          return { baseline: await this.baselines.save(checkpoint, value.frame, value.note, value.replace, value.revision,
            () => this.checkpoints?.get(value) === checkpoint) }
        }
        case 'drafts':
          fields(value)
          return { drafts: this.drafts.list() }
        case 'reject-draft': {
          fields(value, 'id')
          const draft = this.drafts.get(value.id)
          this.drafts.remove(draft.id)
          return { drafts: this.drafts.list() }
        }
        case 'save-draft': {
          fields(value, 'id', 'name', 'script')
          const draft = this.drafts.get(value.id)
          const script = parseWorkflow(value.script, draft.allow)
          const { saved } = workflowLibrary(this.deps.store, { command: 'save', name: value.name, script })
          this.drafts.remove(draft.id)
          return { saved, drafts: this.drafts.list() }
        }
        case 'import-file':
          fields(value)
          if (!files) invalid()
          return await files.importFile()
        case 'export-file':
          fields(value, 'script')
          if (!files) invalid()
          return await files.exportFile(parseWorkflow(value.script))
        case 'environment-list':
          fields(value)
          return projectEnvironments(this.deps.store, value)
        case 'environment-save':
          fields(value, 'environment', 'previous', 'dataset')
          if (this.running || recorder.status) throw new AutomationFault('BUSY', 'Busy')
          return projectEnvironments(this.deps.store, value)
        case 'environment-review-cancel':
          fields(value, 'token')
          this.environmentSuites.cancel(value.token)
          return {}
        case 'environment-suite':
          fields(value, 'environment')
          if (this.running || recorder.status) throw new AutomationFault('BUSY', 'Busy')
          this.environmentSuites.reset()
          return { environmentSuite: await this.environmentSuites.catalog(parseEnvironment(value.environment)) }
        case 'environment-review':
          fields(value, 'environment', 'suite', 'devices', 'variableTargets', 'items', 'choices')
          if (this.running || recorder.status) throw new AutomationFault('BUSY', 'Busy')
          return { environmentReview: await this.environmentSuites.review(value, () => this.deps.ready()) }
        case 'suite-list':
          fields(value)
          return workflowSuites(this.deps.store, value)
        case 'suite-save':
          fields(value, 'suite', 'previous')
          if (this.running || recorder.status) throw new AutomationFault('BUSY', 'Busy')
          return workflowSuites(this.deps.store, value)
        case 'regression-library': {
          fields(value)
          const library = workflowLibrary(this.deps.store, { command: 'list' })
          const versions = library.saved.map(item => scriptVersion(item.script))
          let history: WorkflowResponse['history']
          try {
            history = this.history?.read()
            if (history && !history.limit) history.entries = []
          } catch { /* An unreadable history must not block manual selection. */ }
          return { ...library, versions, ...(history && { history }) }
        }
        case 'history': {
          fields(value, 'script')
          if (!this.history) throw new AutomationFault('UNAVAILABLE', 'History unavailable')
          const currentVersion = value.script === undefined ? undefined : scriptVersion(parseWorkflow(value.script))
          return { history: this.history.read(), currentVersion }
        }
        case 'set-history-limit':
        case 'clear-history': {
          const clear = value.command === 'clear-history'
          if (clear) fields(value)
          else fields(value, 'limit')
          if (this.running) throw new AutomationFault('BUSY', 'Busy')
          if (!this.history) throw new AutomationFault('UNAVAILABLE', 'History unavailable')
          return { history: clear ? this.history.clear() : this.history.configure(value.limit) }
        }
        case 'show-run-rewind':
        case 'close-run-rewind':
          fields(value, 'runId', 'row', 'index')
          if (!this.rewind) return { rewindFrame: { status: 'expired' } }
          return { rewindFrame: await this.rewind.request(value) }
        case 'run-logs':
          fields(value, 'runId', 'row', 'index')
          return await this.exports.eventLogs(value)
        case 'check-run-logs':
          fields(value, 'runId', 'row', 'index', 'token')
          return await this.exports.eventLogs(value)
        case 'issue-logs':
          fields(value, 'runId', 'row')
          this.analyses.discard()
          return await this.exports.readLogs(value)
        case 'preview-issue':
        case 'save-issue':
          fields(value, 'runId', 'row', 'description', 'screenshot', 'omitted', 'logs')
          return await this.exports.issue(value, saveReport)
        case 'preview-report':
        case 'save-report':
          fields(value, 'runId')
          return await this.exports.handle(value.command, value.runId, saveReport)
        case 'status':
          fields(value)
          recorder.refresh()
          return { recording: recorder.status, running: this.running?.status }
        case 'home-projects': {
          fields(value)
          const { saved } = workflowLibrary(this.deps.store, { command: 'list' })
          return { projects: projectReferences(saved) }
        }
        case 'list':
        case 'edit-script':
        case 'new-folder':
        case 'edit-folder':
        case 'save':
        case 'delete':
        case 'delete-folder': {
          const { includeProjects, ...request } = value
          if ('includeProjects' in value && includeProjects !== true) invalid()
          // Creating a script (including offline draft review) never needs
          // to access history. Only an overwrite or removal can end a link.
          const removing = value.command === 'delete' || value.command === 'delete-folder'
          const previous = this.history && (removing || (value.command === 'save' && value.replace === true))
            ? workflowLibrary(this.deps.store, { command: 'list' }).saved : undefined
          const library = workflowLibrary(this.deps.store, request)
          // The library write has committed. Losing an optional suggestion
          // must not make a successful save look as if it should be repeated.
          if (previous && previous.length >= library.saved.length) {
            try { this.history?.libraryChanged(library.saved, previous) } catch { /* Keep the original history. */ }
          }
          return includeProjects ? { ...library, projects: projectReferences(library.saved) } : library
        }
        case 'record': {
          fields(value, 'device', 'capacity', 'suggestAssertions', 'pageMap')
          if (value.suggestAssertions !== undefined && typeof value.suggestAssertions !== 'boolean') invalid()
          const { capacity = maxSteps } = value
          if (
            typeof capacity !== 'number' ||
            !Number.isInteger(capacity) ||
            capacity < 1 ||
            capacity > maxSteps
          )
            invalid()
          if (this.running || recorder.status || this.comparison.busy) throw new AutomationFault('BUSY', 'Busy')
          const [device] = parseDevices([value.device])
          const grant = pageGrant(value.pageMap, [device])
          if (grant && (grant.platform === 'ios' || !this.deps.recordingSource)) invalid()
          if (!this.deps.canRecord(device)) throw new AutomationFault('UNAVAILABLE', 'Open a mirror first')
          this.retries.clear()
          this.repairs.clear()
          this.reviews.discard()
          this.analyses.discard()
          this.visuals?.discardApproval()
          this.checkpoints = undefined
          this.exports.clear()
          this.rewind?.clear()
          this.rewind = undefined
          const source = this.deps.recordingSource
          const layouts = source && new RecordingLayouts(device, source, value.suggestAssertions === true, grant)
          recorder.start(device, capacity, layouts)
          return { recording: recorder.status }
        }
        case 'finish':
        case 'discard': {
          if (value.command === 'finish') fields(value, 'prefix')
          else fields(value)
          const prefix = value.prefix
          if (prefix !== undefined && (!isRecord(prefix) || !Array.isArray(prefix.steps) ||
              prefix.steps.length >= maxSteps)) invalid()
          const capture = value.command === 'discard' ? recorder.finish() : await recorder.finishConfirmed()
          if (!capture || value.command === 'discard') return {}
          const pages = capture.pageMap
          const steps = isRecord(prefix) ? prefix.steps as typeof capture.script.steps : []
          const appended = pages && capture.script.steps.length
            ? parseWorkflow({ ...(isRecord(prefix) ? prefix : { version: 1 }),
              steps: appendRecording(steps, capture.script.steps) }) : undefined
          return {
            ...(pages && appended && { pageTrace: recordedPages(pages, appended, steps.length) }),
            captured: {
              skipped: capture.skipped,
              script: capture.script,
              ...(capture.suggestions.length > 0 && { suggestions: capture.suggestions }),
              ...(capture.assertions?.length && { assertions: capture.assertions }),
            },
          }
        }
        case 'cancel':
          fields(value, 'suiteToken')
          if (value.suiteToken !== undefined && suiteId(value.suiteToken) !== this.running?.suiteToken) return {}
          if (this.running) {
            this.running.status.cancelling = true
            this.running.abort.abort()
          }
          return { running: this.running?.status }
        case 'run': {
          fields(value, 'devices', 'script', 'suite', 'variables', 'variableRows', 'variableTargets', 'requireAssertions', 'linkConfirmed',
            'parallelism', 'captureFailures', 'checkpoint', 'checkpoints', 'retryOf', 'groupConnections', 'performance', 'deploymentId', 'pageMap')
          if (value.captureFailures !== undefined && typeof value.captureFailures !== 'boolean') invalid()
          if (this.running || recorder.status || this.comparison.busy) throw new AutomationFault('BUSY', 'Busy')
          const run = parseRun(value.script, value)
          const links = run.script.steps.some(step => step.action === 'open_link')
          if (links && value.linkConfirmed !== true) throw new AutomationFault('UNAUTHORIZED', 'Confirm app links before running')
          if (links && (!Array.isArray(value.variableTargets) || value.captureFailures || value.checkpoints !== undefined ||
              value.checkpoint !== undefined || value.pageMap !== undefined || value.performance !== undefined ||
              value.deploymentId !== undefined)) invalid()
          if (value.suite !== undefined && (value.retryOf !== undefined || value.deploymentId !== undefined)) invalid()
          const grant = pageGrant(value.pageMap, run.devices)
          if (grant && !this.deps.pageReader) invalid()
          const pages = grant && new WorkflowPages(grant, this.deps.pageReader!, run.script)
          const selections = parseSelections(value.performance, run.devices)
          const indices = checkpointSteps(value, run.script.steps.length)
          if (indices.length && !this.deps.readCheckpoint) invalid()
          const suite = value.suite === undefined ? undefined : isRecord(value.suite) && value.suite.review !== undefined
            ? this.environmentSuites.take(value.suite, run, value.variableTargets, indices)
            : suiteRun(this.deps.store, value.suite, run.script)
          if (value.deploymentId !== undefined && (value.retryOf !== undefined || !this.deps.deployment)) invalid()
          // Reject incompatible options before consuming a one-shot plan or its retry.
          if ((value.deploymentId !== undefined || this.retries.isSmokeRetry(value.retryOf)) &&
              (value.groupConnections !== undefined || selections.length || indices.length || value.captureFailures || pages)) invalid()
          const deployment = value.deploymentId === undefined ? undefined : this.deps.deployment!.takeSmoke(value.deploymentId, run)
          const attempt = this.retries.begin(run, value.retryOf, this.deps.call, value.groupConnections,
            value.variableTargets, deployment, pages)
          this.repairs.clear()
          const output = this.exports
          this.reviews.discard()
          this.analyses.discard()
          this.visuals?.discardApproval()
          this.checkpoints = undefined
          output.clear()
          this.rewind?.clear()
          const rewind = new RunRewinds(attempt.id, run.devices, this.deps.pinRewind)
          this.rewind = rewind
          const checkpoints = indices.length
            ? new RunCheckpoints(attempt.id, run, indices, value.checkpoint !== undefined) : undefined
          const status = {
            progress: run.devices.map((device) => ({ device, completed: 0 })),
            steps: run.script.steps.length,
            cancelling: false,
          }
          const abort = new AbortController()
          let timeline: WorkflowPerformance | undefined
          this.running = { status, abort, suiteToken: suite?.token }
          try {
            if (!(await this.deps.ready())) throw new AutomationFault('UNAVAILABLE', 'Service offline')
            if (value.groupConnections !== undefined || links) {
              await attempt.checkGroup({
                ...createPhoneIdentity('workflow'), signal: abort.signal, deadline: Date.now() + 15000,
              })
            }
            const failureImages: FailureImage[] | undefined = value.captureFailures ? [] : undefined
            const missingImages: Record<number, MissingImage> = {}
            const scopes = new Map<number, LogScope>()
            const startedAt = Date.now()
            const timings = new Map<string, DeviceTiming>()
            const started = new Set<string>()
            const missingTargets = new Set<number>()
            if (selections.length)
              timeline = new WorkflowPerformance(attempt.id, selections, abort.signal, this.deps.createSampler)
            const options: Parameters<typeof runWorkflow>[1] = {
              pages,
              timings,
              timeline,
              missingTargets,
              failureImages,
              missingImages,
              onFailure: (index, start, end) => {
                if (links) return
                const target = attempt.logTargets.get(run.devices[index])
                if (target && start <= end) scopes.set(index, { target, start, end })
              },
              checkpoints: checkpoints && this.deps.readCheckpoint &&
                { groups: checkpoints.groups, read: this.deps.readCheckpoint,
                  ...(suite && 'capture' in suite && { selected: suite.capture }) },
              deadline: Date.now() + 600000,
              signal: abort.signal,
              requestFor: device => {
                started.add(device)
                return attempt.requestFor(device)
              },
              progress: (deviceIndex, completed) => {
                status.progress[deviceIndex].completed = completed
              },
            }
            // Library edits during service startup must invalidate the preview before leasing.
            const checked = suite?.check(abort.signal)
            if (checked) await checked
            const report = attempt.smoke
              ? await runSmoke(attempt.smoke, run, value.retryOf !== undefined, options)
              : await runWorkflow(run, options)
            const timing = {
              runId: attempt.id, start: startedAt, end: Date.now(),
              ...(indices.length && { checkpoints: indices }),
              rows: report.results.map(row => timings.get(row.device) ?? null),
            }
            if (rewind === this.rewind && !links) rewind.finish(report, timing, attempt.rewindConnections)
            const runInfo = {
              ...attempt.finish(report, abort.signal.aborted),
              ...(run.script.reproduction && { issueId: run.script.reproduction.issueId }),
              ...(failureImages && { missingImages }),
            }
            output.capture(report, run.script.steps, runInfo, failureImages,
              !links && this.deps.logs ? { scopes, source: this.deps.logs, project: run.script.project,
                bindings: { timing, targets: attempt.logTargets } } : undefined,
              analysisScope(run, attempt.platforms))
            if (!attempt.smoke && !links && !abort.signal.aborted) {
              const rows = this.repairs.capture(run, report, runInfo, missingTargets)
              if (rows) runInfo.repairRows = rows
            }
            if ((this.baselines || this.deps.reviewPlatforms) && output === this.exports)
              this.checkpoints = checkpoints
            let historyFailed = false
            try {
              this.history?.record(run.script, report, runInfo, startedAt, started, attempt.smoke?.app)
            } catch {
              // A profile write failure must not turn a completed run into an uncertain one.
              historyFailed = true
            }
            return {
              ...(suite && missingTargets.size && { suiteMissingControls: [...missingTargets] }),
              ...(historyFailed && { historyFailed }),
              ...(pages && { pageTrace: pages.trace(run.script, report, runInfo) }),
              report,
              runInfo,
              timing,
              ...(timeline && { performance: timeline.results() }),
              ...(failureImages && { failureImages }),
              ...checkpoints?.response(),
            }
          } finally {
            await timeline?.close()
            this.running = undefined
          }
        }
        default:
          invalid()
      }
    } catch (error) {
      return {
        error: error instanceof AutomationFault ? error.code : 'INTERNAL',
      }
    }
  }
}
