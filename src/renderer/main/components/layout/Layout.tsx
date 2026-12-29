import { Dialog } from 'share/renderer/dialog/Dialog'
import { notify } from 'share/renderer/lib/util'
import { observer } from 'mobx-react-lite'
import { PanelLoading } from '../common/loading'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import Style from './Layout.module.scss'
import Tree from './Tree'
import Detail from './Detail'
import { useInspection } from './Inspection'
import LayoutPreview, { type LayoutImage } from './LayoutPreview'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import store from '../../store'
import { copyPanelText } from '../../lib/util'
import dataUrl from '@scrcpy-plus/utilities/dataUrl'
import { parseLayoutXml, prepareLayoutElements } from '../../lib/layoutHierarchy'
import { Document, Element } from '@xmldom/xmldom'
import loadImg from '@scrcpy-plus/utilities/loadImg'
import download from '@scrcpy-plus/utilities/download'
import ImageViewer from '@scrcpy-plus/ui-image-viewer'
import DomViewer from '@scrcpy-plus/ui-dom-viewer'
import UiSplitPane, { UiSplitPaneItem } from '@scrcpy-plus/ui-split-pane/react'

type ToolbarAction = ({ icon: string; id?: never } | { id: string; icon?: never }) & {
  label: string
  run: () => void
}

function LayoutActions({ label, actions, enabled, children }: {
  label: string
  actions: ToolbarAction[]
  enabled: boolean
  children?: ReactNode
}) {
  return (
    <div className={Style.actionGroup} role="group" aria-label={label}>
      {actions.map(({ id, icon, label, run }) => (
        <button
          key={icon ?? id}
          type="button"
          disabled={!enabled}
          title={icon ? label : undefined}
          aria-label={icon ? label : undefined}
          onClick={run}
        >
          {icon ? <span className={`icon-${icon}`} aria-hidden="true" /> : label}
        </button>
      ))}
      {children}
    </div>
  )
}

function layoutDevice(target: ITarget | null | undefined) {
  return target ? target.platform + ':' + target.key : undefined
}

function readyLayoutDevice(target: ITarget | null | undefined) {
  return target && (!target.state || target.state === 'ready')
    ? JSON.stringify([layoutDevice(target), target.connectionGeneration, target.androidAttachment, target.connectionId])
    : undefined
}

export default observer(function Layout() {
  const target = store.toolDevice
  const identity = readyLayoutDevice(target)
  const labelTarget = target && layoutDevice(target) !== layoutDevice(store.overviewTarget)
    ? target
    : undefined

  // A readiness change retires the same device's capture, preview and exports.
  return <LayoutPanel
    key={identity ?? 'unavailable'}
    identity={identity}
    targetKey={identity ? target?.key : undefined}
    labelTarget={labelTarget}
  />
})

type CaptureSession = { busy: boolean }

