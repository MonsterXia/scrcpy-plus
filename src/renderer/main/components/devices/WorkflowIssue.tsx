// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { FailureImage, WorkflowRunInfo } from 'common/automation/desktopWorkflow'
import type { DeviceReport, Workflow } from 'common/automation/workflow'
import type { Reproduction } from 'common/automation/reproduction'
import { failureSummary, imageNote, type FailureSummary } from 'common/automation/workflowIssue'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ScreenshotEditor from '../../../components/ScreenshotEditor'
import ReportLogs, { type LogSelection } from '../../../components/ReportLogs'
import IssueTemplates from '../../../components/IssueTemplates'
import { WorkflowAnalysis } from './WorkflowAnalysis'
import { WorkflowReproduction } from './WorkflowReproduction'
import Style from '../../../components/ProblemReport.module.scss'

interface Props {
  runId: number
  index: number
  row: DeviceReport
  script: Workflow
  platform: Reproduction['platform']
  verdict: FailureSummary['verdict']
  missingImages?: WorkflowRunInfo['missingImages']
  images?: FailureImage[]
}

export const WorkflowIssue = observer(function WorkflowIssue(props: Props) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return <>
    <button type="button" data-action="flow-issue" ref={opener} onClick={() => setOpen(true)}>
      {t('reportTitle')}
    </button>
    {open && <Draft {...props} close={() => setOpen(false)} restore={() => opener.current?.focus()} />}
  </>
})

const Draft = observer(function Draft({
  runId, index, row, script, platform, verdict, images, missingImages, close, restore,
}: Props & { close: () => void; restore: () => void }) {
  const [description, describe] = useState('')
  const [logs, selectLogs] = useState<LogSelection>()
  const [screenshot, attach] = useState<string>()
  const [loaded, setLoaded] = useState(false)
  const [source, setSource] = useState<string>()
  const [broken, setBroken] = useState(false)
  const [editing, setEditing] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const analysisButton = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState<string>()
  const [issueId, setIssueId] = useState<string>()
  const [exporting, setExporting] = useState(false)
  const [status, setStatus] = useState<'busy' | 'failed' | 'saved'>()
  const busy = status === 'busy' || exporting
  const omitted = broken ? 'broken' : missingImages && !images ? 'released' : undefined
  const summary: FailureSummary = {
    issueId, steps: row.steps, skipped: row.skipped, cleanupFailed: row.cleanupFailed, verdict, missing: missingImages?.[index],
  }
  const failure = row.steps.find(step => !step.ok)
  const image = failure?.code === 'ASSERTION_FAILED' &&
    images?.find(item => item.device === row.device && item.index === failure.index)

  useEffect(() => {
    if (!image) return
    const url = URL.createObjectURL(new Blob([image.png], { type: 'image/png' }))
    const check = new Image()
    check.onload = () => setSource(url)
    check.onerror = () => setBroken(true)
    check.src = url
    return () => {
      check.onload = check.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [image])

  async function request(command: 'preview-issue' | 'save-issue') {
    setStatus('busy')
    try {
      const result = await main.phoneWorkflow({
        command, runId, row: index, description, screenshot, omitted,
        logs: logs?.token ? { token: logs.token, text: logs.text } : undefined,
      })
      if (result.issueText) {
        setIssueId(result.issueId)
        setPreview(result.issueText)
        setStatus(undefined)
      } else if (result.exportStatus === 'cancelled') setStatus(undefined)
      else setStatus(result.exportStatus === 'saved' ? 'saved' : 'failed')
    } catch {
      setStatus('failed')
    }
  }

  return <>
    <Dialog suspended={editing || analyzing} title={t(preview ? 'reportPreview' : 'reportTitle')}
      onDismiss={busy ? undefined : close} restoreFocus={restore} closeLabel={t('close')}
      footer={<DialogFooter>
        {preview ? <>
          <button type="button" disabled={busy || (!!screenshot && !loaded)} data-tone="primary" data-action="flow-issue-save"
            onClick={() => void request('save-issue')}>{t('reportSave')}</button>
          <button type="button" disabled={busy} onClick={() => {
            setPreview(undefined)
            setStatus(undefined)
          }}>{t('sheetEdit')}</button>
        </> : <button type="button" disabled={busy || logs?.missing === 'reportReading' ||
          logs?.tooLong || (!!image && !source && !broken)}
          data-tone="primary" data-action="flow-issue-preview"
          onClick={() => void request('preview-issue')}>{t('reportPreview')}</button>}
        <button type="button" disabled={busy} onClick={close}>{t('close')}</button>
      </DialogFooter>}>
      <fieldset disabled={busy} className={Style.report} data-flow="issue">
        <p>{t('reportPrivacy')}</p>
        {preview ? <pre>{preview}</pre> : <>
          <pre>{failureSummary(runId, summary)}</pre>
          <label>{t('flowIssueDescription')}
            <textarea rows={3} maxLength={16000} value={description}
              onChange={e => describe(e.currentTarget.value)} />
          </label>
          <p>{imageNote(summary, !!missingImages, !!image && !broken, !!screenshot, omitted)}</p>
          {source && <button type="button" data-action="flow-issue-attach" onClick={() => {
            if (screenshot) attach(undefined)
            else setEditing(true)
          }}>{t(screenshot ? 'reportRemoveImage' : 'flowIssueAttach')}</button>}
        </>}
        {failure && <div data-flow="issue-logs" hidden={!!preview}>
          <ReportLogs device={t('flowAnonymousDevice', { number: index + 1 })}
            failure={{ runId, row: index }} onChange={selectLogs} />
        </div>}
        {failure && !preview && <button type="button" ref={analysisButton} data-action="flow-analysis"
          aria-haspopup="dialog" disabled={logs?.missing === 'reportReading'}
          onClick={() => setAnalyzing(true)}>{t('analysisTitle')}</button>}
        {screenshot && <img src={screenshot} alt={t('markApplied')} onLoad={() => setLoaded(true)}
          onError={() => { setLoaded(false); setStatus('failed') }} />}
        <IssueTemplates source={preview ? {
          steps: description,
          failure: failureSummary(runId, summary),
          hasLogs: !!logs?.token,
          editedImage: !!screenshot,
        } : undefined} />
        {preview && issueId && <WorkflowReproduction script={script} row={row} platform={platform}
          issueId={issueId} onBusy={setExporting} />}
        {status === 'failed' && <p role="alert">{t(logs?.token ? 'flowLogsFailed' : 'reportFailed')}</p>}
        {status === 'saved' && <p role="status">{t('reportSaved')}</p>}
      </fieldset>
    </Dialog>
    {analyzing && <WorkflowAnalysis runId={runId} row={index} steps={row.steps} logs={logs}
      close={() => setAnalyzing(false)} restore={() => analysisButton.current?.focus()} />}
    {editing && source && <ScreenshotEditor source={source} requireMask dismiss={() => setEditing(false)}
      apply={png => { setLoaded(false); attach(png); setEditing(false) }} />}
  </>
})
