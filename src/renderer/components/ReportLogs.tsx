// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportLogs as Snapshot } from 'common/problemReport'

export interface LogSelection {
  token?: string
  text: string
  missing?: 'reportLogsEmpty' | 'reportLogsLarge' | 'reportLogsUnavailable' | 'reportReading'
}

export function timeField(time: number) {
  return new Date(time).toISOString().slice(0, -1)
}

export function selectLogs(snapshot: Snapshot, from: string, to: string) {
  const start = Date.parse(from + 'Z')
  const end = Date.parse(to + 'Z')
  return snapshot.rows.filter(row => row.time >= start && row.time <= end)
}

export default observer(function ReportLogs({ device, onChange }: {
  device: string; onChange: (data: LogSelection | undefined) => void
}) {
  const [enabled, toggle] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [failure, setFailure] = useState<'unavailable' | 'tooLarge'>()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState('')
  const [edited, setEdited] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    void main.reportLogs().then(result => {
      if (!alive) return
      if (typeof result === 'string') {
        setFailure(result)
        return
      }
      setSnapshot(result)
      if (!result.rows.length) return
      const times = result.rows.map(row => row.time)
      setFrom(timeField(Math.min(...times)))
      setTo(timeField(Math.max(...times)))
      setSelected(result.rows.map(row => row.text).join('\n'))
    }).catch(() => { if (alive) setFailure('unavailable') })
    return () => { alive = false }
  }, [enabled])

  useLayoutEffect(() => {
    if (!enabled) onChange(undefined)
    else if (snapshot && selected.trim()) onChange({ token: snapshot.token, text: selected })
    else onChange({ text: '', missing: snapshot ? 'reportLogsEmpty' :
      failure === 'tooLarge' ? 'reportLogsLarge' : failure ? 'reportLogsUnavailable' : 'reportReading' })
  }, [onChange, enabled, snapshot, selected, failure])

  const rows = snapshot ? selectLogs(snapshot, from, to) : []
  const times = snapshot?.rows.map(row => row.time) ?? []
  const start = times.length ? timeField(Math.min(...times)) : ''
  const end = times.length ? timeField(Math.max(...times)) : ''
  function range(first: string, last: string) {
    if (!snapshot) return
    setFrom(first)
    setTo(last)
    setSelected(selectLogs(snapshot, first, last).map(row => row.text).join('\n'))
  }
  return <div>
    <label><input type="checkbox" checked={enabled} onChange={event => {
      toggle(event.currentTarget.checked)
      setSnapshot(undefined)
      setFailure(undefined)
      setEdited(false)
      setSelected('')
    }} />{t('reportAttachLogs')}</label>
    {enabled && (!snapshot ? <p role="status">{failure === 'tooLarge' ? t('reportLogsLarge') :
      failure ? t('reportLogsUnavailable') : t('reportReading')}</p> : <>
      <p>{t('reportLogSource', { device, source: snapshot.source })}<br />{snapshot.conditions}</p>
      <p>{t('reportLogCount', { count: rows.length, total: snapshot.rows.length })}</p>
      {!!times.length && <>
        <p>{t('reportLogInterval', { start, end })}</p>
        <label>{t('reportFrom')}<input type="datetime-local" step="0.001" value={from}
          min={start} max={end} disabled={edited} onChange={e => range(e.currentTarget.value, to)} /></label>
        <label>{t('reportTo')}<input type="datetime-local" step="0.001" value={to}
          min={start} max={end} disabled={edited} onChange={e => range(from, e.currentTarget.value)} /></label>
        {!!rows.length && <label>{t('reportEditLogs')}
          <textarea rows={5} value={selected} maxLength={2097152}
            onChange={e => { setSelected(e.currentTarget.value); setEdited(true) }} />
        </label>}
        {edited && <p>{t('reportLogsLocked')}</p>}
      </>}
      {!rows.length && <p role="status">{t('reportLogsEmpty')}</p>}
    </>)}
  </div>
})
