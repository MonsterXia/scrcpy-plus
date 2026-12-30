// SPDX-License-Identifier: MIT
import { appliesTo } from './phone'
import type { DeviceReport, WorkflowStep } from './workflow'

export function isAssertion({ action }: Pick<WorkflowStep, 'action'>) {
  return action === 'assert_text' || action === 'assert_not_text' || action === 'assert_app' || action === 'open_link'
}

export function reportSteps(row: Pick<DeviceReport, 'steps' | 'platformSkips'>) {
  return [...row.steps, ...(row.platformSkips ?? [])].sort((a, b) => a.index - b.index)
}

export function hasApplicableChecks(row: Pick<DeviceReport, 'platform'>, steps: WorkflowStep[]) {
  return steps.some(step => isAssertion(step) && appliesTo(step, row.platform))
}

// The legacy passed field describes successful execution, even for scripts
// without assertions. Derive the desktop verdict from this run's steps only.
export function workflowVerdict(row: DeviceReport, steps: WorkflowStep[]) {
  if (row.smoke?.reason) return 'untested'
  const failure = row.steps.find((step) => !step.ok)
  if (failure?.outcome === 'unknown' || failure?.code === 'OUTCOME_UNKNOWN') return 'unknown'
  if (failure?.link && failure.code === 'ASSERTION_FAILED') return 'assertionFailed'
  if (failure?.outcome === 'completed') return 'completed'
  if (failure?.code === 'CANCELLED') return 'cancelled'
  if (failure?.code === 'ASSERTION_FAILED') return 'assertionFailed'
  if (row.noApplicableSteps && !row.cleanupFailed && !failure) return 'notApplicable'
  if (!row.passed || failure || row.cleanupFailed || (row.skipped && row.skipped !== row.platformSkips?.length)) return 'failed'
  const checks = steps.filter(step => isAssertion(step) && appliesTo(step, row.platform))
  if (!checks.length) return 'executed'
  return row.steps.filter(isAssertion).length === checks.length ? 'verified' : 'failed'
}

export function skippedAssertions(row: DeviceReport, steps: WorkflowStep[]) {
  const attempted = new Set(row.steps.map(step => step.index))
  return steps.some((step, i) => isAssertion(step) && !attempted.has(i + 1))
}
