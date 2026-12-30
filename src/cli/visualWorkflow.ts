// SPDX-License-Identifier: MIT
import { checkpointIdentity, digestPattern, idPattern, readLocalBaseline } from '../automation/baselineFile'
import type { PhoneRequest } from '../automation/phoneSession'
import { runWorkflow, workflowSource } from '../automation/workflowRunner'
import { anchorFor } from '../common/automation/checkpointAnchors'
import { baselineMatch, validThreshold, type BaselineImage } from '../common/automation/checkpointBaseline'
import type { WorkflowCheckpoint } from '../common/automation/desktopWorkflow'
import { appliesTo } from '../common/automation/phone'
import { invalid } from '../common/automation/protocol'
import { validTolerance, visualVerdict, type PixelCounts } from '../common/automation/visualHistory'
import type { DeviceReport, WorkflowReport, WorkflowRun } from '../common/automation/workflow'
import { isAssertion } from '../common/automation/workflowVerdict'
import { visualCapture } from './visualCapture'
import { compareVisual } from './visualPixels'

export const visualFlags = [
  'visual-checkpoint', 'visual-baseline', 'visual-revision', 'visual-limit', 'visual-tolerance', 'require-visual',
]

export function visualArgs(flags: Record<string, string | boolean>) {
  if (!visualFlags.some(key => flags[key] !== undefined)) return
  const index = String(flags['visual-checkpoint'] ?? '')
  const id = String(flags['visual-baseline'] ?? '')
  const revision = String(flags['visual-revision'] ?? '')
  if (!/^[1-9]\d{0,2}$/.test(index) || !idPattern.test(id) || !digestPattern.test(revision))
    invalid('Specify --visual-checkpoint <step>, --visual-baseline <uuid> and --visual-revision <sha256>')
  const threshold = flags['visual-limit'] ?? '0.1'
  const rgb = String(flags['visual-tolerance'] ?? '0,0,0')
  const [red, green, blue] = rgb.split(',').map(Number)
  const tolerance = { red, green, blue }
  if (!validThreshold(threshold)) invalid('Use a visual limit of 0..100 with up to two decimal places')
  if (!/^\d{1,3},\d{1,3},\d{1,3}$/.test(rgb) || !validTolerance(tolerance))
    invalid('Use three comma-separated integers from 0 to 255 for --visual-tolerance')
  return { checkpoint: Number(index), id, revision, threshold, tolerance, required: flags['require-visual'] === true }
}

type Rule = NonNullable<ReturnType<typeof visualArgs>>
interface Outcome {
  status: 'passed' | 'failed' | 'error' | 'skipped'
  reason?: string
}
function unavailable(reason: string): Outcome {
  return { status: 'error', reason }
}

function measure(counts: PixelCounts, threshold: string, issue?: string) {
  const verdict = visualVerdict(counts, threshold)
  const outcome: Outcome = issue || !verdict ? unavailable(issue ?? 'NO_VALID_PIXELS')
    : verdict.passed ? { status: 'passed' } : { status: 'failed', reason: 'VISUAL_LIMIT' }
  const { changed, rawChanged = changed, total } = counts
  return { ...outcome, changed, rawChanged, total, threshold, percent: verdict?.percent }
}

async function compare(
  saved: BaselineImage, checkpoint: WorkflowCheckpoint, i: number, rule: Rule, signal: AbortSignal,
) {
  const row = checkpoint.frames[i]
  const match = baselineMatch(saved.info, checkpoint, i)
  if (match === 'missing') {
    if (row.shot.status === 'platform') return unavailable('STEP_NOT_APPLICABLE')
    if ('reason' in row.shot && row.shot.reason === 'generation') return unavailable('DISPLAY_CHANGED')
    return unavailable('MISSING_IMAGE')
  }
  if (match !== 'compatible') return unavailable('BASELINE_' + match.toUpperCase())
  const counts = await compareVisual(saved, row, rule.tolerance, signal)
  const global = measure(counts, rule.threshold)
  const regions = saved.info.critical?.map((region, j) => {
    let issue
    if (region.control) {
      const current = anchorFor(row.anchors, region.control)
      if (typeof current === 'string') issue = 'CONTROL_' + current.toUpperCase()
      else if (current.width !== region.width || current.height !== region.height) issue = 'CONTROL_SIZE'
    }
    return { index: j + 1, ...measure(counts.local![j], region.threshold, issue) }
  })
  const checks = [global, ...(regions ?? [])]
  // Match the desktop summary when a known failure and an unavailable
  // region coexist. Keep each individual result in the report.
  const failed = checks.find(check => check.status === 'failed') ?? checks.find(check => check.status === 'error')
  return { status: failed?.status ?? 'passed' as const, reason: failed?.reason, global, regions }
}

