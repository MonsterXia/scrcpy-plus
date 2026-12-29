// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { regressionPlan, type RegressionItem, type RegressionMatch } from 'common/automation/regressionPlan'
import { historyView, type HistoryAttempts, type HistoryEntry, type WorkflowHistory } from 'common/automation/workflowHistory'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { copyText } from 'share/renderer/lib/clipboard'
import { libraryPaths, parentOf, type Library } from './WorkflowLibraryEditor'
import { editSelection, regressionPayload, type PlanAction } from './regressionSelection'
import Style from './RegressionDialog.module.scss'

type Snapshot = Library & { versions: string[]; history?: WorkflowHistory }
type Page = 'criteria' | 'plan' | 'review'
const day = 86400000
const sourceLabel = (source: RegressionMatch['source']) => ({
  name: t('regressionScriptName'), app: t('regressionApp'), control: t('regressionControl'),
  label: t('regressionLabel'), assertion: t('regressionAssertion'),
})[source]

function failure(entry: HistoryEntry) {
  const steps = [...new Set(entry.failures)].join(', ')
  return <p key={entry.id} data-regression-run={entry.id}>
    {t('regressionRun', { id: entry.id, date: new Date(entry.startedAt).toLocaleString(), count: entry.failed })}
    {' · '}<code>{entry.version.slice(0, 12)}</code>
    {steps && <> · {t('historyFailureSteps', { steps })}</>}
    {entry.failed > entry.failures.length && <> · {t('historyOutsideStep')}</>}
  </p>
}

const Evidence = observer(function Evidence({ item, used }: { item: RegressionItem; used: boolean }) {
  const { matches, current, previous, duplicate } = item
  const failed = current.filter(entry => entry.failed)
  const earlier = previous.filter(entry => entry.failed)
  return <div className={Style.evidence}>
    {matches.map((match, i) => <p key={i}>{t('regressionMatch', {
      line: match.line, term: match.term, source: sourceLabel(match.source),
    })}{match.step && <> · {t('regressionStep', { step: match.step })}</>}</p>)}
    {duplicate && <p className={Style.caution}>{t('regressionDuplicate')}</p>}
    {used && (current.length
      ? <p>{t('regressionCounts', { total: current.length, count: failed.length })}</p>
      : <p>{t('regressionNoRecords')}</p>)}
    {used && !!current.length && !current.some(row => row.executed || row.verified || row.failed)
      && <p>{t('regressionNoOutcome')}</p>}
    {failed.length > 0 && failure(failed[0])}
    {previous.length > 0 && <>
      <p className={Style.caution}>{t('regressionChanged', { count: earlier.length })}</p>
      {earlier.length > 0 ? failure(earlier[0]) : <code>{previous[0].version.slice(0, 12)}</code>}
    </>}
    {(failed.length > 1 || earlier.length > 1) && <details>
      <summary>{t('regressionMore')}</summary>
      {failed.slice(1).map(failure)}
      {earlier.length > 1 && <strong>{t('regressionChanged', { count: earlier.length })}</strong>}
      {earlier.slice(1).map(failure)}
    </details>}
    {!item.recommended && <p>{t('regressionManual')}</p>}
  </div>
})

function toggle(values: Set<number>, key: number) {
  const next = new Set(values)
  if (!next.delete(key)) next.add(key)
  return next
}

