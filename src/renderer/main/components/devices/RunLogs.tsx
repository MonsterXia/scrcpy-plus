// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { WorkflowResponse } from 'common/automation/desktopWorkflow'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { copyText } from 'share/renderer/lib/clipboard'
import ReportTraces from '../../../components/ReportTraces'
import { logWindow, type LogSnapshot } from './logWindow'
import Style from './RunLogs.module.scss'

interface Props {
  runId: number
  row: number
  index: number
  device: string
}

type Load = WorkflowResponse['runLogs'] | 'expired'
const utc = (time: number) => new Date(time).toISOString()
const stamp = (start: number, end: number) => ({ start: utc(start), end: utc(end) })

function current(runId: number, row: number, index: number, token: string) {
  return main.phoneWorkflow({ command: 'check-run-logs', runId, row, index, token })
    .then(result => result.logsCurrent === true, () => false)
}

const EventLogDialog = observer(function EventLogDialog({ runId, row, index, device, close }: Props & { close: () => void }) {
  const [data, setData] = useState<Load>()
  const alive = useRef(false)
  const revision = useRef(0)
  const [offset, setOffset] = useState('')
  const [padding, setPadding] = useState(2000)
  const [edited, setEdited] = useState<string>()
  const [include, setInclude] = useState(false)
  const [stacks, setStacks] = useState<string>()
  const [copied, setCopied] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  function expire() {
    revision.current++
    setData('expired')
    setEdited(undefined)
    setStacks(undefined)
    setInclude(false)
  }
  function changed() {
    revision.current++
    setCopied(undefined)
  }
  useEffect(() => {
    alive.current = true
    let ignore = false
    void main.phoneWorkflow({ command: 'run-logs', runId, row, index })
      .then(result => { if (!ignore) setData(result.runLogs ?? 'unavailable') })
      .catch(() => { if (!ignore) setData('unavailable') })
    return () => { ignore = true; alive.current = false }
  }, [runId, row, index])
  const snapshot = typeof data === 'object' ? data : undefined
  useEffect(() => {
    if (!snapshot) return
    let ended = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      const ok = await current(runId, row, index, snapshot.token)
      if (ended) return
      if (ok) timer = setTimeout(check, 1000)
      else expire()
    }
    timer = setTimeout(check, 1000)
    return () => { ended = true; clearTimeout(timer) }
  }, [snapshot, runId, row, index])

  const range = snapshot && logWindow(snapshot, offset, padding)
  const locked = edited !== undefined || stacks !== undefined || include
  const raw = edited ?? range?.rows.map(r => r.text).join('\n') ?? ''
  // Stack frames and filtered entries can duplicate the same message.
  // Never reintroduce redacted lines by combining two independent edits.
  const text = include ? raw : stacks ?? ''
  const tooLong = text.length > 2097152
  async function copy(value: LogSnapshot) {
    const version = revision.current
    const unchanged = () => alive.current && revision.current === version
    setBusy(true)
    const ok = await current(runId, row, index, value.token)
    if (!alive.current) return
    if (!ok) expire()
    else if (unchanged()) {
      const success = await copyText(text, unchanged)
      if (unchanged()) setCopied(success)
    }
    setBusy(false)
  }
  return <Dialog size="wide" title={t('runLogTitle')} onDismiss={close} footer={<DialogFooter>
    {snapshot && <button type="button" data-tone="primary" data-action="run-log-copy"
      disabled={!text.trim() || tooLong || busy} onClick={() => void copy(snapshot)}>{t('runLogCopy')}</button>}
    <button type="button" data-action="run-log-back" onClick={close}>{t('runLogBack')}</button>
  </DialogFooter>}>
    <div className={Style.body} data-run-logs="">
      <strong>{t('runLogHeader', { run: runId, step: index, device })}</strong>
      {!snapshot ? <p role="status">{t(data === 'tooLarge' ? 'reportLogsLarge' : data === 'expired' ?
        'runLogStale' : data ? 'runLogNone' : 'reportReading')}</p> : <>
        <p>{snapshot.source} · {snapshot.conditions}</p>
        <p>{t('runLogHost', stamp(snapshot.start, snapshot.end))}</p>
        <p>{t('runLogClock')}</p>
        {snapshot.clockSample && <p>{t('runLogSample', {
          ms: snapshot.clockSample.device - snapshot.clockSample.received,
        })}</p>}
        <div className={Style.controls}>
          <label>{t('runLogOffset')}<input value={offset} maxLength={10} disabled={locked}
            onChange={e => setOffset(e.currentTarget.value)} /></label>
          <label>{t('runLogPad')}<select value={padding} disabled={locked} onChange={e => setPadding(+e.currentTarget.value)}>
            {[0, 2, 10, 60, 300].map(count => <option key={count} value={count * 1000}>{t('runLogSeconds', { count })}</option>)}
          </select></label>
        </div>
        {locked && <p>{t('runLogLocked')}</p>}
        {snapshot.evicted && <p role="status">{t('runLogEvicted')}</p>}
        {!range ? <p role="alert">{t('runLogInvalid')}</p> : <>
          <p>{t('runLogRange', stamp(range.start, range.end))} · {t('reportLogCount', {
            count: range.rows.length, total: snapshot.rows.length,
          })}</p>
          <fieldset disabled={edited !== undefined || include}>
            <ReportTraces key={range.start + '/' + range.end} application={snapshot.application}
              traces={range.traces} onEdit={value => { setStacks(value); changed() }} />
          </fieldset>
          {!range.rows.length ? <p role="status">{t('runLogEmpty')}</p> : <>
            <label>{t('runLogEdit')}<textarea rows={6} value={raw} maxLength={2097152} disabled={stacks !== undefined}
              onChange={e => { setEdited(e.currentTarget.value); changed() }} /></label>
            <label><input type="checkbox" checked={include} disabled={stacks !== undefined}
              onChange={e => { setInclude(e.currentTarget.checked); changed() }} />{t('runLogInclude')}</label>
          </>}
          {tooLong && <p role="alert">{t('flowTraceTooLong')}</p>}
          {copied !== undefined && <p role="status">{t(copied ? 'runLogDone' : 'runLogFailed')}</p>}
        </>}
      </>}
    </div>
  </Dialog>
})

export const RunLogs = observer(function RunLogs(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" data-action="run-logs" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{t('runLogTitle')}</button>
    {open && <EventLogDialog {...props} close={() => setOpen(false)} />}
  </>
})
