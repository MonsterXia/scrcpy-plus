// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import IconList, { type Icon, type IIcon, type IOptions } from './index.js'

interface IconListProps extends IOptions {
  className?: string
  style?: CSSProperties
  icons: IIcon[]
  onClick?: (e: MouseEvent, icon: Icon) => void
  onDoubleClick?: (e: MouseEvent, icon: Icon) => void
  onContextMenu?: (e: PointerEvent, icon: Icon) => void
  onSelect?: (icon: Icon) => void
  onDeselect?: () => void
}

export default function LunaIconList(props: IconListProps) {
  const host = useRef<HTMLDivElement>(null)
  const list = useRef<IconList | null>(null)
  const callbacks = useRef(props)
  useLayoutEffect(() => { callbacks.current = props })
  useLayoutEffect(() => {
    const widget = new IconList(host.current!)
    list.current = widget
    widget.on('click', (event, icon) => callbacks.current.onClick?.(event, icon))
    widget.on('dblclick', (event, icon) => callbacks.current.onDoubleClick?.(event, icon))
    widget.on('contextmenu', (event, icon) => callbacks.current.onContextMenu?.(event, icon))
    widget.on('select', icon => callbacks.current.onSelect?.(icon))
    widget.on('deselect', () => callbacks.current.onDeselect?.())
    return () => { widget.destroy(); list.current = null }
  }, [])
  const { size = 48, theme = 'light', selectable = true, multiSelections = false, filter } = props
  useLayoutEffect(() => {
    list.current!.setOption({ theme, size, selectable, multiSelections, filter })
  }, [theme, size, selectable, multiSelections, filter])
  useLayoutEffect(() => { list.current!.setIcons(props.icons) }, [props.icons])
  useLayoutEffect(() => {
    const element = host.current!
    const names = props.className?.split(/\s+/).filter(Boolean) || []
    element.classList.add(...names)
    return () => element.classList.remove(...names)
  }, [props.className])
  return <div ref={host} style={props.style} />
}
