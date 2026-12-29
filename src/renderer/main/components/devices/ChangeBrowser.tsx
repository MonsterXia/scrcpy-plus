// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import { groupChanges, type ChangeGroup, type ChangeGroups } from './changeGroups'
import Style from './ChangeBrowser.module.scss'

interface Content {
  groups: ChangeGroups
  saved: ImageBitmap
  current: ImageBitmap
  diff: HTMLCanvasElement
}

function bounds(area: ChangeGroup, width: number, height: number, zoom: boolean) {
  if (!zoom) return { x: 0, y: 0, width, height }
  const pad = Math.max(6, Math.ceil(Math.max(area.width, area.height) / 4))
  const x = Math.max(0, area.x - pad)
  const y = Math.max(0, area.y - pad)
  return { x, y, width: Math.min(width, area.x + area.width + pad) - x,
    height: Math.min(height, area.y + area.height + pad) - y }
}

const views = ['saved', 'current', 'diff'] as const
const Comparison = observer(function Comparison({ content }: { content: Content }) {
  const { groups, diff } = content
  const [index, setIndex] = useState(0)
  const [jump, setJump] = useState<string>()
  const [zoom, setZoom] = useState(true)
  const [failed, setFailed] = useState(false)
  const canvases = useRef<HTMLDivElement>(null)
  const area = groups.at(index)
  const { x, y, width, height } = bounds(area, diff.width, diff.height, zoom)
  const { x: left, y: top, width: w, height: h } = area
  useLayoutEffect(() => {
    if (!canvases.current) return
    // Keep the displayed crops bounded even when showing the entire screenshot.
    const scale = 900 / Math.max(width, height)
    try {
      for (const view of views) {
        const canvas = canvases.current.querySelector<HTMLCanvasElement>('[data-crop="' + view + '"]')!
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx || ctx.isContextLost()) throw Error()
        ctx.imageSmoothingEnabled = scale < 1
        ctx.drawImage(content[view], x, y, width, height, 0, 0, canvas.width, canvas.height)
        // A two-tone outline remains visible on both light and dark backgrounds.
        const dx = (left - x) * scale
        const dy = (top - y) * scale
        for (const color of ['#101828', '#ffbf24']) {
          ctx.strokeStyle = color
          ctx.lineWidth = color === '#101828' ? 9 : 5
          ctx.strokeRect(dx - 5, dy - 5, w * scale + 10, h * scale + 10)
        }
      }
    } catch { setFailed(true) }
  }, [content, x, y, width, height, left, top, w, h])

  function select(next: number) {
    setJump(undefined)
    if (!Number.isInteger(next) || next < 0 || next >= groups.count) return
    setIndex(next)
    setZoom(true)
  }
  if (failed) return <p role="alert">{t('visualDecodeError')}</p>
  return <>
    <div className={Style.controls}>
      <button type="button" data-action="change-prev" disabled={!index}
        onClick={() => select(index - 1)}>{t('changePrev')}</button>
      <label>{t('changeIndex')}
        <input type="number" data-flow="change-index" min={1} max={groups.count} step={1}
          value={jump ?? index + 1} onChange={e => setJump(e.target.value)}
          onBlur={() => { if (jump !== undefined) select(Number(jump) - 1) }}
          onKeyDown={e => { if (e.key === 'Enter') select(e.currentTarget.valueAsNumber - 1) }} />
      </label>
      <button type="button" data-action="change-next" disabled={index + 1 === groups.count}
        onClick={() => select(index + 1)}>{t('changeNext')}</button>
      <button type="button" data-action={zoom ? 'change-fit' : 'change-zoom'}
        onClick={() => setZoom(!zoom)}>{t(zoom ? 'changeFit' : 'changeZoom')}</button>
    </div>
    <p role="status" data-flow="change-position" data-count={groups.count} data-index={index + 1}
      data-x={left} data-y={top} data-width={w} data-height={h} data-area={area.area}>
      <strong>{t('changeArea', { index: index + 1, count: groups.count, pixels: area.area })}</strong>
      {' · '}{t('regionPosition', { x: left, y: top, width: w, height: h })}
    </p>
    <div ref={canvases} className={Style.images}>
      {views.map(view => {
        const label = t(view === 'saved' ? 'baselineSelect' : view === 'current' ? 'visualCurrent' : 'visualHighlight')
        return <figure key={view}>
          <figcaption>{label}</figcaption>
          <canvas data-crop={view} role="img" aria-label={label} data-x={x} data-y={y}
            data-width={width} data-height={height} />
        </figure>
      })}
    </div>
    <p>{t('changeHelp')}</p>
  </>
})

export const ChangeBrowser = observer(function ChangeBrowser({ changes, saved, current, diff, close }: {
  changes: Uint8Array; saved: Uint8Array; current: Uint8Array; diff: HTMLCanvasElement; close: () => void
}) {
  const [content, setContent] = useState<Content>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const images: ImageBitmap[] = []
    const release = () => images.splice(0).forEach(image => image.close())
    async function prepare() {
      // The grouper consumes its mask. Reopening must leave the original result intact.
      const groups = await groupChanges(changes.slice(), diff.width, diff.height, signal)
      signal.throwIfAborted()
      if (!groups.count) throw Error()
      for (const bytes of [saved, current]) {
        images.push(await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' })))
        signal.throwIfAborted()
      }
      setContent({ groups, saved: images[0], current: images[1], diff })
    }
    void prepare().catch(() => {
      release()
      if (!signal.aborted) setFailed(true)
    })
    return () => { controller.abort(); release() }
  }, [changes, saved, current, diff])
  return <Dialog title={t('changeBrowse')} size="wide" onDismiss={close} closeLabel={t('close')}
    footer={<DialogFooter>
      <button type="button" data-action="change-close" onClick={close}>{t('close')}</button>
    </DialogFooter>}>
    <div className={Style.browser} data-flow="change-browser">
      {failed ? <p role="alert">{t('visualDecodeError')}</p> : content ?
        <Comparison content={content} /> : <p role="status">{t('changePending')}</p>}
    </div>
  </Dialog>
})
