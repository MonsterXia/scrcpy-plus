// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { contrastRatio, isHexColor, sampleColor } from '../../lib/layoutContrast'
import type { LayoutImage } from './LayoutPreview'
import Style from './Contrast.module.scss'

type Source = 'fg' | 'bg'
type Pick = { x: string; y: string; correction: string }
type Point = { x: number; y: number }
type Decision = 'pending' | 'reviewed' | 'ignored'
export interface ContrastReview {
  active: Source
  fg: Pick
  bg: Pick
  decision: Decision
  complex: boolean
}
const empty = { x: '', y: '', correction: '' }
const initial: ContrastReview = { active: 'fg', fg: empty, bg: empty, decision: 'pending', complex: false }
const sources: Source[] = ['fg', 'bg']

// Sample native screenshot pixels only, including on devices whose tree
// coordinates are in points. Never draw the overlay or a resized preview.
function read(image: HTMLImageElement, pick: Pick) {
  const { naturalWidth: width, naturalHeight: height } = image
  const x = Number(pick.x), y = Number(pick.y)
  if (!/^\d{1,6}$/.test(pick.x) || !/^\d{1,6}$/.test(pick.y) || x >= width || y >= height) return
  const left = Math.max(x - 2, 0), top = Math.max(y - 2, 0)
  const canvas = document.createElement('canvas')
  const w = canvas.width = Math.min(width, x + 3) - left
  const h = canvas.height = Math.min(height, y + 3) - top
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error()
  ctx.drawImage(image, left, top, w, h, 0, 0, w, h)
  const color = sampleColor(ctx.getImageData(0, 0, w, h), { x: x - left, y: y - top })
  return { x, y, hex: color.hex, uncertain: color.uncertain || w < 5 || h < 5 }
}

const ratio = (a: string, b: string) => contrastRatio(a, b).toFixed(2) + ':1'

