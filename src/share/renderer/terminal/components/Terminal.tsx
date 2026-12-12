// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { fontFamilyCode } from 'common/theme'
import { ApplicationLogBuffer } from '../../../common/applicationLogs'
import { t } from '../../../common/i18n'
import ConfirmDialog from '../../dialog/ConfirmDialog'
import { copyText } from '../../lib/clipboard'
import contextMenu from '../../lib/contextMenu'
import BaseStore from '../../store/BaseStore'
import ToolWindow from '../../tool-window/ToolWindow'
import { logSearch, parseLogLines, renderLogLines } from './logLines'
import Style from './Terminal.module.scss'

const appearance = new BaseStore()

interface PendingRead {
  id: string
  live: ApplicationLogBuffer
  marked: boolean
  result?: string[]
}

type HistoryStatus = 'loading' | 'clearing' | 'ready' | 'failed'
type HistoryView = { text: string; offset: number }

function attachHistory(setView: (view: HistoryView) => void, setStatus: (status: HistoryStatus) => void) {
  let pending: PendingRead | undefined
  let frame: number | undefined
  let active = true
  const buffer = new ApplicationLogBuffer()

  function publish() {
    if (frame !== undefined) return
    frame = window.requestAnimationFrame(() => {
      frame = undefined
      setView({ text: buffer.text(), offset: buffer.startOffset })
    })
  }

  function apply(request: PendingRead) {
    if (!request.marked || !request.result) return
    pending = undefined
    buffer.clear()
    for (const chunk of request.result) buffer.append(chunk)
    for (const chunk of request.live.snapshot()) buffer.append(chunk)
    publish()
    setStatus('ready')
  }

  const offLog = main.on('addLog', (chunk: string) => {
    if (!active) return
    if (pending?.marked) pending.live.append(chunk)
    buffer.append(chunk)
    publish()
  })
  const offBoundary = main.on('terminalLogBoundary', (id: string) => {
    if (pending?.id !== id) return
    pending.marked = true
    apply(pending)
  })

  async function read(operation: (id: string) => Promise<string[] | number>, status: 'loading' | 'clearing') {
    const request: PendingRead = {
      id: window.crypto.randomUUID(),
      live: new ApplicationLogBuffer(),
      marked: false,
    }
    pending = request
    setStatus(status)
    try {
      const value = await operation(request.id)
      if (pending !== request) return
      request.result = Array.isArray(value) ? value : []
      apply(request)
    } catch {
      if (pending !== request) return
      pending = undefined
      setStatus('failed')
    }
  }

  const reload = () => read(main.getLogs, 'loading')
  void reload()
  return {
    reload,
    clear: () => read(main.clearLogs, 'clearing'),
    dispose() {
      active = false
      pending = undefined
      if (frame !== undefined) window.cancelAnimationFrame(frame)
      offBoundary()
      offLog()
    },
  }
}

