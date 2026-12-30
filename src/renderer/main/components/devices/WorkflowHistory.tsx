// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { WorkflowCommand } from 'common/automation/desktopWorkflow'
import type { Workflow } from 'common/automation/workflow'
import { historyLimits, historyView, outcomes } from 'common/automation/workflowHistory'
import type { HistoryAttempts, HistoryLimit, WorkflowHistory } from 'common/automation/workflowHistory'
import { entryTitle } from 'common/automation/workflowLabels'
import { VersionComparison } from './VersionComparison'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import Style from './WorkflowHistory.module.scss'

const Trends = observer(function Trends({ history, current }: { history: WorkflowHistory; current?: string }) {
  const [version, setVersion] = useState('')
  const [days, setDays] = useState(0)
  const [attempts, setAttempts] = useState<HistoryAttempts>('all')
  const versions = [...new Set(history.entries.map(entry => entry.version))].reverse()
  const selected = versions.includes(version) ? version : ''
  const since = days ? Date.now() - days * 86400000 : 0
  const { rows, total, assessed, rate, peak, skipped } = historyView(history, selected, since, attempts)
  const labels = {
    verified: t('flowVerified'), executed: t('flowUnverified'), failed: t('flowFailed'),
    cancelled: t('flowCancelled'), unrun: t('historyUnrun'),
  }
  const date = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    dateStyle: 'short', timeStyle: 'medium',
  })
  return <>
    <div className={Style.filters}>
      <label>{t('historyVersion')}
        <select data-flow="history-version" value={selected} onChange={e => setVersion(e.target.value)}>
          <option value="">{t('historyVersions')}</option>
          {versions.map(value => <option key={value} value={value}>
            {value === current ? t('historyCurrent', { version: value.slice(0, 12) }) : value.slice(0, 12)}
          </option>)}
        </select>
      </label>
      <label>{t('historyRange')}
        <select data-flow="history-days" value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={0}>{t('historyAllDates')}</option>
          <option value={1}>{t('historyDay')}</option>
          {[7, 30].map(count => <option key={count} value={count}>{t('historyDays', { count })}</option>)}
        </select>
      </label>
      <label>{t('historyAttempt')}
        <select data-flow="history-attempt" value={attempts} onChange={e => setAttempts(e.target.value as HistoryAttempts)}>
          <option value="all">{t('historyAllRuns')}</option>
          <option value="initial">{t('historyFirst')}</option>
          <option value="retry">{t('historyRetries')}</option>
        </select>
      </label>
    </div>
    {!rows.length ? <p role="status">{t('historyNoMatch')}</p> : <>
      <div className={Style.summary} role="status" data-flow="history-summary">
        <h3>{t('historyScope', { count: rows.length, skipped })}</h3>
        <dl>
          {outcomes.map(key => <div key={key} data-outcome={key}><dt>{labels[key]}</dt><dd>{total[key]}</dd></div>)}
        </dl>
        <strong>{rate === undefined ? t('historyNoRate') : t('historyRate', { rate, passed: total.verified, assessed })}</strong>
        <p>{t('historyRateHint')}</p>
      </div>
      <h3>{t('historyDuration', { peak })}</h3>
      <ol className={Style.entries}>
        {rows.map(row => <li key={row.id} data-history-entry={row.id}>
          <div className={Style.meta}>
            <strong>{entryTitle(row)}</strong>
            <time dateTime={new Date(row.startedAt).toISOString()}>{date.format(row.startedAt)}</time>
            <code>{row.version.slice(0, 12)}</code>
            {row.issueId && <span>{t('reproIssue', { id: row.issueId })}</span>}
          </div>
          <div className={Style.duration}>
            <div aria-hidden="true"><span style={{ width: 100 * row.elapsedMs / (peak || 1) + '%' }} /></div>
            <span>{t('historyMillis', { ms: row.elapsedMs })}</span>
          </div>
          <div className={Style.meta}>
            {outcomes.filter(key => row[key]).map(key =>
              <span key={key} data-outcome={key}>{labels[key]} {row[key]}</span>)}
            {!!row.skipped && <span>{t('historySkipped', { count: row.skipped })}</span>}
            {!!row.failures.length && <span data-outcome="failed">{t('historyFailureSteps', {
              steps: [...new Set(row.failures)].sort((a, b) => a - b).join(', '),
            })}</span>}
            {row.failed > row.failures.length && <span>{t('historyOutsideStep')}</span>}
          </div>
        </li>)}
      </ol>
    </>}
  </>
})

export const WorkflowHistoryDialog = observer(function WorkflowHistoryDialog({
  script, close,
}: { script?: Workflow; close: () => void }) {
  const [history, setHistory] = useState<WorkflowHistory>()
  const [current, setCurrent] = useState<string>()
  const [compare, setCompare] = useState(false)
  const [pending, setPending] = useState(true)
  const [error, setError] = useState(false)
  const [confirm, setConfirm] = useState<'clear' | HistoryLimit>()
  async function request(command: WorkflowCommand) {
    setPending(true)
    setConfirm(undefined)
    setError(false)
    try {
      const result = await main.phoneWorkflow(command)
      if (!result.history) throw Error()
      setHistory(result.history)
      if (command.command === 'history') setCurrent(result.currentVersion)
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }
  const read = () => request({ command: 'history', script: script?.steps.length ? script : undefined })
  useEffect(() => { void read() }, [])
  const changeLimit = (limit: HistoryLimit) => {
    if (history && limit && limit < history.entries.length) setConfirm(limit)
    else void request({ command: 'set-history-limit', limit })
  }
  return <Dialog size="wide" title={t('historyTitle')} onDismiss={pending ? undefined : close}
    footer={<DialogFooter>
      <button type="button" data-action="history-close" onClick={close} disabled={pending}>{t('close')}</button>
    </DialogFooter>}>
    {compare && history && <VersionComparison entries={history.entries} back={() => setCompare(false)} />}
    <fieldset className={Style.content} disabled={pending} data-flow="history" hidden={compare}>
      <p>{t('historyPrivacy')}</p>
      {error && <div role="alert">{t('historyError')} <button type="button" onClick={() => void read()}>{t('retry')}</button></div>}
      <div className={Style.settings}>
        {history && <label>{t('historyRetention')}
          <select data-flow="history-limit" value={history.limit} onChange={e => changeLimit(Number(e.target.value) as HistoryLimit)}>
            {historyLimits.map(count => <option key={count} value={count}>
              {count ? t('historyKeep', { count }) : t('historyOff')}
            </option>)}
          </select>
        </label>}
        {history && <button type="button" data-action="history-compare"
          onClick={() => setCompare(true)}>{t('versionCompare')}</button>}
        {(!!history?.entries.length || (!history && error)) &&
          <button type="button" data-action="history-clear" onClick={() => setConfirm('clear')}>{t('historyClear')}</button>}
      </div>
      {history && (history.entries.length ? <Trends history={history} current={current} /> : <p role="status">{t('historyEmpty')}</p>)}
    </fieldset>
    {confirm !== undefined && <ConfirmDialog visible
      title={t(confirm === 'clear' ? 'historyClear' : 'historyReduce')}
      message={confirm === 'clear' ? t('historyConfirmClear') : t('historyConfirmReduce', { count: confirm })}
      confirmLabel={t(confirm === 'clear' ? 'historyClear' : 'historyReduce')}
      onCancel={() => setConfirm(undefined)}
      onConfirm={() => void request(confirm === 'clear' ? { command: 'clear-history' } : { command: 'set-history-limit', limit: confirm })}
    />}
  </Dialog>
})
