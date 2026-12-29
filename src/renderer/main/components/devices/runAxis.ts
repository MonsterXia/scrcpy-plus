// SPDX-License-Identifier: MIT
import type { RunTiming, StepTiming } from 'common/automation/desktopWorkflow'
import type { PlatformSkip, StepReport, WorkflowReport, WorkflowStep } from 'common/automation/workflow'
import { reportSteps, workflowVerdict } from 'common/automation/workflowVerdict'

export interface TimeSpan {
  start: number
  end: number
}
export interface RunEvent {
  kind: 'queue' | 'start' | 'step' | 'finish'
  state: 'queued' | 'start' | 'wait' | 'ok' | 'failed' | 'cancelled' | 'skipped' | 'untested' | 'uncertain'
  verdict?: ReturnType<typeof workflowVerdict>
  step?: StepReport | PlatformSkip
  span?: TimeSpan
  delay?: TimeSpan
  action?: TimeSpan
  cancelledInQueue?: boolean
}

export function isWait(action: StepReport['action']) {
  return action === 'pause' || action === 'wait' || action === 'wait_clickable' || action === 'wait_gone'
}

function span(start?: number, end?: number, within?: TimeSpan) {
  if (start === undefined || end === undefined || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || start > end || (within && (start < within.start || end > within.end))) return
  return { start, end }
}

function stepEvent(step: StepReport | PlatformSkip, clock?: StepTiming, axis?: TimeSpan): RunEvent {
  const total = axis && span(clock?.start, clock?.end, axis)
  if ('reason' in step) return { kind: 'step', state: 'skipped', step, span: total }
  const uncertain = step.outcome === 'unknown' || step.code === 'OUTCOME_UNKNOWN' || step.outcome === 'completed'
  const state = step.ok ? (isWait(step.action) ? 'wait' : 'ok') :
    uncertain ? 'uncertain' : step.code === 'CANCELLED' ? 'cancelled' : 'failed'
  const delay = total && span(clock?.delayStart, clock?.delayEnd, total)
  const action = total && span(clock?.actionStart, total.end, total)
  return { kind: 'step', state, step, span: total, delay, action }
}

function finished(verdict: ReturnType<typeof workflowVerdict>): RunEvent['state'] {
  if (verdict === 'unknown' || verdict === 'completed') return 'uncertain'
  if (verdict === 'notApplicable') return 'skipped'
  if (verdict === 'untested' || verdict === 'cancelled') return verdict
  return verdict === 'verified' || verdict === 'executed' ? 'ok' : 'failed'
}

// Use the original step numbers, including platform exclusions. Durations
// in older reports can include post-step diagnostics and are not timestamps.
export function runAxis(report: WorkflowReport, steps: WorkflowStep[], runId: number, timing?: RunTiming) {
  const same = timing?.runId === runId && timing.rows.length === report.results.length
  const axis = same ? span(timing.start, timing.end) : undefined
  const rows = report.results.map((row, i) => {
    const clock = same ? timing.rows[i] : undefined
    const events: RunEvent[] = []
    if (clock) {
      events.push({ kind: 'queue', state: 'queued', span: axis && span(clock.queued, clock.start, axis) })
    }
    if (!clock?.cancelledInQueue && (row.steps.length || row.platformSkips?.length)) {
      events.push({ kind: 'start', state: 'start', span: axis && span(clock?.start, clock?.start, axis) })
    }
    const times = new Map(clock?.steps.map(s => [s.index, s]))
    for (const step of reportSteps(row)) {
      const event = stepEvent(step, times.get(step.index), axis)
      if (clock?.cancelledInQueue && event.state === 'cancelled') event.cancelledInQueue = true
      events.push(event)
    }
    const verdict = workflowVerdict(row, steps)
    events.push({ kind: 'finish', verdict, state: finished(verdict), span: axis && span(clock?.end, clock?.end, axis) })
    return events
  })
  return { axis, rows }
}
