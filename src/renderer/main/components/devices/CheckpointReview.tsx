// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { copyText } from 'share/renderer/lib/clipboard'
import { t } from 'common/util'
import type { WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import {
  checkLength, checkLimit, type ReviewFinding, type ReviewFrame, type ReviewPreview, type ReviewRect,
} from 'common/automation/checkpointReview'
import { ReviewMask } from './ReviewMask'
import Style from './CheckpointReview.module.scss'

const platforms = { android: 'Android', harmony: 'HarmonyOS', ios: 'iOS' }
const verdicts = {
  match: () => t('reviewMatch'), different: () => t('reviewDifferent'), uncertain: () => t('reviewUncertain'),
  expected: () => t('reviewExpected'),
}
interface Report {
  preview: ReviewPreview
  findings: ReviewFinding[]
  edits: { verdict: string; note: string }[]
}

function Picture({ frame, confirm }: { frame: ReviewFrame; confirm?: (value: boolean) => void }) {
  const [url, setUrl] = useState('')
  const [loaded, setLoaded] = useState<boolean>()
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(frame.png)], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [frame])
  return <label className={Style.picture}>
    {url && <img src={url} alt={platforms[frame.platform]} onLoad={() => setLoaded(true)}
      onError={() => { setLoaded(false); confirm?.(false) }} />}
    <span>
      {confirm && <input type="checkbox" data-review-confirm={frame.platform}
        disabled={!loaded} onChange={event => confirm(event.target.checked)} />}
      {confirm ? t('reviewApprove', { platform: platforms[frame.platform] }) : platforms[frame.platform]}
    </span>
    {loaded === false && <span role="alert">{t('markFailed')}</span>}
  </label>
}

export const CheckpointReview = observer(function CheckpointReview({ checkpoint, names, active }: {
  checkpoint: WorkflowCheckpoint
  names: string[]
  active: boolean
}) {
  const [open, setOpen] = useState(false)
  const [report, setReport] = useState<Report>()
  if (!active) return null
  const close = () => setOpen(false)
  return <>
    <button type="button" data-action="flow-review" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {report ? t('reviewResults') : t('reviewTitle')}
    </button>
    {open && (report
      ? <Findings report={report} update={setReport} close={close} />
      : <Share checkpoint={checkpoint} names={names} finish={setReport} close={close} />)}
  </>
})

function cancel(id: string, runId: number) {
  void main.phoneWorkflow({ command: 'review-cancel', id, runId }).catch(() => {})
}

