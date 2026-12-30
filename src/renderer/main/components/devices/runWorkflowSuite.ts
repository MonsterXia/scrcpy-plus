// SPDX-License-Identifier: MIT
import type { WorkflowCommand, WorkflowResponse } from 'common/automation/desktopWorkflow'
import { variableNames, type Workflow, type WorkflowReport } from 'common/automation/workflow'
import type { SuiteItem } from 'common/automation/workflowSuite'
import { workflowVerdict } from 'common/automation/workflowVerdict'
import { sameItem, type EnvironmentReview } from 'common/automation/environmentSuite'
import { suiteComparison, type SuiteVisual } from './suiteComparison'
import type { WorkflowBindings } from './WorkflowVariables'

export interface SuiteCase {
  item: SuiteItem
  script: Workflow
}

export interface SuiteResult {
  item: SuiteItem
  status: 'pending' | 'running' | 'executed' | 'verified' | 'failed' | 'unknown' | 'cancelled' | 'stale' | 'skipped' | 'incomplete'
  visuals?: SuiteVisual[]
  cleanupFailed?: boolean
  runId?: number
  report?: WorkflowReport
  historyFailed?: boolean
}

interface Options {
  cases: SuiteCase[]
  suiteId: string
  review?: EnvironmentReview
  acknowledge?: true
  devices: string[]
  groupConnections?: string[]
  variableTargets: string[]
  bindings: WorkflowBindings
  parallelism: number
  requireAssertions: boolean
  stopOnFailure: boolean
  signal: AbortSignal
  request: (command: WorkflowCommand) => Promise<WorkflowResponse>
  onChange: (results: SuiteResult[]) => void
}

// The editor collects the union of all variables. The run parser accepts
// exactly one script's variables, including its own per-device overrides.
function forScript(script: Workflow, { variables, variableRows }: WorkflowBindings): WorkflowBindings {
  const names = variableNames(script.steps)
  const pick = (values: Record<string, string>) =>
    Object.fromEntries(names.filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]]))
  return {
    variables: pick(variables),
    ...(names.length && variableRows && {
      variableRows: variableRows.map(({ device, name, values }) => ({ device, name, values: pick(values) })),
    }),
  }
}

function verdict(script: Workflow, report: WorkflowReport): SuiteResult['status'] {
  if (report.preflight?.length) return 'skipped'
  const states = report.results.map(row => workflowVerdict(row, script.steps)).filter(s => s !== 'notApplicable')
  if (!states.length) return 'skipped'
  if (states.includes('unknown')) return 'unknown'
  if (states.includes('cancelled')) return 'cancelled'
  if (states.some(state => state !== 'verified' && state !== 'executed')) return 'failed'
  return states.includes('executed') ? 'executed' : 'verified'
}

export async function runWorkflowSuite(options: Options): Promise<SuiteResult[]> {
  const { cases, suiteId, devices, groupConnections, variableTargets, bindings, parallelism,
    requireAssertions, stopOnFailure, signal, request, onChange } = options
  const results: SuiteResult[] = cases.map(({ item }) => ({ item, status: 'pending' }))
  const stale = devices.length !== variableTargets.length || (bindings.variableTargets &&
    (bindings.variableTargets.length !== variableTargets.length ||
      bindings.variableTargets.some((target, i) => target !== variableTargets[i])))
  for (const [index, { item, script }] of cases.entries()) {
    if (signal.aborted) break
    if (stale) {
      results[index] = { item, status: 'stale' }
      break
    }
    results[index] = { item, status: 'running' }
    onChange(results.slice())
    if (signal.aborted) {
      results[index] = { item, status: 'cancelled' }
      break
    }
    // Scope cancellation to the in-flight script. A late cancel cannot
    // stop a different desktop run or grant permission to replay an action.
    const token = crypto.randomUUID()
    const checks = options.review?.selections.filter(c => sameItem(c.item, item)) ?? []
    const checkpoints = [...new Set(checks.filter(c => c.id).map(c => c.index))].sort((a, b) => a - b)
    const cancel = async () => {
      try { await request({ command: 'cancel', suiteToken: token }) } catch { /* Still await the original receipt. */ }
    }
    signal.addEventListener('abort', cancel, { once: true })
    let response: WorkflowResponse
    try {
      response = await request({
        command: 'run', suite: { id: suiteId, item, token,
          ...(options.review && { review: options.review.token, acknowledge: options.acknowledge }) },
        ...(checkpoints.length && { checkpoints }), devices, script, parallelism, requireAssertions,
        variableTargets, ...(groupConnections && { groupConnections }), ...forScript(script, bindings),
      })
    } catch {
      results[index] = { item, status: 'unknown' }
      break
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    const { report, runInfo, historyFailed, error } = response
    if (error || !runInfo || !Number.isSafeInteger(runInfo.id) || !report || report.results.length !== devices.length ||
        report.results.some((row, i) => row.device !== devices[i])) {
      results[index] = { item, status: error === 'NOT_FOUND' ? 'stale' : error === 'CANCELLED' ? 'cancelled' : 'unknown' }
      break
    }
    let status = verdict(script, report)
    const cleanupFailed = report.results.some(row => row.cleanupFailed)
    let visuals: SuiteVisual[] | undefined
    if (checks.length) {
      try {
        visuals = await suiteComparison(checks, devices, runInfo.id, response.checkpoints ?? [], request, signal)
      } catch {
        status = signal.aborted ? 'cancelled' : 'unknown'
      } finally {
        if (checkpoints.length) {
          // Only counts and references belong in the suite summary. Release
          // this run's temporary images even when comparison was cancelled.
          try {
            const disposed = await request({ command: 'checkpoint-discard', runId: runInfo.id })
            if (disposed.error) status = 'unknown'
          } catch { status = 'unknown' }
        }
      }
      if (status === 'verified' || status === 'executed') {
        if (visuals?.some(c => c.status === 'different' || c.status === 'unavailable')) status = 'failed'
        else if (visuals?.some(c => c.status === 'missing')) status = 'incomplete'
        else status = 'verified'
      }
    }
    results[index] = { item, status, cleanupFailed, report, runId: runInfo.id, historyFailed, visuals }
    onChange(results.slice())
    // NOT_FOUND also covers a missing control on a healthy device. Only
    // the runner can distinguish this from failure to acquire the target.
    const interrupted = report.results.some((row, i) => row.steps.some(step =>
      step.outcome === 'completed' || step.code === 'UNAVAILABLE' || step.code === 'UNAUTHORIZED' ||
      (step.code === 'NOT_FOUND' && !response.suiteMissingControls?.includes(i))))
    if (cleanupFailed || interrupted || report.preflight?.length || status === 'unknown' || status === 'cancelled' ||
        visuals?.some(c => c.status === 'unavailable') ||
        (status === 'failed' && stopOnFailure)) break
  }
  const final = results.map(row => row.status === 'pending' ? { ...row, status: 'skipped' as const } : row)
  onChange(final)
  return final
}
