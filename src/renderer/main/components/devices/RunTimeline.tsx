// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useMemo, useState } from 'react'
import { t } from 'common/util'
import type { WorkflowReport, WorkflowStep } from 'common/automation/workflow'
import type { FailureImage, RunTiming, WorkflowCheckpoint, WorkflowRunInfo, WorkflowTimeline } from 'common/automation/desktopWorkflow'
import { actionNames, reason, verdictLabel } from 'common/automation/workflowLabels'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { isWait, runAxis, type RunEvent, type TimeSpan } from './runAxis'
import { RunLogs } from './RunLogs'
import { RunFrames } from './RunFrames'
import { RunMetrics } from './RunMetrics'
import { runSeries } from './runPerformance'
import Style from './RunTimeline.module.scss'

interface Props {
  timing?: RunTiming
  timelines?: WorkflowTimeline[]
  groups?: WorkflowCheckpoint[]
  images?: FailureImage[]
  report: WorkflowReport
  steps: WorkflowStep[]
  run: WorkflowRunInfo
  name: (key: string) => string
}

function label(event: RunEvent, names: ReturnType<typeof actionNames>) {
  if (event.step) return event.step.index + ' · ' + names[event.step.action]
  if (event.kind === 'queue') return t('runTimeQueue')
  if (event.kind === 'start') return t('runTimeLaunch')
  return t('runTimeFinish')
}

function status(event: RunEvent) {
  if (event.step) return reason(event.step)
  if (event.verdict) return verdictLabel(event.verdict)
  return t(event.kind === 'queue' ? 'runTimeQueue' : 'runTimeLaunch')
}

function interval(axis?: TimeSpan, span?: TimeSpan) {
  if (!axis || !span) return t('runTimeUnknown')
  const start = span.start - axis.start
  if (span.start === span.end) return t('runTimePoint', { start })
  return t('flowSampleInterval', { start, end: span.end - axis.start, ms: span.end - span.start })
}

function placement(axis: TimeSpan, span: TimeSpan) {
  const perMs = 100 / Math.max(1, axis.end - axis.start)
  return {
    insetInlineStart: (span.start - axis.start) * perMs + '%',
    width: (span.end - span.start) * perMs + '%',
  }
}

function initial(rows: RunEvent[][]): { row: number; index: number; cursor?: number } {
  for (const [row, events] of rows.entries()) {
    const index = events.findIndex(item => ['failed', 'cancelled', 'uncertain'].includes(item.state))
    if (index >= 0) return { row, index }
  }
  return { row: 0, index: Math.max(0, rows[0]?.findIndex(item => item.step) ?? 0) }
}

