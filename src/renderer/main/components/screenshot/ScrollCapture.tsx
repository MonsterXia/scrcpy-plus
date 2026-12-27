// SPDX-License-Identifier: MIT
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { ITarget } from 'common/types'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { estimateOverlap, planStitch } from './stitch'
import Style from './ScrollCapture.module.scss'

type Target = { key: string; platform: ITarget['platform']; connection: number }
type Frame = { id: string; pixels: ImageData; thumbnail: string; rotation?: number }
type Failure = 'scrollRotated' | 'scrollReadFailed' | 'scrollLimit' | 'scrollFailed'

// Bound retained RGBA and the final canvas independently. The existing
// screenshot writer also validates dimensions and encoded bytes.
const maxPixels = 40_000_000
const maxSide = 16384

function pin(device: ITarget | null): Target | undefined {
  if (!device || device.state !== 'ready' || device.ambiguousIdentity) return
  const connection = device.platform === 'android' ? device.androidAttachment : device.connectionGeneration
  if (connection === undefined || !Number.isSafeInteger(connection)) return
  return { key: device.key, platform: device.platform, connection }
}

// Keep this owner outside the device-keyed panels so losing the device can
// unmount the capture immediately while leaving a reason on screen.
export default observer(function ScrollCapture({ device, active, className }: {
  device: ITarget | null; active: boolean; className: string
}) {
  const [session, open] = useState<Target | 'changed'>()
  const current = active ? pin(device) : undefined
  const changed = session && (session === 'changed' || !current || current.key !== session.key ||
    current.platform !== session.platform || current.connection !== session.connection)
  useLayoutEffect(() => { if (changed) open('changed') }, [changed])
  const dismiss = () => open(undefined)

  return <>
    {active && <button type="button" className={className} data-action="scroll-capture"
      disabled={!current} title={current ? t('scrollCapture') : t('scrollUnavailable')}
      onClick={() => open(current)}>{t('scrollCapture')}</button>}
    {changed ? <Dialog title={t('scrollCapture')} onDismiss={dismiss} footer={<DialogFooter>
      <button type="button" onClick={dismiss}>{t('close')}</button>
    </DialogFooter>}><p role="alert">{t('scrollChanged')}</p></Dialog>
      : session && session !== 'changed' && <Series target={session} dismiss={dismiss} />}
  </>
})

async function readImage({ key, platform, connection }: Target, id: string) {
  const ios = platform === 'ios' ? await main.iosWdaSnapshot(key, 'screenshot', id, connection) : undefined
  const encoded = ios ? ios.png : await main.screencap(key, connection)
  const image = new Image()
  image.src = 'data:image/' + (platform === 'harmony' ? 'jpeg' : 'png') + ';base64,' + encoded
  await image.decode()
  return { image, rotation: ios?.rotation }
}

function decodeFrame(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const scale = Math.min(1, 156 / canvas.width, 200 / canvas.height)
  canvas.width = Math.max(1, Math.round(canvas.width * scale))
  canvas.height = Math.max(1, Math.round(canvas.height * scale))
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { pixels, thumbnail: canvas.toDataURL() }
}

function pixelCount(value: string) {
  return /^\d+$/.test(value) ? Number(value) : NaN
}

