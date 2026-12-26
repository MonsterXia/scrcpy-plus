// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { StepReport, WorkflowReport, WorkflowStep } from 'common/automation/workflow'
import { isAssertion, skippedAssertions, workflowVerdict } from 'common/automation/workflowVerdict'
import { copyText } from 'share/renderer/lib/clipboard'
import { actionNames } from './WorkflowSteps'
import Style from './AutomationPanel.module.scss'

export function verdictLabel(verdict: ReturnType<typeof workflowVerdict>) {
  return {
    unknown: t('flowUnknown'),
    completed: t('flowLostScreen'),
    cancelled: t('flowCancelled'),
    assertionFailed: t('flowAssertionFailed'),
    failed: t('flowFailed'),
    executed: t('flowUnverified'),
    verified: t('flowVerified'),
  }[verdict]
}

export function reason(step: StepReport) {
  if (step.ok) return t(isAssertion(step) ? 'flowPassed' : 'flowExecuted')
  if (step.outcome === 'unknown' || step.code === 'OUTCOME_UNKNOWN') return t('flowUncertain')
  if (step.outcome === 'completed') return t('flowAfterAction')
  switch (step.code) {
    case 'ASSERTION_FAILED':
      return t('flowAssertion')
    case 'AMBIGUOUS_TARGET':
      return t('flowAmbiguous')
    case 'SCREEN_CHANGED':
      return t('flowOrientation')
    case 'NOT_FOUND':
      return t('flowMissing')
    case 'TIMEOUT':
      return t('flowTimeout')
    case 'CANCELLED':
      return t('flowInterrupted')
    case 'BUSY':
      return t('flowBusy')
    case 'UNSUPPORTED':
      return t('flowUnsupported')
    case 'INVALID_ARGUMENT':
      return t('flowRunError')
    default:
      return t('flowUnavailable')
  }
}

export const WorkflowResults = observer(function WorkflowResults({
  report,
  steps,
  name,
}: {
  report: WorkflowReport
  steps: WorkflowStep[]
  name: (device: string) => string
}) {
  const [copied, setCopied] = useState<boolean>()
  const labels = actionNames()
  const checks = steps.some(isAssertion)
  const rows = report.results.map((row) => ({ row, verdict: workflowVerdict(row, steps) } as const))
  const copy = async () => setCopied(await copyText(JSON.stringify(report, null, 2)))
  return (
    <section className={Style.results} data-flow="report">
      <div className={Style.bar}>
        <h2>{t('flowResults')}</h2>
        <span className={!report.passed ? Style.danger : checks ? Style.success : undefined} role="status">
          {t(checks ? 'flowSummary' : 'flowExecutionSummary', {
            passed: rows.filter(({ verdict }) => verdict === 'verified' || verdict === 'executed').length,
            total: report.total,
            ms: report.elapsedMs,
          })}
        </span>
        <button
          type="button"
          title={t('flowReportHint')}
          data-action="flow-report"
          onClick={() => void copy()}
        >
          {t('flowExport')}
        </button>
      </div>
      {copied !== undefined && <p role="status">{t(copied ? 'flowReportCopied' : 'flowCopyFailed')}</p>}
      {rows.map(({ row, verdict }) => (
        <details
          key={row.device}
          open={!row.passed}
          data-result={verdict === 'verified' ? 'pass' : verdict === 'executed' ? 'executed' : 'fail'}
        >
          <summary>
            <strong title={row.device}>{name(row.device)}</strong>
            <span className={!row.passed ? Style.danger : checks ? Style.success : undefined}>
              {verdictLabel(verdict)}
            </span>
            <small>{t('flowTime', { ms: row.elapsedMs })}</small>
          </summary>
          {row.steps.map((step) => (
            <div className={Style.detail} key={step.index}>
              <span>
                {step.index} · {labels[step.action]}
              </span>
              <span className={!step.ok ? Style.danger : isAssertion(step) ? Style.success : undefined}>
                {reason(step)}
              </span>
              <small>{t('flowTime', { ms: step.elapsedMs })}</small>
            </div>
          ))}
          {!!row.skipped && <p>{t('flowRemaining', { count: row.skipped })}</p>}
          {skippedAssertions(row, steps) && <p>{t('flowUnchecked')}</p>}
          {row.cleanupFailed && <p role="alert">{t('flowCleanup')}</p>}
        </details>
      ))}
    </section>
  )
})
