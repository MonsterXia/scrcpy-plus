// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FailureImage, WorkflowRunInfo } from 'common/automation/desktopWorkflow'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { DeviceReport, Workflow, WorkflowReport, WorkflowStep } from 'common/automation/workflow'
import type { PhonePlatform } from 'common/automation/phone'
import { isAssertion, reportSteps, skippedAssertions, workflowVerdict } from 'common/automation/workflowVerdict'
import { copyText } from 'share/renderer/lib/clipboard'
import { exampleText } from 'common/automation/workflowExample'
import { actionNames, reason, smokeNotes, verdictLabel } from 'common/automation/workflowLabels'
import { WorkflowExport } from './WorkflowExport'
import { ProjectIssues } from './WorkflowProject'
import { WorkflowIssue } from './WorkflowIssue'
import { WorkflowRepair } from './WorkflowRepair'
import Style from './AutomationPanel.module.scss'

function exampleAdvice(row: DeviceReport) {
  if (row.passed) return t('flowExampleFound')
  const failure = row.steps.find((step) => !step.ok)
  if (!failure || failure.outcome === 'unknown' || failure.outcome === 'completed') return
  switch (failure.code) {
    case 'ASSERTION_FAILED':
      return t('flowExampleMissing')
    case 'TIMEOUT':
      return t('flowExampleTimeout')
    case 'UNSUPPORTED':
    case 'UNAVAILABLE':
      return t('flowExampleUnavailable')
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
  const expected = 'app' in step ? t('flowProjectApp', { app: step.app }) :
    'name' in step ? step.name : 'text' in step ? step.text : ''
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
  platforms,
  script,
  onRepair,
  images,
  runInfo,
  timeline,
  name,
}: {
  report: WorkflowReport
  platforms?: Map<string, PhonePlatform>
  script: Workflow
  onRepair?: () => void
  images?: FailureImage[]
  runInfo?: WorkflowRunInfo
  timeline?: ReactNode
  name: (device: string) => string
}) {
  const { steps } = script
  const latestCopy = useRef(0)
  const [copyResult, setCopyResult] = useState<{ runId?: number; ok: boolean }>()
  const numbered = !!runInfo?.issueId || report.results.some(row => row.smoke || row.source === 'emulator')
  const copied = copyResult?.runId === runInfo?.id ? copyResult?.ok : undefined
  const labels = actionNames()
  const checks = steps.some(isAssertion)
  const example = !!exampleText(steps)
  const rows = report.results.map(
    (row) =>
      ({
        row,
        verdict: workflowVerdict(row, steps),
        advice: example && !row.noApplicableSteps && !row.smoke?.reason ? exampleAdvice(row) : undefined,
      } as const),
  )
  const copy = async () => {
    const data = { ...report, runId: runInfo?.id, retryOf: runInfo?.retryOf, issueId: runInfo?.issueId }
    if (numbered) {
      data.results = report.results.map((row, i) => ({
        ...row, device: t('flowAnonymousDevice', { number: i + 1 }),
        steps: row.steps.map(({ index, action, ok, elapsedMs, code, outcome, link }) =>
          ({ index, action, ok, elapsedMs, code, outcome, ...(link && { link: { receipt: link.receipt, state: link.state } }) })),
      }))
      data.preflight = report.preflight?.map(({ device, reason }) => ({
        device: t('flowAnonymousDevice', { number: report.results.findIndex(row => row.device === device) + 1 }),
        reason,
      }))
    }
    const request = ++latestCopy.current
    const ok = await copyText(JSON.stringify(data, null, 2))
    if (request === latestCopy.current) setCopyResult({ runId: runInfo?.id, ok })
  }
  return (
    <section className={Style.results} data-flow="report">
      <div className={Style.bar}>
        <h2>{t('flowResults')}</h2>
        <span className={rows.some(({ row }) => !row.passed && !row.noApplicableSteps)
          ? Style.danger : rows.every(({ verdict }) => verdict === 'verified') ? Style.success : undefined} role="status">
          {t(checks ? 'flowSummary' : 'flowExecutionSummary', {
            passed: rows.filter(({ verdict }) => verdict === (checks ? 'verified' : 'executed')).length,
            total: report.total,
            ms: report.elapsedMs,
          })}
        </span>
        <button
          type="button"
          title={t(numbered ? 'flowNumberedReportHint' : 'flowReportHint')}
          data-action="flow-report"
          onClick={() => void copy()}
        >
          {t('flowExport')}
        </button>
        {runInfo && <WorkflowExport runId={runInfo.id} />}
        {timeline}
      </div>
      {runInfo && (
        <p>
          {runInfo.retryOf !== undefined
            ? t('flowRetryResult', { id: runInfo.id, original: runInfo.retryOf })
            : t('flowRunId', { id: runInfo.id })}
        </p>
      )}
      {runInfo?.issueId && <p>{t('reproIssue', { id: runInfo.issueId })}</p>}
      {copied !== undefined && <p role="status">
        {copied ? t(numbered ? 'flowNumberedReportCopied' : 'flowReportCopied') : t('flowReportCopyFailed')}
      </p>}
      {!!report.preflight?.length && <ProjectIssues issues={report.preflight} name={name} stopped />}
      {rows.map(({ row, verdict, advice }, index) => (
        <details
          key={row.device}
          data-source={row.source}
          open={!row.passed}
          data-result={verdict === 'untested' ? 'untested' : verdict === 'verified' ? 'pass' :
            verdict === 'executed' ? 'executed' : verdict === 'notApplicable' ? 'skipped' : 'fail'}
        >
          <summary>
            <strong title={row.source === 'emulator' ? undefined : row.device}>
              {row.source && <>{t(row.source === 'emulator' ? 'plusEmulator' : 'flowPhysicalDevice')} · </>}
              {name(row.device)}
            </strong>
            <span className={verdict === 'verified' ? Style.success : !row.passed && !row.noApplicableSteps ? Style.danger : undefined}>
              {verdictLabel(verdict)}
            </span>
            <small>{t('flowTime', { ms: row.elapsedMs })}</small>
            {row.passed && advice && <small>{advice}</small>}
          </summary>
          {row.smoke && smokeNotes(row.smoke, !!row.steps.length).map(note => <p key={note}>{note}</p>)}
          {reportSteps(row).map((step) => 'reason' in step ? (
            <div className={Style.detail} key={step.index} data-flow="platform-skip">
              <span>{step.index} · {labels[step.action]}</span>
              <span>{reason(step)}</span>
            </div>
          ) : (
            <div className={Style.detail} key={step.index}
              data-link-receipt={step.link?.receipt} data-link-state={step.link?.state}>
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
          {!row.passed && advice && <p>{advice}</p>}
          {row.cleanupFailed && <p role="alert">{t('flowCleanup')}</p>}
          {onRepair && runInfo?.repairRows?.includes(index) && (
            <WorkflowRepair key={'repair-' + runInfo.id} script={script} runId={runInfo.id}
              row={index} deviceName={name(row.device)} saved={onRepair} />
          )}
          {runInfo && !row.passed && !row.noApplicableSteps && !row.smoke?.reason && (
            <WorkflowIssue key={runInfo.id} runId={runInfo.id} index={index} row={row}
              script={script} platform={row.platform ?? platforms?.get(row.device) ?? 'unknown'}
              verdict={verdict} images={images} missingImages={runInfo.missingImages} />
          )}
        </details>
      ))}
    </section>
  )
})
