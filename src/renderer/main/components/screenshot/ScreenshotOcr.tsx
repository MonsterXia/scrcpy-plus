// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { copyText } from 'share/renderer/lib/clipboard'
import { sourcePoint, type Point } from '../../../components/annotations'
import Style from './ScreenshotOcr.module.scss'

type Area = Point & { width: number; height: number }
type Fields = Record<keyof Area, string>
type Result = Awaited<ReturnType<typeof main.recognizeScreenshot>>
  | { status: 'ready' | 'running' | 'limit' | 'loadFailed' }

function fields({ x, y, width, height }: Area): Fields {
  return { x: String(x), y: String(y), width: String(width), height: String(height) }
}

function selection(values: Fields, image: HTMLImageElement) {
  if (!Object.values(values).every(value => /^\d+$/.test(value))) return
  const x = Number(values.x), y = Number(values.y)
  const width = Number(values.width), height = Number(values.height)
  if (!width || !height || x + width > image.naturalWidth || y + height > image.naturalHeight) return
  return { x, y, width, height }
}

function rectangle(a: Point, b: Point) {
  if (a.x === b.x || a.y === b.y) return
  const x = Math.floor(Math.min(a.x, b.x)), y = Math.floor(Math.min(a.y, b.y))
  return { x, y, width: Math.ceil(Math.max(a.x, b.x)) - x, height: Math.ceil(Math.max(a.y, b.y)) - y }
}

// Render from the untouched source, never the scaled preview or its overlay.
function crop(image: HTMLImageElement, { x, y, width, height }: Area) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.drawImage(image, x, y, width, height, 0, 0, width, height)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(Error('PNG encoding failed')), 'image/png'))
}

