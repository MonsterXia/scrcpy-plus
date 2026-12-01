// SPDX-License-Identifier: MIT
import { useEffect, useRef } from 'react'
import DomViewer, { type IOptions } from './index.js'

interface Props extends IOptions {
  onCreate?: (viewer: DomViewer) => void
  onSelect?: (node: Node) => void
  onDeselect?: () => void
}
export default function LunaDomViewer({ onCreate, onSelect, onDeselect, node, theme = 'light',
  ignore, ignoreAttr, observe = true, hotkey = true, lowerCaseTagName = true }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<DomViewer | null>(null)
  const callbacks = useRef({ onSelect, onDeselect })
  callbacks.current = { onSelect, onDeselect }
  useEffect(() => {
    const viewer = new DomViewer(host.current!, { node: node || document.documentElement, theme,
      ignore, ignoreAttr, observe, hotkey, lowerCaseTagName })
    instance.current = viewer
    viewer.on('select', node => callbacks.current.onSelect?.(node))
    viewer.on('deselect', () => callbacks.current.onDeselect?.())
    onCreate?.(viewer)
    return () => { instance.current = null; viewer.destroy() }
  }, [node])
  useEffect(() => {
    instance.current?.setOption({ theme, ignore, ignoreAttr, observe, hotkey, lowerCaseTagName })
  }, [theme, ignore, ignoreAttr, observe, hotkey, lowerCaseTagName])
  return <div ref={host} />
}
