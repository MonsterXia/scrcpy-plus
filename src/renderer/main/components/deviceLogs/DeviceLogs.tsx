// SPDX-License-Identifier: MIT
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import Viewer from '@scrcpy-plus/ui-log-viewer/react'
import type LogViewer from '@scrcpy-plus/ui-log-viewer'
import type { IEntry } from '@scrcpy-plus/ui-log-viewer'
import type { DeviceLogEntry } from 'common/types'
import type { ReportTrace } from 'common/problemReport'
import { parseLogExceptions } from 'common/logExceptions'
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import download from '@scrcpy-plus/utilities/download'
import { copyText } from 'share/renderer/lib/clipboard'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import store from '../../store'
import { useLogStream } from './useLogStream'
import LogExceptions, { readExceptions } from './LogExceptions'
import { logSource, offerLogEvidence } from '../quality/logEvidence'
import { deviceLogsPage } from '../../workspace'
import { limit, viewerEntry, viewerFilter, formatLog, type LogFilter } from './logHistory'
import Style from './DeviceLogs.module.scss'

const maxReportChars = 2 * 1024 * 1024
type ReportRow = IEntry & { recordId?: number; receivedAt?: number }

function reportTraces(all: ReportRow[], filtered: ReportRow[], remaining: number): ReportTrace[] | 'tooLarge' {
  // Parse in reception order. Dropping hidden rows first could join unrelated
  // frames, or turn a partially filtered exception into a complete one.
  const visible = new Set(filtered.map(row => row.recordId))
  const traces: ReportTrace[] = []
  for (const { kind, time, processName, processLabel, pid, indices, lines } of parseLogExceptions(all)) {
    if (kind === 'partial' || !processName) continue
    if (processLabel !== String(pid) && processLabel !== processName) continue
    if (!indices.every(i => all[i].recordId !== undefined && visible.has(all[i].recordId))) continue
    remaining -= processName.length + lines.reduce((n, line) => n + line.length + 1, 0)
    if (remaining < 0) return 'tooLarge'
    const end = new Date(all[indices[indices.length - 1]].date).getTime()
    traces.push({ kind, time, end, processName, lines })
  }
  return traces
}

