// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { ReportAction, ReportHistory } from 'common/problemReport'
import { t } from 'common/util'

export function describeStep(step: ReportAction) {
  const labels = {
    tap: t('reportTap'), swipe: t('reportSwipe'), scroll: t('reportScroll'), input: t('reportInput'),
    gesture: t('reportGesture'), keys: t('reportKeys'), power: t('power'), home: t('home'), back: t('back'),
    volumeUp: t('volumeUp'), volumeDown: t('volumeDown'),
  }
  const values = step.geometry
  const geometry = !values ? '' : step.kind === 'scroll' ? ' Δ ' + values.join(', ')
    : ' ' + values.map((v, i) => (i === 2 ? ' → ' : i % 2 ? ', ' : '') + v + '%').join('')
  return '+' + (step.ms / 1000).toFixed(2) + ' s · ' + labels[step.kind] + geometry
}

export default observer(function ReportSteps({ history, onChange }: {
  history: ReportHistory; onChange: (steps: ReportAction[]) => void
}) {
  const [enabled, toggle] = useState(true)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(history.steps.length)
  const [removed, setRemoved] = useState<number[]>([])
  const select = (start: number, end: number, skip: number[]) =>
    onChange(history.steps.filter((_, i) => start <= i + 1 && end >= i + 1 && !skip.includes(i)))
  const options = history.steps.map((_, i) => <option key={i} value={i + 1}>{i + 1}</option>)
  return <details>
    <summary>{t('reportStepsCount', { count: history.steps.length })}</summary>
    <p>{t('reportStepScope')}</p>
    <label><input type="checkbox" checked={enabled} onChange={event => {
      toggle(event.currentTarget.checked)
      if (event.currentTarget.checked) select(from, to, removed)
      else onChange([])
    }} />{t('reportAttachSteps')}</label>
    {enabled && <>
      <label>{t('reportFirst')} <select value={from} onChange={e => {
        const start = Number(e.currentTarget.value)
        setFrom(start)
        select(start, to, removed)
      }}>{options}</select></label>
      <label>{t('reportLast')} <select value={to} onChange={e => {
        const end = Number(e.currentTarget.value)
        setTo(end)
        select(from, end, removed)
      }}>{options}</select></label>
      {history.steps.map((step, i) => i + 1 >= from && i + 1 <= to && <label key={i}>
        <input type="checkbox" checked={!removed.includes(i)} onChange={() => {
          const next = removed.includes(i) ? removed.filter(k => k !== i) : [...removed, i]
          setRemoved(next)
          select(from, to, next)
        }} />{describeStep(step)}
      </label>)}
    </>}
  </details>
})