const LayoutPanel = observer(function LayoutPanel({ identity, targetKey: key, labelTarget }: {
  identity?: string
  targetKey?: string
  labelTarget?: ITarget
}) {
  const [image, setImage] = useState<LayoutImage>({ url: '', width: 0, height: 0 })
  const imageViewerRef = useRef<ImageViewer>(null)
  const domViewerRef = useRef<DomViewer>(null)
  const windowHierarchyRef = useRef('')
  const [hierarchy, setHierarchy] = useState<Document | null>(null)
  const [selected, setSelected] = useState<Element | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<'load' | 'changed'>()
  const [compact, setCompact] = useState(true)
  const [properties, setProperties] = useState(false)
  const surface = useRef<HTMLDivElement>(null)
  const propertiesButton = useRef<HTMLButtonElement>(null)
  const session = useRef<CaptureSession | null>(null)
  const clipboardSession = useRef<symbol>(undefined)
  const { layout, panel } = store

  async function savePreference(save: () => Promise<void>) {
    try { await save() }
    catch { notify(t('settingsSaveFailed'), { icon: 'error' }) }
  }

  useEffect(() => {
    if (panel !== 'layout' || !identity) return
    clipboardSession.current = Symbol()
    return () => { clipboardSession.current = undefined }
  }, [panel, identity])

  useEffect(() => {
    if (!identity) return
    session.current = { busy: false }
    void refresh()
    return () => {
      session.current = null
    }
  }, [identity])
  useEffect(() => {
    if (!surface.current) return
    const measure = (width: number) => {
      if (width <= 0) return
      setCompact(width < 1000)
      if (width >= 1000) setProperties(false)
    }
    measure(surface.current.clientWidth)
    const observer = new ResizeObserver((entries) =>
      measure(entries[0].contentRect.width),
    )
    observer.observe(surface.current)
    return () => observer.disconnect()
  }, [])
  function isCurrent(current: CaptureSession) {
    return session.current === current && readyLayoutDevice(store.toolDevice) === identity
  }

  async function refresh() {
    const current = session.current
    if (!key || !current || current.busy || !isCurrent(current)) return
    const valid = () => isCurrent(current)
    current.busy = true
    setIsLoading(true)
    setError(undefined)
    let stage = 'capture'
    try {
      const data = await main.screencap(key)
      if (!valid()) return
      const url = dataUrl.stringify(data, data.startsWith('iVBORw0KGgo') ? 'image/png' : 'image/jpeg')
      stage = 'decode'
      const dimensions = await new Promise<{ width: number; height: number }>(
        (resolve, reject) => {
          loadImg(url, (error, img) => {
            if (error || !img?.width || !img?.height)
              reject(error || new Error('Invalid image'))
            else resolve({ width: img.width, height: img.height })
          })
        },
      )
      if (!valid()) return
      stage = 'hierarchy'
      const xml = await main.dumpLayout(key)
      if (!valid()) return
      stage = 'parse'
      const doc = parseLayoutXml(xml)
      if (
        !doc.documentElement ||
        doc.getElementsByTagName('parsererror').length
      )
        throw new Error('Invalid layout')
      // Android and HarmonyOS expose separate screenshot and hierarchy calls.
      // Verify the screenshot again before publishing a combined snapshot.
      stage = 'verify'
      const verification = await main.screencap(key)
      if (!valid()) return
      if (verification !== data) {
        setError('changed')
        return
      }
      stage = 'transform'
      prepareLayoutElements(doc)
      windowHierarchyRef.current = xml
      setImage({ url, ...dimensions })
      setHierarchy(doc)
      setSelected(null)
    } catch (error) {
      if (valid()) {
        console.error('Layout read failed', {
          stage,
          reason: error instanceof Error ? error.name : 'Error',
        })
        setError('load')
      }
    } finally {
      current.busy = false
      if (valid()) setIsLoading(false)
    }
  }
  function select(el: Element) {
    domViewerRef.current?.select(el as unknown as ChildNode)
    setSelected(el)
  }
  const reload = () => { void refresh() }
  const layoutDocument = hierarchy ?? undefined
  const inspection = useInspection(
    layoutDocument && !isLoading && !error && store.toolDevice
      ? { doc: layoutDocument, image, platform: store.toolDevice.platform }
      : undefined, select,
  )
  function copyLayoutText(text: string, valid = () => true) {
    const visit = clipboardSession.current
    const current = session.current
    if (!visit || !current) return
    void copyPanelText(text, () => clipboardSession.current === visit && store.panel === 'layout' &&
      isCurrent(current) && valid())
  }

  const panes = [
    <UiSplitPaneItem key="tree" minSize={200} weight={layout.weights[0]}>
      <Tree
        hierarchy={layoutDocument}
        selected={selected}
        onSelect={select}
        copy={copyLayoutText}
        onDomViewerCreate={(viewer) => {
          viewer.expand()
          domViewerRef.current = viewer
        }}
      />
    </UiSplitPaneItem>,
    <UiSplitPaneItem key="preview" minSize={200} weight={layout.weights[1]}>
      <LayoutPreview
        image={image}
        hierarchy={layoutDocument}
        selected={selected}
        onSelect={select}
        onImageViewerCreate={(viewer) => { imageViewerRef.current = viewer }}
      />
    </UiSplitPaneItem>,
  ]
  if (!compact) {
    panes.push(
      <UiSplitPaneItem key="properties" minSize={250} weight={layout.weights[2]}>
        <Detail selected={selected} copy={copyLayoutText} />
      </UiSplitPaneItem>,
    )
  }

  function exportHierarchy(deliver: (xml: string, valid: () => boolean) => void) {
    const current = session.current
    const xml = windowHierarchyRef.current
    if (!current || !xml) return
    const valid = () => isCurrent(current) && windowHierarchyRef.current === xml
    if (valid()) deliver(xml, valid)
  }

  const exportActions: ToolbarAction[] = [
    {
      id: 'save',
      label: t('save'),
      run: () => exportHierarchy(xml => download(xml, 'window_hierarchy.xml', 'text/xml')),
    },
    {
      id: 'copy',
      label: t('copy'),
      run: () => exportHierarchy(copyLayoutText),
    },
  ]
  const treeActions: ToolbarAction[] = [
    { icon: 'expand', label: t('expandAll'), run: () => domViewerRef.current?.expand(true) },
    { icon: 'collapse', label: t('collapseAll'), run: () => domViewerRef.current?.collapse(true) },
  ]
  const previewActions: ToolbarAction[] = [
    { icon: 'rotate-left', label: t('rotateLeft'), run: () => imageViewerRef.current?.rotate(-90) },
    { icon: 'rotate-right', label: t('rotateRight'), run: () => imageViewerRef.current?.rotate(90) },
    { icon: 'zoom-in', label: t('zoomIn'), run: () => imageViewerRef.current?.zoom(0.1) },
    { icon: 'zoom-out', label: t('zoomOut'), run: () => imageViewerRef.current?.zoom(-0.1) },
    { icon: 'original', label: t('actualSize'), run: () => imageViewerRef.current?.zoomTo(1) },
    { icon: 'reset', label: t('reset'), run: () => imageViewerRef.current?.reset() },
  ]
  const drawerOpen = compact && properties

  return (
    <div className={Style.layout} ref={surface} data-layout aria-busy={isLoading}>
      <div className={Style.inspector} inert={properties} aria-hidden={properties || undefined}>
        <header className={Style.intro}>
          <div>
            <h1>{t('layout')}</h1>
            <p>{t('layoutDescription')}</p>
            {labelTarget && (
              <p className={Style.target} data-layout-target>
                {t('workspaceCurrentDevice')} <strong>{labelTarget.name || labelTarget.key}</strong>
                {labelTarget.name && labelTarget.name !== labelTarget.key ? ` (${labelTarget.key})` : null}
              </p>
            )}
          </div>
          <button type="button" className={Style.refresh} disabled={!key || isLoading} onClick={reload}>
            {t('refresh')}
          </button>
        </header>
        <div className={Style.actions}>
          <LayoutActions label={t('workspaceExport')} actions={exportActions} enabled={!!hierarchy} />
          <LayoutActions label={t('layoutTree')} actions={treeActions} enabled={!!hierarchy}>
            <label>
              <input
                type="checkbox"
                checked={layout.attribute}
                onChange={(event) => void savePreference(() => layout.set('attribute', event.currentTarget.checked))}
              />
              {t('showAttr')}
            </label>
          </LayoutActions>
          <LayoutActions label={t('workspaceImageView')} actions={previewActions} enabled={!!image.url}>
            <label>
              <input
                type="checkbox"
                checked={layout.border}
                onChange={(event) => void savePreference(() => layout.set('border', event.currentTarget.checked))}
              />
              {t('showBorder')}
            </label>
          </LayoutActions>
          {compact && (
            <button
              ref={propertiesButton}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={drawerOpen}
              onClick={() => setProperties(true)}
            >
              {t('layoutProperties')}
            </button>
          )}
          {inspection.button}
          <span className={Style.imageSize}>{image.url && `${image.width}×${image.height}`}</span>
        </div>
        {error && (
          <div role="alert" className={Style.loadError}>
            <span>{t(error === 'changed' ? 'layoutChangedDuringCapture' : 'layoutLoadError')}</span>
            <button type="button" disabled={isLoading} onClick={reload}>{t('retry')}</button>
          </div>
        )}
        <div className={Style.results}>
          <UiSplitPane
            key={compact ? 'compact' : 'wide'}
            separatorLabel={t('layoutResizePanes')}
            onResize={(weights) => {
              if (!compact && weights.length === 3) void savePreference(() => layout.set('weights', weights))
            }}
          >
            {panes}
          </UiSplitPane>
          {!hierarchy && !error && (
            <div className={Style.placeholder}>
              {key && isLoading ? <PanelLoading showLabel /> : (
                <span role="status">{t(key ? 'layoutEmpty' : 'targetNotConnected')}</span>
              )}
            </div>
          )}
        </div>
      </div>
      {panel === 'layout' && inspection.dialog}
      {drawerOpen && (
        <Dialog
          size="drawer"
          title={t('layoutProperties')}
          closeLabel={t('close')}
          onDismiss={() => setProperties(false)}
          restoreFocus={() => propertiesButton.current?.focus()}
          contentClassName={Style.drawerBody}
        >
          <Detail selected={selected} copy={copyLayoutText} />
        </Dialog>
      )}
    </div>
  )
})
