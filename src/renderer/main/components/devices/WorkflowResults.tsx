// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { t } from 'common/util'
import type { StepReport, WorkflowReport } from 'common/automation/workflow'
import { copyText } from 'share/renderer/lib/clipboard'
import { actionNames } from './WorkflowSteps'
import Style from './AutomationPanel.module.scss'

function reason(step: StepReport) {
  if (step.ok) return t('flowPassed')
  if (step.outcome === 'unknown') return t('flowUncertain')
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

export function WorkflowResults({
  report,
  name,
}: {
  report: WorkflowReport
  name: (device: string) => string
}) {
  const [copied, setCopied] = useState<boolean>()
  const labels = actionNames()
  const copy = async () => setCopied(await copyText(JSON.stringify(report, null, 2)))
  return (
    <section className={Style.results} data-flow="report">
      <div className={Style.bar}>
        <h2>{t('flowResults')}</h2>
        <span className={report.passed ? Style.success : Style.danger} role="status">
          {t('flowSummary', {
            passed: report.succeeded,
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
      {report.results.map((row) => (
        <details key={row.device} open={!row.passed} data-result={row.passed ? 'pass' : 'fail'}>
          <summary>
            <strong title={row.device}>{name(row.device)}</strong>
            <span className={row.passed ? Style.success : Style.danger}>
              {t(row.passed ? 'flowPassed' : 'flowFailed')}
            </span>
            <small>{t('flowTime', { ms: row.elapsedMs })}</small>
          </summary>
          {row.steps.map((step) => (
            <div className={Style.detail} key={step.index}>
              <span>
                {step.index} · {labels[step.action]}
              </span>
              <span className={step.ok ? Style.success : Style.danger}>{reason(step)}</span>
              <small>{t('flowTime', { ms: step.elapsedMs })}</small>
            </div>
          ))}
          {!!row.skipped && <p>{t('flowRemaining', { count: row.skipped })}</p>}
          {row.cleanupFailed && <p role="alert">{t('flowCleanup')}</p>}
        </details>
      ))}
    </section>
  )
}
