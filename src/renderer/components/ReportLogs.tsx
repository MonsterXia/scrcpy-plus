// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportLogs as Snapshot } from 'common/problemReport'
import type { FailureApp } from 'common/automation/desktopWorkflow'
import ReportTraces from './ReportTraces'

export interface LogSelection {
  token?: string
  text: string
  missing?: 'reportLogsEmpty' | 'reportLogsLarge' | 'reportLogsUnavailable' | 'reportReading'
  tooLong?: boolean
}

export function timeField(time: number) {
  return new Date(time).toISOString().slice(0, -1)
}

export function selectLogs(snapshot: Snapshot, from: string, to: string) {
  const start = Date.parse(from + 'Z')
  const end = Date.parse(to + 'Z')
  return snapshot.rows.filter(row => row.time >= start && row.time <= end)
}

type BufferSnapshot = Snapshot & { start?: number; end?: number; application?: FailureApp }

export default observer(function ReportLogs({ device, onChange, failure }: {
  device: string; onChange: (data: LogSelection | undefined) => void
  failure?: { runId: number; row: number }
}) {
  const [enabled, toggle] = useState(false)
  const [snapshot, setSnapshot] = useState<BufferSnapshot>()
  const [error, setError] = useState<'unavailable' | 'tooLarge'>()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState('')
  const [edited, setEdited] = useState(false)
  const [stacks, setStacks] = useState(false)
  const { runId, row } = failure ?? {}

  useEffect(() => {
    if (!enabled) return
    let alive = true
    async function read(): Promise<BufferSnapshot | 'unavailable' | 'tooLarge'> {
      if (runId === undefined || row === undefined) return main.reportLogs()
      const result = await main.phoneWorkflow({ command: 'issue-logs', runId, row })
      return result.issueLogs ?? 'unavailable'
    }
    void read().then(result => {
      if (!alive) return
      if (typeof result === 'string') {
        setError(result)
        return
      }
      setSnapshot(result)
      if (!result.rows.length) return
      const times = result.rows.map(row => row.time)
      const first = timeField(result.start === undefined ? Math.min(...times) : result.start - 2000)
      const last = timeField(result.end === undefined ? Math.max(...times) : result.end + 2000)
      setFrom(first)
      setTo(last)
      const candidates = result.traces !== undefined
      setStacks(candidates)
      setSelected(candidates ? '' : selectLogs(result, first, last).map(row => row.text).join('\n'))
    }).catch(() => { if (alive) setError('unavailable') })
    return () => { alive = false }
  }, [enabled, runId, row])

  useLayoutEffect(() => {
    if (!enabled) onChange(undefined)
    else if (selected.length > 2097152) onChange({ text: '', tooLong: true })
    else if (snapshot && selected.trim()) onChange({ token: snapshot.token, text: selected })
    else onChange({ text: '', missing: snapshot ? 'reportLogsEmpty' :
      error === 'tooLarge' ? 'reportLogsLarge' : error ? 'reportLogsUnavailable' : 'reportReading' })
  }, [onChange, enabled, snapshot, selected, error])

  const rows = snapshot ? selectLogs(snapshot, from, to) : []
  const traces = snapshot?.traces?.filter(trace =>
    trace.time >= Date.parse(from + 'Z') && trace.end <= Date.parse(to + 'Z'))
  const times = snapshot?.rows.map(row => row.time) ?? []
  const start = times.length ? timeField(Math.min(...times)) : ''
  const end = times.length ? timeField(Math.max(...times)) : ''
  function range(first: string, last: string) {
    if (!snapshot) return
    setFrom(first)
    setTo(last)
    setSelected(stacks ? '' : selectLogs(snapshot, first, last).map(row => row.text).join('\n'))
  }
  return <div>
    <label><input type="checkbox" checked={enabled} onChange={event => {
      toggle(event.currentTarget.checked)
      setSnapshot(undefined)
      setError(undefined)
      setEdited(false)
      setStacks(false)
      setSelected('')
    }} />{t('reportAttachLogs')}</label>
    {enabled && (!snapshot ? <p role="status">{error === 'tooLarge' ? t('reportLogsLarge') :
      error ? t('reportLogsUnavailable') : t('reportReading')}</p> : <>
      <p>{t('reportLogSource', { device, source: snapshot.source })}<br />{snapshot.conditions}</p>
      {snapshot.start !== undefined && snapshot.end !== undefined &&
        <p>{t('flowLogWindow', { start: timeField(snapshot.start), end: timeField(snapshot.end) })}</p>}
      <p>{t('reportLogCount', { count: rows.length, total: snapshot.rows.length })}</p>
      {!!times.length && <>
        <p>{t('reportLogInterval', { start, end })}</p>
        <label>{t('reportFrom')}<input type="datetime-local" step="0.001" value={from}
          min={failure ? undefined : start} max={failure ? undefined : end}
          disabled={edited} onChange={e => range(e.currentTarget.value, to)} /></label>
        <label>{t('reportTo')}<input type="datetime-local" step="0.001" value={to}
          min={failure ? undefined : start} max={failure ? undefined : end}
          disabled={edited} onChange={e => range(from, e.currentTarget.value)} /></label>
        {traces && <label>{t('flowTraceMode')}
          <select disabled={edited} value={stacks ? 'traces' : 'logs'} onChange={event => {
            const useTraces = event.currentTarget.value === 'traces'
            setStacks(useTraces)
            setSelected(useTraces ? '' : rows.map(row => row.text).join('\n'))
          }}>
            <option value="traces">{t('flowTraceCandidates')}</option>
            <option value="logs">{t('flowTraceRaw')}</option>
          </select>
        </label>}
        {stacks && traces ? <ReportTraces key={from + '/' + to} application={snapshot.application}
          traces={traces} onEdit={text => { setSelected(text); setEdited(true) }} /> :
          !!rows.length && <label>{t('reportEditLogs')}
          <textarea rows={5} value={selected} maxLength={2097152}
            onChange={e => { setSelected(e.currentTarget.value); setEdited(true) }} />
        </label>}
        {edited && <p>{t('reportLogsLocked')}</p>}
        {selected.length > 2097152 && <p role="alert">{t('flowTraceTooLong')}</p>}
      </>}
      {!rows.length && <p role="status">{t('reportLogsEmpty')}</p>}
    </>)}
  </div>
})