const TimelineDialog = observer(function TimelineDialog({
  report, steps, run, name, timing, groups, images, timelines = [], close,
}: Props & { close: () => void }) {
  const { rows, axis } = useMemo(() => runAxis(report, steps, run.id, timing), [report, steps, run.id, timing])
  const [{ row, index, cursor }, choose] = useState(() => initial(rows))
  const series = report.results.map(item => runSeries(timelines, run.id, item.device))
  const active = series[row]
  const events = rows[row]
  const selected = events[index]
  const result = report.results[row]
  const names = actionNames()
  const anonymous = !!run.issueId || report.results.some(item => item.smoke)
  const identify = (i: number) => anonymous ? t('flowAnonymousDevice', { number: i + 1 }) :
    (i + 1) + ' · ' + name(report.results[i].device)
  const legend = { queued: t('runTimeQueue'), ok: t('flowExecuted'), wait: t('runTimeWait'),
    skipped: t('runTimeSkipped'), failed: t('flowFailed'), cancelled: t('flowCancelled'), uncertain: t('runTimeCheck') }
  return <Dialog size="wide" title={t('runTimeTitle')} onDismiss={close}
    footer={<DialogFooter>
      <button type="button" data-action="timeline-close" onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.body} data-run-timeline={run.id}>
      <strong>{run.retryOf === undefined ? t('flowRunId', { id: run.id }) :
        t('flowRetryResult', { id: run.id, original: run.retryOf })}</strong>
      <p>{t('runTimeHint')}</p>
      <div className={Style.legend}>{Object.entries(legend).map(([state, text]) =>
        <span key={state} data-state={state}><i />{text}</span>)}</div>
      <div className={Style.chart}>
        {axis && <div className={Style.ruler}>
          {[0, .5, 1].map(k => <span key={k}>{t('flowTime', { ms: Math.round(k * (axis.end - axis.start)) })}</span>)}
        </div>}
        {rows.map((track, i) => (
          <div className={Style.row} key={i} data-track={i} data-current={row === i}>
            <button type="button" aria-pressed={row === i} title={identify(i)}
              onClick={() => choose({ row: i, index: initial([track]).index })}>{identify(i)}
              {series[i] && <small data-run-count="">{t('runPerfCount', { count: series[i].samples.length })}</small>}
            </button>
            <div className={Style.track}>
              {axis && track.some(event => event.span) ? track.map((event, j) => {
                if (!event.span) return null
                const text = [identify(i), label(event, names), status(event),
                  interval(axis, event.span)].join(' · ')
                return <button type="button" key={j} title={text} aria-label={text} tabIndex={-1}
                  data-state={event.state} data-kind={event.kind} data-current={i === row && j === index}
                  style={placement(axis, event.span)} onClick={() => choose({ row: i, index: j })}>
                  {event.delay && <span data-delay="" style={placement(event.span, event.delay)} />}
                </button>
              }) : <span>{t('runTimeUnknown')}</span>}
            </div>
          </div>
        ))}
      </div>
      <div className={Style.details}>
        <strong>{identify(row)}</strong>
        <div className={Style.events} aria-label={t('runTimeEvents')} role="group">
          {events.map((event, j) => <button type="button" key={j} data-state={event.state}
            data-event={event.step?.index ?? event.kind} aria-pressed={index === j}
            onClick={() => choose({ row, index: j })}>
            <i />{label(event, names)}
          </button>)}
        </div>
        <div className={Style.detail} role="status" data-selected-event={selected.step?.index ?? selected.kind}>
          <b>{label(selected, names)}</b>
          <span data-state={selected.state}>{status(selected)}</span>
          {selected.verdict && result.cleanupFailed && <span>{t('flowCleanup')}</span>}
          <span>{interval(axis, selected.span)}</span>
          {selected.delay && <span>{t('runTimeDelay')} · {interval(axis, selected.delay)}</span>}
          {selected.step && !('reason' in selected.step) && (
            selected.cancelledInQueue ? <span>{t('runTimeCancelQueue')}</span> :
            !selected.action && selected.step.outcome === 'not-started' ? <span>{t('historyUnrun')}</span> :
            <span>{t(isWait(selected.step.action) ? 'runTimeWait' : 'runTimeAction')} · {interval(axis, selected.action)}</span>
          )}
        </div>
        {selected.step && !('reason' in selected.step) && <div className={Style.actions}>
          <RunFrames key={'frames/' + row + '/' + index} runId={run.id} row={row} index={selected.step.index}
            device={result.device} name={identify(row)} groups={groups} images={images} end={selected.action?.end}
            requested={timing?.runId === run.id && !!timing.checkpoints?.includes(selected.step.index)} />
          {result.platform === 'ios' || result.device.startsWith('ios:') ? <small>{t('runLogIOS')}</small> :
          selected.action ? <RunLogs key={row + '/' + index} runId={run.id} row={row}
            index={selected.step.index} device={identify(row)} /> : <small>{t('runLogUntimed')}</small>}
        </div>}
        {result.skipped > (result.platformSkips?.length ?? 0) &&
          <small>{t('flowRemaining', { count: result.skipped - (result.platformSkips?.length ?? 0) })}</small>}
        {active && axis ? <RunMetrics series={active} events={events} axis={axis} anonymous={anonymous}
          index={index} cursor={cursor} select={(cursor, next) => choose({ row, index: next ?? index, cursor })} /> :
          series.some(Boolean) && <small data-run-no-samples="">{t(active ? 'runPerfClock' : 'runPerfNone')}</small>}
      </div>
    </div>
  </Dialog>
})

export const RunTimeline = observer(function RunTimeline(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" data-action="flow-timeline" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{t('runTimeTitle')}</button>
    {open && <TimelineDialog {...props} close={() => setOpen(false)} />}
  </>
})
