// SPDX-License-Identifier: MIT
import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Grid from '@scrcpy-plus/ui-data-grid/react'
import type DataGrid from '@scrcpy-plus/ui-data-grid'
import Icons from '@scrcpy-plus/ui-icon-list/react'
import type { Icon } from '@scrcpy-plus/ui-icon-list'
import escape from '@scrcpy-plus/utilities/escape'
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import type { IBundleInfo } from 'common/types'
import { t } from 'common/util'
import { isFileDrop } from 'share/renderer/lib/util'
import { useWindowResize } from 'share/renderer/lib/hooks'
import store from '../../store'
import fallback from '../../../assets/default-icon.svg'
import Style from './Application.module.scss'

function column(id: string, title: string, weight: number) {
  return { id, title, weight, sortable: true }
}
const columns = computed(() => [
  column('label', t('name'), 20), column('bundleName', t('bundleName'), 20),
  column('versionName', t('version'), 10), column('vendor', t('vendor'), 10),
  column('apiTargetVersion', t('apiTargetVersion'), 15), column('installTime', t('installTime'), 15),
  column('releaseType', t('releaseType'), 10),
])
const androidColumns = computed(() => columns.get().filter(({ id }) => id !== 'releaseType' && id !== 'vendor'))

function iconFor(info: IBundleInfo) {
  return { info, name: escape(info.label), src: escape(info.icon || fallback), style: { borderRadius: '20%' } }
}
// The widget returns the same object supplied in its icons prop.
function bundleOf(icon: Icon): IBundleInfo {
  return (icon.data as ReturnType<typeof iconFor>).info
}

function gridRow(info: IBundleInfo) {
  const label = document.createElement('span')
  const image = document.createElement('img')
  image.src = info.icon || fallback
  image.alt = ''
  label.append(image, info.label)
  return { ...info, info, label, installTime: info.installTime ? dateFormat(new Date(info.installTime), 'yyyy-mm-dd HH:MM:ss') : '' }
}

interface Props {
  entries: IBundleInfo[]
  visible: IBundleInfo[]
  matches: (info: IBundleInfo) => boolean
  android: boolean
  details: (info: IBundleInfo, item: HTMLElement) => void
  select: (info?: IBundleInfo) => void
  launch: (info: IBundleInfo) => void
  menu: (event: PointerEvent, info: IBundleInfo) => void
}
interface IconItem extends HTMLElement {
  icon?: Icon
}
export default observer(function ApplicationCollection({ entries, visible, matches, android, details, select, launch, menu }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const grid = useRef<DataGrid>(null)
  const dragDepth = useRef(0)
  const [dropping, setDropping] = useState(false)
  const [pulse, setPulse] = useState<{ x: number; y: number; size: number }>()
  const { listView, itemSize } = store.application
  // UI associates pending single/double clicks with these objects across metadata batches.
  const cache = useRef(new WeakMap<IBundleInfo, ReturnType<typeof iconFor>>())
  const icons = useMemo(() => entries.map(info => {
    const previous = cache.current.get(info)
    if (previous) return previous
    const icon = iconFor(info)
    cache.current.set(info, icon)
    return icon
  }), [entries])
  const data = useMemo(() => listView ? visible.map(gridRow) : [], [listView, visible])
  const filter = useCallback((icon: Icon) => matches(bundleOf(icon)), [matches])
  useWindowResize(() => { if (listView) grid.current?.fit() })

  useEffect(() => {
    if (listView) return
    const container = host.current!
    function annotate() {
      for (const el of container.querySelectorAll<IconItem>('.ui-icon-list-item')) {
        if (!el.icon) continue
        const info = bundleOf(el.icon)
        el.tabIndex = 0
        el.dataset.applicationItem = info.bundleName
        el.setAttribute('aria-label', [info.label, info.bundleName].join(', '))
        el.setAttribute('role', 'button')
      }
    }
    const changes = new window.MutationObserver(annotate)
    changes.observe(container, { childList: true, subtree: true })
    annotate()
    return () => changes.disconnect()
  }, [listView])

  function navigateIcons(event: React.KeyboardEvent<HTMLDivElement>) {
    const el = (event.target as HTMLElement).closest<IconItem>('[data-application-item]')
    if (!el?.icon) return
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault()
      details(bundleOf(el.icon), el)
    } else if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault()
      const items = Array.from(event.currentTarget.querySelectorAll<IconItem>('[data-application-item]'))
      const next = items[items.indexOf(el) + (event.key === 'ArrowUp' ? -1 : 1)]
      next?.focus()
      next?.scrollIntoView?.({ block: 'nearest' })
    }
  }
  function resetDrag() {
    dragDepth.current = 0
    setDropping(false)
  }

  return <div ref={host} className={Style.collection} data-list={listView} data-dropping={dropping}
    onKeyDown={listView ? undefined : navigateIcons} onDrop={resetDrag} onDragEnter={() => { dragDepth.current++ }}
    onDragLeave={() => { if (--dragDepth.current <= 0) resetDrag() }}
    onDragOver={event => { if (isFileDrop(event)) { event.preventDefault(); setDropping(true) } }}
    onErrorCapture={event => {
      const image = event.target as HTMLImageElement
      if (image.tagName === 'IMG' && image.getAttribute('src') !== fallback) image.src = fallback
    }}>
    {listView ? <Grid data={data} columns={android ? androidColumns.get() : columns.get()}
      uniqueId="bundleName" rowHeight={32} selectable
      rowAccessibility={({ info }) => ({
        label: [info.label, info.bundleName].join(', '), dataset: { applicationItem: info.bundleName },
      })}
      onRowActivate={({ info }, row) => details(info, row)}
      onCreate={instance => { grid.current = instance; instance.fit() }}
      onSelect={node => { if (!Array.isArray(node)) select(node.data.info) }}
      onDeselect={() => select()}
      onDoubleClick={(_, node) => { if (!Array.isArray(node) && node.data.info.mainAbility) launch(node.data.info) }}
      onContextMenu={(event, node) => { if (!Array.isArray(node)) menu(event, node.data.info) }} />
      : <Icons icons={icons} filter={filter} size={itemSize} theme={store.theme}
        onSelect={icon => select(bundleOf(icon))}
        onDeselect={() => select()}
        onContextMenu={(event, icon) => menu(event, bundleOf(icon))}
        onDoubleClick={(_, icon) => {
          const info = bundleOf(icon)
          if (!info.mainAbility) return
          launch(info)
          const bounds = icon.container.getBoundingClientRect()
          setPulse({ x: bounds.left, y: bounds.top, size: bounds.width })
        }} />}
    {pulse && <span aria-hidden="true" className={Style.pulse}
      style={{ left: pulse.x, top: pulse.y, width: pulse.size, height: pulse.size }}
      onAnimationEnd={() => setPulse(undefined)} />}
  </div>
})
