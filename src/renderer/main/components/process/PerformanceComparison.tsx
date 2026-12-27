// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useState } from 'react'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { metrics, type Metric } from './performanceTrend'
import { compare, readSummaries, summarize, type Summary } from './performanceSummary'
import type { Point } from './performanceHistory'
import Style from './PerformanceComparison.module.scss'

const key = 'performanceSummaries'

export interface Capture {
  points: Point[]
  process: string
  bundle: string
  model?: string
}

function value(n?: number) {
  if (n === undefined) return '—'
  return n !== 0 && Math.abs(n) < 0.05 ? n.toPrecision(2) : n.toFixed(1)
}

function signed(n: number) {
  return (n > 0 ? '+' : '') + value(n)
}

const Results = observer(function Results({ baseline, candidate }: { baseline: Summary; candidate: Summary }) {
  const labels = { cpu: t('processSampleCpu'), memory: t('processSampleRss'), fps: t('processSampleFps') }
  const reasons = {
    platform: t('perfMismatchPlatform'), app: t('perfMismatchApp'), method: t('perfMismatchMethod'),
    interval: t('perfMismatchInterval'), samples: t('perfMismatchSamples'), model: t('perfMismatchModel'),
    version: t('perfMismatchVersion'), scenario: t('perfMismatchScenario'),
  }
  function column(summary: Summary, metric: Metric) {
    const d = summary.metrics[metric]
    return <td>
      <strong>{value(d.mean)} · {d.n}</strong>
      <div>{[d.min, d.median, d.p95, d.peak].map(value).join(' / ')}</div>
      <div>{value(d.firstHalf)} → {value(d.secondHalf)}</div>
    </td>
  }
  return <div className={Style.results}>
    <table>
      <thead><tr>
        <th>{t('perfAverage')}<div>{t('perfDistribution')}</div><div>{t('perfHalves')}</div></th>
        <th>{t('perfBase')} · {baseline.version}</th>
        <th>{t('perfNext')} · {candidate.version}</th>
      </tr></thead>
      {metrics.map(metric => {
        const { reason, delta, percent } = compare(baseline, candidate, metric)
        return <tbody key={metric} data-summary-metric={metric}>
          <tr>
            <th scope="row">{labels[metric]}</th>
            {column(baseline, metric)}
            {column(candidate, metric)}
          </tr>
          <tr><td colSpan={3} data-delta="">
            {reason ? reasons[reason] : delta !== undefined && <>
              {t('perfDifference')} <b>{signed(delta)}</b> · {percent === undefined ? t('perfZero') : signed(percent) + '%'}
            </>}
          </td></tr>
        </tbody>
      })}
    </table>
  </div>
})

