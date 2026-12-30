// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import type { MirrorDisplay } from 'common/types'
import { bindingProblem, mappingLimit, type TouchBinding } from 'common/mappedKeys'
import Style from './MappedKeys.module.scss'

const codes = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map(char => (/\d/.test(char) ? 'Digit' : 'Key') + char)
const percent = (value: number) => Math.round(value * 1000) / 10

interface Props {
  app: string
  display: MirrorDisplay
  canvas: HTMLCanvasElement
  bindings: TouchBinding[]
  ios: boolean
  busy: boolean
  error?: string
  enable(rows: TouchBinding[]): void
  restore(): void
  cancel(): void
}

export default observer(function MappedKeysEditor({ app, display, canvas, bindings, ios,
  busy, error, enable, restore, cancel }: Props) {
  const preview = useRef<HTMLCanvasElement>(null)
  const [rows, setRows] = useState(bindings)
  const [index, select] = useState(0)
  const selected = rows[index]
  const change = (patch: Partial<TouchBinding>) => {
    setRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  }
  const issue = bindingProblem(rows)
  const alert = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    alert.current?.scrollIntoView({ block: 'nearest' })
  }, [issue, error])
  useLayoutEffect(() => {
    const image = preview.current!
    image.width = canvas.width
    image.height = canvas.height
    image.getContext('2d')?.drawImage(canvas, 0, 0)
    const block = (event: DragEvent) => { event.preventDefault(); event.stopPropagation() }
    window.addEventListener('drop', block, true)
    return () => {
      window.removeEventListener('drop', block, true)
      image.width = image.height = 0
    }
  }, [canvas])

  const aspect = display.width / display.height
  return <Dialog title={t('mirrorMappingEdit')} closeLabel={t('close')} onDismiss={cancel}
    restoreFocus={restore} footer={<DialogFooter>
      <button type="button" data-tone="primary" data-mapping-enable="" disabled={busy || !!issue}
        onClick={() => enable(rows)}>{t(busy ? 'mirrorMappingCheck' : 'mirrorMappingEnable')}</button>
      <button type="button" data-mapping-cancel="" onClick={cancel}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.editor}>
      <div className={Style.target}><bdi>{app}</bdi>
        <span>{t(aspect > 1 ? 'mirrorMappingLandscape' : 'mirrorMappingPortrait')} · {display.rotation}°</span>
      </div>
      <p>{t('mirrorMappingHint')}</p>
      <div data-mapping-stage="" className={Style.stage}
        style={{ aspectRatio: aspect, width: 'min(100%, ' + 33 * aspect + 'vh)' }}
        onPointerDown={event => {
          if (busy || !event.isPrimary || event.button !== 0) return
          event.preventDefault()
          const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
          change({ x: percent((event.clientX - left) / width) / 100, y: percent((event.clientY - top) / height) / 100 })
        }}>
        <canvas ref={preview} data-mapping-preview="" />
        {rows.map(({ code, x, y }, i) => [x, y].every(Number.isFinite) &&
          <span key={i} data-selected={index === i} style={{ left: percent(x) + '%', top: percent(y) + '%' }}>
            {code.slice(-1)}
          </span>)}
      </div>
      <div className={Style.keys}>
        {rows.map(({ code }, i) => <button type="button" key={i} aria-pressed={index === i}
          disabled={busy} onClick={() => select(i)}>{code.slice(-1)}</button>)}
        <button type="button" data-mapping-add="" disabled={busy || rows.length >= mappingLimit}
          onClick={() => {
            const code = codes.find(code => !rows.some(row => row.code === code))!
            setRows([...rows, { code, x: .5, y: .5 }])
            select(rows.length)
          }}>{t('mirrorMappingAdd')}</button>
      </div>
      <div className={Style.fields}>
        <label>{t('mirrorMappingKey')}
          <select data-mapping-code="" value={selected.code} disabled={busy}
            onChange={event => change({ code: event.target.value })}>
            {codes.map(code => <option key={code} value={code}>{code.slice(-1)}</option>)}
          </select>
        </label>
        {(['x', 'y'] as const).map(axis => <label key={axis}>
          {t(axis === 'x' ? 'mirrorMappingX' : 'mirrorMappingY')}
          <input type="number" inputMode="decimal" min={0} max={100} step={.1} data-mapping-axis={axis}
            disabled={busy} value={Number.isFinite(selected[axis]) ? percent(selected[axis]) : ''}
            onChange={event => change({ [axis]: event.target.valueAsNumber / 100 })} />
        </label>)}
        <button type="button" data-mapping-remove="" disabled={busy || rows.length < 2}
          onClick={() => { setRows(rows.filter((_, i) => i !== index)); select(Math.max(0, index - 1)) }}>
          {t('mirrorMappingRemove')}
        </button>
      </div>
      {(issue || error) && <p ref={alert} role="alert">{issue ? t(issue === 'duplicate' ? 'mirrorMappingConflict' : 'mirrorMappingBounds') : error}</p>}
      <p className={Style.hint}>{t(ios ? 'mirrorMappingIos' : 'mirrorMappingScope')}</p>
    </div>
  </Dialog>
})