const Series = observer(function Series({ target, dismiss }: { target: Target; dismiss: () => void }) {
  const [frames, setFrames] = useState<Frame[]>([])
  const [bars, setBars] = useState({ top: '0', bottom: '0' })
  const [manual, setManual] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'capture' | 'save'>()
  const [failure, fail] = useState<Failure>()
  const [actual, setActual] = useState(false)
  const pending = useRef<string>(undefined)
  const preview = useRef<HTMLCanvasElement>(null)
  const { width = 0, height = 0 } = frames[0]?.pixels ?? {}
  const top = pixelCount(bars.top), bottom = pixelCount(bars.bottom)
  const content = height - top - bottom
  const cropValid = content > 0
  const pairs = useMemo(() => frames.slice(1).map((frame, i) => ({
    key: frames[i].id + '/' + frame.id,
    estimate: cropValid ? estimateOverlap(frames[i].pixels, frame.pixels, top, bottom) : null,
  })), [frames, top, bottom, cropValid])
  const values = pairs.map(({ key, estimate }) => manual[key] ?? estimate?.toString() ?? '')
  const overlaps = values.map(pixelCount)
  const valid = cropValid && overlaps.every(value => value >= 0 && value < content)
  const outputHeight = height + overlaps.reduce((sum, value) => sum + content - value, 0)
  const oversized = outputHeight > maxSide || outputHeight * width > maxPixels
  const ready = valid && !oversized

  useLayoutEffect(() => {
    void capture()
    return () => {
      const id = pending.current
      pending.current = undefined
      if (id) void main.cancelIosWdaSnapshot(id).catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    const canvas = preview.current
    if (!canvas || !ready) return
    const ctx = canvas.getContext('2d')
    if (!ctx) { fail('scrollLimit'); return }
    let dest = 0
    planStitch(height, top, bottom, overlaps).forEach(({ y, height: rows }, i) => {
      ctx.putImageData(frames[i].pixels, 0, dest - y, 0, y, width, rows)
      dest += rows
    })
  }, [frames, top, bottom, manual, ready])

  function replace(next: Frame[]) {
    const retained: Record<string, string> = {}
    for (let i = 1; i < next.length; i++) {
      const key = next[i - 1].id + '/' + next[i].id
      if (manual[key] !== undefined) retained[key] = manual[key]
    }
    setManual(retained)
    if (!next.length) setBars({ top: '0', bottom: '0' })
    setFrames(next)
    fail(undefined)
  }

  async function capture(index = frames.length) {
    if (pending.current) return
    const id = crypto.randomUUID()
    pending.current = id
    setBusy('capture')
    fail(undefined)
    try {
      const { image, rotation } = await readImage(target, id)
      if (pending.current !== id) return
      const w = image.naturalWidth, h = image.naturalHeight
      if (frames.length && (w !== width || h !== height || rotation !== frames[0].rotation)) {
        fail('scrollRotated')
        return
      }
      if (w > maxSide || h > maxSide || Math.max(index + 1, frames.length) * w * h > maxPixels) {
        fail('scrollLimit')
        return
      }
      const next = frames.slice()
      next[index] = { id, rotation, ...decodeFrame(image) }
      replace(next)
    } catch {
      if (pending.current === id) fail('scrollReadFailed')
    } finally {
      if (pending.current === id) {
        pending.current = undefined
        setBusy(undefined)
      }
    }
  }

  async function save() {
    if (pending.current || !preview.current || !ready || frames.length < 2) return
    const id = crypto.randomUUID()
    pending.current = id
    setBusy('save')
    fail(undefined)
    try {
      const png = preview.current.toDataURL('image/png')
      if (!png.startsWith('data:image/png;base64,')) throw Error('PNG unavailable')
      const saved = await main.saveIosWdaScreenshot(png.split(',')[1], id, 'scroll')
      if (pending.current === id && saved) dismiss()
    } catch {
      if (pending.current === id) fail('scrollFailed')
    } finally {
      if (pending.current === id) {
        pending.current = undefined
        setBusy(undefined)
      }
    }
  }

  const errors = {
    scrollRotated: t('scrollRotated'),
    scrollReadFailed: t('scrollReadFailed'),
    scrollLimit: t('scrollLimit'),
    scrollFailed: t('scrollFailed'),
  }
  const problem = failure ? errors[failure] : !frames.length || ready ? undefined :
    !cropValid ? t('scrollInvalid') : values.includes('') ? t('scrollUncertain') :
      !valid ? t('scrollInvalid') : t('scrollLimit')
  return <Dialog title={t('scrollCapture')} size="wide" onDismiss={busy === 'save' ? undefined : dismiss} footer={<DialogFooter>
    <button type="button" data-action="scroll-save" data-tone="primary"
      disabled={!!busy || frames.length < 2 || !ready} onClick={save}>{t('scrollSave')}</button>
    <button type="button" disabled={busy === 'save'} onClick={dismiss}>{t('cancel')}</button>
  </DialogFooter>}>
    <div className={Style.editor} aria-busy={!!busy}>
      <p>{t('scrollHint')}</p>
      <div className={Style.tools}>
        <button type="button" data-action="scroll-add" disabled={!!busy || (!!frames.length && !ready)}
          onClick={() => void capture()}>{busy === 'capture' ? t('workspaceLoading') : t(frames.length ? 'scrollAdd' : 'scrollFirst')}</button>
        {(['top', 'bottom'] as const).map(side => <label key={side}>
          {t(side === 'top' ? 'scrollTop' : 'scrollBottom')}
          <input type="number" name={side} min={0} max={height - 1} disabled={!!busy || !frames.length}
            value={bars[side]} onChange={event => {
              setBars({ ...bars, [side]: event.currentTarget.value })
              setManual({})
              fail(undefined)
            }} />
        </label>)}
      </div>
      <p className={Style.note}>{t('scrollBars')}</p>
      {problem && <p role="alert">{problem}</p>}
      {!!frames.length && <div className={Style.columns}>
        <ol className={Style.list}>
          {frames.map(({ id, thumbnail }, index) => {
            const pair = pairs[index - 1]
            return <li key={id}>
              <img src={thumbnail} alt="" />
              <div>
                <strong>{t('scrollFrame', { index: index + 1 })}</strong>
                {pair && <div className={Style.tools}>
                  <label>{t('scrollOverlap')}
                    <input type="number" name="overlap" min={0} max={content - 1} disabled={!!busy || !cropValid}
                      value={values[index - 1]} onChange={event => {
                        setManual({ ...manual, [pair.key]: event.currentTarget.value })
                        fail(undefined)
                      }} />
                  </label>
                  <button type="button" disabled={!!busy || manual[pair.key] === undefined}
                    onClick={() => { const next = { ...manual }; delete next[pair.key]; setManual(next); fail(undefined) }}>
                    {t('scrollAuto')}
                  </button>
                </div>}
                <div className={Style.tools}>
                  <button type="button" data-action="scroll-retake" disabled={!!busy}
                    onClick={() => void capture(index)}>{t('recapture')}</button>
                  <button type="button" data-action="scroll-remove" disabled={!!busy}
                    onClick={() => replace(frames.filter(frame => frame.id !== id))}>{t('scrollRemove')}</button>
                </div>
              </div>
            </li>
          })}
        </ol>
        {ready && <div className={Style.result}>
          <div className={Style.tools}>
            <span>{t('scrollPreview', { width, height: outputHeight })}</span>
            <button type="button" aria-pressed={actual} onClick={() => setActual(!actual)}>{t('actualSize')}</button>
          </div>
          <div className={Style.preview} tabIndex={0}>
            <canvas data-scroll-preview="" ref={preview} width={width} height={outputHeight}
              style={{ maxWidth: actual ? 'none' : '100%' }} aria-label={t('scrollCapture')} />
          </div>
        </div>}
      </div>}
    </div>
  </Dialog>
})