export const RegressionDialog = observer(function RegressionDialog({ close }: { close: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [error, setError] = useState(false)
  const [summary, setSummary] = useState('')
  const [now] = useState(() => Date.now())
  const [days, setDays] = useState(0)
  const [attempts, setAttempts] = useState<HistoryAttempts>('all')
  const [page, setPage] = useState<Page>('criteria')
  const [items, setItems] = useState<RegressionItem[]>([])
  const [selected, setSelected] = useState<RegressionItem[]>([])
  const [names, setNames] = useState(new Set<number>())
  const [checked, setChecked] = useState(new Set<number>())
  const [copy, setCopy] = useState<'pending' | 'copied' | 'failed'>()
  const content = useRef<HTMLDivElement>(null)
  const active = useRef(false)
  const focusNext = useRef<string | undefined>(undefined)
  useEffect(() => {
    let stale = false
    active.current = true
    void main.phoneWorkflow({ command: 'regression-library' }).then(({ saved, folders, versions, history }) => {
      if (stale) return
      if (!saved || !folders || !versions || versions.length !== saved.length) setError(true)
      else setSnapshot({ saved, folders, versions, history })
    }).catch(() => { if (!stale) setError(true) })
    return () => { stale = true; active.current = false }
  }, [])
  useLayoutEffect(() => {
    const body = content.current
    if (!body) return
    const target = body.querySelector<HTMLElement>(focusNext.current ?? 'textarea, h3')
    focusNext.current = undefined
    target?.focus()
  }, [page, snapshot, selected])

  const { saved = [], folders = [], history } = snapshot ?? {}
  const paths = libraryPaths(folders)
  const used = !!history?.limit && days >= 0
  const since = days > 0 ? now - days * day : 0
  const count = used ? historyView(history!, '', since, attempts).rows.length : 0
  const historyHint = !history ? t('regressionUnavailable') : !history.limit ? t('regressionOff') :
    !used ? t('regressionNoHistory') : t('regressionAvailable', { count, total: history.entries.length })
  const generate = () => {
    if (!snapshot) return
    const rows = regressionPlan(saved, snapshot.versions, used ? history : undefined, summary, since, attempts)
    setItems(rows)
    setSelected(rows.filter(item => item.recommended))
    setPage('plan')
  }
  const edit = (row: RegressionItem, action: PlanAction) => {
    const next = editSelection(selected, row, action)
    const at = next.indexOf(row)
    const preferred = action === 'remove' ? 'add' : 'remove'
    const button = (action === 'up' && at > 0) || (action === 'down' && at < next.length - 1) ? action : preferred
    focusNext.current = `[data-regression-item="${row.index}"] [data-action="regression-${button}"]`
    setSelected(next)
  }
  function list(rows: RegressionItem[], planned: boolean) {
    return <ol className={Style.rows} data-flow={planned ? 'regression-selected' : 'regression-other'}>
      {rows.map((item, i) => {
        const script = saved[item.index]
        return <li key={item.index} data-flow="regression-item" data-regression-item={item.index}>
          <div className={Style.heading}>
            <div>
              <strong><bdi>{script.name}</bdi></strong>
              <small><bdi>{paths.get(parentOf(script))}</bdi> · <code>{snapshot!.versions[item.index].slice(0, 12)}</code></small>
            </div>
            <div className={Style.actions} role="group" aria-label={script.name}>
              {planned ? <>
                <button type="button" data-action="regression-up" disabled={!i}
                  onClick={() => edit(item, 'up')}>{t('flowUp')}</button>
                <button type="button" data-action="regression-down" disabled={i === rows.length - 1}
                  onClick={() => edit(item, 'down')}>{t('flowDown')}</button>
                <button type="button" data-action="regression-remove"
                  onClick={() => edit(item, 'remove')}>{t('regressionRemove')}</button>
              </> : <button type="button" data-action="regression-add"
                onClick={() => edit(item, 'add')}>{t('regressionAdd')}</button>}
            </div>
          </div>
          <Evidence item={item} used={used} />
        </li>
      })}
    </ol>
  }
  const review = page === 'review'
  const pending = copy === 'pending'
  const ready = review && selected.length > 0 && selected.every(row => checked.has(row.index))
  const payload = review ? regressionPayload(selected, saved, used, names) : ''
  const copyPlan = async () => {
    if (!ready || pending) return
    setCopy('pending')
    const copied = await copyText(payload, () => active.current)
    if (active.current) setCopy(copied ? 'copied' : 'failed')
  }
  const back = () => {
    setPage(review ? 'plan' : 'criteria')
    setNames(new Set())
    setChecked(new Set())
    setCopy(undefined)
  }
  return <Dialog title={t('regressionTitle')} size="wide" closeLabel={t('close')} onDismiss={close}
    footer={<DialogFooter>
      {page === 'criteria' && <button type="button" data-action="regression-generate" data-tone="primary"
        disabled={!saved.length} onClick={generate}>{t('regressionGenerate')}</button>}
      {page === 'plan' && <button type="button" data-action="regression-preview" data-tone="primary"
        disabled={!selected.length} onClick={() => setPage('review')}>{t('regressionPreview')}</button>}
      {review && <button type="button" data-action="regression-copy" data-tone="primary"
        disabled={!ready || pending} onClick={() => void copyPlan()}>{t('regressionCopy')}</button>}
      {page !== 'criteria' && <button type="button" data-action="regression-back"
        disabled={pending} onClick={back}>{t('back')}</button>}
      <button type="button" onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.body} data-flow="regression" ref={content}>
      {error ? <p role="alert">{t('flowUnavailable')}</p> : !snapshot ? <p role="status">{t('workspaceLoading')}</p> :
        !saved.length ? <p>{t('regressionEmpty')}</p> : page === 'criteria' ? <>
          <p>{t('regressionIntro', { count: saved.length })}</p>
          <label>{t('regressionChanges')}
            <textarea data-flow="regression-summary" rows={4} maxLength={2000} spellCheck={false}
              placeholder={t('regressionExample')} value={summary} onChange={event => setSummary(event.target.value)} />
          </label>
          <div className={Style.filters}>
            <label>{t('historyRange')}
              <select data-flow="regression-days" disabled={!history?.limit}
                value={history?.limit ? days : -1} onChange={event => setDays(Number(event.target.value))}>
                <option value={0}>{t('historyAllDates')}</option>
                <option value={1}>{t('historyDay')}</option>
                {[7, 30].map(value => <option key={value} value={value}>{t('historyDays', { count: value })}</option>)}
                <option value={-1}>{t('regressionNoHistory')}</option>
              </select>
            </label>
            <label>{t('historyAttempt')}
              <select data-flow="regression-attempts" disabled={!used} value={attempts}
                onChange={event => setAttempts(event.target.value as HistoryAttempts)}>
                <option value="all">{t('historyAllRuns')}</option>
                <option value="initial">{t('historyFirst')}</option>
                <option value="retry">{t('historyRetries')}</option>
              </select>
            </label>
          </div>
          <p role="status">{historyHint}</p>
          <p>{t('regressionMethod')}</p>
        </> : page === 'plan' ? <>
          <h3 tabIndex={-1} aria-live="polite">{t('regressionSelected', { count: selected.length })}</h3>
          <p>{historyHint}</p>
          <p>{t('regressionLocal')}</p>
          {!selected.length && <p>{t('regressionNone')}</p>}
          {list(selected, true)}
          <h3>{t('regressionOther', { count: items.length - selected.length })}</h3>
          {list(items.filter(item => !selected.includes(item)), false)}
        </> : <>
          <h3 tabIndex={-1}>{t('regressionPreview')}</h3>
          <p>{t('regressionPrivacy')}</p>
          <ol className={Style.rows} data-flow="regression-review">
            {selected.map(({ index }) => <li key={index}>
              <strong><bdi>{saved[index].name}</bdi></strong> · <bdi>{paths.get(parentOf(saved[index]))}</bdi>
              <div className={Style.actions}>
                <label><input type="checkbox" data-flow="regression-name" disabled={pending}
                  checked={names.has(index)} onChange={() => {
                    setNames(toggle(names, index))
                    setChecked(old => { const next = new Set(old); next.delete(index); return next })
                    setCopy(undefined)
                  }} />{t('regressionInclude')}</label>
                <label><input type="checkbox" data-flow="regression-ack" disabled={pending}
                  checked={checked.has(index)} onChange={() => { setChecked(toggle(checked, index)); setCopy(undefined) }} />
                  {t('regressionAck')}</label>
              </div>
            </li>)}
          </ol>
          <pre tabIndex={0} data-flow="regression-payload">{payload}</pre>
          {copy === 'copied' && <p role="status">{t('regressionCopied')}</p>}
          {copy === 'failed' && <p role="alert">{t('regressionCopyFailed')}</p>}
        </>}
    </div>
  </Dialog>
})
