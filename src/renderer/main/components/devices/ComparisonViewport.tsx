// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { fitImage, imagePoint, pan, whole, zoomAt, type Size, type View } from './comparisonGeometry'
import Style from './CompareScreens.module.scss'

interface Frame { metadata: Size; png: Uint8Array }
export interface Picture { id: string; name: string; shot: Frame }

function Layer({ shot, name, view, area, opacity, failed }: {
  shot: Frame; name: string; view: View; area: Size; opacity: number; failed: () => void
}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(shot.png)], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [shot])
  const size = fitImage(shot.metadata, area)
  return url ? <img src={url} alt={name} draggable={false} onError={failed} style={{
    width: size.width * view.zoom, height: size.height * view.zoom, opacity,
    transform: 'translate(' + (-view.x * 100) + '%, ' + (-view.y * 100) + '%)',
  }} /> : null
}

interface Props {
  layers: Picture[]
  view: View
  change: (view: View) => void
  failed: (id: string) => void
  opacity?: number
}

export const ComparisonViewport = observer(function ComparisonViewport({ layers, view, change, failed, opacity = 1 }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; image: Size; view: View } | undefined>(undefined)
  const [area, setArea] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setArea({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element.current!)
    return () => observer.disconnect()
  }, [])
  function point(x: number, y: number) {
    const rect = element.current!.getBoundingClientRect()
    for (let i = opacity > 0 ? layers.length - 1 : 0; i >= 0; i--) {
      const image = fitImage(layers[i].shot.metadata, area)
      const position = imagePoint(view, area, image, x - rect.left, y - rect.top)
      if (position) return { ...position, image }
    }
  }
  useEffect(() => {
    const node = element.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const p = point(event.clientX, event.clientY)
      if (!p || !event.deltaY || drag.current) return
      change(zoomAt(view, event.deltaY < 0 ? 1.25 : 0.8, p.dx, p.dy))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  })
  return <div ref={element} className={Style.viewport} data-zoom={view.zoom} data-x={view.x} data-y={view.y}
    tabIndex={0} role="group" aria-label={t('compareKeys')} title={t('compareKeys')}
    onPointerDown={e => {
      const p = point(e.clientX, e.clientY)
      if (e.button !== 0 || drag.current || !p) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, image: p.image, view }
    }}
    onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) drag.current = undefined }}
    onPointerMove={e => {
      const start = drag.current
      if (!start || e.pointerId !== start.id) return
      change(pan(start.view, (start.x - e.clientX) / start.image.width / start.view.zoom,
        (start.y - e.clientY) / start.image.height / start.view.zoom))
    }}
    onKeyDown={e => {
      const step = 0.1 / view.zoom
      switch (e.key) {
        case '+': case '=': change(zoomAt(view, 1.25)); break
        case '-': change(zoomAt(view, 0.8)); break
        case 'ArrowLeft': change(pan(view, -step, 0)); break
        case 'ArrowRight': change(pan(view, step, 0)); break
        case 'ArrowUp': change(pan(view, 0, -step)); break
        case 'ArrowDown': change(pan(view, 0, step)); break
        case '0': change(whole); break
        default: return
      }
      e.preventDefault()
      e.stopPropagation()
    }}>
    {layers.map(({ id, name, shot }, i) => <Layer key={id} shot={shot} name={name} area={area}
      view={view} opacity={i ? opacity : 1} failed={() => failed(id)} />)}
    {view.zoom > 1 && <output>{Math.round(view.zoom * 100)}%</output>}
  </div>
})

const Overlay = observer(function Overlay({ pictures, failed, exit }: {
  pictures: Picture[]; failed: Props['failed']; exit: () => void
}) {
  const [order, setOrder] = useState([0, 1])
  const [opacity, setOpacity] = useState(50)
  const [view, setView] = useState(whole)
  const layers = order.map(index => pictures[index])
  const [a, b] = layers.map(({ shot: { metadata: m } }) => m.width > m.height)
  return <>
    <div className={Style.tools}>
      {order.map((index, i) => <label key={i}>{t(i ? 'compareFront' : 'compareBack')}
        <select value={index} onChange={e => {
          setOrder(order.map((old, j) => i === j ? Number(e.target.value) : old))
          setView(whole)
        }}>
          {pictures.map(({ id, name }, j) => <option key={id} value={j}
            disabled={order[1 - i] === j}>{name}</option>)}
        </select>
      </label>)}
      <button type="button" onClick={() => setOrder([...order].reverse())}>{t('compareSwap')}</button>
      <button type="button" onClick={exit}>{t('compareExit')}</button>
    </div>
    {a !== b ? <p role="alert">{t('compareOrientation')}</p> : <>
      <div className={Style.tools}>
        <label>{t('compareOpacity')}<input type="range" min={0} max={100} value={opacity}
          onChange={e => setOpacity(Number(e.target.value))} /></label>
        <output>{opacity}%</output>
        <button type="button" onClick={() => setView(whole)}>{t('compareFit')}</button>
      </div>
      <div className={Style.frame}>
        <ComparisonViewport layers={layers} view={view} change={setView} opacity={opacity / 100}
          failed={id => { exit(); failed(id) }} />
      </div>
    </>}
  </>
})

// Display-only inputs keep local images independent of capture and retry.
interface Pane {
  id: string
  name: string
  shot?: Frame
  deviceKey?: string
  platform?: string
  status?: string
  fallback?: ReactNode
  details?: ReactNode
}

export const ComparisonGallery = observer(function ComparisonGallery({ panes, failed, action }: {
  panes: Pane[]; failed: Props['failed']; action: ReactNode
}) {
  const [linked, setLinked] = useState(true)
  const [views, setViews] = useState(() => panes.map(() => whole))
  const [overlay, setOverlay] = useState(false)
  const pictures = panes.filter((pane): pane is Picture => !!pane.shot)
  const move = (index: number, view: View) =>
    setViews(previous => previous.map((old, i) => linked || i === index ? view : old))
  if (overlay) return <Overlay pictures={pictures} failed={failed} exit={() => setOverlay(false)} />
  return <>
    <div className={Style.tools}>
      <label><input type="checkbox" checked={linked} onChange={e => {
        setLinked(e.target.checked)
        if (e.target.checked) setViews(views.map(() => views[panes.indexOf(pictures[0])] ?? whole))
      }} />{t('compareLink')}</label>
      <button type="button" onClick={() => setViews(views.map(() => whole))}>{t('compareFit')}</button>
      <button type="button" disabled={pictures.length < 2 || panes.some(pane => pane.status === 'pending')}
        onClick={() => setOverlay(true)}>{t('compareOverlay')}</button>
      {action}
    </div>
    <div className={Style.grid}>
      {panes.map(({ id, name, deviceKey, platform, status, shot, fallback, details }, i) =>
        <section key={id} data-comparison={deviceKey ?? id} data-result={status} className={Style.column}>
          <strong>{name}</strong>
          <small>{platform}</small>
          <div className={Style.frame} aria-live="polite">
            {shot ? <ComparisonViewport layers={[{ id, name, shot }]} view={views[i]}
              change={view => move(i, view)} failed={failed} /> : fallback}
          </div>
          {details}
        </section>)}
    </div>
  </>
})
