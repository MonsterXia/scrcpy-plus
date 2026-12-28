// SPDX-License-Identifier: MIT
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { WorkflowResponse } from 'common/automation/desktopWorkflow'
import { analysisLimits, type AnalysisEvidence, type FailureAnalysis } from 'common/automation/failureAnalysis'
import type { StepReport } from 'common/automation/workflow'
import { actionNames, reason } from 'common/automation/workflowLabels'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { LogSelection } from '../../../components/ReportLogs'
import Style from './WorkflowAnalysis.module.scss'

interface Props {
  runId: number
  row: number
  steps: StepReport[]
  logs?: LogSelection
  close: () => void
  restore: () => void
}

type Lines = Record<number, string>
// A draft can hold 2 MiB. Bound the number of checkboxes, never trim selected evidence.
const visibleLines = 50
const LogLines = observer(function LogLines({ source, lines, update }: {
  source: string[]; lines: Lines; update: (lines: Lines) => void
}) {
  const full = Object.keys(lines).length >= analysisLimits.lines
  function edit(index: number, value?: string) {
    const next = { ...lines }
    if (value === undefined) delete next[index]
    else next[index] = value
    update(next)
  }
  return <>
    <p>{t('analysisLogLimits', analysisLimits)}</p>
    {source.length > visibleLines && <p>{t('analysisLogRange', { count: visibleLines })}</p>}
    {source.slice(0, visibleLines).map((line, index) => {
      const number = index + 1
      const checked = Object.hasOwn(lines, number)
      if (line.length > analysisLimits.lineLength) return <p key={number}>
        {t('analysisLongLine', { number, limit: analysisLimits.lineLength })}
      </p>
      return line.trim() && <div key={number}>
        <label>
          <input type="checkbox" data-action="flow-analysis-line" data-index={number}
            checked={checked} disabled={!checked && full}
            onChange={() => edit(number, checked ? undefined : line)} />
          {t('analysisLine', { number })}
          {!checked && <bdi className={Style.source}>{line}</bdi>}
        </label>
        {checked && <textarea data-action="flow-analysis-text" data-index={number}
          aria-label={t('analysisEditLine', { number })} spellCheck={false} rows={2} value={lines[number]}
          onChange={event => edit(number, event.currentTarget.value)} />}
      </div>
    })}
  </>
})

const Findings = observer(function Findings({ analysis, evidence }: {
  analysis: FailureAnalysis; evidence: AnalysisEvidence[]
}) {
  const sections = [
    { title: t('analysisFacts'), items: analysis.facts },
    { title: t('analysisHypotheses'), items: analysis.hypotheses },
    { title: t('analysisSuggestions'), items: analysis.suggestions },
  ]
  return <div data-flow="analysis-result">
    <p>{t('analysisReview')}</p>
    {analysis.insufficient && <>
      <h3>{t('analysisInsufficient')}</h3>
      <p><bdi>{analysis.insufficient}</bdi></p>
    </>}
    {sections.map(({ title, items }, section) => <section key={section}>
      <h3>{title}</h3>
      {!items.length && <p>{t('reviewNone')}</p>}
      {items.map(({ text, source }, index) => <div key={index}>
        <p><bdi>{text}</bdi></p>
        <pre data-source={source}>{JSON.stringify(evidence.find(item => item.id === source))}</pre>
      </div>)}
    </section>)}
  </div>
})

function cancel(runId: number, row: number, id: string) {
  void main.phoneWorkflow({ command: 'analysis-cancel', runId, row, id }).catch(() => {})
}

