// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { validThreshold, type BaselineImage } from 'common/automation/checkpointBaseline'
import type { ControlAnchors } from 'common/automation/checkpointAnchors'
import {
  mapSide, validVersion, versionLimit, visualHistoryLimit, type ColorTolerance, type VisualCounts,
} from 'common/automation/visualHistory'
import { visualSummary } from 'common/automation/visualLabels'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { maxVisualPixels, renderDifference } from './visualDiff'
import { ChangeBrowser } from './ChangeBrowser'
import { ApprovalReview } from './BaselineApproval'
import Style from './CheckpointBaselines.module.scss'

interface Pair {
  saved: BaselineImage
  current: Uint8Array
  anchors?: ControlAnchors
}

const exact = { red: '0', green: '0', blue: '0' }
const channels = ['red', 'green', 'blue'] as const

export const VisualCli = observer(function VisualCli({ saved, threshold, tolerance }: {
  saved: BaselineImage; threshold: string; tolerance?: ColorTolerance
}) {
  if (!validThreshold(threshold) || !tolerance) return null
  const rgb = channels.map(key => tolerance[key]).join(',')
  const value = `--visual-checkpoint ${saved.info.index} --visual-baseline ${saved.id} ` +
    `--visual-revision ${saved.revision} --visual-limit ${threshold} --visual-tolerance ${rgb}`
  return <details data-flow="visual-cli-detail">
    <summary>{t('visualCli')}</summary>
    <label>{t('visualCliArgs')}
      <input data-flow="visual-cli" readOnly dir="ltr" value={value} onFocus={e => e.currentTarget.select()} />
    </label>
    <small>{t('visualCliHint')}</small>
  </details>
})

function validChannel(text: string) {
  return /^\d{1,3}$/.test(text) && Number(text) <= 255
}

