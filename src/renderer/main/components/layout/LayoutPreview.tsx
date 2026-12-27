// SPDX-License-Identifier: MIT
import type { Document, Element } from '@xmldom/xmldom'
import pointerEvent from '@scrcpy-plus/utilities/pointerEvent'
import type ImageViewer from '@scrcpy-plus/ui-image-viewer'
import UiImageViewer from '@scrcpy-plus/ui-image-viewer/react'
import { observer } from 'mobx-react-lite'
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import {
  drawLayoutBorders,
  highlightLayoutElement,
  layoutElementAt,
} from '../../lib/layoutRegions'
import store from '../../store'
import styles from './LayoutPreview.module.scss'

export interface LayoutImage {
  url: string
  width: number
  height: number
}

interface PreviewProps {
  image: LayoutImage
  hierarchy?: Document
  selected: Element | null
  onSelect?: (element: Element) => void
  onImageViewerCreate?: (viewer: ImageViewer) => void
}

export default observer(function LayoutPreview({
  image,
  hierarchy,
  selected,
  onSelect,
  onImageViewerCreate,
}: PreviewProps) {
  const [canvas] = useState(() => document.createElement('canvas'))
  const [decoded, setDecoded] = useState<{
    source: LayoutImage
    bitmap: HTMLImageElement
  } | null>(null)
  const bitmap = decoded?.source === image ? decoded.bitmap : null
  const showBorders = store.layout.border

  useEffect(() => {
    canvas.width = image.width
    canvas.height = image.height
    setDecoded(null)
    if (!image.url) return

    const next = new Image()
    let active = true
    next.onload = () => {
      if (active) setDecoded({ source: image, bitmap: next })
    }
    next.src = image.url
    return () => {
      active = false
      next.onload = null
    }
  }, [canvas, image])

  useLayoutEffect(() => {
    if (!bitmap) return
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0)
    if (showBorders && hierarchy) drawLayoutBorders(context, hierarchy)
    if (selected) highlightLayoutElement(context, selected)
  }, [canvas, bitmap, hierarchy, selected, showBorders])

  const selectAtPointer = useEffectEvent((event: Event) => {
    if (!hierarchy || !canvas.clientWidth || !onSelect) return
    const { offsetX, offsetY } = event as MouseEvent
    const scale = image.width / canvas.clientWidth
    const hit = layoutElementAt(
      hierarchy,
      Math.round(offsetX * scale),
      Math.round(offsetY * scale)
    )
    if (hit) onSelect(hit)
  })

  useEffect(() => {
    let moved = false
    const buttonDown = () => {
      moved = false
    }
    const drag = () => {
      moved = true
    }
    const buttonUp = (event: Event) => {
      if (!moved) selectAtPointer(event)
    }
    const listeners: [string, EventListener][] = [
      [pointerEvent('down'), buttonDown],
      [pointerEvent('move'), drag],
      [pointerEvent('up'), buttonUp],
    ]
    for (const [type, listener] of listeners)
      canvas.addEventListener(type, listener)
    return () => {
      for (const [type, listener] of listeners)
        canvas.removeEventListener(type, listener)
    }
  }, [canvas])

  return (
    <div className={styles.preview}>
      {bitmap && (
        <UiImageViewer
          className={styles.viewer}
          image={canvas}
          onCreate={onImageViewerCreate}
        />
      )}
    </div>
  )
})