export default observer(function ApplicationLogs() {
  const [{ text: rawText, offset }, setView] = useState<HistoryView>({ text: '', offset: 0 })
  const [status, setStatus] = useState<HistoryStatus>('loading')
  const [query, setQuery] = useState('')
  const [levelFilter, setLevelFilter] = useState('all')
  const [follow, setFollow] = useState(true)
  const [confirmClear, setConfirmClear] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<'copied' | 'saved' | 'failed' | null>(null)
  const session = useRef<ReturnType<typeof attachHistory> | null>(null)
  const copyRequest = useRef(0)
  const viewport = useRef<HTMLDivElement>(null)
  const output = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const history = attachHistory(setView, setStatus)
    session.current = history
    return () => {
      session.current = null
      history.dispose()
    }
  }, [])

  const lines = useMemo(() => parseLogLines(rawText, offset), [rawText, offset])
  const search = useMemo(() => logSearch(query), [query])
  const results = useMemo(() => {
    const visible = lines.filter(line => (levelFilter === 'all' || line.level === levelFilter)
      && (!search || line.text.search(search) !== -1))
    return {
      text: visible.map(line => line.text).join('\n'),
      content: renderLogLines(visible, search),
      count: visible.length,
      total: lines.length,
    }
  }, [lines, levelFilter, search])

  useLayoutEffect(() => {
    if (follow && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
  }, [follow, results.text])

  function getSelection() {
    const selection = window.getSelection()
    const pre = output.current
    return pre && pre.contains(selection?.anchorNode ?? null) && pre.contains(selection?.focusNode ?? null)
      ? selection?.toString() || ''
      : ''
  }

  function selectResults() {
    if (!session.current || !output.current) return
    viewport.current?.focus()
    const range = document.createRange()
    range.selectNodeContents(output.current)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  async function copy(text: string) {
    const history = session.current
    if (!history || !text) return
    const request = ++copyRequest.current
    const current = () => session.current === history && copyRequest.current === request
    const copied = await copyText(text, current)
    if (current()) setFeedback(copied ? 'copied' : 'failed')
  }

  async function save() {
    if (!session.current || !results.text || saving) return
    setSaving(true)
    setFeedback(null)
    try {
      const saved = await main.saveApplicationLogs(results.text)
      if (saved && session.current) setFeedback('saved')
    } catch {
      if (session.current) setFeedback('failed')
    } finally {
      if (session.current) setSaving(false)
    }
  }

  function askToClear() {
    if (session.current) setConfirmClear(true)
  }

  function clear() {
    setConfirmClear(false)
    setFeedback(null)
    void session.current?.clear()
  }

  return (
    <ToolWindow
      className={Style.window}
      theme={appearance.theme}
      title={t('applicationLogs')}
      description={t('applicationLogsDescription')}
      actions={
        <>
          <button type="button" disabled={!results.text} onClick={() => void copy(results.text)}>
            {t('applicationLogsCopyResults')}
          </button>
          <button className={Style.save} type="button" disabled={!results.text || saving} onClick={() => void save()}>
            {t('applicationLogsSaveResults')}
          </button>
        </>
      }
    >
      <div className={Style.toolbar}>
        <input
          type="search"
          value={query}
          aria-label={t('applicationLogsSearch')}
          placeholder={t('applicationLogsSearch')}
          onChange={event => setQuery(event.target.value)}
        />
        <select
          className={Style.levelFilter}
          value={levelFilter}
          aria-label={t('applicationLogsLevelFilter')}
          onChange={event => setLevelFilter(event.target.value)}
        >
          <option value="all">{t('applicationLogsLevelAll')}</option>
          <option value="E">{t('applicationLogsLevelError')}</option>
          <option value="W">{t('applicationLogsLevelWarning')}</option>
          <option value="I">{t('applicationLogsLevelInfo')}</option>
          <option value="D">{t('applicationLogsLevelDebug')}</option>
          <option value="unknown">{t('applicationLogsLevelUnknown')}</option>
        </select>
        <label className={Style.follow}>
          <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} />
          {t('applicationLogsFollow')}
        </label>
        <button type="button" disabled={!rawText || status === 'clearing'} onClick={askToClear}>
          {t('clear')}
        </button>
      </div>
      <div className={Style.log}>
        <div
          className={Style.viewport}
          aria-busy={status === 'loading' || status === 'clearing'}
          aria-label={t('applicationLogsOutput')}
          role="region"
          tabIndex={0}
          ref={viewport}
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && output.current) {
              event.preventDefault()
              selectResults()
            }
          }}
          onContextMenu={event => {
            event.preventDefault()
            const selected = getSelection()
            contextMenu(event, [
              { label: t('copy'), enabled: !!selected, click: () => void copy(selected) },
              { label: t('selectAll'), enabled: !!results.text, click: selectResults },
              { type: 'separator' },
              { label: t('clear'), enabled: !!rawText && status !== 'clearing', click: askToClear },
            ])
          }}
        >
          {results.count > 0 ? (
            <pre ref={output} style={{ fontFamily: fontFamilyCode }}>{results.content}</pre>
          ) : status !== 'failed' && (
            <div className={Style.empty}>
              {status === 'loading' || status === 'clearing' ? t('toolLoading')
                : results.total ? t('applicationLogsNoMatches') : t('applicationLogsEmpty')}
            </div>
          )}
        </div>
        <footer className={Style.footer}>
          <span>{t('applicationLogsCount', { shown: results.count, total: results.total })}</span>
          {status === 'failed' && (
            <div className={Style.error} role="alert">
              <span>{t('applicationLogsError')}</span>
              <button type="button" onClick={() => void session.current?.reload()}>{t('retry')}</button>
            </div>
          )}
          {feedback && (
            <span className={feedback === 'failed' ? Style.error : undefined} role={feedback === 'failed' ? 'alert' : 'status'}>
              {feedback === 'copied' ? t('copied')
                : feedback === 'saved' ? t('applicationLogsSaved') : t('applicationLogsActionError')}
            </span>
          )}
        </footer>
      </div>
      <ConfirmDialog
        visible={confirmClear}
        title={t('applicationLogsClearTitle')}
        message={t('applicationLogsClearMessage')}
        confirmLabel={t('applicationLogsConfirmClear')}
        onCancel={() => setConfirmClear(false)}
        onConfirm={clear}
      />
    </ToolWindow>
  )
})