export const VisualCheck = observer(function VisualCheck({ saved, current, anchors, runId, frame, device, capturedAt, applied }: Pair & {
  runId: number; frame: number; device: string; capturedAt: number; applied: (image: BaselineImage) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [threshold, setThreshold] = useState('0.1')
  const [mode, setMode] = useState('pair')
  const [colors, setColors] = useState(exact)
  const tolerance = useMemo(() => {
    if (!channels.every(key => validChannel(colors[key]))) return
    return { red: Number(colors.red), green: Number(colors.green), blue: Number(colors.blue) }
  }, [colors])
  const [result, setResult] = useState<Pair & {
    tolerance: ColorTolerance; counts?: VisualCounts; cells?: number[]; changes?: Uint8Array
  }>()
  const [browsing, setBrowsing] = useState<Uint8Array>()
  const [review, setReview] = useState(false)
  const [form, setForm] = useState(false)
  const [version, setVersion] = useState('')
  const [map, setMap] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'full' | 'failed'>()
  const [retained, setRetained] = useState(false)
  const { width, height } = saved.info
  const oversized = width * height > maxVisualPixels
  useEffect(() => {
    const target = canvas.current
    // Discard counts along with their canvas, including a quick A → B → A.
    setResult(undefined)
    setBrowsing(undefined)
    setRetained(false)
    if (oversized || !target || !tolerance) return
    const abort = new AbortController()
    const cells = new Array<number>(Math.min(mapSide, width) * Math.min(mapSide, height)).fill(0)
    const { regions, critical } = saved.info
    const changes = new Uint8Array(width * height)
    void renderDifference(target, saved.png, current, width, height, abort.signal,
      { regions, critical, tolerance, currentAnchors: anchors }, cells, changes).then(counts => {
      if (!abort.signal.aborted) setResult({ saved, current, anchors, tolerance, counts, cells, changes })
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ saved, current, anchors, tolerance })
    })
    return () => {
      abort.abort()
      target.width = target.height = 0
    }
  }, [saved, current, anchors, width, height, oversized, tolerance])

  const fresh = result?.saved === saved && result.current === current && result.anchors === anchors && result.tolerance === tolerance
  const counts = fresh ? result.counts : undefined
  const summary = counts && visualSummary(counts, threshold, saved.info.critical, true, true, anchors)
  const status = summary?.status ?? (oversized || fresh || !tolerance ? 'unavailable' : 'pending')
  const view = counts ? mode : 'pair'
  const canApprove = summary?.complete && (counts?.changed || counts?.local?.some(area => area.changed))
  async function keep() {
    if (!counts || !summary?.complete || !validVersion(version) || busy) return
    setBusy(true)
    try {
      const response = await main.phoneWorkflow({
        command: 'visual-keep', runId, checkpointIndex: saved.info.index, frame,
        id: saved.id, revision: saved.revision, version, threshold,
        ...counts, ...(map && { cells: result?.cells }),
      })
      if (!response.retained) {
        const list = await main.phoneWorkflow({ command: 'visual-list' })
        setError(list.visuals?.length === visualHistoryLimit ? 'full' : 'failed')
        return
      }
      setRetained(true)
      setForm(false)
    } catch { setError('failed') } finally { setBusy(false) }
  }
  return <section className={Style.visual} data-visual-mode={view} aria-label={t('visualCheck')}>
    <canvas ref={canvas} data-flow="visual-diff" role="img" aria-label={t('visualHighlight')}
      hidden={view !== 'diff'} />
    <div className={Style.controls}>
      <strong>{t('visualCheck')}</strong>
      <select data-flow="visual-mode" aria-label={t('visualView')} value={view} disabled={!counts}
        onChange={e => setMode(e.target.value)}>
        <option value="pair">{t('visualPair')}</option>
        <option value="saved">{t('baselineSelect')}</option>
        <option value="current">{t('visualCurrent')}</option>
        <option value="diff">{t('visualHighlight')}</option>
      </select>
      <label>{t('visualLimit')}
        <input data-flow="visual-threshold" type="number" min="0" max="100" step="0.01"
          value={threshold} onChange={e => { setThreshold(e.target.value); setRetained(false) }}
          aria-invalid={!!counts?.total && summary?.global.status === 'unavailable'} />
      </label>
      <button type="button" data-action="visual-areas" disabled={!counts?.changed}
        onClick={() => setBrowsing(result?.changes)}>{t('changeBrowse')}</button>
      <button type="button" data-action="visual-approve" disabled={!canApprove}
        onClick={() => setReview(true)}>{t('approvalOpen')}</button>
      <button type="button" data-action="visual-keep" disabled={!summary?.complete}
        onClick={() => { setForm(true); setError(undefined); setVersion(''); setMap(false); setRetained(false) }}>
        {t('visualKeep')}
      </button>
    </div>
    <div className={Style.controls} role="group" aria-label={t('visualTolerance')}>
      <strong>{t('visualTolerance')}</strong>
      {channels.map(key => <label key={key}>
        {t(key === 'red' ? 'visualRed' : key === 'green' ? 'visualGreen' : 'visualBlue')}
        <input type="number" data-channel={key} min="0" max="255" step="1" value={colors[key]}
          aria-invalid={!validChannel(colors[key])}
          onChange={event => setColors({ ...colors, [key]: event.target.value })} />
      </label>)}
      <button type="button" data-action="visual-exact" onClick={() => setColors(exact)}
        disabled={!!tolerance && !tolerance.red && !tolerance.green && !tolerance.blue}>
        {t('visualResetColors')}
      </button>
    </div>
    <p>{t('visualToleranceHint')}</p>
    {summary?.global.raw && <p data-flow="visual-raw">{summary.global.raw}</p>}
    <p role="status" data-visual-verdict={status}>
      {summary?.result ?? t(!tolerance ? 'visualInvalidColor' : oversized ? 'visualLarge' : !fresh ? 'visualPending' : 'visualDecodeError')}
    </p>
    {!!summary?.local.length && <p data-global-verdict={summary.global.status}>
      {t('visualGlobal')} · {summary.global.text}
    </p>}
    {summary?.local.map((area, i) => <p key={i} data-region-verdict={area.status}
      data-control={saved.info.critical?.[i].control} data-anchor-issue={area.issue}>{area.text}</p>)}
    {fresh && retained && <small role="status">{t('visualRetained')}</small>}
    <VisualCli saved={saved} threshold={threshold} tolerance={tolerance} />
    {review && canApprove && summary && counts && result?.changes &&
      <ApprovalReview saved={saved} current={current} changes={result.changes} device={device}
        capturedAt={capturedAt} counts={counts} summary={summary} threshold={threshold}
        runId={runId} frame={frame} close={() => setReview(false)} applied={applied} />}
    {fresh && browsing && browsing === result.changes && canvas.current &&
      <ChangeBrowser changes={browsing} saved={saved.png} current={current} diff={canvas.current}
        close={() => setBrowsing(undefined)} />}
    {form && <Dialog title={t('visualKeep')} onDismiss={busy ? undefined : () => setForm(false)} closeLabel={t('close')}
      footer={<DialogFooter>
        <button type="button" data-tone="primary" data-action="visual-retain" disabled={busy || !validVersion(version)}
          onClick={() => void keep()}>{t('visualKeep')}</button>
        <button type="button" disabled={busy} onClick={() => setForm(false)}>{t('cancel')}</button>
      </DialogFooter>}>
      <div className={Style.retain} data-flow="visual-form">
        <p>{t('visualLocal', { count: visualHistoryLimit })}</p>
        <label>{t('visualVersion')}
          <input data-flow="visual-version" value={version} maxLength={versionLimit} disabled={busy}
            aria-invalid={!!version && !validVersion(version)} onChange={event => setVersion(event.target.value)} />
        </label>
        <p>{t('visualVersionHint')}</p>
        <label><input type="checkbox" data-flow="keep-map" checked={map} disabled={busy}
          onChange={event => setMap(event.target.checked)} />{t('visualKeepMap')}</label>
        <p>{t('visualLegend')}</p>
        {error && <p role="alert">{t(error === 'full' ? 'visualHistoryFull' : 'visualError')}</p>}
      </div>
    </Dialog>}
  </section>
})
