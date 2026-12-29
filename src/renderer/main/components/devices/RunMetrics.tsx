// SPDX-License-Identifier: MIT
import { useMemo } from 'react'
import { observer } from 'mobx-react-lite'
import type { WorkflowTimeline } from 'common/automation/desktopWorkflow'
import { t } from 'common/util'
import type { RunEvent, TimeSpan } from './runAxis'
import { sampleTrack } from './runPerformance'
import { Trends } from '../process/PerformanceTrends'
import Style from './RunMetrics.module.scss'

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
})

interface Props {
  series: WorkflowTimeline
  events: RunEvent[]
  index: number
  cursor?: number
  axis: TimeSpan
  anonymous?: boolean
  select: (cursor: number, event?: number) => void
}

export const RunMetrics = observer(function RunMetrics({
  series, events, axis, index, cursor, anonymous, select,
}: Props) {
  const track = useMemo(() => sampleTrack(series, events, axis), [series, events, axis])
  const current = cursor ?? track.cursor(index)
  const span = track.spans[index]
  const sample = series.samples[current]
  const point = track.points[track.points.length - 1 - current]
  const previous = track.points[track.points.length - current]
  const step = events[index].step
  const linked = point && span && track.event(current) === index
  const offset = linked ? point.time - span.end : undefined
  const terminal = track.points[0]
  const stopped = terminal?.state === 'changed' || terminal?.state === 'gone'
  const left = span && track.position(span.start)
  const right = span && track.position(span.end)
  const markers = left !== undefined && right !== undefined && step && (
    <g className={Style.interval} data-step-marker={step.index}>
      <rect x={left} width={right - left} height="100" />
      <path d={`M${left},0V100 M${right},0V100`} vectorEffect="non-scaling-stroke" />
    </g>
  )
  return <section className={Style.metrics} data-run-metrics="">
    <div className={Style.header}>
      <strong>{t('runPerfSource')}</strong>
      {!anonymous && <span>{t('runPerfProcess', { app: series.bundle, name: series.process.name, pid: series.process.pid })}</span>}
    </div>
    {track.points.length > 0 && <Trends points={track.points} clock={clock} timeline={{
      axis: track.axis, markers, cursor: current, peaks: true, select: i => select(i, track.event(i)),
    }} />}
    <div role="status" data-run-sample={current}>
      {point && sample ? <>
        <span>{t('runPerfRead', { from: sample.time - axis.start, to: sample.end - axis.start,
          error: Math.ceil((sample.end - sample.time) / 2) })}</span>
        {offset !== undefined && step ? <span>{t('runPerfOffset', { index: step.index,
          offset: offset > 0 ? '+' + offset : String(offset) })}</span> : <span>{t('runPerfUnlinked')}</span>}
        {previous && (point.cpu !== undefined || point.fps !== undefined) && <span>{t('runPerfRates', {
          from: previous.time - axis.start, to: point.time - axis.start,
        })}</span>}
      </> : <span>{t(!track.points.length ? 'flowSampleMissing' : span ? 'runPerfGap' : 'runPerfSelect')}</span>}
      {stopped && <strong>{t('runTimePoint', { start: terminal.time - axis.start })} · {t(
        terminal.state === 'gone' ? 'processSampleGone' : series.foregroundChanged ? 'runPerfSwitch' : 'flowSampleChanged',
      )}</strong>}
      {track.invalid && <strong>{t('runPerfClock')}</strong>}
    </div>
    {track.points.length > 0 && <small>{t('runPerfHint')}</small>}
  </section>
})