export const Contrast = observer(function Contrast({ image, review = initial, change }: {
  image: LayoutImage
  review?: ContrastReview
  change: (next: ContrastReview) => void
}) {
  const [bitmap, setBitmap] = useState<HTMLImageElement | null>()
  const { url } = image
  useEffect(() => {
    let active = true
    const decoded = new Image()
    decoded.onload = () => {
      if (active) setBitmap(decoded.naturalWidth && decoded.naturalHeight ? decoded : null)
    }
    decoded.onerror = () => { if (active) setBitmap(null) }
    decoded.src = url
    return () => {
      active = false
      decoded.onload = decoded.onerror = null
      decoded.removeAttribute('src')
    }
  }, [url])
  const { fg, bg, active, complex } = review
  const samples = useMemo(() => {
    if (!bitmap) return
    try { return { fg: read(bitmap, fg), bg: read(bitmap, bg) } }
    catch { return null }
  }, [bitmap, fg, bg])
  if (bitmap === null || samples === null) return <p role="alert">{t('contrastError')}</p>
  if (!bitmap || !samples) return <p role="status">{t('contrastLoading')}</p>
  const { naturalWidth: width, naturalHeight: height } = bitmap
  const names = { fg: t('contrastFg'), bg: t('contrastBg') }
  const current = review[active]
  const point = samples[active]
  const invalid = sources.some(key => (review[key].x || review[key].y) && !samples[key])
  const invalidHex = sources.some(key => review[key].correction && !isHexColor(review[key].correction))
  const adjusted = !!(fg.correction || bg.correction)
  const uncertain = samples.fg?.uncertain || samples.bg?.uncertain

  function update(key: Source, pick: Pick) {
    change({ ...review, [key]: pick, decision: 'pending' })
  }

  function move({ x, y }: Point) {
    if (x >= 0 && x < width && y >= 0 && y < height)
      update(active, { x: String(x), y: String(y), correction: '' })
  }

  function pointer(event: PointerEvent<SVGSVGElement>) {
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return
      event.currentTarget.focus()
      event.currentTarget.setPointerCapture(event.pointerId)
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    move({ x: Math.floor(p.x), y: Math.floor(p.y) })
  }

  function arrow(event: KeyboardEvent<SVGSVGElement>) {
    const x = point?.x ?? Math.floor(width / 2), y = point?.y ?? Math.floor(height / 2)
    const offsets: Record<string, Point> = {
      ArrowLeft: { x: x - 1, y }, ArrowRight: { x: x + 1, y },
      ArrowUp: { x, y: y - 1 }, ArrowDown: { x, y: y + 1 },
    }
    if (!Object.hasOwn(offsets, event.key)) return
    event.preventDefault()
    move(offsets[event.key])
  }

  return (
    <>
      <p>{t('contrastHow')}</p>
      <div className={Style.grid}>
        <div>
          <div className={Style.row}>
            {sources.map(key => <button key={key} type="button" data-contrast-source={key}
              aria-pressed={key === active} onClick={() => change({ ...review, active: key })}>{names[key]}</button>)}
          </div>
          <svg className={Style.preview} data-contrast-image="" role="group" aria-label={t('contrastImage')}
            viewBox={`0 0 ${width} ${height}`} tabIndex={0} onKeyDown={arrow}
            onPointerDown={pointer} onPointerMove={pointer}>
            <image width={width} height={height} href={url} />
            {sources.map(key => {
              const sample = samples[key]
              return sample && <circle key={key} cx={sample.x + 0.5} cy={sample.y + 0.5}
                r={Math.max(width, height) / 40} stroke={key === active ? '#ffb000' : '#63d9ff'}
                strokeWidth={3} vectorEffect="non-scaling-stroke" fill="none" />
            })}
          </svg>
          <div className={Style.row} role="group" aria-label={t('contrastPosition')}>
            {(['x', 'y'] as const).map(axis => (
              <label key={axis}>{axis.toUpperCase()}
                <input value={current[axis]} inputMode="numeric" maxLength={32} autoComplete="off"
                  data-contrast-x={axis === 'x' ? '' : undefined} data-contrast-y={axis === 'y' ? '' : undefined}
                  onChange={event => update(active, { ...current, [axis]: event.currentTarget.value, correction: '' })} />
              </label>
            ))}
          </div>
          {invalid && <p role="alert">{t('contrastBounds', { x: width - 1, y: height - 1 })}</p>}
        </div>
        <div>
          {sources.map(key => {
            const sample = samples[key]
            const { correction } = review[key]
            const label = t('contrastOverride', { source: names[key] })
            return <div className={Style.sample} key={key}>
              {sample && <svg aria-hidden="true" viewBox={`${sample.x - 10} ${sample.y - 10} 21 21`}>
                <image width={width} height={height} href={url} />
                <rect x={sample.x} y={sample.y} width={1} height={1} stroke="#ffb000"
                  strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />
              </svg>}
              <div>
                <strong>{names[key]}</strong>
                {sample && <span> · {sample.x}, {sample.y}</span>}
                <div data-contrast-estimate={key}>
                  {sample && <i style={{ backgroundColor: sample.hex }} />}
                  {sample?.hex ?? t('contrastPick')}
                </div>
              </div>
              <input data-contrast-color={key} aria-label={label} title={label} autoComplete="off"
                aria-invalid={!!correction && !isHexColor(correction)} placeholder={t('contrastFormat')} value={correction}
                maxLength={32} disabled={!sample} spellCheck={false}
                onChange={e => update(key, { ...review[key], correction: e.currentTarget.value })} />
            </div>
          })}
          {invalidHex && <p role="alert">{t('contrastHex')}</p>}
          <div className={Style.results} aria-live="polite">
            {samples.fg && samples.bg ? <>
              <strong data-contrast-ratio="">{t('contrastMeasured')} · {ratio(samples.fg.hex, samples.bg.hex)}</strong>
              {adjusted && !invalidHex && <strong data-contrast-adjusted="">
                {t('contrastAdjusted')} · {ratio(fg.correction || samples.fg.hex, bg.correction || samples.bg.hex)}
              </strong>}
            </> : <span>{t('contrastWaiting')}</span>}
            <span>{t('contrastReference')}</span>
            {uncertain && <strong data-contrast-uncertain="">{t('contrastUncertain')}</strong>}
            {complex && <strong>{t('contrastManual')}</strong>}
          </div>
          <label className={Style.check}>
            <input type="checkbox" checked={complex} data-contrast-complex="" onChange={event =>
              change({ ...review, complex: event.currentTarget.checked, decision: 'pending' })} />
            {t('contrastComplex')}
          </label>
          <div className={Style.row}>
            <select data-contrast-decision="" aria-label={t('contrastReview')} value={review.decision}
              disabled={!samples.fg || !samples.bg || invalidHex}
              onChange={e => change({ ...review, decision: e.currentTarget.value as Decision })}>
              <option value="pending">{t('inspectPending')}</option>
              <option value="reviewed">{t('layoutCompareReviewed')}</option>
              <option value="ignored">{t('inspectIgnored')}</option>
            </select>
            <button type="button" onClick={() => change(initial)}>{t('contrastReset')}</button>
          </div>
        </div>
      </div>
      <p>{t('contrastDetail')}</p>
    </>
  )
})
