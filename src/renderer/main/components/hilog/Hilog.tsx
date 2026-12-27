// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import Viewer from '@scrcpy-plus/ui-logcat/react'
import type Logcat from '@scrcpy-plus/ui-logcat'
import type { IEntry, IFilter } from '@scrcpy-plus/ui-logcat'
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import download from '@scrcpy-plus/utilities/download'
import { copyText } from 'share/renderer/lib/clipboard'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import store from '../../store'
import { useLogStream } from './useLogStream'
import { limit, normalize, formatLog, type DeviceEntry } from './logHistory'
import Style from './Hilog.module.scss'

export default observer(function Hilog() {
  const device = store.target?.key
  const android = store.target?.platform === 'android'
  const active = store.panel === 'hilog'
  const viewer = useRef<Logcat>(null)
  const [filter, setFilter] = useState<IFilter>({})
  const [view, setView] = useState<'compact' | 'standard'>('standard')
  const [wrap, setWrap] = useState(false)
  const [paused, setPaused] = useState(false)
  const [populated, setPopulated] = useState(false)
  const [matched, setMatched] = useState(false)

  function clear() {
    viewer.current?.clear()
    setPopulated(false)
    setMatched(false)
  }
  function append(entry: DeviceEntry) {
    if (!viewer.current) return
    viewer.current.append(normalize(entry))
    setPopulated(true)
    setMatched(viewer.current.hasMatches())
  }
  // The child applies its filters in a layout effect before the parent reads them.
  useLayoutEffect(() => { setMatched(!!viewer.current?.hasMatches()) }, [filter])
  const stream = useLogStream(device, paused, active, { clear, append })
  useLayoutEffect(() => main.on('requestReportLogs', (request: string, key: string) => {
    const reply = (data: Parameters<typeof main.replyReportLogs>[1]) => {
      void main.replyReportLogs(request, data).catch(() => {})
    }
    if (key !== device || store.target?.key !== device || !stream.id || stream.phase !== 'ready' || !viewer.current) {
      reply('unavailable')
      return
    }
    const rows: { text: string; time: number }[] = []
    let length = 0
    for (const row of viewer.current.snapshot('filtered')) {
      const text = formatLog(row)
      const time = new Date(row.date).getTime()
      length += text.length + 1
      if (!Number.isFinite(time) || length > 2 * 1024 * 1024) {
        reply('tooLarge')
        return
      }
      rows.push({ text, time })
    }
    const conditions = [
      [t('hilogPriority'), priorities[(filter.priority ?? 2) - 2]],
      [t(android ? 'androidLogPid' : 'bundleName'), filter.package],
      [t('tag'), filter.tag],
      [t('hilogSearchMessage'), filter.message],
    ].filter(([, value]) => value?.trim()).map(([name, value]) => name + ' · ' + value).join(' / ')
    reply({ stream: stream.id, rows, conditions })
  }))

  function save(scope: 'filtered' | 'all') {
    if (!device || store.target?.key !== device || store.panel !== 'hilog') return
    const rows = viewer.current?.snapshot(scope)
    if (!rows?.length) return
    const deviceName = store.target?.name || 'hilog'
    download(rows.map(formatLog).join('\n'), [deviceName, dateFormat('yyyymmddHHMMss'), scope, 'txt'].join('.'), 'text/plain')
  }
  function menu(event: PointerEvent, entry?: IEntry) {
    event.preventDefault()
    const current = stream.capture()
    const log = viewer.current
    if (!log) return
    const row = (event.target as HTMLElement | null)?.closest?.('.ui-logcat-entry')
    const displayed = row?.querySelector('.ui-logcat-message')?.textContent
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
  const state = !device ? t('targetNotConnected') : loading ? t('hilogConnecting') : failed ? t('hilogInterrupted')
    : paused || !active ? t('hilogPaused') : t('hilogLive')
  const empty = populated ? t('hilogNoResults') : !device ? t('targetNotConnected')
    : loading ? t('hilogConnecting') : paused ? t('hilogPaused') : t('hilogWaiting')
  const priorities = [t('hilogLevelVerbose'), t('hilogLevelDebug'), t('hilogLevelInfo'), t('hilogLevelWarning'), t('hilogLevelError')]
  if (android) priorities.push(t('androidLogFatal'))
  function search(field: 'package' | 'tag' | 'message', label: string) {
    return <input type="search" className={field === 'message' ? Style.messageSearch : undefined}
      value={filter[field] ?? ''} placeholder={label} aria-label={label}
      onChange={event => setFilter({ ...filter, [field]: event.currentTarget.value })} />
  }
  return <section className={Style.panel}>
    <header><h1>{t(android ? 'androidLogcat' : 'hilog')}</h1><p>{t('hilogDescription')}</p></header>
    <div className={Style.controls}>
      <label>{t('hilogView')}
        <select value={view} onChange={e => setView(e.currentTarget.value === 'compact' ? 'compact' : 'standard')}>
          <option value="standard">{t('standardView')}</option><option value="compact">{t('compactView')}</option>
        </select>
      </label>
      <label>{t('hilogPriority')}
        <select value={filter.priority ?? 2} onChange={e => setFilter({ ...filter, priority: Number(e.currentTarget.value) })}>
          {priorities.map((label, i) => <option key={i} value={i + 2}>{label}</option>)}
        </select>
      </label>
      {search('package', t(android ? 'androidLogPid' : 'bundleName'))}
      {search('tag', t('tag'))}
      {search('message', t('hilogSearchMessage'))}
    </div>
    <div className={Style.controls}>
      <label><input type="checkbox" checked={wrap} onChange={e => setWrap(e.currentTarget.checked)} />{t('softWrap')}</label>
      <span role="status">{state}</span>
      <div className={Style.actions}>
        <button type="button" disabled={!stream.id || !device} onClick={() => setPaused(value => !value)}>{t(paused ? 'resume' : 'pause')}</button>
        <button type="button" disabled={!device} onClick={stream.restart}>{t('restart')}</button>
        <button type="button" disabled={!populated} onClick={() => viewer.current?.scrollToEnd()}>{t('scrollToEnd')}</button>
        <button type="button" disabled={!matched} onClick={() => save('filtered')}>{t('hilogSaveFiltered')}</button>
        <button type="button" disabled={!populated} onClick={() => save('all')}>{t('hilogSaveAll')}</button>
        <button type="button" disabled={!populated} onClick={clear}>{t('clear')}</button>
      </div>
    </div>
    {failed && <p role="alert">{t('hilogLoadError')}</p>}
    <div className={Style.viewport} aria-busy={loading}>
      <Viewer view={view} filter={filter} theme={store.theme} wrapLongLines={wrap} singleLinePreview={android} maxNum={limit}
        onCreate={log => { viewer.current = log }} onContextMenu={menu} />
      {!matched && (populated || !failed) && <div className={Style.empty}>{empty}</div>}
    </div>
    <footer>{t('hilogExportHint')}</footer>
  </section>
})
