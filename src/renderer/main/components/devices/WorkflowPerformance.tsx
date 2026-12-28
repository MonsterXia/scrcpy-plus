// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { WorkflowTimeline } from 'common/automation/desktopWorkflow'
import type { WorkflowStep } from 'common/automation/workflow'
import { actionNames } from 'common/automation/workflowLabels'
import { t } from 'common/util'
import { Trends } from '../process/PerformanceTrends'
import { workflowTrend } from './workflowTrend'
import Style from './WorkflowPerformance.module.scss'

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
})

const Timeline = observer(function Timeline({ row, steps }: { row: WorkflowTimeline; steps: WorkflowStep[] }) {
  const { axis, points, nearest, position, start } = useMemo(() => workflowTrend(row), [row])
  const [step, setStep] = useState(() => row.steps.find(item => item.state !== 'ok') ?? row.steps.at(-1))
  const [cursor, select] = useState(() => step ? nearest(step.end) : -1)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Keep a late failure visible without moving the whole results page.
    const first = list.current?.querySelector('button[aria-pressed="true"]')
    if (list.current && first) {
      const top = first.getBoundingClientRect().top - list.current.getBoundingClientRect().top
      if (top > list.current.clientHeight - first.clientHeight) list.current.scrollTop = top
    }
  }, [])
  const labels = actionNames()
  if (!step) return <p>{t('flowSampleNoStep')}</p>
  const reading = row.samples[cursor]
  const point = points[points.length - 1 - cursor]
  const offset = point && point.time - step.end
  const markers = row.steps.map(item => {
    const left = position(item.start), right = position(item.end)
    return <g key={item.index} data-step-marker={item.index} data-state={item.state}
      className={Style.marker} data-current={item === step}>
      <rect x={left} width={Math.max(0, right - left)} height="100" />
      <path d={`M${left},0V100 M${right},0V100`} vectorEffect="non-scaling-stroke" />
    </g>
  })
  return <>
    <strong>{row.bundle} · {t('flowRunId', { id: row.runId })}</strong>
    <div className={Style.steps} ref={list}>
      {row.steps.map(item => <button type="button" key={item.index} data-flow-step={item.index}
        data-state={item.state} aria-pressed={item === step}
        onClick={() => { setStep(item); select(nearest(item.end)) }}>
        <b>{item.index}. {labels[steps[item.index - 1].action]}</b>
        <span>{item.state === 'ok' ? t('flowExecuted') : item.state === 'failed' ? t('flowFailed') : t('flowInterrupted')}</span>
        <small>{t('flowSampleInterval', { start: item.start - start, end: item.end - start, ms: item.end - item.start })}</small>
      </button>)}
    </div>
    <Trends points={points} clock={clock} timeline={{ axis, markers, cursor, select }} />
    {reading ? <div role="status">{t('flowSampleOffset', {
      index: step.index, offset: offset > 0 ? '+' + offset : String(offset),
      error: Math.ceil(Math.abs(reading.end - reading.time) / 2),
    })}</div> : <div role="status">{t('flowSampleMissing')}</div>}
    {points.some(p => p.state === 'changed' || p.state === 'gone') && <div>{t('flowSampleChanged')}</div>}
    <small>{t('flowSampleTiming')}</small>
  </>
})

export const WorkflowPerformance = observer(function WorkflowPerformance({ timelines, steps, name }: {
  timelines: WorkflowTimeline[]
  steps: WorkflowStep[]
  name: (key: string) => string
}) {
  const [device, choose] = useState(() => (timelines.find(row => row.steps.some(step => step.state !== 'ok'))
    ?? timelines[0]).device)
  const row = timelines.find(item => item.device === device) ?? timelines[0]
  return <section className={Style.panel} data-flow-timeline={row.device}>
    <div className={Style.header}>
      <h3>{t('flowSampleTimeline')}</h3>
      {timelines.map(item => <button key={item.device} type="button" aria-pressed={row === item}
        onClick={() => choose(item.device)}>{name(item.device)}</button>)}
    </div>
    <Timeline key={JSON.stringify([row.runId, row.device])} row={row} steps={steps} />
  </section>
})
