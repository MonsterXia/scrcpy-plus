// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import type { PropsWithChildren } from 'react'
import { createPortal } from 'react-dom'
import Modal, { defaultWidth } from './index.js'

type Props = PropsWithChildren<{ title: string; visible: boolean; width?: number; onClose?: () => void }>

export default function LunaModal({ children, title, visible, width, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<Modal | null>(null)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const close = useRef(onClose)
  useLayoutEffect(() => { close.current = onClose }, [onClose])

  useLayoutEffect(() => {
    const container = host.current!
    const modal = new Modal(container)
    const content = container.querySelector<HTMLDivElement>('.luna-modal-content')!
    modal.renderContent = () => {} // React owns this slot until unmount.
    const button = container.querySelector<HTMLButtonElement>('.luna-modal-icon-close')!
    // Visibility is controlled by the parent, including when it declines a close.
    button.onclick = () => close.current?.()
    instance.current = modal
    setSlot(content)
    return () => {
      instance.current = null
      modal.destroy()
    }
  }, [])

  useLayoutEffect(() => {
    const modal = instance.current!
    modal.setOption({ title, width: width ?? defaultWidth(modal.container.ownerDocument.defaultView!.innerWidth) })
    if (visible) modal.show()
    else modal.hide()
  }, [title, width, visible])

  return <><div ref={host} />{slot && createPortal(children, slot)}</>
}