export default observer(function PerformanceComparison({ capture, close }: { capture?: Capture; close: () => void }) {
  const [history, setHistory] = useState<Summary[]>()
  const [baseline, setBaseline] = useState(0)
  const [candidate, setCandidate] = useState(0)
  const [creating, setCreating] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'read' | 'write'>()
  const [version, setVersion] = useState('')
  const [model, setModel] = useState(capture?.model ?? '')
  const [scenario, setScenario] = useState('')
  const count = capture?.points.length ?? 0
  const [recent, setRecent] = useState(String(count))
  const amount = Number(recent)

  useEffect(() => {
    let active = true
    void main.getMainStore(key).then(data => {
      if (!active) return
      const loaded = readSummaries(data)
      if (data !== undefined && (!Array.isArray(data) || loaded.length !== data.length)) {
        setError('read')
        return
      }
      setHistory(loaded)
      setCandidate(Math.max(0, loaded.length - 1))
    }).catch(() => { if (active) setError('read') })
    return () => { active = false }
  }, [])

  const first = history?.[baseline]
  const second = history?.[candidate]
  const full = history && history.length >= 20
  const valid = capture && version.trim() && model.trim() && scenario.trim() &&
    Number.isInteger(amount) && amount >= 1 && amount <= count && !full

  async function update(remove: boolean) {
    if (!history || busy || (remove ? !first : !valid)) return
    setBusy(true)
    setError(undefined)
    setConfirm(false)
    try {
      const next = [...history]
      if (remove) next.splice(baseline, 1)
      else if (capture) {
        const entry = summarize({ id: crypto.randomUUID(), version, model, scenario,
          bundle: capture.bundle, process: capture.process }, capture.points.slice(0, amount))
        if (!readSummaries([entry]).length) throw Error('Invalid summary')
        next.push(entry)
      }
      await main.setMainStore(key, next)
      setHistory(next)
      setBaseline(remove ? 0 : baseline)
      setCandidate(Math.max(0, next.length - 1))
      setVersion('')
      setCreating(false)
    } catch { setError('write') }
    finally { setBusy(false) }
  }

  function picker(base: boolean) {
    const selected = base ? first : second
    if (!selected || !history) return
    return <label>
      {t(base ? 'perfBase' : 'perfNext')}
      <select name={base ? 'baseline' : 'candidate'} disabled={busy} value={base ? baseline : candidate}
        onChange={e => (base ? setBaseline : setCandidate)(Number(e.target.value))}>
        {history.map((entry, i) => <option key={entry.id} value={i}>
          {i + 1} · {entry.version} · {entry.process} · {entry.scenario}
        </option>)}
      </select>
      <small>{selected.bundle} · {selected.process}<br />{t('mcpAndroid')} · {selected.model} · {selected.scenario}<br />
        {t('perfWindow', { count: selected.count, seconds: value(selected.duration / 1000) })}</small>
    </label>
  }

  const cancel = () => { if (creating) { setCreating(false); setError(undefined) } else close() }
  return <Dialog size="wide" title={t(creating ? 'perfSave' : 'perfCompare')} closeLabel={t('close')}
    onDismiss={busy ? undefined : cancel} footer={<DialogFooter>
      {creating && <button type="button" data-tone="primary" data-action="summary-save"
        disabled={busy || !valid} onClick={() => void update(false)}>{t('save')}</button>}
      <button type="button" disabled={busy} onClick={cancel}>{t(creating ? 'cancel' : 'close')}</button>
    </DialogFooter>}>
    <div className={Style.body}>
      {error && <p role="alert">{t(error === 'read' ? 'perfReadError' : 'perfWriteError')}</p>}
      {creating && capture ? <>
        <strong>{capture.bundle} · {capture.process}</strong>
        <p>{t('perfMetadata')}</p>
        <div className={Style.fields}>
          <label>{t('reportVersion')}<input name="version" maxLength={80} value={version}
            onChange={e => setVersion(e.target.value)} /></label>
          <label>{t('model')}<input name="model" maxLength={80} value={model}
            onChange={e => setModel(e.target.value)} /></label>
          <label>{t('perfScenario')}<input name="scenario" maxLength={80} value={scenario}
            onChange={e => setScenario(e.target.value)} /></label>
          <label>{t('perfRecent', { count })}<input name="recent" type="number" min="1" max={count}
            value={recent} onChange={e => setRecent(e.target.value)} /></label>
        </div>
      </> : history && <>
        <div className={Style.actions}>
          <button type="button" data-action="summary-new" disabled={busy || !count || full}
            onClick={() => { setError(undefined); setCreating(true) }}>{t('perfSave')}</button>
          {first && <button type="button" data-action="summary-delete" disabled={busy}
            onClick={() => setConfirm(true)}>{t('perfDelete')}</button>}
        </div>
        <p>{t(full ? 'perfLimit' : 'perfCapture')}</p>
        <div className={Style.fields}>{picker(true)}{picker(false)}</div>
        {first && second && first !== second ? <Results baseline={first} candidate={second} />
          : <p>{t(history.length < 2 ? 'perfEmpty' : 'perfSelect')}</p>}
      </>}
      <p>{t('processSampleMethod')}</p>
    </div>
    {first && <ConfirmDialog visible={confirm} title={t('perfDelete')} confirmLabel={t('perfDelete')}
      message={t('perfConfirm', { app: first.process, version: first.version, scenario: first.scenario })}
      onCancel={() => setConfirm(false)} onConfirm={() => void update(true)} />}
  </Dialog>
})