const Share = observer(function Share({ checkpoint, names, finish, close }: {
  checkpoint: WorkflowCheckpoint
  names: string[]
  finish: (value: Report) => void
  close: () => void
}) {
  const { runId, frames } = checkpoint
  const [rows, setRows] = useState<number[]>([])
  const [masks, setMasks] = useState<Record<number, ReviewRect[]>>({})
  const [editor, setEditor] = useState<number>()
  const [ready, setReady] = useState(false)
  const [checks, setChecks] = useState('')
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<ReviewPreview>()
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({})
  const [shared, setShared] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const active = useRef(true)
  const stage = useRef<HTMLDivElement>(null)
  const selected = editor === undefined ? undefined : rows[editor]
  const shot = selected === undefined ? undefined : frames[selected].shot
  const items = checks.split('\n').map(text => text.trim()).filter(Boolean)
  const valid = rows.length >= 2 && /^[0-9a-f]{12}$/.test(code) && items.length > 0 &&
    items.length <= checkLimit && items.every(s => s.length <= checkLength) && new Set(items).size === items.length
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => {
    if (!preview) return
    const timer = setTimeout(() => setError(true), Math.max(0, preview.expiresAt - Date.now()))
    return () => {
      clearTimeout(timer)
      cancel(preview.id, runId)
    }
  }, [preview, runId])
  useLayoutEffect(() => {
    const node = stage.current
    if (node) {
      node.parentElement?.scrollTo?.(0, 0)
      node.focus()
    }
  }, [editor, preview, shared, error])
  const prepare = async () => {
    setBusy(true)
    setError(false)
    try {
      const { review } = await main.phoneWorkflow({
        command: 'review-preview', code, runId, checkpointIndex: checkpoint.index, checks: items,
        frames: rows.map(row => ({ row, masks: masks[row] ?? [] })),
      })
      if (review && !active.current) cancel(review.id, runId)
      else if (review) {
        setConfirmed({})
        setPreview(review)
      } else setError(true)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  const send = async (command: 'review-share' | 'review-result') => {
    if (!preview) return
    setBusy(true)
    try {
      const response = await main.phoneWorkflow({ command, runId, id: preview.id })
      if (!active.current) return
      if (response.error) setError(true)
      else if (command === 'review-share') setShared(true)
      else if (response.findings) {
        const edits = response.findings.map(() => ({ verdict: '', note: '' }))
        finish({ preview, findings: response.findings, edits })
      } else setWaiting(true)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  const approve = !!preview && preview.frames.every(frame => confirmed[frame.platform])
  const back = () => {
    setError(false)
    if (preview) setPreview(undefined)
    else if (editor !== undefined) setEditor(editor > 0 ? editor - 1 : undefined)
  }
  return <Dialog title={t('reviewTitle')} size="wide" onDismiss={close} footer={<DialogFooter>
    {shared
      ? <button type="button" data-tone="primary" data-action="review-result" disabled={busy || error}
          onClick={() => void send('review-result')}>{t('reviewGet')}</button>
      : preview
        ? <button type="button" data-tone="primary" data-action="review-share"
            disabled={busy || !approve || error} onClick={() => void send('review-share')}>{t('reviewShare')}</button>
        : <button type="button" data-tone="primary" data-action="review-next"
            disabled={busy || !valid || (editor !== undefined && !ready)}
            onClick={() => {
              if (editor === undefined) setEditor(0)
              else if (editor + 1 < rows.length) setEditor(editor + 1)
              else void prepare()
            }}>{editor === undefined ? t('reviewEdit') :
            editor + 1 === rows.length ? t('reviewPreview') : t('reviewNext')}</button>}
    <button type="button" data-confirm-cancel="" onClick={close}>{shared ? t('reviewRevoke') : t('cancel')}</button>
  </DialogFooter>}>
    <div className={Style.body} ref={stage} tabIndex={-1}>
      {!shared && editor !== undefined && <button type="button" className={Style.back}
        disabled={busy} onClick={back}>{t('back')}</button>}
      {error && <p role="alert">{t('reviewError')}</p>}
      {shared ? <>
        <p>{t('reviewWaiting', { count: rows.length, code })}</p>
        <p>{t('reviewRecall')}</p>
        {waiting && <p role="status">{t('reviewPending')}</p>}
      </> : preview ? <>
        <strong>{t('reviewRecipient', { code })}</strong>
        <p>{t('reviewScope')}</p>
        <ol>{preview.checks.map(item => <li key={item}><bdi>{item}</bdi></li>)}</ol>
        <div className={Style.pictures}>
          {preview.frames.map(frame => <Picture key={frame.platform} frame={frame}
            confirm={value => setConfirmed(old => ({ ...old, [frame.platform]: value }))} />)}
        </div>
      </> : shot?.status === 'captured' && selected !== undefined ? <>
        <strong>{t('reviewEditing', { number: (editor ?? 0) + 1, total: rows.length, name: names[selected] })}</strong>
        <div inert={busy}>
          <ReviewMask key={selected} png={shot.png} masks={masks[selected] ?? []} label={names[selected]}
            onReady={setReady} onChange={value => setMasks({ ...masks, [selected]: value })} />
        </div>
      </> : <>
        <strong>{t('reviewChoose', { index: checkpoint.index })}</strong>
        <div className={Style.options}>
          {frames.map(({ device, shot, platform }, index) => {
            const checked = rows.includes(index)
            const missing = shot.status !== 'captured' || !platform
            return <label key={device}>
              <input type="checkbox" data-review-row={index} checked={checked}
                disabled={missing || (!checked && rows.some(i => frames[i].platform === platform))}
                onChange={() => setRows(checked ? rows.filter(i => i !== index) : [...rows, index])} />
              <bdi>{names[index]}</bdi>
              {missing ? t('reviewMissing') : !names[index].includes(platforms[platform]) && platforms[platform]}
            </label>
          })}
        </div>
        <label>{t('reviewChecks')}
          <textarea rows={3} data-review-checks="" value={checks} maxLength={(checkLength + 1) * checkLimit}
            onChange={event => setChecks(event.target.value)} />
        </label>
        <p>{t('reviewPair')}</p>
        <label>{t('reviewCode')}
          <input type="text" data-review-code="" value={code} autoComplete="off" spellCheck={false}
            onChange={event => setCode(event.target.value.trim().toLowerCase())} />
        </label>
      </>}
    </div>
  </Dialog>
})

const Findings = observer(function Findings({ report, update, close }: {
  report: Report
  update: (value: Report) => void
  close: () => void
}) {
  const { findings, preview, edits } = report
  const [copied, setCopied] = useState<boolean>()
  function edit(index: number, value: Partial<Report['edits'][number]>) {
    setCopied(undefined)
    update({ ...report, edits: edits.map((entry, i) => i === index ? { ...entry, ...value } : entry) })
  }
  async function copy() {
    const rows = findings.map((finding, i) => ({
      check: preview.checks[finding.check - 1], platform: preview.frames[finding.frame - 1].platform,
      ai: finding, human: edits[i],
    }))
    setCopied(await copyText(JSON.stringify(rows, null, 2)))
  }
  return <Dialog title={t('reviewResults')} size="wide" onDismiss={close} footer={<DialogFooter>
    <button type="button" data-action="review-copy" data-tone="primary" onClick={() => void copy()}>
      {t('reviewCopy')}
    </button>
    <button type="button" onClick={close}>{t('close')}</button>
  </DialogFooter>}>
    <div className={Style.body}>
      <p>{t('reviewLocal')}</p>
      {copied !== undefined && <p role="status">{copied ? t('reviewCopied') : t('reviewCopyFailed')}</p>}
      <details>
        <summary>{t('reviewEvidence')}</summary>
        <div className={Style.pictures}>
          {preview.frames.map(frame => <Picture key={frame.platform} frame={frame} />)}
        </div>
      </details>
      {preview.checks.map((check, group) => <section key={check} className={Style.body}>
        <strong>{group + 1} · <bdi>{check}</bdi></strong>
        <div className={Style.pictures}>
          {findings.map((item, index) => item.check === group + 1 && (
            <div className={Style.finding} key={item.frame} data-finding={index}>
              <strong>{platforms[preview.frames[item.frame - 1].platform]} · {t('reviewAI', { verdict: verdicts[item.verdict]() })}</strong>
              <p>{t('reviewAt')} <bdi>{item.location}</bdi></p>
              <p>{t('reviewObserved')} <bdi>{item.evidence}</bdi></p>
              <p>{t('reviewDoubt')} <bdi>{item.doubt || t('reviewNone')}</bdi></p>
              <label>{t('reviewHuman')}
                <select value={edits[index].verdict} onChange={event => edit(index, { verdict: event.target.value })}>
                  <option value="">{t('reviewUnset')}</option>
                  {Object.entries(verdicts).map(([value, label]) => <option value={value} key={value}>{label()}</option>)}
                </select>
              </label>
              <label>{t('reviewNote')}
                <textarea rows={2} maxLength={500} value={edits[index].note}
                  onChange={event => edit(index, { note: event.target.value })} />
              </label>
            </div>
          ))}
        </div>
      </section>)}
    </div>
  </Dialog>
})
