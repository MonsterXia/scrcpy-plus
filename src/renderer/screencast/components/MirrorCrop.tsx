// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { displayCrop, selection, validRegion, zoomIn, type Region } from '../lib/crop'
import { frameRect } from '../lib/pointerPosition'
import Status from '../../components/MirrorStatus.module.scss'
import Toolbar from './Toolbar.module.scss'
import Style from './MirrorCrop.module.scss'

function geometry(canvas: HTMLCanvasElement) {
  return [canvas.width, canvas.height, canvas.dataset.cropRotation, canvas.dataset.cropDisplay].join('/')
}

function available(canvas: HTMLCanvasElement) {
  return canvas.isConnected && canvas.width > 0 && canvas.height > 0 && canvas.dataset.cropDisplay !== '' &&
    (canvas.dataset.unavailable === undefined ||
      (canvas.dataset.unavailable === 'false' && canvas.dataset.cropRotation !== undefined)) &&
    !canvas.closest('[data-failed="true"], [data-loading="true"]')
}

interface View {
  canvas: HTMLCanvasElement
  geometry: string
  region?: Region
  changed?: boolean
}

// The editor owns no stream and never replaces the input surface. A retained
// view belongs only to the document, frame dimensions and orientation it saw.
export default observer(function MirrorCrop({ onCollapse }: { onCollapse?: () => void }) {
  const [view, setView] = useState<View>()
  const [editing, setEditing] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const canvas = view?.canvas
  const open = () => {
    const source = document.querySelector<HTMLCanvasElement>('#app canvas:not([data-crop-preview])')
    if (!source || !available(source) || !CSS.supports('object-view-box', 'inset(1%)')) {
      setUnavailable(true)
      return
    }
    setUnavailable(false)
    onCollapse?.()
    source.dataset.cropEditing = ''
    setView({ canvas: source, geometry: geometry(source), region: view?.canvas === source ? view.region : undefined,
      changed: view?.changed })
    setEditing(true)
  }
  const cancel = () => {
    setEditing(false)
    if (canvas) delete canvas.dataset.cropEditing
    if (!view?.region && !view?.changed) setView(undefined)
  }
  const finish = (region?: Region) => {
    if (!view || !canvas || !available(canvas) || geometry(canvas) !== view.geometry) return
    const full = !region || (region.width === canvas.width && region.height === canvas.height)
    displayCrop(canvas, full ? undefined : region)
    delete canvas.dataset.cropEditing
    setView(full ? undefined : { canvas, geometry: view.geometry, region })
    setEditing(false)
  }
  useLayoutEffect(() => {
    if (!canvas) return
    return () => {
      delete canvas.dataset.cropEditing
      displayCrop(canvas)
    }
  }, [canvas])
  useLayoutEffect(() => {
    if (!canvas || !view?.region) return
    // Chromium can paint the rest of the backing frame into a contain
    // letterbox. Clip the pixels to the same rectangle used by hit testing.
    const clip = () => {
      const frame = frameRect(canvas)
      if (!frame) return
      const box = canvas.getBoundingClientRect()
      const x = Math.max(0, frame.left - box.left)
      const y = Math.max(0, frame.top - box.top)
      canvas.style.clipPath = `inset(${y}px ${x}px)`
    }
    clip()
    const resize = new ResizeObserver(clip)
    resize.observe(canvas)
    return () => {
      resize.disconnect()
      canvas.style.removeProperty('clip-path')
    }
  }, [canvas, view?.region])
  useLayoutEffect(() => {
    if (!view || !canvas) return
    const observer = new MutationObserver(() => {
      if (!canvas.isConnected) { setEditing(false); setView(undefined); return }
      if (!available(canvas) || geometry(canvas) !== view.geometry || canvas.dataset.crop === '') {
        displayCrop(canvas)
        delete canvas.dataset.cropEditing
        setEditing(false)
        if (!view.changed || editing || view.geometry !== geometry(canvas))
          setView({ canvas, geometry: geometry(canvas), changed: true })
      } else if (editing && document.getElementById('app')?.inert) {
        delete canvas.dataset.cropEditing
        setEditing(false)
      }
    })
    observer.observe(document.getElementById('app')!, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['width', 'height', 'data-crop-rotation', 'data-crop-display', 'data-unavailable',
        'data-loading', 'data-failed', 'inert'],
    })
    return () => observer.disconnect()
  }, [view, canvas, editing])
  return <>
    <button type="button" data-crop-edit="" className={Toolbar.enterBorderless}
      title={t('mirrorCropPrivacy')} onClick={open}>{t('mirrorCropEdit')}</button>
    {unavailable && <span role="alert">{t('mirrorCropUnavailable')}</span>}
    {canvas?.parentElement && (view?.region || view?.changed) && createPortal(
      <button type="button" className={Style.status} title={t('mirrorCropPrivacy')}
        data-crop-status="" aria-live="polite" onClick={open}>
        {t(view.changed ? 'mirrorCropChanged' : 'mirrorCropActive')}
      </button>, canvas.parentElement)}
    {editing && view && createPortal(<div className={Status.theme}>
      <Editor view={view} finish={finish} cancel={cancel} />
    </div>, document.body)}
  </>
})

