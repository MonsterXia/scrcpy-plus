// SPDX-License-Identifier: MIT
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { anchorIssue } from 'common/automation/visualLabels'
import {
  regionLimit, regionNameLimit, validRegionName, validThreshold, type BaselineImage, type CriticalRegion, type IgnoreRegion,
} from 'common/automation/checkpointBaseline'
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
  const { width, height, anchors } = saved.info
  const [ignored, setIgnored] = useState(saved.info.regions ?? [])
  const [critical, setCritical] = useState(saved.info.critical ?? [])
  const [required, setRequired] = useState(false)
  const regions = required ? critical : ignored
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<IgnoreRegion>()
  const [input, setInput] = useState<{ key: Field; value: string }>()
  const [writing, setWriting] = useState(false)
  const [failed, setFailed] = useState(false)
  const start = useRef<(Point & { id: number }) | undefined>(undefined)
  const addButton = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLSelectElement>(null)
  const current = regions[index]
  const rule = required && critical[index]
  const invalidIndex = critical.findIndex(r => !validRegionName(r.name) || !validThreshold(r.threshold))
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
    if (required) setCritical([...critical, {
      ...region, name: t('regionName', { number: critical.length + 1 }), threshold: '0',
    }])
    else setIgnored([...ignored, region])
    if (regions.length + 1 === regionLimit) picker.current?.focus()
  }

  function update(patch: Partial<CriticalRegion>) {
    if (required) setCritical(critical.map((r, i) => i === index ? { ...r, ...patch } : r))
    else setIgnored(ignored.map((r, i) => i === index ? { ...r, ...patch } : r))
  }

  function bind(control: string) {
    if (!rule) return
    const box = anchors?.[control]
    if (box && typeof box !== 'string') update({ ...box, control })
    else if (!control) {
      const fixed = { ...rule }
      delete fixed.control
      setCritical(critical.map((r, i) => i === index ? fixed : r))
    }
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
        disabled={!!(rule && rule.control)}
        value={input?.key === key ? input.value : current[key]}
        onChange={event => setInput({ key, value: event.target.value })}
        onBlur={event => {
          setInput(undefined)
          const value = event.target.valueAsNumber
          if (!Number.isFinite(value)) return
          const next = { ...current, [key]: Math.min(max, Math.max(min, Math.round(value))) }
          next.width = Math.min(next.width, width - next.x)
          next.height = Math.min(next.height, height - next.y)
          update(next)
        }} />
    </label>
  }

  async function apply() {
    setWriting(true)
    setFailed(false)
    try {
      const { baseline } = await main.phoneWorkflow({
        command: 'baseline-regions', id: saved.id, revision: saved.revision, regions: ignored, critical,
      })
      if (!baseline) throw Error()
      applied(baseline)
    } catch {
      setFailed(true)
      setWriting(false)
    }
  }

  function overlay(area: IgnoreRegion, key: string, isCritical: boolean, selected: boolean) {
    return <span key={key} aria-hidden="true" data-critical={isCritical} data-selected={selected}
      style={{ left: area.x / width * 100 + '%', top: area.y / height * 100 + '%',
        width: area.width / width * 100 + '%', height: area.height / height * 100 + '%' }} />
  }

  return <Dialog size="wide" title={t('regionTitle', { ignored: ignored.length, critical: critical.length })}
    onDismiss={writing ? undefined : close} closeLabel={t('close')}
    footer={<DialogFooter>
      <button type="button" data-action="region-apply" data-tone="primary" disabled={writing || invalidIndex >= 0}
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
          {ignored.map((area, i) => overlay(area, 'i' + i, false, !draft && !required && i === index))}
          {critical.map((area, i) => overlay(area, 'c' + i, true, !draft && required && i === index))}
          {draft && overlay(draft, 'draft', required, true)}
        </div>
      </div>
      <div className={Style.controls}>
        <label>{t('regionKind')}
          <select data-flow="region-kind" value={required ? 'critical' : 'ignore'} onChange={event => {
            cancelDrag()
            setRequired(event.target.value === 'critical')
            setIndex(0)
          }}>
            <option value="ignore">{t('regionIgnore')}</option>
            <option value="critical">{t('regionCritical')}</option>
          </select>
        </label>
        <p>{t('regionHelp')}</p>
        {!!current && <>
          <select ref={picker} data-flow="region-picker" aria-label={t('regionPicker')} value={index}
            onChange={event => setIndex(Number(event.target.value))}>
            {regions.map((_, i) => <option key={i} value={i}>
              {required ? (i + 1) + ' · ' + critical[i].name : t('regionName', { number: i + 1 })}
            </option>)}
          </select>
          {rule && <div className={Style.fields}>
            <label>{t('regionLabel')}
              <input data-region="name" value={rule.name} maxLength={regionNameLimit}
                aria-invalid={!validRegionName(rule.name)} onChange={event => update({ name: event.target.value })} />
            </label>
            <label>{t('visualLimit')}
              <input data-region="threshold" type="number" min="0" max="100" step="0.01"
                value={rule.threshold} aria-invalid={!validThreshold(rule.threshold)}
                onChange={event => update({ threshold: event.target.value })} />
            </label>
          </div>}
          {rule && (anchors && Object.keys(anchors).length ? <>
            <label>{t('anchorFollow')}
              <select data-flow="anchor-select" value={rule.control ?? ''} onChange={event => bind(event.target.value)}>
                <option value="">{t('anchorFixed')}</option>
                {Object.entries(anchors).map(([key, value]) =>
                  <option key={key} value={key} disabled={typeof value === 'string'}>
                    {key}{typeof value === 'string' && ' · ' + anchorIssue(value)}
                  </option>)}
              </select>
            </label>
            <p>{t('anchorHelp')}</p>
          </> : <p>{t('anchorNone')}</p>)}
          <div className={Style.fields}>{field('x')}{field('y')}{field('width')}{field('height')}</div>
        </>}
        <div className={Style.actions}>
          <button type="button" ref={addButton} data-action="region-add" disabled={full}
            onClick={() => add({ x: 0, y: 0, width: Math.ceil(width / 4), height: Math.ceil(height / 8) })}>
            {t('regionAdd')}
          </button>
          {current && <button type="button" data-action="region-delete" onClick={() => {
            if (required) setCritical(critical.filter((_, i) => i !== index))
            else setIgnored(ignored.filter((_, i) => i !== index))
            setIndex(Math.max(0, index - 1))
            if (regions.length === 1) addButton.current?.focus()
          }}>{t('regionDelete')}</button>}
        </div>
        {invalidIndex >= 0 && <p role="alert">{t('regionInvalid', { number: invalidIndex + 1 })}</p>}
        <p>{t('regionPrivacy')}</p>
        {full && <p role="status">{t('regionLimit', { count: regionLimit })}</p>}
        {failed && <p role="alert">{t('regionError')}</p>}
      </div>
    </div>
  </Dialog>
})
