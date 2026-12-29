// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  approvalLimit, approvalReasonLimit, validApprovalReason, type BaselineApproval, type BaselineImage,
} from 'common/automation/checkpointBaseline'
import { validVersion, versionLimit, type VisualCounts } from 'common/automation/visualHistory'
import { visualLabels, type visualSummary } from 'common/automation/visualLabels'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { BaselinePreview } from './BaselinePreview'
import Style from './BaselineApproval.module.scss'

type Summary = ReturnType<typeof visualSummary>

function bounds(changes: Uint8Array, width: number) {
  let x = width, y = changes.length, right = 0, bottom = 0
  for (let offset = 0; offset < changes.length; offset += width) {
    const row = changes.subarray(offset, offset + width)
    const first = row.indexOf(1)
    if (first < 0) continue
    x = Math.min(x, first)
    y = Math.min(y, offset / width)
    right = Math.max(right, row.lastIndexOf(1) + 1)
    bottom = offset / width + 1
  }
  return right ? { x, y, width: right - x, height: bottom - y } : undefined
}

const Results = observer(function Results({ summary }: { summary: Summary }) {
  const { colors, global, local } = summary
  return <div className={Style.results}>
    <strong>{colors}</strong>
    {global.raw && <p>{global.raw}</p>}
    <p data-global-verdict={global.status}>{t('visualGlobal')} · {global.text}</p>
    {local.map((area, i) => <p key={i} data-region-verdict={area.status}>{area.text}</p>)}
    {!!local.length && <strong data-visual-verdict={summary.status}>{summary.result}</strong>}
  </div>
})

interface ReviewProps {
  saved: BaselineImage
  current: Uint8Array
  device: string
  capturedAt: number
  changes: Uint8Array
  counts: VisualCounts
  summary: Summary
  threshold: string
  runId: number
  frame: number
  close(): void
  applied(image: BaselineImage): void
}

function cancel(token: string) {
  void main.phoneWorkflow({ command: 'visual-approval-cancel', token }).catch(() => {})
}