function encode(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new window.FileReader()
    const prefix = 'data:image/png;base64,'
    reader.onload = () => typeof reader.result === 'string' && reader.result.startsWith(prefix)
      ? resolve(reader.result.slice(prefix.length)) : reject(Error('Invalid PNG'))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function unavailable() {
  const platform = window.navigator.platform
  if (platform.startsWith('Win')) return t('ocrUnavailableWindows')
  if (platform.startsWith('Mac')) return t('ocrUnavailableMac')
  return t('ocrUnsupported')
}

export default observer(function ScreenshotOcr({ source, dismiss }: { source: string; dismiss: () => void }) {
  const preview = useRef<HTMLCanvasElement>(null)
  const output = useRef<HTMLTextAreaElement>(null)
  const pointer = useRef<{ id: number; start: Point }>(undefined)
  const pending = useRef<{ id: string; sent: boolean }>(undefined)
  const [image, setImage] = useState<HTMLImageElement>()
  const [zoom, setZoom] = useState(1)
  const [values, setValues] = useState<Fields>({ x: '0', y: '0', width: '', height: '' })
  const [draft, setDraft] = useState<Area>()
  const [result, setResult] = useState<Result>({ status: 'ready' })
  const [copied, setCopied] = useState<boolean>()
  const running = result.status === 'running'
  const area = image && selection(values, image)
  const large = area && (area.width > 16384 || area.height > 16384 || area.width * area.height > 12_000_000)
  const box = draft || area

  function stop() {
    const request = pending.current
    pending.current = undefined
    if (request?.sent) void main.cancelScreenshotRecognition(request.id).catch(() => {})
  }

  useLayoutEffect(() => {
    let active = true
    const img = new Image()
    img.src = source
    void img.decode().then(() => {
      if (!active) return
      const canvas = preview.current!
      const width = img.naturalWidth, height = img.naturalHeight
      const scale = Math.min(1, 4096 / Math.max(width, height))
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      setImage(img)
      setValues(fields({ x: 0, y: 0, width, height }))
    }).catch(() => { if (active) setResult({ status: 'loadFailed' }) })
    return () => { active = false; stop() }
  }, [source])

  function change(next: Fields) {
    setValues(next)
    setResult({ status: 'ready' })
    setCopied(undefined)
  }

  function position(event: PointerEvent<HTMLCanvasElement>) {
    return sourcePoint({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(),
      { width: image!.naturalWidth, height: image!.naturalHeight }, 0)
  }

  function endDrag() {
    pointer.current = undefined
    setDraft(undefined)
  }

  async function recognize() {
    if (!image || !area || large || pointer.current || pending.current) return
    const request = { id: crypto.randomUUID(), sent: false }
    pending.current = request
    setResult({ status: 'running' })
    setCopied(undefined)
    try {
      const blob = await crop(image, area)
      if (pending.current !== request) return
      if (blob.size > 16 * 1024 * 1024) {
        setResult({ status: 'limit' })
        return
      }
      const png = await encode(blob)
      if (pending.current !== request) return
      request.sent = true
      const response = await main.recognizeScreenshot(png, request.id)
      if (pending.current === request)
        setResult(response.status === 'ok' && !response.text.trim() ? { status: 'empty' } : response)
    } catch {
      if (pending.current === request) setResult({ status: 'failed' })
    } finally {
      if (pending.current === request) pending.current = undefined
    }
  }

  const labels = { x: t('ocrLeft'), y: t('ocrTop'), width: t('ocrWidth'), height: t('ocrHeight') }
  const messages = {
    ready: '', running: t('ocrRunning'), cancelled: t('ocrCancelled'), empty: t('ocrEmpty'),
    unavailable: unavailable(), failed: t('ocrFailed'), loadFailed: t('ocrLoadFailed'), limit: t('ocrLimit'),
    ok: copied === undefined ? '' : t(copied ? 'copied' : 'ocrCopyFailed'),
  }
  const message = image && !area ? t('ocrInvalid') : large ? t('ocrLimit') : messages[result.status]

  return <Dialog title={t('ocrTitle')} size="wide" onDismiss={dismiss} footer={<DialogFooter>
    {running
      ? <button type="button" data-ocr-cancel="" onClick={() => { stop(); setResult({ status: 'cancelled' }) }}>
          {t('cancel')}
        </button>
      : <button type="button" data-ocr-start="" data-tone={result.status === 'ok' ? undefined : 'primary'}
          disabled={!area || large || !!draft} onClick={recognize}>{t('ocrStart')}</button>}
    {result.status === 'ok' && <button type="button" data-tone="primary" data-ocr-copy=""
      disabled={!result.text.trim()} onClick={async () => {
        const field = output.current
        const current = () => output.current === field && field?.value === result.text
        const ok = await copyText(result.text, current)
        if (current()) setCopied(ok)
      }}>{t('ocrCopy')}</button>}
    <button type="button" data-ocr-close="" onClick={dismiss}>{t('close')}</button>
  </DialogFooter>}>
    <div className={Style.editor} data-ocr="">
      <p>{t('ocrHint')}</p>
      <div className={Style.layout}>
        <div>
          <div className={Style.stage}>
            <div className={Style.frame} style={image ? {
              width: `min(${zoom * 100}%, ${zoom * 42 * image.naturalWidth / image.naturalHeight}vh)`,
            } : undefined}>
              <canvas data-ocr-source="" ref={preview} aria-label={t('screenshot')}
                onPointerDown={event => {
                  if (!image || running || !event.isPrimary || event.button !== 0) return
                  event.currentTarget.setPointerCapture(event.pointerId)
                  pointer.current = { id: event.pointerId, start: position(event) }
                }}
                onPointerMove={event => {
                  if (pointer.current?.id === event.pointerId) setDraft(rectangle(pointer.current.start, position(event)))
                }}
                onPointerUp={event => {
                  if (pointer.current?.id !== event.pointerId) return
                  const next = rectangle(pointer.current.start, position(event))
                  endDrag()
                  if (next) change(fields(next))
                }}
                onLostPointerCapture={endDrag} onPointerCancel={endDrag} />
              {image && box && <span style={{
                left: box.x * 100 / image.naturalWidth + '%', top: box.y * 100 / image.naturalHeight + '%',
                width: box.width * 100 / image.naturalWidth + '%', height: box.height * 100 / image.naturalHeight + '%',
              }} />}
            </div>
          </div>
          <div className={Style.tools}>
            <button type="button" data-ocr-zoom-out="" disabled={zoom <= 0.5}
              onClick={() => setZoom(zoom - 0.5)}>{t('zoomOut')}</button>
            <button type="button" data-ocr-zoom-in="" disabled={zoom >= 4}
              onClick={() => setZoom(zoom + 0.5)}>{t('zoomIn')}</button>
            <button type="button" data-ocr-reset="" disabled={!image || running}
              onClick={() => image && change(fields({ x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }))}>
              {t('ocrReset')}
            </button>
          </div>
        </div>
        <div>
          <div className={Style.fields}>
            {(Object.keys(labels) as (keyof Area)[]).map(key => <label key={key}>
              {labels[key]}
              <input type="number" step={1} min={key === 'x' || key === 'y' ? 0 : 1} data-ocr-field={key}
                disabled={!image || running} value={values[key]}
                onChange={event => change({ ...values, [key]: event.currentTarget.value })} />
            </label>)}
          </div>
          <p role="status" data-ocr-status={result.status}>{message}</p>
          {result.status === 'ok' && <label>
            {t('ocrResult')}
            <textarea data-ocr-text="" ref={output} rows={7} spellCheck={false} autoComplete="off" value={result.text}
              onChange={event => { setCopied(undefined); setResult({ status: 'ok', text: event.currentTarget.value }) }} />
          </label>}
        </div>
      </div>
    </div>
  </Dialog>
})