const fields = ['left', 'top', 'width', 'height'] as const
const Editor = observer(function Editor({ view, finish, cancel }: {
  view: View; finish(region?: Region): void; cancel(): void
}) {
  const { canvas } = view
  const names = { left: t('mirrorCropLeft'), top: t('mirrorCropTop'), width: t('mirrorCropWidth'), height: t('mirrorCropHeight') }
  const preview = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ start: { left: number; top: number }; id: number; previous: Region } | undefined>(undefined)
  const { width, height } = canvas
  const [region, setRegion] = useState<Region>(() => view.region ?? { left: 0, top: 0, width, height })
  const valid = validRegion(canvas, region)
  useLayoutEffect(() => {
    const snapshot = preview.current!
    snapshot.getContext('2d')?.drawImage(canvas, 0, 0)
    const block = (event: DragEvent) => { event.preventDefault(); event.stopPropagation() }
    window.addEventListener('drop', block, true)
    return () => {
      window.removeEventListener('drop', block, true)
      snapshot.width = snapshot.height = 0
    }
  }, [canvas])
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      left: Math.max(0, Math.min(width, Math.round((event.clientX - rect.left) / rect.width * width))),
      top: Math.max(0, Math.min(height, Math.round((event.clientY - rect.top) / rect.height * height))),
    }
  }
  const stop = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return
    const next = selection(drag.current.start, at(event))
    setRegion(event.type === 'pointerup' && validRegion(canvas, next) ? next : drag.current.previous)
    drag.current = undefined
  }
  return <Dialog title={t('mirrorCropEdit')} closeLabel={t('close')} onDismiss={cancel}
    restoreFocus={() => (document.querySelector<HTMLElement>('[data-crop-status]') ??
      document.querySelector<HTMLElement>('button[aria-controls$="-tools"], [data-crop-edit]:not([inert] *)'))?.focus()}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" data-crop-apply="" disabled={!valid}
        onClick={() => finish(region)}>{t('mirrorCropApply')}</button>
      <button type="button" data-crop-cancel="" onClick={cancel}>{t('cancel')}</button>
    </DialogFooter>}>
    <div className={Style.editor}>
      <p data-crop-privacy="">{t('mirrorCropPrivacy')}</p>
      <div className={Style.stage} data-crop-stage="" style={{ aspectRatio: width / height,
        width: 'min(100%, ' + 32 * width / height + 'vh)' }}
        onPointerDown={event => {
          if (drag.current || !event.isPrimary || event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { id: event.pointerId, start: at(event), previous: region }
        }}
        onPointerMove={event => {
          if (drag.current?.id === event.pointerId) setRegion(selection(drag.current.start, at(event)))
        }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
        <canvas ref={preview} data-crop-preview="" width={width} height={height} />
        {valid && <div style={{ top: region.top / height * 100 + '%', left: region.left / width * 100 + '%',
          width: region.width / width * 100 + '%', height: region.height / height * 100 + '%' }} />}
      </div>
      <span>{t('mirrorCropHint', { width, height })}</span>
      <div className={Style.fields}>{fields.map(field => <label key={field}>{names[field]}
        <input type="number" data-crop-field={field} value={Number.isNaN(region[field]) ? '' : region[field]}
          min={field === 'top' || field === 'left' ? 0 : 1} step={1}
          max={field === 'top' || field === 'height' ? height : width}
          onChange={event => setRegion({ ...region, [field]: event.currentTarget.valueAsNumber })} />
      </label>)}</div>
      {!valid && <span role="alert">{t('mirrorCropBounds')}</span>}
      <div className={Style.actions}>
        <button type="button" data-crop-zoom="" disabled={!valid || region.width === 1 && region.height === 1}
          onClick={() => setRegion(zoomIn(region))}>{t('mirrorCropZoom')}</button>
        <button type="button" data-crop-reset="" onClick={() => finish()}>{t('mirrorCropReset')}</button>
      </div>
    </div>
  </Dialog>
})
