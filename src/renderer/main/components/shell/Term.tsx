// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Terminal } from '@xterm/xterm'
import { CanvasAddon } from '@xterm/addon-canvas'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { copyText } from 'share/renderer/lib/clipboard'
import { fontFamilyCode } from 'common/theme'
import { t } from 'common/util'
import type { ShellSessionId } from 'common/types'
import contextMenu from 'share/renderer/lib/contextMenu'
import store from '../../store'
import { bindDeviceSession, type SessionStatus } from './deviceSession'
import Style from './Term.module.scss'

interface TermProps {
  onCreate: (term: Terminal) => void
  onSessionIdChange: (id: ShellSessionId | '') => void
  visible: boolean
}

function palette(dark: boolean) {
  const ink = dark ? '#f0f2f5' : '#20242b'
  return { foreground: ink, cursor: ink, selectionForeground: ink,
    background: dark ? '#202329' : '#ffffff', selectionBackground: dark ? '#273c5c' : '#e8f0ff' }
}

export default observer(function Term(props: TermProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<{ terminal: Terminal; fit: () => void; session: ReturnType<typeof bindDeviceSession> }>(undefined)
  const live = useRef(props)
  live.current = props
  const [status, setStatus] = useState<SessionStatus>('idle')
  const device = store.toolDevice?.key
  const android = store.toolDevice?.platform === 'android'
  const dark = store.theme === 'dark'

  useEffect(() => {
    const container = host.current!
    const terminal = new Terminal({ allowProposedApi: true, fontFamily: fontFamilyCode,
      fontSize: 14, theme: palette(store.theme === 'dark') })
    const sizing = new FitAddon()
    terminal.loadAddon(sizing)
    terminal.loadAddon(new Unicode11Addon())
    terminal.unicode.activeVersion = '11'
    terminal.open(container)
    try {
      terminal.loadAddon(new WebglAddon())
    } catch {
      terminal.loadAddon(new CanvasAddon())
    }
    const fit = () => {
      if (live.current.visible && container.isConnected && container.getBoundingClientRect().height > 0) sizing.fit()
    }
    const fitViewport = () => {
      try { fit() } catch { setStatus('error') }
    }
    const observer = new ResizeObserver(fitViewport)
    observer.observe(container)
    window.addEventListener('resize', fitViewport)
    const session = bindDeviceSession(terminal, { device, android, fit, status: setStatus,
      current: () => store.toolDevice?.key === device, publish: id => live.current.onSessionIdChange(id) })
    view.current = { terminal, fit: fitViewport, session }
    live.current.onCreate(terminal)
    setStatus('idle')
    void session.start()
    return () => {
      view.current = undefined
      observer.disconnect()
      window.removeEventListener('resize', fitViewport)
      session.dispose()
      terminal.dispose()
    }
  }, [device, android])

  useEffect(() => {
    if (view.current) view.current.terminal.options.theme = palette(dark)
  }, [dark])
  useEffect(() => {
    const current = view.current
    if (!current || !props.visible) return
    current.fit()
    const previous = document.activeElement
    const timer = setTimeout(() => {
      if (view.current === current && document.activeElement === previous &&
          !document.querySelector('dialog[open], [aria-modal="true"]')) current.terminal.focus()
    }, 500)
    return () => clearTimeout(timer)
  }, [device, props.visible, status])

  function menu(event: React.MouseEvent) {
    const current = view.current
    if (!device || !current) return
    const { session, terminal } = current
    const id = session.id
    const available = () => view.current === current && store.toolDevice?.key === device && live.current.visible
    contextMenu(event, [
      { label: t('copy'), click: async () => {
        if (!available() || !terminal.hasSelection()) return
        await copyText(terminal.getSelection(), available)
        if (available()) terminal.focus()
      } },
      { label: t('paste'), click: async () => {
        if (!available() || !session.owns(id)) return
        try {
          const text = await navigator.clipboard.readText()
          if (available() && text) await session.write(id, text)
        } catch {
          if (available() && session.owns(id)) setStatus('error')
        }
      } },
      { label: t('selectAll'), click: () => { if (available()) terminal.selectAll() } },
      { type: 'separator' },
      { label: t('reset'), click: () => { if (available()) void session.start() } },
      { label: t('clear'), click: () => { if (available()) { terminal.clear(); terminal.focus() } } },
    ], available)
  }

  return <div className={Style.container} hidden={!props.visible}>
    <div className={Style.term} ref={host} onContextMenu={menu} />
    {status === 'loading' && <div className={Style.notice} role="status">{t('shellConnecting')}</div>}
    {(status === 'error' || status === 'ended') && <div className={Style.notice} role="alert">
      {t(status === 'ended' ? 'shellEnded' : 'shellSessionError')}
      <button type="button" onClick={() => void view.current?.session.start()}>{t('retry')}</button>
    </div>}
  </div>
})
