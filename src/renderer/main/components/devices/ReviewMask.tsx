// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { maskLimit, reviewPixelLimit, validMask, type ReviewRect } from 'common/automation/checkpointReview'
import { t } from 'common/util'
import Style from './ReviewMask.module.scss'

interface Props {
  png: Uint8Array
  masks: ReviewRect[]
  onChange: (masks: ReviewRect[]) => void
  onReady?: (ready: boolean) => void
  label: string
}

// Match the raw PNG pixel grid used by the desktop encoder, even for images with orientation metadata.
async function decode(png: Uint8Array) {
  const header = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const width = header.getUint32(16), height = header.getUint32(20)
  if (!width || !height || width * height > reviewPixelLimit) throw Error()
  const blob = new Blob([new Uint8Array(png)], { type: 'image/png' })
  const image = await createImageBitmap(blob, { imageOrientation: 'none' })
  if (image.width !== width || image.height !== height) {
    image.close()
    throw Error()
  }
  return image
}

export const ReviewMask = observer(function ReviewMask({ png, ...props }: Props) {
  const [source, setSource] = useState<{ png: Uint8Array; image?: ImageBitmap }>()
  useEffect(() => {
    let active = true
    let bitmap: ImageBitmap | undefined
    setSource(undefined)
    void decode(png).then(image => {
      if (!active) return image.close()
      bitmap = image
      setSource({ png, image })
    }).catch(() => { if (active) setSource({ png }) })
    return () => { active = false; bitmap?.close() }
  }, [png])
  if (source?.png !== png) return <p role="status">{t('workspaceLoading')}</p>
  return source.image ? <Editor {...props} image={source.image} /> : <p role="alert">{t('markFailed')}</p>
})

interface Drag {
  id: number
  bounds: DOMRect
  x: number
  y: number
}

function selection(start: Drag, event: PointerEvent<HTMLCanvasElement>, image: ImageBitmap) {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
  const b = start.bounds
  if (left !== b.left || top !== b.top || width !== b.width || height !== b.height ||
    width <= 0 || height <= 0 || event.clientX === start.x || event.clientY === start.y) return
  // Round outwards to include every partially selected pixel. Never clip an out-of-bounds drag.
  const x = Math.floor((Math.min(start.x, event.clientX) - left) * image.width / width)
  const y = Math.floor((Math.min(start.y, event.clientY) - top) * image.height / height)
  const right = Math.ceil((Math.max(start.x, event.clientX) - left) * image.width / width)
  const bottom = Math.ceil((Math.max(start.y, event.clientY) - top) * image.height / height)
  const rect = { x, y, width: right - x, height: bottom - y }
  if (validMask(rect, image.width, image.height)) return rect
}

const initial = { x: '0', y: '0', width: '', height: '' }

const Editor = observer(function Editor({ image, masks, onChange, onReady, label }: Omit<Props, 'png'> & { image: ImageBitmap }) {
  const { width, height } = image
  const canvas = useRef<HTMLCanvasElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const [drag, setDrag] = useState<Drag>()
  const [draft, setDraft] = useState<ReviewRect>()
  const [values, setValues] = useState(initial)
  const [zoom, setZoom] = useState(1)
  const [rejected, setRejected] = useState(false)
  const [painted, setPainted] = useState<boolean>()
  const full = masks.length >= maskLimit
  const fields = { x: t('ocrLeft'), y: t('ocrTop'), width: t('ocrWidth'), height: t('ocrHeight') }
  const rect = { x: Number(values.x), y: Number(values.y), width: Number(values.width), height: Number(values.height) }
  const valid = Object.values(values).every(v => /^\d+$/.test(v)) && validMask(rect, width, height)
  const invalid = !valid && Object.values(values).every(Boolean)
  const dirty = values.x !== initial.x || values.y !== initial.y || !!values.width || !!values.height
  const ready = !!painted && !dirty && !drag && !rejected

  useLayoutEffect(() => {
    onReady?.(ready)
    return () => onReady?.(false)
  }, [ready, onReady])

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || ctx.isContextLost()) return setPainted(false)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    ctx.fillStyle = '#000'
    for (const area of draft ? [...masks, draft] : masks) ctx.fillRect(area.x, area.y, area.width, area.height)
    setPainted(true)
  }, [image, masks, draft, width, height])

  function cancel(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== drag?.id) return
    setDrag(undefined)
    setDraft(undefined)
  }

  function reset() {
    setRejected(false)
    setValues(initial)
  }

  if (painted === false) return <p role="alert">{t('markFailed')}</p>
  return <section className={Style.editor} data-flow="review-mask" aria-label={label}>
    <p>{t('reviewMaskHint')}</p>
    <div className={Style.stage} tabIndex={zoom > 1 ? 0 : undefined}>
      <canvas ref={canvas} role="img" aria-label={label} width={width} height={height} aria-disabled={full}
        style={{ width: `min(${zoom * 100}%, ${zoom * 44 * width / height}vh)` }}
        onPointerDown={event => {
          if (full || drag || !event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          setDrag({ id: event.pointerId, bounds: event.currentTarget.getBoundingClientRect(),
            x: event.clientX, y: event.clientY })
        }}
        onPointerMove={event => {
          if (event.pointerId === drag?.id) setDraft(selection(drag, event, image))
        }}
        onPointerUp={event => {
          if (event.pointerId !== drag?.id) return
          const area = selection(drag, event, image)
          cancel(event)
          if (!full && area) {
            reset()
            onChange([...masks, area])
          } else setRejected(true)
        }}
        onPointerCancel={cancel} onLostPointerCapture={cancel} />
    </div>
    <div className={Style.tools}>
      <span role="status">{t('reviewMaskCount', { width, height, count: masks.length, limit: maskLimit })}</span>
      <button type="button" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>{t('zoomOut')}</button>
      <button type="button" disabled={zoom === 4} onClick={() => setZoom(zoom * 2)}>{t('zoomIn')}</button>
      <button type="button" data-action="review-mask-undo" ref={undo} disabled={!masks.length || !!drag}
        onClick={() => {
          if (masks.length === 1) firstField.current?.focus()
          onChange(masks.slice(0, -1))
        }}>{t('markUndo')}</button>
    </div>
    <div className={Style.tools}>
      {(Object.keys(fields) as (keyof ReviewRect)[]).map(key => <label key={key}>
        {fields[key]}
        <input type="number" step={1} min={key === 'x' || key === 'y' ? 0 : 1} data-mask-field={key}
          ref={key === 'x' ? firstField : undefined} value={values[key]} disabled={full} aria-invalid={invalid}
          onChange={event => { setRejected(false); setValues({ ...values, [key]: event.currentTarget.value }) }} />
      </label>)}
      <button type="button" data-action="review-mask-add" disabled={full || !valid || !!drag}
        onClick={() => {
          reset()
          onChange([...masks, rect])
          const target = masks.length + 1 === maskLimit ? undo.current : firstField.current
          target?.focus()
        }}>{t('reviewMaskAdd')}</button>
      <button type="button" data-action="review-mask-reset" disabled={!!drag || (!dirty && !rejected)}
        onClick={() => { reset(); firstField.current?.focus() }}>{t('reset')}</button>
    </div>
    {(invalid || rejected) && <p role="alert">{t('ocrInvalid')}</p>}
  </section>
})