// Only project counts, ordinal positions and closed reason codes. Failure
// messages, control names, paths and even step arguments may be private.
function category(
  run: WorkflowRun, report: WorkflowReport | undefined, row: DeviceReport | undefined,
  assertions: boolean, blocked: boolean,
) {
  const steps = row?.steps.filter(step => isAssertion(step) === assertions) ?? []
  const failed = steps.find(step => !step.ok)
  const applicable = run.script.steps.filter(step => isAssertion(step) === assertions && appliesTo(step, row?.platform))
  const missing = report?.preflight?.some(issue => issue.device === row?.device && issue.reason === 'missing-assertion')
  function result(): Outcome {
    if (blocked) return { status: 'skipped', reason: 'BASELINE_UNAVAILABLE' }
    if (!row) return assertions ? { status: 'skipped', reason: 'NOT_COMPLETED' } : unavailable('WORKFLOW_ERROR')
    if (assertions && missing) return unavailable('NO_APPLICABLE_ASSERTIONS')
    if (!assertions && report?.preflight?.length) return unavailable('PREFLIGHT_FAILED')
    if (!assertions && row.cleanupFailed) return unavailable('CLEANUP_FAILED')
    if (failed?.code === 'ASSERTION_FAILED') return { status: 'failed', reason: 'ASSERTION_FAILED' }
    if (failed) return unavailable(failed.code === 'CANCELLED' ? 'CANCELLED' :
      failed.outcome === 'unknown' ? 'OUTCOME_UNKNOWN' : assertions ? 'ASSERTION_ERROR' : 'OPERATION_ERROR')
    if (!applicable.length) return { status: 'skipped', reason: 'NOT_APPLICABLE' }
    if (steps.length < applicable.length) return { status: 'skipped', reason: 'NOT_COMPLETED' }
    return { status: 'passed' }
  }
  return { ...result(), attempted: steps.length, failedStep: failed?.index,
    elapsedMs: steps.reduce((sum, step) => sum + step.elapsedMs, 0) }
}

export async function runVisualWorkflow(
  run: WorkflowRun, rule: Rule, call: PhoneRequest, options: { signal: AbortSignal; deadline: number; profilePath: string },
) {
  const { checkpoint: index, id, revision, required, threshold, tolerance } = rule
  if (index > run.script.steps.length) invalid('Choose an existing workflow step for --visual-checkpoint')
  const start = Date.now()
  const { signal, deadline, profilePath } = options
  const checkpoint: WorkflowCheckpoint = {
    index, identity: checkpointIdentity(run.script, index), runId: 1,
    frames: run.devices.map(device => ({ device, shot: { status: 'missed' } })),
  }
  const saved = await readLocalBaseline(profilePath, id, revision).catch(() => undefined)
  const valid = saved && saved.info.identity === checkpoint.identity && saved.info.index === index
  // A required but unusable rule must not start an action. Advisory mode
  // still runs the original script and preserves its exit status.
  const blocked = required && !valid
  // A transport failure during device preflight can contain private service
  // diagnostics. Keep the report anonymous even when no rows were returned.
  const report = blocked ? undefined : await runWorkflow(run, {
    signal, deadline, requestFor: () => call,
    checkpoints: valid ? { groups: new Map([[index, checkpoint]]), read: visualCapture(call) } : undefined,
  }).catch(() => undefined)
  const results: {
    ordinal: number; workflowPassed: boolean; source?: DeviceReport['source']
    operations: ReturnType<typeof category>; assertions: ReturnType<typeof category>
    visual: Awaited<ReturnType<typeof compare>> & { elapsedMs: number }
  }[] = []
  for (const [i, device] of run.devices.entries()) {
    const row = report?.results[i]
    const started = Date.now()
    const visual = signal.aborted ? unavailable('CANCELLED')
      : !saved ? unavailable('BASELINE_UNAVAILABLE') : !valid ? unavailable('BASELINE_CHECKPOINT')
      : row?.device !== device ? unavailable('MISSING_IMAGE')
      : Date.now() >= deadline ? unavailable('TIMEOUT')
      : await compare(saved, checkpoint, i, rule, signal).catch(() => unavailable('INVALID_IMAGE'))
    results.push({
      ordinal: i + 1, ...workflowSource(run.devices, device), workflowPassed: row?.passed ?? false,
      operations: category(run, report, row, false, blocked), assertions: category(run, report, row, true, blocked),
      visual: { ...visual, elapsedMs: Date.now() - started },
    })
    checkpoint.frames[i].shot = { status: 'missed' }
  }
  // Check again after the last comparison in case the desktop replaced
  // this revision during the run. Never retry any workflow steps.
  const stale = valid && !await readLocalBaseline(profilePath, id, revision).catch(() => undefined)
  const issue = signal.aborted ? 'CANCELLED' : stale ? 'BASELINE_CHANGED' : Date.now() >= deadline ? 'TIMEOUT' : undefined
  const devices = results.map(result => {
    const visual = issue ? { ...unavailable(issue), elapsedMs: result.visual.elapsedMs } : result.visual
    const passed = !signal.aborted && result.workflowPassed && (!required || visual.status === 'passed')
    return { ...result, visual, passed }
  })
  const succeeded = devices.filter(row => row.passed).length
  return {
    passed: succeeded === devices.length, total: devices.length, succeeded, elapsedMs: Date.now() - start,
    workflowPassed: report?.passed ?? false,
    visual: { checkpoint: index, revision, threshold, tolerance, required,
      passed: devices.every(row => row.visual.status === 'passed') },
    results: devices,
  }
}

export type VisualWorkflowReport = Awaited<ReturnType<typeof runVisualWorkflow>>
