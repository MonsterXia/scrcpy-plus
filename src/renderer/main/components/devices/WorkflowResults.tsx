// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import type { FailureImage, WorkflowRunInfo } from 'common/automation/desktopWorkflow'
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

const FailureDetails = observer(function FailureDetails({
  step,
  image,
  requested,
}: {
  step: WorkflowStep
  image?: FailureImage
  requested: boolean
}) {
  const [url, setUrl] = useState<string>()
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    if (!image) return
    const src = URL.createObjectURL(new Blob([image.png], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [image])
  const expected = 'name' in step ? step.name : 'text' in step ? step.text : ''
  return (
    <div className={Style.evidence}>
      <p>{t('flowExpected', { expected })}</p>
      {image && url && !broken && (
        <img src={url} alt={t('flowFailureImage')} onError={() => setBroken(true)} />
      )}
      {requested && (!image || broken) && <p>{t('flowNoImage')}</p>}
    </div>
  )
})

export const WorkflowResults = observer(function WorkflowResults({
  report,
  steps,
  images,
  runInfo,
  name,
}: {
  report: WorkflowReport
  steps: WorkflowStep[]
  images?: FailureImage[]
  runInfo?: WorkflowRunInfo
  name: (device: string) => string
}) {
  const [copied, setCopied] = useState<boolean>()
  const labels = actionNames()
  const checks = steps.some(isAssertion)
  const rows = report.results.map((row) => ({ row, verdict: workflowVerdict(row, steps) } as const))
  const copy = async () => {
    const data = { ...report, runId: runInfo?.id, retryOf: runInfo?.retryOf }
    setCopied(await copyText(JSON.stringify(data, null, 2)))
  }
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
      {runInfo && (
        <p>
          {runInfo.retryOf !== undefined
            ? t('flowRetryResult', { id: runInfo.id, original: runInfo.retryOf })
            : t('flowRunId', { id: runInfo.id })}
        </p>
      )}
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
              {step.code === 'ASSERTION_FAILED' && (
                <FailureDetails
                  step={steps[step.index - 1]}
                  image={images?.find((image) => image.device === row.device && image.index === step.index)}
                  requested={!!images}
                />
              )}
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
