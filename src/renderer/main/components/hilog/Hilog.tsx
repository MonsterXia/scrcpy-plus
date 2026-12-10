// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import Viewer from 'luna-logcat/react'
import type Logcat from 'luna-logcat'
import type { IEntry, IFilter } from 'luna-logcat'
import dateFormat from 'licia/dateFormat'
import download from 'licia/download'
import { copyText } from 'share/renderer/lib/clipboard'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import store from '../../store'
import { useLogStream } from './useLogStream'
import { limit, LogHistory, matchFilter, type DeviceEntry } from './logHistory'
import Style from './Hilog.module.scss'

export default observer(function Hilog() {
  const device = store.target?.key
  const android = store.target?.platform === 'android'
  const active = store.panel === 'hilog'
  const viewer = useRef<Logcat>(null)
  const [history] = useState(() => new LogHistory())
  const [filter, setFilter] = useState<IFilter>({})
  const [view, setView] = useState<'compact' | 'standard'>('standard')
  const [wrap, setWrap] = useState(false)
  const [paused, setPaused] = useState(false)
  const [populated, setPopulated] = useState(false)
  const [matched, setMatched] = useState(false)
  const matches = useMemo(() => matchFilter(filter), [filter])

  function clear() {
    history.clear()
    viewer.current?.clear()
    setPopulated(false)
    setMatched(false)
  }
  function append(entry: DeviceEntry) {
    if (!viewer.current) return
    const { row, trimmed } = history.append(entry)
    viewer.current.append(row)
    setPopulated(true)
    if (trimmed) setMatched(history.hasMatch(matches))
    else if (matches(row)) setMatched(true)
  }
  useEffect(() => { setMatched(history.hasMatch(matches)) }, [history, matches])
  const stream = useLogStream(device, paused, active, { clear, append })
  function save() {
    const deviceName = store.target?.name || 'hilog'
    download(history.text(android), [deviceName, dateFormat('yyyymmddHH'), 'txt'].join('.'), 'text/plain')
  }
  function menu(event: PointerEvent, entry?: IEntry) {
    event.preventDefault()
    const current = stream.capture()
    const log = viewer.current
    if (!log) return
    const row = (event.target as HTMLElement | null)?.closest?.('.luna-logcat-entry')
    const displayed = row?.querySelector('.luna-logcat-message')?.textContent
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
  function search(field: 'package' | 'tag', label: string) {
    return <input type="search" value={filter[field] ?? ''} placeholder={label} aria-label={label}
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
    </div>
    <div className={Style.controls}>
      <label><input type="checkbox" checked={wrap} onChange={e => setWrap(e.currentTarget.checked)} />{t('softWrap')}</label>
      <span role="status">{state}</span>
      <div className={Style.actions}>
        <button type="button" disabled={!stream.id || !device} onClick={() => setPaused(value => !value)}>{t(paused ? 'resume' : 'pause')}</button>
        <button type="button" disabled={!device} onClick={stream.restart}>{t('restart')}</button>
        <button type="button" disabled={!populated} onClick={() => viewer.current?.scrollToEnd()}>{t('scrollToEnd')}</button>
        <button type="button" disabled={!populated} onClick={save}>{t('save')}</button>
        <button type="button" disabled={!populated} onClick={clear}>{t('clear')}</button>
      </div>
    </div>
    {failed && <p role="alert">{t('hilogLoadError')}</p>}
    <div className={Style.viewport} aria-busy={loading}>
      <Viewer view={view} filter={filter} theme={store.theme} wrapLongLines={wrap} singleLinePreview={android} maxNum={limit}
        onCreate={log => { viewer.current = log }} onContextMenu={menu} />
      {!matched && (populated || !failed) && <div className={Style.empty}>{empty}</div>}
    </div>
    <footer>{t(android ? 'androidLogcatExportHint' : 'hilogExportHint')}</footer>
  </section>
})
