// SPDX-License-Identifier: MIT
import type { DeviceReport, WorkflowStep } from './workflow'

export function isAssertion({ action }: Pick<WorkflowStep, 'action'>) {
  return action === 'assert_text' || action === 'assert_not_text' || action === 'assert_app'
}

// The legacy passed field describes successful execution, even for scripts
// without assertions. Derive the desktop verdict from this run's steps only.
export function workflowVerdict(row: DeviceReport, steps: WorkflowStep[]) {
  const failure = row.steps.find((step) => !step.ok)
  if (failure?.outcome === 'unknown' || failure?.code === 'OUTCOME_UNKNOWN') return 'unknown'
  if (failure?.outcome === 'completed') return 'completed'
  if (failure?.code === 'CANCELLED') return 'cancelled'
  if (failure?.code === 'ASSERTION_FAILED') return 'assertionFailed'
  if (!row.passed || failure || row.cleanupFailed || row.skipped) return 'failed'
  const checks = steps.filter(isAssertion)
  if (!checks.length) return 'executed'
  return row.steps.filter(isAssertion).length === checks.length ? 'verified' : 'failed'
}

export function skippedAssertions(row: DeviceReport, steps: WorkflowStep[]) {
  return steps.some((step, i) => isAssertion(step) && i >= row.steps.length)
}
