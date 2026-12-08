// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import Logcat, { type IEntry, type IOptions } from './index.js'

interface Props extends IOptions {
  style?: CSSProperties
  className?: string
  onContextMenu?: (event: PointerEvent, entry: IEntry) => void
  onCreate?: (widget: Logcat) => void
}

export default function LunaLogcat(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const widget = useRef<Logcat | null>(null)
  const latest = useRef(props)
  useLayoutEffect(() => {
    const { style, className, onCreate, onContextMenu, ...options } =
      latest.current
    const log = new Logcat(host.current!, options)
    widget.current = log
    log.on('contextmenu', (event, entry) =>
      latest.current.onContextMenu?.(event, entry),
    )
    onCreate?.(log)
    return () => {
      widget.current = null
      log.destroy()
    }
  }, [])
  useLayoutEffect(() => {
    const previous = latest.current
    latest.current = props
    for (const key of [
      'entries',
      'filter',
      'maxNum',
      'view',
      'wrapLongLines',
      'singleLinePreview',
      'theme',
    ] as const) {
      if (previous[key] !== props[key])
        widget.current?.setOption(key, props[key])
    }
  })
  useLayoutEffect(() => {
    const element = host.current!
    const names = (props.className || '').split(/\s+/).filter(Boolean)
    element.classList.add(...names)
    return () => element.classList.remove(...names)
  }, [props.className])
  return <div style={props.style} ref={host} />
}