export default observer(function DeviceLogs() {
  const device = store.toolDevice?.key
  const android = store.toolDevice?.platform === 'android'
  const active = store.panel === deviceLogsPage
  const viewer = useRef<LogViewer>(null)
  const sequence = useRef(0)
  const historyStart = useRef(0)
  const [filter, setFilter] = useState<LogFilter>({})
  const identityField = android ? 'pid' : 'processName'
  const identityLabel = t(android ? 'androidLogPid' : 'processName')
  const displayFilter = useMemo(() => viewerFilter(filter, android), [filter, android])
  const [view, setView] = useState<'compact' | 'standard'>('standard')
  const [wrap, setWrap] = useState(false)
  const [paused, setPaused] = useState(false)
  const [populated, setPopulated] = useState(false)
  const [matched, setMatched] = useState(false)
  const source = logSource(store.toolDevice)
  const [index, setIndex] = useState<{ source?: string; traces: ReturnType<typeof readExceptions> }>()
  const exceptions = index?.traces
  function setExceptions(traces?: ReturnType<typeof readExceptions>) {
    setIndex(traces && { source, traces })
  }
  useLayoutEffect(() => {
    // A queued refresh for the old viewer must not publish under a new connection.
    if (source && index?.source === source) return offerLogEvidence(source, index.traces)
  }, [index, source])
  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined)
  const jump = useRef<number>(undefined)
  const toggle = useRef<HTMLButtonElement>(null)
  function cancelRefresh() {
    clearTimeout(refresh.current)
    refresh.current = undefined
  }
  useLayoutEffect(() => cancelRefresh, [])

  function reveal(id: number) {
    const log = viewer.current
    if (!log) return
    const result = log.reveal(id)
    if (result === 'expired') {
      setExceptions(readExceptions(log))
      return
    }
    if (result === 'hidden') {
      jump.current = id
      setFilter({})
    }
    cancelRefresh()
    setExceptions(undefined)
    toggle.current?.focus()
  }

  function clear() {
    cancelRefresh()
    setExceptions(undefined)
    viewer.current?.clear()
    historyStart.current = viewer.current?.historyStart ?? 0
    setPopulated(false)
    setMatched(false)
  }
  function append(entry: DeviceLogEntry, segment: number) {
    if (!viewer.current) return
    const row = { ...viewerEntry(entry, android), segment, recordId: ++sequence.current, receivedAt: Date.now() }
    viewer.current.append(row)
    // Parse only while open and batch a burst of stream events into one scan.
    if (exceptions && !refresh.current) {
      refresh.current = setTimeout(() => {
        refresh.current = undefined
        if (viewer.current) setExceptions(readExceptions(viewer.current))
      }, 500)
    }
    setPopulated(true)
    setMatched(viewer.current.hasMatches())
  }
  // The child applies its filters in a layout effect before the parent reads them.
  useLayoutEffect(() => {
    setMatched(!!viewer.current?.hasMatches())
    if (jump.current !== undefined) viewer.current?.reveal(jump.current)
    jump.current = undefined
  }, [displayFilter])
  const stream = useLogStream(device, paused, { clear, append })
  useLayoutEffect(() => main.on('requestReportLogs', (request: string, key: string, includeTraces?: boolean) => {
    const reply = (data: Parameters<typeof main.replyReportLogs>[1]) => {
      void main.replyReportLogs(request, data).catch(() => {})
    }
    if (key !== device || store.toolDevice?.key !== device || !stream.id || stream.phase !== 'ready' || !viewer.current) {
      reply('unavailable')
      return
    }
    const rows: { text: string; time: number }[] = []
    let length = 0
    const filtered = viewer.current.snapshot('filtered')
    for (const row of filtered) {
      const text = formatLog(row)
      const time = new Date(row.date).getTime()
      length += text.length + 1
      if (!Number.isFinite(time) || length > maxReportChars) {
        reply('tooLarge')
        return
      }
      rows.push({ text, time })
    }
    const conditions = [
      [t('deviceLogPriority'), priorities[(filter.priority ?? 2) - 2]],
      [identityLabel, filter[identityField]],
      [t('tag'), filter.tag],
      [t('deviceLogSearchMessage'), filter.message],
    ].filter(([, value]) => value?.trim()).map(([name, value]) => name + ' · ' + value).join(' / ')
    const snapshot = { stream: stream.id, rows, conditions }
    if (includeTraces !== true) return reply(snapshot)
    const traces = filtered.length ? reportTraces(viewer.current.snapshot('all'), filtered, maxReportChars - length) : []
    const last: ReportRow | undefined = filtered.at(-1)
    const clockSample = last?.receivedAt === undefined ? undefined :
      { device: new Date(last.date).getTime(), received: last.receivedAt }
    const evicted = viewer.current.historyStart > historyStart.current
    reply(traces === 'tooLarge' ? traces : { ...snapshot, traces, evicted, clockSample })
  }))

  function save(scope: 'filtered' | 'all') {
    if (!device || store.toolDevice?.key !== device || store.panel !== deviceLogsPage) return
    const rows = viewer.current?.snapshot(scope)
    if (!rows?.length) return
    const deviceName = store.toolDevice?.name || (android ? 'logcat' : 'hilog')
    download(rows.map(formatLog).join('\n'), [deviceName, dateFormat('yyyymmddHHMMss'), scope, 'txt'].join('.'), 'text/plain')
  }
  function menu(event: PointerEvent, entry?: IEntry) {
    event.preventDefault()
    const current = stream.capture()
    const log = viewer.current
    if (!log) return
    const row = (event.target as HTMLElement | null)?.closest?.('.ui-log-viewer-entry')
    const displayed = row?.querySelector('.ui-log-viewer-message')?.textContent
    const literal = android ? entry?.message ?? displayed : displayed ?? entry?.message
    contextMenu(event, [
      { label: t('copy'), click: () => {
        if (!current()) return
        const text = log.hasSelection() ? log.getSelection() : literal
        if (text) void copyText(text, current)
      } },
      { type: 'separator' },
      { label: t('clear'), click: () => { if (current()) clear() } },
    ], current)
  }

  const loading = stream.phase === 'loading'
  const failed = stream.phase === 'error'
  const state = !device ? t('targetNotConnected') : loading ? t('deviceLogConnecting') : failed ? t('deviceLogInterrupted')
    : paused || !active ? t('deviceLogPaused') : t('deviceLogLive')
  const empty = populated ? t('deviceLogNoResults') : !device ? t('targetNotConnected')
    : loading ? t('deviceLogConnecting') : paused ? t('deviceLogPaused') : t('deviceLogWaiting')
  const priorities = [t('deviceLogLevelVerbose'), t('deviceLogLevelDebug'), t('deviceLogLevelInfo'), t('deviceLogLevelWarning'), t('deviceLogLevelError')]
  if (android) priorities.push(t('androidLogFatal'))
  function search(field: 'pid' | 'processName' | 'tag' | 'message', label: string) {
    return <input type="search" className={field === 'message' ? Style.messageSearch : undefined}
      value={filter[field] ?? ''} placeholder={label} aria-label={label}
      onChange={event => setFilter({ ...filter, [field]: event.currentTarget.value })} />
  }
  return <section className={Style.panel}>
    <header><h1>{t(android ? 'androidLogcat' : 'deviceLogs')}</h1><p>{t('deviceLogDescription')}</p></header>
    <div className={Style.controls}>
      <label>{t('deviceLogView')}
        <select value={view} onChange={e => setView(e.currentTarget.value === 'compact' ? 'compact' : 'standard')}>
          <option value="standard">{t('standardView')}</option><option value="compact">{t('compactView')}</option>
        </select>
      </label>
      <label>{t('deviceLogPriority')}
        <select value={filter.priority ?? 2} onChange={e => setFilter({ ...filter, priority: Number(e.currentTarget.value) })}>
          {priorities.map((label, i) => <option key={i} value={i + 2}>{label}</option>)}
        </select>
      </label>
      {search(identityField, identityLabel)}
      {search('tag', t('tag'))}
      {search('message', t('deviceLogSearchMessage'))}
    </div>
    <div className={Style.controls}>
      <label><input type="checkbox" checked={wrap} onChange={e => setWrap(e.currentTarget.checked)} />{t('softWrap')}</label>
      <span role="status">{state}</span>
      <div className={Style.actions}>
        <button type="button" data-log-exceptions ref={toggle} aria-expanded={!!exceptions}
          onClick={() => {
            cancelRefresh()
            setExceptions(!exceptions && viewer.current ? readExceptions(viewer.current) : undefined)
          }}>{t('deviceLogExceptions')}</button>
        <button type="button" disabled={!stream.id || !device} onClick={() => setPaused(value => !value)}>{t(paused ? 'resume' : 'pause')}</button>
        <button type="button" disabled={!device} onClick={stream.restart}>{t('restart')}</button>
        <button type="button" disabled={!populated} onClick={() => viewer.current?.scrollToEnd()}>{t('scrollToEnd')}</button>
        <button type="button" disabled={!matched} onClick={() => save('filtered')}>{t('deviceLogSaveFiltered')}</button>
        <button type="button" disabled={!populated} onClick={() => save('all')}>{t('deviceLogSaveAll')}</button>
        <button type="button" disabled={!populated} onClick={clear}>{t('clear')}</button>
      </div>
    </div>
    {failed && <p role="alert">{t('deviceLogLoadError')}</p>}
    <div className={Style.viewport} aria-busy={loading} data-exceptions={!!exceptions}>
      <Viewer view={view} filter={displayFilter} theme={store.theme} wrapLongLines={wrap} singleLinePreview={android} maxNum={limit}
        onCreate={log => { viewer.current = log }} onContextMenu={menu} />
      {exceptions ? <LogExceptions traces={exceptions} reveal={reveal} />
        : !matched && (populated || !failed) && <div className={Style.empty}>{empty}</div>}
    </div>
    <footer>{t('deviceLogExportHint')}</footer>
  </section>
})
