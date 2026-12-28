// SPDX-License-Identifier: MIT
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { regionLimit, type BaselineImage, type IgnoreRegion } from 'common/automation/checkpointBaseline'
import Style from './RegionEditor.module.scss'

type Field = keyof IgnoreRegion
type Point = { x: number; y: number }

function rectangle(a: Point, b: Point): IgnoreRegion {
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y),
  }
}

const labels = {
  x: () => t('regionX'), y: () => t('regionY'),
  width: () => t('regionWidth'), height: () => t('regionHeight'),
}

interface Props {
  saved: BaselineImage
  children: ReactNode
  close: () => void
  applied: (value: BaselineImage) => void
}

export const RegionEditor = observer(function RegionEditor({ saved, children, close, applied }: Props) {
  const { width, height } = saved.info
  const [regions, setRegions] = useState(saved.info.regions ?? [])
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<IgnoreRegion>()
  const [input, setInput] = useState<{ key: Field; value: string }>()
  const [writing, setWriting] = useState(false)
  const [failed, setFailed] = useState(false)
  const start = useRef<(Point & { id: number }) | undefined>(undefined)
  const addButton = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLSelectElement>(null)
  const current = regions[index]
  const full = regions.length >= regionLimit

  function point(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(width, Math.round((event.clientX - box.left) * width / box.width))),
      y: Math.max(0, Math.min(height, Math.round((event.clientY - box.top) * height / box.height))),
    }
  }

  function add(region: IgnoreRegion) {
    if (full || !region.width || !region.height) return
    setIndex(regions.length)
    setRegions([...regions, region])
    if (regions.length + 1 === regionLimit) picker.current?.focus()
  }

  function cancelDrag() {
    start.current = undefined
    setDraft(undefined)
  }

  function field(key: Field) {
    const min = key === 'x' || key === 'y' ? 0 : 1
    const max = { x: width - 1, y: height - 1, width: width - current.x, height: height - current.y }[key]
    return <label>{labels[key]()}
      <input type="number" data-region={key} min={min} max={max} step={1}
        value={input?.key === key ? input.value : current[key]}
        onChange={event => setInput({ key, value: event.target.value })}
        onBlur={event => {
          setInput(undefined)
          const value = event.target.valueAsNumber
          if (!Number.isFinite(value)) return
          const next = { ...current, [key]: Math.min(max, Math.max(min, Math.round(value))) }
          next.width = Math.min(next.width, width - next.x)
          next.height = Math.min(next.height, height - next.y)
          setRegions(regions.map((item, i) => i === index ? next : item))
        }} />
    </label>
  }

  async function apply() {
    setWriting(true)
    setFailed(false)
    try {
      const { baseline } = await main.phoneWorkflow({
        command: 'baseline-regions', id: saved.id, revision: saved.revision, regions,
      })
      if (!baseline) throw Error()
      applied(baseline)
    } catch {
      setFailed(true)
      setWriting(false)
    }
  }

  return <Dialog size="wide" title={t('regionTitle', { count: regions.length })}
    onDismiss={writing ? undefined : close} closeLabel={t('close')}
    footer={<DialogFooter>
      <button type="button" data-action="region-apply" data-tone="primary" disabled={writing}
        onClick={() => void apply()}>{t('regionApply')}</button>
      <button type="button" data-action="region-cancel" disabled={writing} onClick={close}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.editor} data-flow="region-editor" inert={writing}>
      <div className={Style.preview}>
        <div className={Style.board} data-flow="region-board"
          style={{ aspectRatio: width / height, width: 'min(100%, ' + width / height + ' * clamp(176px, 100vh - 245px, 520px))' }}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0 || full) return
            event.currentTarget.setPointerCapture(event.pointerId)
            start.current = { ...point(event), id: event.pointerId }
          }}
          onPointerMove={event => {
            if (start.current?.id === event.pointerId) setDraft(rectangle(start.current, point(event)))
          }}
          onPointerUp={event => {
            if (start.current?.id !== event.pointerId) return
            add(rectangle(start.current, point(event)))
            cancelDrag()
          }}
          onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
          {children}
          {(draft ? [...regions, draft] : regions).map((area, i) =>
            <span key={i} aria-hidden="true" data-selected={draft ? i === regions.length : i === index}
              style={{ left: area.x / width * 100 + '%', top: area.y / height * 100 + '%',
                width: area.width / width * 100 + '%', height: area.height / height * 100 + '%' }} />)}
        </div>
      </div>
      <div className={Style.controls}>
        <p>{t('regionHelp')}</p>
        <p>{t('regionPrivacy')}</p>
        {!!current && <>
          <select ref={picker} data-flow="region-picker" aria-label={t('regionPicker')} value={index}
            onChange={event => setIndex(Number(event.target.value))}>
            {regions.map((_, i) => <option key={i} value={i}>{t('regionName', { number: i + 1 })}</option>)}
          </select>
          <div className={Style.fields}>{field('x')}{field('y')}{field('width')}{field('height')}</div>
        </>}
        <div className={Style.actions}>
          <button type="button" ref={addButton} data-action="region-add" disabled={full}
            onClick={() => add({ x: 0, y: 0, width: Math.ceil(width / 4), height: Math.ceil(height / 8) })}>
            {t('regionAdd')}
          </button>
          {current && <button type="button" data-action="region-delete" onClick={() => {
            setRegions(regions.filter((_, i) => i !== index))
            setIndex(Math.max(0, index - 1))
            if (regions.length === 1) addButton.current?.focus()
          }}>{t('regionDelete')}</button>}
        </div>
        {full && <p role="status">{t('regionLimit', { count: regionLimit })}</p>}
        {failed && <p role="alert">{t('regionError')}</p>}
      </div>
    </div>
  </Dialog>
})
