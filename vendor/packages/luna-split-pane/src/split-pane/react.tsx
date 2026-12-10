// SPDX-License-Identifier: MIT
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type PropsWithChildren } from 'react'
import SplitPane, { type IOptions, type IElOptions } from './index.js'

type Appearance = { style?: CSSProperties; className?: string }
const Parent = createContext<SplitPane | null>(null)
export default function LunaSplitPane({ children, className, style, direction = 'horizontal', theme = 'light',
  onResize, separatorLabel }: PropsWithChildren<IOptions & Appearance & { onResize?: (weights: number[]) => void }>) {
  const host = useRef<HTMLDivElement>(null)
  const [pane, setPane] = useState<SplitPane | null>(null)
  const resize = useRef(onResize)
  resize.current = onResize
  useLayoutEffect(() => {
    const viewer = new SplitPane(host.current!, { theme, direction, separatorLabel })
    viewer.on('resize', weights => resize.current?.(weights))
    setPane(viewer)
    return () => viewer.destroy(true)
  }, [])
  useLayoutEffect(() => { pane?.setOption({ theme, direction, separatorLabel }) }, [pane, theme, direction, separatorLabel])
  return <div ref={host} style={style} className={className}><Parent.Provider value={pane}>{children}</Parent.Provider></div>
}

export function LunaSplitPaneItem({ children, splitPane, style, className, weight, minSize = 24,
  visible = true }: PropsWithChildren<IElOptions & Appearance & { splitPane?: SplitPane }>) {
  const host = useRef<HTMLDivElement>(null)
  const parent = useContext(Parent)
  const pane = splitPane || parent
  useLayoutEffect(() => {
    if (!pane || !host.current) return
    const el = host.current
    pane.append(el, { weight, minSize, visible })
    return () => pane.remove(el, false)
  }, [pane])
  useLayoutEffect(() => {
    if (host.current) pane?.update(host.current, { weight, minSize, visible })
  }, [pane, weight, minSize, visible])
  return <div className={className} style={style} ref={host}>{children}</div>
}
