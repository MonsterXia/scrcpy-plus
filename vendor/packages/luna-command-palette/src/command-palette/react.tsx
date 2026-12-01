// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef } from 'react'
import CommandPalette, { type IOptions } from './index.js'

interface Props extends IOptions { visible: boolean; onClose?: () => void }

export default function LunaCommandPalette(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<CommandPalette | null>(null)
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => {
    const palette = new CommandPalette(host.current!, latest.current, () => latest.current.onClose?.())
    instance.current = palette
    return () => { palette.destroy(); instance.current = null }
  }, [])
  useLayoutEffect(() => {
    instance.current?.setOption({
      placeholder: props.placeholder ?? 'Type a command',
      commands: props.commands ?? [],
      shortcut: props.shortcut ?? 'Ctrl+P',
      theme: props.theme ?? 'light',
    })
  }, [props.placeholder, props.commands, props.shortcut, props.theme])
  useLayoutEffect(() => {
    if (props.visible) instance.current?.show()
    else instance.current?.hide()
  }, [props.visible])
  return <div ref={host} />
}