export const ApprovalReview = observer(function ApprovalReview({
  saved, current, device, capturedAt, changes, counts, summary, threshold, runId, frame, close, applied,
}: ReviewProps) {
  const { note, width, height, rotation, index, platform, regions } = saved.info
  const area = useMemo(() => bounds(changes, width), [changes, width])
  const full = (saved.approvals?.length ?? 0) >= approvalLimit
  const [version, setVersion] = useState('')
  const [reason, setReason] = useState('')
  const [expected, setExpected] = useState(false)
  const [loaded, setLoaded] = useState({ saved: false, current: false })
  const [broken, setBroken] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const pending = useRef<string | undefined>(undefined)
  const mounted = useRef(true)
  const button = useRef<HTMLButtonElement>(null)
  const ready = loaded.saved && loaded.current && !broken && !full && expected &&
    validVersion(version) && validApprovalReason(reason.trim())
  const revision = saved.revision.slice(0, 12)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (pending.current) cancel(pending.current)
    }
  }, [])

  async function preview() {
    if (busy || !ready || pending.current) return
    setBusy(true)
    setError(false)
    try {
      const { approvalToken } = await main.phoneWorkflow({
        command: 'visual-approval-preview', runId, checkpointIndex: index, frame, id: saved.id,
        revision: saved.revision, version, threshold, reason: reason.trim(), expected, ...counts,
      })
      if (!approvalToken) throw Error()
      if (!mounted.current) return cancel(approvalToken)
      pending.current = approvalToken
      setConfirm(true)
    } catch { setError(true) } finally {
      setBusy(false)
      requestAnimationFrame(() => { if (!pending.current) button.current?.focus() })
    }
  }

  async function finish(approve: boolean) {
    const token = pending.current
    if (!token) return
    pending.current = undefined
    setConfirm(false)
    if (!approve) {
      cancel(token)
      requestAnimationFrame(() => button.current?.focus())
      return
    }
    setBusy(true)
    try {
      const { baseline } = await main.phoneWorkflow({ command: 'visual-approve', token })
      if (!baseline || baseline.id !== saved.id) throw Error()
      applied(baseline)
    } catch {
      setError(true)
      setBusy(false)
      requestAnimationFrame(() => button.current?.focus())
    }
  }

  return <Dialog title={t('approvalOpen')} size="wide" closeLabel={t('close')} onDismiss={busy ? undefined : close}
    footer={<DialogFooter>
      <button type="button" ref={button} data-tone="primary" data-action="approval-confirm" disabled={busy || !ready}
        onClick={() => void preview()}>{t('approvalContinue')}</button>
      <button type="button" disabled={busy} onClick={close}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.review} data-flow="approval-review" inert={busy}>
      <strong>{t('approvalTarget', { index, revision, device, frame: frame + 1 })}</strong>
      <p>{t('visualConditions', { platform: platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : 'HarmonyOS',
        width, height, rotation, regions: regions?.length ?? 0 })}</p>
      <div className={Style.images}>
        <figure>
          <figcaption>{t('baselineSelect')} · {note}</figcaption>
          <BaselinePreview png={saved.png} name={note} side="approval-saved" failed={() => setBroken(true)}
            loaded={() => setLoaded(state => ({ ...state, saved: true }))} />
          <small>{new Date(saved.info.capturedAt).toLocaleString()}</small>
        </figure>
        <figure>
          <figcaption>{t('visualCurrent')} · {device}</figcaption>
          <BaselinePreview png={current} name={t('visualCurrent')} side="approval-current" failed={() => setBroken(true)}
            loaded={() => setLoaded(state => ({ ...state, current: true }))} />
          <small>{new Date(capturedAt).toLocaleString()}</small>
        </figure>
      </div>
      {broken && <p role="alert">{t('visualDecodeError')}</p>}
      {area && <p data-flow="approval-bounds">{t('approvalBounds')} · {t('regionPosition', area)}</p>}
      <Results summary={summary} />
      <p>{t('approvalScope')}</p>
      <label>{t('approvalVersion')}
        <input data-flow="approval-version" maxLength={versionLimit} value={version}
          aria-invalid={!!version && !validVersion(version)} onChange={event => setVersion(event.target.value)} />
      </label>
      <label>{t('approvalReason')}
        <input data-flow="approval-reason" maxLength={approvalReasonLimit} value={reason}
          aria-invalid={!!reason && !validApprovalReason(reason.trim())} onChange={event => setReason(event.target.value)} />
      </label>
      <label className={Style.expected}>
        <input data-flow="approval-expected" type="checkbox" checked={expected}
          onChange={event => setExpected(event.target.checked)} />
        {t('approvalExpected')}
      </label>
      {full && <p role="alert">{t('approvalFull', { count: approvalLimit })}</p>}
      {error && <p role="alert">{t('approvalError')}</p>}
    </div>
    {confirm && <ConfirmDialog visible title={t('approvalConfirm')} confirmLabel={t('approvalReplace')}
      message={t('approvalMessage', { note, version, index, revision, reason: reason.trim(), device, frame: frame + 1 })}
      onCancel={() => void finish(false)} onConfirm={() => void finish(true)} />}
  </Dialog>
})

export const ApprovalHistory = observer(function ApprovalHistory({ entries, close }: {
  entries: BaselineApproval[]; close(): void
}) {
  return <Dialog title={t('approvalHistory')} size="wide" closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    <div className={Style.review} data-flow="approval-history">
      <p>{t('approvalLocal')}</p>
      {entries.slice().reverse().map(({ before, reason, revision, approvedAt }) => {
        const labels = visualLabels(before)
        return <article key={revision}>
          <strong>{before.note} → {before.version}</strong>
          <p>{new Date(approvedAt).toLocaleString()} · {t('approvalReason')} · {reason}</p>
          <p>{labels.identity} → {revision.slice(0, 12)}</p>
          <p>{labels.conditions}</p>
          <strong>{t('approvalPrevious')}</strong>
          <Results summary={labels} />
        </article>
      })}
    </div>
  </Dialog>
})
