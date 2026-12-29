// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { t } from 'common/util'
import type { WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import {
  baselineLimit, baselineMatch, noteLimit, type BaselineEntry, type BaselineImage, type BaselineInfo,
} from 'common/automation/checkpointBaseline'
import Style from './CheckpointBaselines.module.scss'
import { VisualCheck, VisualCli } from './VisualCheck'
import { RegionEditor } from './RegionEditor'
import { VisualHistoryDialog } from './VisualHistoryDialog'
import { BaselinePreview as Preview } from './BaselinePreview'
import { ApprovalHistory } from './BaselineApproval'

const reasons = {
  missing: () => t('baselineUnavailable'),
  checkpoint: () => t('baselineCheckpoint'),
  size: () => t('baselineSize'),
  platform: () => t('baselinePlatform'),
  orientation: () => t('baselineOrientation'),
} as const

function details({ platform, width, height, rotation, capturedAt }: Omit<BaselineInfo, 'identity' | 'index' | 'note'>) {
  return [platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS',
    width + ' × ' + height, rotation + '°', new Date(capturedAt).toLocaleString()].join(' · ')
}

export const CheckpointBaselines = observer(function CheckpointBaselines({ checkpoint, names, close }: {
  checkpoint?: WorkflowCheckpoint
  names: Map<string, string>
  close: () => void
}) {
  const [entries, setEntries] = useState<BaselineEntry[]>([])
  const [selected, setSelected] = useState('')
  const [saved, setSaved] = useState<BaselineImage>()
  const [frame, setFrame] = useState('')
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(true)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState(false)
  const [broken, setBroken] = useState(false)
  const [editing, setEditing] = useState(false)
  const [history, setHistory] = useState(false)
  const [approvals, setApprovals] = useState(false)
  const [approved, setApproved] = useState('')
  const approvalButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    // The comparison is remounted after approval. Focus its new history
    // entry only after React has committed the replacement controls.
    if (approved) approvalButton.current?.focus()
  }, [approved])
  const [confirm, setConfirm] = useState<'replace' | 'delete'>()
  const savedPicker = useRef<HTMLSelectElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    // A disabled or removed action can drop keyboard focus onto the document.
    const active = document.activeElement
    if (!pending && !writing && (active === document.body || active?.matches(':disabled'))) {
      const target = savedPicker.current ?? closeButton.current
      target?.focus()
    }
  }, [pending, writing])
  const row = frame !== '' ? checkpoint?.frames[Number(frame)] : undefined
  const current = !broken && row?.shot.status === 'captured' ? row.shot : undefined
  const match = checkpoint && saved && row && (current ? baselineMatch(saved.info, checkpoint, Number(frame)) : 'missing')
  const ready = !pending && !!current && !!note.trim()
  const full = entries.length >= baselineLimit
  const label = entries.find(entry => entry.id === selected)?.info?.note ?? t('baselineMissing')

  async function select(id: string) {
    setApproved('')
    setSelected(id)
    setSaved(undefined)
    if (!id) return
    setPending(true)
    try {
      const result = await main.phoneWorkflow({ command: 'baseline-read', id })
      setSaved(result.baseline)
    } finally { setPending(false) }
  }

  useEffect(() => {
    void main.phoneWorkflow({ command: 'baseline-list' }).then(async result => {
      if (!result.baselines) throw Error()
      setEntries(result.baselines)
      await select(result.baselines[0]?.id ?? '')
    }).catch(() => setError(true)).finally(() => setPending(false))
  }, [])

  async function update(action: 'save' | 'replace' | 'delete') {
    setConfirm(undefined)
    setWriting(true)
    setPending(true)
    setError(false)
    try {
      const others = entries.filter(entry => entry.id !== selected)
      if (action === 'delete') {
        const result = await main.phoneWorkflow({ command: 'baseline-delete', id: selected })
        if (result.error) throw Error()
        setEntries(others)
        await select(others[0]?.id ?? '')
      } else if (checkpoint && ready) {
        const { baseline } = await main.phoneWorkflow({ command: 'baseline-save', frame: Number(frame), note,
          runId: checkpoint.runId, checkpointIndex: checkpoint.index,
          ...(action === 'replace' && { replace: selected, revision: saved?.revision }) })
        if (!baseline) throw Error()
        setEntries([{ id: baseline.id, info: baseline.info }, ...(action === 'replace' ? others : entries)])
        setSelected(baseline.id)
        setSaved(baseline)
      }
      setNote('')
    } catch { setError(true) } finally { setPending(false); setWriting(false) }
  }

  return <Dialog title={t('baselineTitle')} size="wide" onDismiss={writing ? undefined : close} closeLabel={t('close')}
    footer={<DialogFooter><button type="button" ref={closeButton} disabled={writing} onClick={close}>{t('close')}</button></DialogFooter>}>
    <div className={Style.body}>
      <div className={Style.intro}>
        <p>{t('baselinePrivacy')}</p>
        <button type="button" data-action="visual-history" disabled={pending}
          onClick={() => setHistory(true)}>{t('visualHistory')}</button>
      </div>
      {error && <p role="alert">{t('baselineError')}</p>}
      <div className={Style.pair}>
        <section>
          <label>{t('baselineSelect')}
            {!!entries.length && <select ref={savedPicker} data-flow="baseline-select" disabled={pending} value={selected}
              onChange={e => void select(e.target.value).catch(() => setError(true))}>
              {entries.map(({ id, info }) => <option key={id} value={id}>
                {info ? t('baselineStep', { index: info.index, note: info.note }) : t('baselineMissing')}
              </option>)}
            </select>}
          </label>
          {saved ? <>
            <Preview key={saved.id + saved.info.capturedAt} side="saved" png={saved.png} name={saved.info.note}
              failed={() => setSaved(undefined)} />
            <small>{details(saved.info)}</small>
          </> : pending ? <p>{t('workspaceLoading')}</p> : selected ? <p role="alert" data-visual-verdict="unavailable">{t('baselineMissing')}</p>
            : !error && <p data-flow="baseline-empty">{t('baselineNone')}</p>}
        </section>
        {checkpoint && <section>
          <label>{t('baselineFrame', { index: checkpoint.index })}
            <select data-flow="baseline-frame" value={frame} disabled={pending}
              onChange={e => { setFrame(e.target.value); setBroken(false); setNote('') }}>
              <option value="">{t('baselineChoose')}</option>
              {checkpoint.frames.map(({ device, shot }, i) => <option key={device} value={i}>
                {i + 1} · {names.get(device)}{shot.status !== 'captured' &&
                  ' · ' + t(shot.status === 'platform' ? 'checkpointPlatform' :
                    'reason' in shot && shot.reason === 'generation' ? 'anchorGeneration' : 'baselineUnavailable')}
              </option>)}
            </select>
          </label>
          {current && row?.platform ? <>
            <Preview key={frame} side="current" png={current.png} name={names.get(row.device) ?? t('baselineChoose')}
              failed={() => setBroken(true)} />
            <small>{details({ ...current.metadata, platform: row.platform })}</small>
          </> : row?.shot.status === 'platform' ? <p role="status" data-visual-verdict="unavailable">{t('checkpointPlatform')}</p>
            : row && !match && <p>{t('baselineUnavailable')}</p>}
        </section>}
      </div>
      {match === 'compatible' ? saved && current && checkpoint && row && <div inert={writing} data-baseline-match={match} title={t('baselineCompatible')}>
        <VisualCheck key={[checkpoint.runId, checkpoint.index, frame, saved.id, saved.approvals?.length].join(':')}
          saved={saved} current={current.png} anchors={row.anchors} runId={checkpoint.runId} frame={Number(frame)}
          device={names.get(row.device) ?? t('baselineChoose')} capturedAt={current.metadata.capturedAt}
          applied={next => {
            setSaved(next)
            setEntries(entries.map(item => item.id === next.id ? { id: next.id, info: next.info } : item))
            setNote('')
            setApproved(next.revision)
          }} />
      </div> : match && row?.shot.status !== 'platform' && <p role="status" data-visual-verdict="unavailable"
        data-baseline-match={match}>{row && 'reason' in row.shot && row.shot.reason === 'generation'
          ? t('anchorGeneration') : reasons[match]()}</p>}
      {saved && !row && !pending && <VisualCli saved={saved} threshold="0.1" tolerance={{ red: 0, green: 0, blue: 0 }} />}
      {full && <p>{t('baselineLimit', { count: baselineLimit })}</p>}
      {saved && approved === saved.revision && <p role="status">{t('approvalSaved')}</p>}
      <div className={Style.actions}>
        {!!saved?.approvals?.length && <button type="button" data-action="baseline-approvals" ref={approvalButton}
          disabled={pending} onClick={() => setApprovals(true)}>{t('approvalHistory')}</button>}
        {saved && <button type="button" data-action="baseline-regions" disabled={pending}
          onClick={() => setEditing(true)}>{t('regionTitle', {
            ignored: saved.info.regions?.length ?? 0, critical: saved.info.critical?.length ?? 0,
          })}</button>}
        {current && <>
          <label>{t('baselineNote')}
            <input data-flow="baseline-note" disabled={pending} maxLength={noteLimit} value={note}
              onChange={e => setNote(e.target.value)} />
          </label>
          <button type="button" data-action="baseline-save" disabled={!ready || full}
            onClick={() => void update('save')}>{t('baselineSave')}</button>
          {selected && <button type="button" data-action="baseline-replace" disabled={!ready || match !== 'compatible'}
            onClick={() => setConfirm('replace')}>{t('baselineReplace')}</button>}
        </>}
        {selected && <button type="button" data-action="baseline-delete" disabled={pending}
          onClick={() => setConfirm('delete')}>{t('baselineDelete')}</button>}
      </div>
    </div>
    {history && <VisualHistoryDialog close={() => setHistory(false)} />}
    {approvals && saved?.approvals && <ApprovalHistory entries={saved.approvals} close={() => setApprovals(false)} />}
    {editing && saved && <RegionEditor saved={saved} close={() => setEditing(false)} applied={next => {
      setSaved(next)
      setEntries(entries.map(item => item.id === next.id ? { id: next.id, info: next.info } : item))
      setEditing(false)
    }}>
      <Preview side="editor" png={saved.png} name={saved.info.note} failed={() => {
        setEditing(false)
        setSaved(undefined)
      }} />
    </RegionEditor>}
    {confirm && <ConfirmDialog visible title={t(confirm === 'delete' ? 'baselineDelete' : 'baselineReplace')}
      message={t(confirm === 'delete' ? 'baselineDeleteConfirm' : 'baselineReplaceConfirm', { note: label })}
      confirmLabel={t(confirm === 'delete' ? 'flowDelete' : 'flowReplace')}
      onCancel={() => setConfirm(undefined)} onConfirm={() => void update(confirm)} />}
  </Dialog>
})
