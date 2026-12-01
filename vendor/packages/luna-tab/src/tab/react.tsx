// SPDX-License-Identifier: MIT
import { Children, cloneElement, isValidElement, useLayoutEffect, useRef, useState } from 'react'
import type { PropsWithChildren, ReactElement } from 'react'
import Tab, { type IOptions } from './index.js'

interface Props extends IOptions {
  className?: string
  onCreate?: (tab: Tab) => void
  onSelect?: (id: string) => void
  onDeselect?: () => void
  onClose?: (id: string) => void
}

export default function LunaTab(props: PropsWithChildren<Props>) {
  const host = useRef<HTMLDivElement>(null)
  const [instance, setInstance] = useState<Tab>()
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => {
    const tab = new Tab(host.current!, latest.current)
    tab.on('select', id => latest.current.onSelect?.(id))
    tab.on('close', id => latest.current.onClose?.(id))
    tab.on('deselect', () => latest.current.onDeselect?.())
    latest.current.onCreate?.(tab)
    setInstance(tab)
    return () => tab.destroy()
  }, [])
  useLayoutEffect(() => {
    instance?.setOption({ height: props.height ?? 30, theme: props.theme ?? 'light' })
  }, [instance, props.height, props.theme])
  return <><div ref={host} className={props.className} />{Children.map(props.children, child =>
    isValidElement(child) ? cloneElement(child as ReactElement<{tab?: Tab}>, { tab: instance }) : null
  )}</>
}

interface ItemProps { tab?: Tab; id: string; title: string; closable?: boolean; selected?: boolean }
export function LunaTabItem({ tab, id, title, closable, selected }: ItemProps) {
  useLayoutEffect(() => {
    if (!tab) return
    tab.append({ id, title, closeable: closable })
    return () => tab.removeRow(id)
  }, [tab, id])
  useLayoutEffect(() => {
    if (!tab) return
    const row = Array.from(tab.container.querySelectorAll<HTMLElement>('[data-id]')).find(node => node.dataset.id === id)
    const label = row?.querySelector(tab.c('.title'))
    if (label) label.textContent = title
  }, [tab, id, title])
  useLayoutEffect(() => { if (selected) tab?.select(id) }, [tab, id, selected])
  return null
}