export const WorkflowAnalysis = observer(function WorkflowAnalysis({ runId, row, steps, logs, close, restore }: Props) {
  const [code, setCode] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [lines, setLines] = useState<Lines>()
  const [preview, setPreview] = useState<WorkflowResponse['analysisPreview']>()
  const [trusted, setTrusted] = useState(false)
  const [shared, setShared] = useState(false)
  const [analysis, setAnalysis] = useState<FailureAnalysis>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<'error' | 'expired' | 'waiting'>()
  const active = useRef(true)
  const outstanding = useRef<string | undefined>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const labels = actionNames()
  const source = useMemo(() => logs?.text.split(/\r\n?|\n/, visibleLines + 1) ?? [], [logs])
  const hasFailure = steps.some(step => !step.ok && selected.includes(step.index))
  const excerpts = Object.values(lines ?? {})
  const text = excerpts.join('\n')
  const invalid = text.length > analysisLimits.totalLength ||
    excerpts.some(item => !item.trim() || item.length > analysisLimits.lineLength || /[\r\n]/.test(item))
  const ready = hasFailure && /^[0-9a-f]{12}$/.test(code) && (!lines || (!!logs?.token && !!text && !invalid))
  const blocked = busy || notice === 'error' || notice === 'expired'

  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (outstanding.current) cancel(runId, row, outstanding.current)
    }
  }, [runId, row])
  useLayoutEffect(() => {
    if (!preview || analysis) return
    const timer = setTimeout(() => setNotice('expired'), Math.max(0, preview.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [preview, analysis])
  useLayoutEffect(() => {
    body.current?.parentElement?.scrollTo?.(0, 0)
    body.current?.focus()
  }, [preview, shared, analysis, notice])

  async function prepare() {
    if (!ready || busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      const response = await main.phoneWorkflow({
        command: 'analysis-preview', runId, row, code, steps: selected,
        ...(lines && logs?.token ? {
          logs: { token: logs.token, text, originals: Object.keys(lines).map(key => source[Number(key) - 1]) },
        } : {}),
      })
      const data = response.analysisPreview
      if (!data) setNotice('error')
      else if (!active.current) cancel(runId, row, data.id)
      else {
        outstanding.current = data.id
        setTrusted(false)
        setPreview(data)
      }
    } catch { setNotice('error') }
    finally { setBusy(false) }
  }
  async function request(command: 'analysis-share' | 'analysis-result' | 'analysis-cancel') {
    if (!preview || busy) return
    if (command === 'analysis-share' && (!trusted || blocked || shared)) return
    setBusy(true)
    try {
      const response = await main.phoneWorkflow({ command, runId, row, id: preview.id })
      if (!active.current) return
      if (response.error) setNotice('error')
      else if (command === 'analysis-cancel') {
        outstanding.current = undefined
        setNotice(undefined)
        setPreview(undefined)
      } else if (command === 'analysis-share') setShared(true)
      else if (response.analysis) {
        outstanding.current = undefined
        setNotice(undefined)
        setAnalysis(response.analysis)
      } else setNotice('waiting')
    } catch { setNotice('error') }
    finally { setBusy(false) }
  }

  return <Dialog title={t('analysisTitle')} size="wide" onDismiss={close} restoreFocus={restore}
    footer={<DialogFooter>
      {!preview ? <button type="button" data-action="flow-analysis-preview" data-tone="primary"
        disabled={busy || !ready} onClick={() => void prepare()}>{t('reviewPreview')}</button>
        : !shared ? <>
          <button type="button" data-action="flow-analysis-share" data-tone="primary"
            disabled={blocked || !trusted} onClick={() => void request('analysis-share')}>{t('analysisShare')}</button>
          <button type="button" data-action="flow-analysis-edit" disabled={busy}
            onClick={() => void request('analysis-cancel')}>{t('sheetEdit')}</button>
        </> : !analysis && <button type="button" data-action="flow-analysis-result" data-tone="primary"
          disabled={blocked} onClick={() => void request('analysis-result')}>{t('reviewGet')}</button>}
      <button type="button" data-action="flow-analysis-cancel" data-confirm-cancel="" onClick={close}>
        {analysis ? t('close') : shared ? t('reviewRevoke') : t('cancel')}
      </button>
    </DialogFooter>}>
    <div className={Style.body} data-flow="analysis" ref={body} tabIndex={-1}>
      {notice === 'error' && <p role="alert">{t('analysisError')}</p>}
      {notice === 'expired' && <p role="alert">{t('analysisExpired')}</p>}
      {!preview ? <fieldset disabled={busy}>
        <p>{t('analysisPair')}</p>
        <label>{t('reviewCode')}
          <input type="text" data-action="flow-analysis-code" spellCheck={false} autoComplete="off"
            value={code} onChange={event => setCode(event.currentTarget.value.trim().toLowerCase())} />
        </label>
        <h3>{t('flowSteps')}</h3>
        <p>{t('analysisChoose', { count: analysisLimits.steps })}</p>
        {steps.map(step => {
          const checked = selected.includes(step.index)
          const limit = analysisLimits.steps - (!hasFailure && step.ok ? 1 : 0)
          return <label key={step.index}>
            <input type="checkbox" data-action="flow-analysis-step" data-index={step.index}
              checked={checked} disabled={!checked && selected.length >= limit}
              onChange={() => setSelected(checked ? selected.filter(i => i !== step.index)
                : [...selected, step.index].sort((a, b) => a - b))} />
            {step.index} · {labels[step.action]} · {reason(step)}
          </label>
        })}
        <label className={Style.logs}>
          <input type="checkbox" data-action="flow-analysis-logs" checked={!!lines} disabled={!logs?.token}
            onChange={event => setLines(event.currentTarget.checked ? {} : undefined)} />
          {t('analysisLogs')}
        </label>
        {!logs?.token && <p>{t('analysisNoLogs')}</p>}
        {lines && logs?.token && <LogLines source={source} lines={lines} update={setLines} />}
        {invalid && <p role="alert">{t('analysisInvalidLine')}</p>}
      </fieldset> : analysis ? <Findings analysis={analysis} evidence={preview.evidence} />
        : shared ? <>
          <p>{t('analysisWaiting', { code })}</p>
          <p>{t('analysisRecall')}</p>
          {notice === 'waiting' && <p role="status">{t('reviewPending')}</p>}
        </> : <>
          <strong>{t('reviewRecipient', { code })}</strong>
          <p>{t('analysisScope')}</p>
          <pre data-flow="analysis-preview">{JSON.stringify(preview.evidence, null, 2)}</pre>
          <label>
            <input type="checkbox" data-action="flow-analysis-trust" disabled={blocked}
              checked={trusted} onChange={event => setTrusted(event.currentTarget.checked)} />
            {t('analysisTrust')}
          </label>
        </>}
    </div>
  </Dialog>
})
