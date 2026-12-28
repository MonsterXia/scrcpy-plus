// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { MissingImage } from './desktopWorkflow'
import type { StepReport } from './workflow'
import type { workflowVerdict } from './workflowVerdict'
import { actionNames, reason, verdictLabel } from './workflowLabels'

export interface FailureSummary {
  issueId?: string
  steps: StepReport[]
  missing?: MissingImage
  skipped: number
  cleanupFailed?: boolean
  verdict: ReturnType<typeof workflowVerdict>
}

// Only structured results belong in the draft. In particular, never interpolate
// a step message, expected text, device identity or script argument.
export function failureSummary(id: number, row: FailureSummary) {
  const failed = row.steps.find(step => !step.ok)
  return [
    t('flowRunId', { id }) + ' · ' + verdictLabel(row.verdict),
    ...(row.issueId ? [t('reproIssue', { id: row.issueId })] : []),
    ...(failed ? [
      t('flowIssueStep', { index: failed.index, action: actionNames()[failed.action] }),
      [failed.code, reason(failed)].filter(Boolean).join(' · '),
    ] : []),
    ...(row.cleanupFailed ? [t('flowCleanup')] : []),
    row.skipped === 1 ? t('flowIssueOneSkipped') : t('flowRemaining', { count: row.skipped }),
  ].join('\n')
}

export function imageNote(
  row: FailureSummary,
  requested: boolean,
  available: boolean,
  attached: boolean,
  omitted?: 'released' | 'broken',
) {
  if (!row.steps.some(step => !step.ok && step.code === 'ASSERTION_FAILED')) return t('flowIssueNotAssertion')
  if (!requested) return t('flowIssueDisabled')
  if (!available) {
    switch (row.missing) {
      case 'timeout': return t('flowIssueCaptureTimeout')
      case 'limit': return t('flowIssueCaptureLimit')
      case 'disconnected': return t('compareGone')
      case 'cancelled': return t('flowIssueCaptureCancelled')
      case 'sessionUnavailable': return t('flowIssueSession')
      case 'unavailable': return t('flowNoImage')
      default: return t(omitted === 'released' ? 'flowIssueReleased' : 'flowNoImage')
    }
  }
  return t(attached ? 'markApplied' : 'reportNoImage')
}
