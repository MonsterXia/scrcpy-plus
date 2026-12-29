// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useMemo, useState, type ReactNode } from 'react'
import { t } from 'common/util'
import type { Point } from './performanceHistory'
import { metrics, networkMetrics, timeAxis, trend, type Metric } from './performanceTrend'
import FrameDetails from './FrameDetails'
import Style from './AndroidPerformance.module.scss'

export function note(point: Point) {
  switch (point.state) {
    case 'changed': return t('processSampleChanged')
    case 'gone': return t('processSampleGone')
    case 'unavailable': return t('processSampleUnavailable')
    case 'paused': return t('processSamplePaused')
    case 'gap': return t('processSampleGap')
    case 'baseline': return t('processSampleBaseline')
    default: return point.cpu === undefined || point.memory === undefined ? t('processSampleUnavailable') :
      point.fps === undefined ? t('processSampleNoMirror') : ''
  }
}

export function reading(value?: number) {
  return value === undefined ? '—' : value.toFixed(1)
}

export function networkNote(point: Point) {
  switch (point.network) {
    case 'baseline': return t('processNetworkBaseline')
    case 'reset': return t('processNetworkReset')
    case 'interval': return t('processNetworkInterval')
    case 'denied': return t('processNetworkDenied')
    case 'unavailable': return t('processNetworkUnavailable')
    default: return ''
  }
}

interface Timeline {
  axis: number[]
  cursor: number
  select: (index: number) => void
  markers: ReactNode
  peaks?: boolean
}

export const Trends = observer(function Trends({ points, clock, network, timeline, series, describe = note }: {
  points: Point[]
  clock: Intl.DateTimeFormat
  network?: boolean
  timeline?: Timeline
  series?: readonly Metric[]
  describe?: (point: Point) => string
}) {
  const [pinned, setPinned] = useState<Point>()
  const samples = useMemo(() => [...points].reverse(), [points])
  const axis = timeline?.axis ?? timeAxis(samples)
  const cursor = timeline?.cursor ?? (pinned && samples.includes(pinned) ? samples.indexOf(pinned) : samples.length - 1)
  const current = samples[cursor]
  const labels = { cpu: t('processSampleCpu'), memory: t('processSampleRss'), fps: t('processSampleFps'),
    rxRate: t('processNetworkRxRate'), txRate: t('processNetworkTxRate') }
  function select(i: number) {
    if (timeline) return timeline.select(i)
    setPinned(i === samples.length - 1 ? undefined : samples[i])
  }
  return <div className={Style.trends} data-trends="">
    {(series ?? (network ? networkMetrics : metrics)).map(metric => {
      const { path, heights, peak } = trend(samples, axis, metric)
      const peakLabel = t('processSamplePeak', { value: reading(peak) })
      return <div key={metric} className={Style.track}>
        <span>{labels[metric]} <b data-reading={metric}>{reading(current?.[metric])}</b></span>
        <svg data-metric={metric} aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"
          onClick={event => {
            if (!samples.length) return
            const rect = event.currentTarget.getBoundingClientRect()
            const x = (event.clientX - rect.left) / rect.width * 100
            select(axis.reduce((best, v, i) => Math.abs(v - x) < Math.abs(axis[best] - x) ? i : best, 0))
          }}>
          {timeline?.markers}
          <path d={path} vectorEffect="non-scaling-stroke" />
          {current && <line x1={axis[cursor]} x2={axis[cursor]} y2="100" vectorEffect="non-scaling-stroke" />}
          {heights[cursor] !== undefined && <path d={`M${axis[cursor]},${heights[cursor]}l0,0`}
            strokeWidth="6" vectorEffect="non-scaling-stroke" />}
        </svg>
        {timeline?.peaks && peak !== undefined
          ? <button type="button" data-peak={metric} aria-label={labels[metric] + ' · ' + peakLabel}
            onClick={() => select(samples.findIndex(sample => sample[metric] === peak))}>{peakLabel}</button>
          : <span data-peak={metric}>{peakLabel}</span>}
      </div>
    })}
    {current && <div className={Style.cursor}>
      {clock.format(samples[0].time)}
      <input type="range" min="0" max={samples.length - 1} value={cursor}
        aria-label={t('processSampleCursor')} aria-valuetext={clock.format(current.time)}
        onChange={event => select(event.currentTarget.valueAsNumber)} />
      {clock.format(samples[samples.length - 1].time)}
    </div>}
    {current && <div>{t('processSampleTime')} {clock.format(current.time)} {describe(current)}</div>}
    {current && network && <div data-network-status={current.network}>
      {current.network === 'ok'
        ? t('processNetworkDelta', { rx: current.rx, tx: current.tx })
        : networkNote(current)}
    </div>}
    {current?.frames && <FrameDetails frames={current.frames} fps={current.fps} />}
  </div>
})
