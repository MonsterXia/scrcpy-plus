import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { IosWdaPanel, IosWdaSnapshot } from 'common/iosWdaTools'
import { t } from 'common/util'
import { PanelLoading } from '../common/loading'
import ScreenshotEditor from '../../../components/ScreenshotEditor'
import ScreenshotOcr from '../screenshot/ScreenshotOcr'
import { useInspection } from '../layout/Inspection'
import { iosInspection } from '../../lib/iosInspection'
import Style from './IosWdaTools.module.scss'

type Props = { deviceKey: string; panel: IosWdaPanel; generation?: number }

export default function IosWdaTools(props: Props) {
  return <SnapshotPanel key={JSON.stringify([props.deviceKey, props.panel, props.generation])} {...props} />
}

const SnapshotPanel = observer(function SnapshotPanel({ deviceKey, panel, generation }: Props) {
  const [snapshot, setSnapshot] = useState<IosWdaSnapshot>()
  const [editing, setEditing] = useState<{ frame: IosWdaSnapshot; mode: 'annotate' | 'ocr' }>()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'capture' | 'save'>()
  const [selected, setSelected] = useState<number>()
  const request = useRef<string | undefined>(undefined)
  const saveRequest = useRef<string | undefined>(undefined)
  const mounted = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const layout = panel === 'layout'
  const element = selected !== undefined ? snapshot?.elements?.[selected] : undefined
  const bounds = element?.rect
  const page = useMemo(() => layout && snapshot ? iosInspection(snapshot) : undefined, [snapshot, layout])
  const inspection = useInspection(page && !loading && !error ? { ...page, platform: 'ios' } : undefined, node => {
    const index = page?.rows.get(node)
    if (index === undefined) return
    setSelected(index)
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  })

  const cancel = useCallback(() => {
    for (const pending of [request, saveRequest]) {
      if (pending.current) {
        void main.cancelIosWdaSnapshot(pending.current).catch(() => {})
        pending.current = undefined
      }
    }
  }, [])

  const capture = useCallback(async () => {
    if (request.current) return
    setEditing(undefined)
    const id = crypto.randomUUID()
    request.current = id
    setLoading(true)
    setError(undefined)
    try {
      const result = await main.iosWdaSnapshot(deviceKey, panel, id, layout ? generation : undefined)
      if (request.current !== id) return
      setSnapshot(result)
      setSelected(undefined)
    } catch {
      if (request.current === id) setError('capture')
    } finally {
      if (request.current === id) {
        request.current = undefined
        setLoading(false)
      }
    }
  }, [deviceKey, panel, generation, layout])

  useEffect(() => {
    mounted.current = true
    void capture()
    return () => { mounted.current = false; cancel() }
  }, [capture, cancel])

  async function save() {
    if (!snapshot || saveRequest.current) return
    const id = crypto.randomUUID()
    saveRequest.current = id
    setSaving(true)
    setError(undefined)
    try {
      await main.saveIosWdaScreenshot(snapshot.png, id)
    } catch {
      if (mounted.current) setError('save')
    } finally {
      if (saveRequest.current === id) saveRequest.current = undefined
      if (mounted.current) setSaving(false)
    }
  }

  function pick(event: React.MouseEvent<SVGSVGElement>) {
    if (!snapshot?.elements) return
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    let match = -1, depth = -1
    snapshot.elements.forEach(({ rect, depth: level }, index) => {
      if (rect && level >= depth && point.x >= rect.x && point.x < rect.x + rect.width &&
          point.y >= rect.y && point.y < rect.y + rect.height) {
        match = index
        depth = level
      }
    })
    setSelected(match >= 0 ? match : undefined)
    list.current?.children[match]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <section className={Style.panel} data-ios-wda-panel={panel}>
      <header className={Style.header}>
        <h1>{t(layout ? 'layout' : 'screenshot')}</h1>
        <div style={{ flexWrap: 'wrap' }}>
          {layout && inspection.button}
          {!layout && <button type="button" title={t('markOriginal')} disabled={!snapshot || saving} onClick={() => void save()}>{t('save')}</button>}
          {!layout && <button type="button" data-action="annotate" disabled={!snapshot || loading || saving}
            onClick={() => snapshot && setEditing({ frame: snapshot, mode: 'annotate' })}>{t('markTitle')}</button>}
          {!layout && <button type="button" data-action="ocr" disabled={!snapshot || loading || saving}
            onClick={() => snapshot && setEditing({ frame: snapshot, mode: 'ocr' })}>{t('ocrTitle')}</button>}
          {loading
            ? <button type="button" onClick={() => { cancel(); setLoading(false) }}>{t('cancel')}</button>
            : <button type="button" className={Style.primary} onClick={() => void capture()}>{t(layout ? 'refresh' : 'recapture')}</button>}
        </div>
      </header>
      {inspection.dialog}
      {layout && snapshot && !page && !loading && !error && <p role="alert">{t('inspectIncomplete')}</p>}
      {editing && editing.frame === snapshot && !loading && !layout && (
        editing.mode === 'ocr'
          ? <ScreenshotOcr source={'data:image/png;base64,' + snapshot.png} dismiss={() => setEditing(undefined)} />
          : <ScreenshotEditor source={'data:image/png;base64,' + snapshot.png} dismiss={() => setEditing(undefined)} />
      )}
      {error && <p role="alert" className={Style.error}>{t(error === 'save' ? 'iosScreenshotSaveFailed' : 'iosWdaSnapshotFailed')}</p>}
      <div className={Style.body} aria-busy={loading}>
        {snapshot ? (
          <>
            <figure className={Style.preview}>
              <svg viewBox={`0 0 ${snapshot.screenWidth} ${snapshot.screenHeight}`} role="img" aria-label={t('screenshot')} onClick={layout ? pick : undefined}>
                <image width={snapshot.screenWidth} height={snapshot.screenHeight} href={`data:image/png;base64,${snapshot.png}`} preserveAspectRatio="none" />
                {bounds && <rect {...bounds} className={Style.highlight} vectorEffect="non-scaling-stroke" />}
              </svg>
              <figcaption>
                {element ? [element.type, element.name, element.label !== element.name && element.label].filter(Boolean).join(' · ') : `${snapshot.width} × ${snapshot.height} · PNG`}
                {bounds && <span>{t('iosLayoutBounds', bounds)}</span>}
              </figcaption>
            </figure>
            {snapshot.elements && <section className={Style.tree}>
              <h2>{t('layoutTree')}</h2>
              <div ref={list} className={Style.rows}>
                {snapshot.elements.map((item, i) => (
                  <button key={i} type="button" aria-pressed={selected === i} onClick={() => setSelected(i)}
                    style={{ paddingInlineStart: 10 + Math.min(12, item.depth) * 12 }}>
                    <span>{item.type}</span>
                    {(item.name || item.label) && <strong>{item.name || item.label}</strong>}
                  </button>
                ))}
              </div>
            </section>}
          </>
        ) : loading ? <PanelLoading showLabel /> : <p className={Style.empty}>{t(layout ? 'layoutEmpty' : 'workspaceNoScreenshot')}</p>}
      </div>
    </section>
  )
})
