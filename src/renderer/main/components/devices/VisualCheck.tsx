// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { BaselineImage } from 'common/automation/checkpointBaseline'
import { t } from 'common/util'
import { maxVisualPixels, renderDifference, visualVerdict, type PixelCounts } from './visualDiff'
import Style from './CheckpointBaselines.module.scss'

interface Pair {
  saved: BaselineImage
  current: Uint8Array
}

export const VisualCheck = observer(function VisualCheck({ saved, current }: Pair) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [threshold, setThreshold] = useState('0.1')
  const [mode, setMode] = useState('pair')
  const [result, setResult] = useState<Pair & { counts?: PixelCounts }>()
  const { width, height } = saved.info
  const oversized = width * height > maxVisualPixels
  useEffect(() => {
    const target = canvas.current
    // Discard counts along with their canvas, including a quick A → B → A.
    setResult(undefined)
    if (oversized || !target) return
    const abort = new AbortController()
    void renderDifference(target, saved.png, current, width, height, abort.signal, saved.info.regions).then(counts => {
      if (!abort.signal.aborted) setResult({ saved, current, counts })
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
  const verdict = counts && visualVerdict(counts, threshold)
  const status = verdict ? verdict.passed ? 'pass' : 'fail' :
    oversized || fresh ? 'unavailable' : 'pending'
  const view = counts ? mode : 'pair'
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
          value={threshold} onChange={e => setThreshold(e.target.value)} aria-invalid={!!counts?.total && !verdict} />
      </label>
    </div>
    <p role="status" data-visual-verdict={status}>
      {verdict && counts ? t(verdict.passed ? 'visualPass' : 'visualFail', {
        percent: verdict.percent, changed: counts.changed, total: counts.total, threshold,
      }) : oversized ? t('visualLarge') : !fresh ? t('visualPending') :
        counts?.total === 0 ? t('visualAllIgnored') : counts ? t('visualInvalidLimit') : t('visualDecodeError')}
    </p>
  </section>
})
