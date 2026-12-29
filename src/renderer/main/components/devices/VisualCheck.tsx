// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { BaselineImage } from 'common/automation/checkpointBaseline'
import { mapSide, validVersion, versionLimit, visualHistoryLimit, type VisualCounts } from 'common/automation/visualHistory'
import { visualSummary } from 'common/automation/visualLabels'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { maxVisualPixels, renderDifference } from './visualDiff'
import Style from './CheckpointBaselines.module.scss'

interface Pair {
  saved: BaselineImage
  current: Uint8Array
}

export const VisualCheck = observer(function VisualCheck({ saved, current, runId, frame }: Pair & {
  runId: number; frame: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [threshold, setThreshold] = useState('0.1')
  const [mode, setMode] = useState('pair')
  const [result, setResult] = useState<Pair & { counts?: VisualCounts; cells?: number[] }>()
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
    setRetained(false)
    if (oversized || !target) return
    const abort = new AbortController()
    const cells = new Array<number>(Math.min(mapSide, width) * Math.min(mapSide, height)).fill(0)
    void renderDifference(target, saved.png, current, width, height, abort.signal, saved.info, cells).then(counts => {
      if (!abort.signal.aborted) setResult({ saved, current, counts, cells })
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ saved, current })
    })
    return () => {
      abort.abort()
      target.width = target.height = 0
    }
  }, [saved, current, width, height, oversized])

  const fresh = result?.saved === saved && result.current === current
  const counts = fresh ? result.counts : undefined
  const summary = counts && visualSummary(counts, threshold, saved.info.critical)
  const status = summary?.status ?? (oversized || fresh ? 'unavailable' : 'pending')
  const view = counts ? mode : 'pair'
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
      <button type="button" data-action="visual-keep" disabled={!summary?.complete}
        onClick={() => { setForm(true); setError(undefined); setVersion(''); setMap(false); setRetained(false) }}>
        {t('visualKeep')}
      </button>
    </div>
    <p role="status" data-visual-verdict={status}>
      {summary?.result ?? t(oversized ? 'visualLarge' : !fresh ? 'visualPending' : 'visualDecodeError')}
    </p>
    {!!summary?.local.length && <p data-global-verdict={summary.global.status}>
      {t('visualGlobal')} · {summary.global.text}
    </p>}
    {summary?.local.map((area, i) => <p key={i} data-region-verdict={area.status}>{area.text}</p>)}
    {retained && <small role="status">{t('visualRetained')}</small>}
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
