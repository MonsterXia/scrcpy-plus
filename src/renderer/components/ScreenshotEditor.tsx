// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { paint, rotatedSize, sourcePoint, unrotate, type Mark, type Point, type Tool } from './annotations'
import Style from './ScreenshotEditor.module.scss'

interface Props {
  source: string
  dismiss: () => void
  apply?: (png: string) => void
  requireMask?: boolean
}

export default observer(function ScreenshotEditor({ source, dismiss, apply, requireMask }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pending = useRef<string>(undefined)
  const pointer = useRef<number>(undefined)
  const [image, setImage] = useState<HTMLImageElement>()
  const [tool, setTool] = useState<Tool>('mask')
  const [turn, rotate] = useState(0)
  const [zoom, scale] = useState(1)
  const [text, setText] = useState('')
  const [marks, setMarks] = useState<Mark[]>([])
  const [draft, setDraft] = useState<Mark>()
  const [cursor, setCursor] = useState<Point>()
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const tools = { mask: t('markMask'), arrow: t('markArrow'), box: t('markBox'), text: t('markText') }

  useEffect(() => {
    let active = true
    const img = new Image()
    img.onload = () => { if (active) setImage(img) }
    img.onerror = () => { if (active) setFailed(true) }
    img.src = source
    return () => {
      active = false
      if (pending.current) {
        void main.cancelIosWdaSnapshot(pending.current).catch(() => {})
        pending.current = undefined
      }
    }
  }, [source])

  const size = { width: image?.naturalWidth || 1, height: image?.naturalHeight || 1 }
  const view = rotatedSize(size, turn)
  useLayoutEffect(() => {
    if (!image || !canvas.current) return
    const node = canvas.current
    paint(node, image, draft ? [...marks, draft] : marks, turn)
    if (cursor) {
      const ctx = node.getContext('2d')!
      ctx.save()
      ctx.lineWidth = Math.max(2, node.width / 300)
      ctx.strokeStyle = '#00baff'
      const r = ctx.lineWidth * 3
      ctx.strokeRect(cursor.x - r, cursor.y - r, r * 2, r * 2)
      ctx.restore()
    }
  }, [image, marks, draft, turn, cursor])

  useLayoutEffect(() => {
    const node = canvas.current
    const stage = node?.parentElement
    if (!cursor || !node || !stage) return
    const view = node.getBoundingClientRect()
    const bounds = stage.getBoundingClientRect()
    const x = view.left + cursor.x * view.width / node.width
    const y = view.top + cursor.y * view.height / node.height
    const shift = (value: number, min: number, max: number) =>
      Math.min(0, value - min - 10) + Math.max(0, value - max + 10)
    stage.scrollBy(shift(x, bounds.left, bounds.right), shift(y, bounds.top, bounds.bottom))
  }, [cursor, zoom])

  function cancelDraft() {
    pointer.current = undefined
    setCursor(undefined)
    setDraft(undefined)
  }
  function commit(mark: Mark) {
    if (mark.tool === 'text' ? mark.text?.trim() :
      mark.tool === 'arrow' ? mark.from.x !== mark.to.x || mark.from.y !== mark.to.y :
        mark.from.x !== mark.to.x && mark.from.y !== mark.to.y)
      setMarks(previous => [...previous, mark])
    setDraft(undefined)
  }
  function start(point: Point) {
    const mark = { tool, turn, from: point, to: point, text: tool === 'text' ? text : undefined }
    if (tool === 'text') commit(mark)
    else setDraft(mark)
  }
  function position(event: PointerEvent<HTMLCanvasElement>) {
    return sourcePoint({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(), size, turn)
  }
  const ready = requireMask ? marks.some(mark => mark.tool === 'mask') : marks.length > 0
  async function save() {
    if (!image || !ready || pending.current || draft) return
    setFailed(false)
    const id = crypto.randomUUID()
    pending.current = id
    setSaving(true)
    try {
      // Encode a clean surface. Cursor, undo stack and original image are never serialized.
      const flat = document.createElement('canvas')
      paint(flat, image, marks, turn)
      const png = flat.toDataURL('image/png')
      if (!png.startsWith('data:image/png;base64,')) throw Error('PNG unavailable')
      if (apply) {
        apply(png)
        return
      }
      const saved = await main.saveIosWdaScreenshot(png.split(',')[1], id, 'annotated')
      if (saved && pending.current === id) dismiss()
    } catch {
      if (pending.current === id) setFailed(true)
    } finally {
      if (pending.current === id) {
        pending.current = undefined
        setSaving(false)
      }
    }
  }

  return <Dialog title={t('markTitle')} size="wide" onDismiss={saving ? undefined : dismiss}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" disabled={!ready || !!draft || saving} onClick={save}>
        {t(apply ? 'markApply' : 'markSave')}
      </button>
      <button type="button" disabled={saving} onClick={dismiss}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.editor} data-annotation-editor="">
      <p>{t('markHint')}</p>
      {requireMask && <p>{t('flowIssueMask')}</p>}
      <div className={Style.tools}>
        {(Object.keys(tools) as Tool[]).map(key =>
          <button key={key} type="button" disabled={saving} aria-pressed={tool === key}
            onClick={() => { cancelDraft(); setTool(key) }}>{tools[key]}</button>)}
        <button type="button" disabled={saving || (!marks.length && !draft)}
          onClick={() => { if (!draft) setMarks(marks.slice(0, -1)); cancelDraft() }}>{t('markUndo')}</button>
        <button type="button" disabled={saving} onClick={() => { cancelDraft(); rotate((turn + 1) % 4) }}>{t('rotateRight')}</button>
        <button type="button" disabled={saving || zoom <= 0.5} onClick={() => scale(zoom - 0.5)}>{t('zoomOut')}</button>
        <button type="button" disabled={saving || zoom >= 4} onClick={() => scale(zoom + 0.5)}>{t('zoomIn')}</button>
        {tool === 'text' && <input aria-label={t('markText')} placeholder={t('markTextHint')} value={text}
          maxLength={120} onChange={event => setText(event.currentTarget.value)} />}
      </div>
      {failed && <p role="alert">{t('markFailed')}</p>}
      <div className={Style.stage}>
        {image && <canvas ref={canvas} tabIndex={0} aria-label={t('markCanvas')}
          style={{ width: `min(${zoom * 100}%, ${zoom * 44 * view.width / view.height}vh)` }}
          onPointerDown={e => {
            if (saving || !e.isPrimary || e.button !== 0) return
            cancelDraft()
            e.currentTarget.focus()
            if (tool !== 'text') {
              pointer.current = e.pointerId
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            start(position(e))
          }}
          onPointerMove={e => {
            if (pointer.current === e.pointerId && draft) setDraft({ ...draft, to: position(e) })
          }}
          onPointerUp={e => {
            if (pointer.current !== e.pointerId || !draft) return
            pointer.current = undefined
            commit({ ...draft, to: position(e) })
          }}
          onLostPointerCapture={e => { if (pointer.current === e.pointerId) cancelDraft() }}
          onPointerCancel={cancelDraft}
          onKeyDown={e => {
            if (saving || pointer.current !== undefined) return
            const step = e.shiftKey ? 1 : Math.max(2, Math.round(Math.min(view.width, view.height) / 25))
            const point = cursor ?? { x: view.width / 2, y: view.height / 2 }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              if (draft) commit(draft)
              else start(unrotate(point, size, turn))
              setCursor(point)
              return
            }
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            const x = point.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0)
            const y = point.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0)
            const next = { x: Math.max(0, Math.min(x, view.width)), y: Math.max(0, Math.min(y, view.height)) }
            setCursor(next)
            if (draft) setDraft({ ...draft, to: unrotate(next, size, turn) })
          }} />}
      </div>
    </div>
  </Dialog>
})
