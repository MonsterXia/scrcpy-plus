// SPDX-License-Identifier: MIT
import { Terminal as XTerm, type IDisposable } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { CanvasAddon } from '@xterm/addon-canvas'
import '@xterm/xterm/css/xterm.css'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { fontFamilyCode } from 'common/theme'
import { t } from '../../../common/i18n'
import contextMenu from '../../lib/contextMenu'
import ToolWindow from '../../tool-window/ToolWindow'
import store from '../store'
import Style from './Terminal.module.scss'

function palette(theme: string) {
  const dark = theme === 'dark'
  const foreground = dark ? '#f0f2f5' : '#20242b'
  return {
    foreground,
    background: dark ? '#202329' : '#ffffff',
    cursor: foreground,
    selectionBackground: dark ? '#273c5c' : '#e8f0ff',
    selectionForeground: foreground,
  }
}

function enableRenderer(term: XTerm) {
  let active = true
  let contextLoss: IDisposable | undefined
  function useCanvas() {
    try {
      term.loadAddon(new CanvasAddon())
    } catch {
      // xterm's built-in DOM renderer remains available.
    }
  }
  try {
    const webgl = new WebglAddon()
    term.loadAddon(webgl)
    contextLoss = webgl.onContextLoss?.(() => {
      if (!active) return
      webgl.dispose()
      useCanvas()
    })
  } catch {
    useCanvas()
  }
  return () => {
    active = false
    contextLoss?.dispose()
  }
}

interface PendingRead {
  id: string
  live: string[]
  marked: boolean
  result?: string[]
  afterApply?: () => void
}

function attachHistory(term: XTerm, setError: (failed: boolean) => void) {
  let pending: PendingRead | undefined
  let active = true
  let hasOutput = false
  let trailingCR = false

  function append(chunk: string) {
    if (!chunk) return
    let display = chunk.replace(/\r?\n/g, '\r\n')
    if (trailingCR && chunk.startsWith('\n')) display = display.slice(1)
    trailingCR = chunk.endsWith('\r')
    hasOutput = true
    term.write(display)
  }

  function commit(request: PendingRead) {
    if (!request.marked || !request.result) return
    pending = undefined
    // Queue a full reset and the authoritative replay together, behind any
    // unparsed writes. Resetting only the screen leaves old ANSI modes active.
    const text = request.result.concat(request.live).join('')
    const display = (hasOutput ? '\x1bc' : '') + text.replace(/\r?\n/g, '\r\n')
    if (display) {
      term.clearSelection?.()
      term.write(display)
    }
    trailingCR = text.endsWith('\r')
    hasOutput = text.length > 0
    setError(false)
    request.afterApply?.()
  }

  const offLog = main.on('addLog', (chunk: string) => {
    if (!active) return
    if (pending?.marked) pending.live.push(chunk)
    append(chunk)
  })
  const offBoundary = main.on('terminalLogBoundary', (id: string) => {
    if (!pending || pending.id !== id) return
    pending.marked = true
    commit(pending)
  })

  async function read(
    operation: (id: string) => Promise<string[] | number>,
    afterApply?: () => void,
  ) {
    const request: PendingRead = {
      id: window.crypto.randomUUID(),
      live: [],
      marked: false,
      afterApply,
    }
    pending = request
    try {
      const value = await operation(request.id)
      if (pending !== request) return
      request.result = Array.isArray(value) ? value : []
      commit(request)
    } catch {
      if (pending !== request) return
      pending = undefined
      setError(true)
    }
  }

  void read(main.getLogs)
  return {
    clear: () => read(main.clearLogs, () => term.focus()),
    dispose() {
      active = false
      pending = undefined
      offBoundary()
      offLog()
    },
  }
}

interface Actions {
  copy(): void
  selectAll(): void
  clear(): void
}

export default observer(function Terminal() {
  const host = useRef<HTMLDivElement>(null)
  const xterm = useRef<XTerm | null>(null)
  const actions = useRef<Actions | null>(null)
  const [selected, setSelected] = useState(false)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const theme = store.theme

  useEffect(() => {
    const container = host.current!
    const term = new XTerm({
      allowProposedApi: true,
      disableStdin: true,
      fontFamily: fontFamilyCode,
      fontSize: 14,
      theme: palette(store.theme),
    })
    let active = true
    const cleanup: Array<() => void> = []
    xterm.current = term
    setSelected(false)
    setError(false)
    try {
      const fit = new FitAddon()
      term.loadAddon(fit)
      term.loadAddon(new Unicode11Addon())
      term.unicode.activeVersion = '11'
      term.open(container)
      cleanup.push(enableRenderer(term))
      const resize = () => {
        if (active) fit.fit()
      }
      resize()
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(resize)
        observer.observe(container)
        cleanup.push(() => observer.disconnect())
      } else {
        window.addEventListener('resize', resize)
        cleanup.push(() => window.removeEventListener('resize', resize))
      }

      const history = attachHistory(term, setError)
      cleanup.push(history.dispose)
      const selection = term.onSelectionChange?.(() => {
        if (active) setSelected(term.hasSelection())
      })
      cleanup.push(() => selection?.dispose())
      actions.current = {
        async copy() {
          if (!active || !term.hasSelection()) return
          try {
            await navigator.clipboard.writeText(term.getSelection())
            if (active) {
              term.focus()
              setError(false)
            }
          } catch {
            if (active) setError(true)
          }
        },
        selectAll() {
          if (!active) return
          term.selectAll()
          term.focus()
        },
        clear() {
          if (active) void history.clear()
        },
      }
    } catch {
      setError(true)
    }
    return () => {
      active = false
      actions.current = null
      xterm.current = null
      for (const stop of cleanup) stop()
      term.dispose()
    }
  }, [attempt])

  useEffect(() => {
    if (xterm.current) xterm.current.options.theme = palette(theme)
  }, [theme])

  return (
    <ToolWindow
      theme={theme}
      title={t('applicationLogs')}
      description={t('applicationLogsDescription')}
      actions={
        <>
          <button type="button" disabled={!selected} onClick={() => actions.current?.copy()}>
            {t('copy')}
          </button>
          <button type="button" onClick={() => actions.current?.selectAll()}>
            {t('selectAll')}
          </button>
          <button type="button" onClick={() => actions.current?.clear()}>
            {t('clear')}
          </button>
        </>
      }
    >
      {error && (
        <div className={Style.error} role="alert">
          {t('applicationLogsError')}
          <button type="button" onClick={() => setAttempt(value => value + 1)}>
            {t('retry')}
          </button>
        </div>
      )}
      <div className={Style.frame}>
        <div
          ref={host}
          className={`terminal ${Style.terminal}`}
          onContextMenu={event => {
            event.preventDefault()
            const commands = actions.current
            if (!commands) return
            contextMenu(event, [
              { label: t('copy'), enabled: !!xterm.current?.hasSelection(), click: commands.copy },
              { label: t('selectAll'), click: commands.selectAll },
              { type: 'separator' },
              { label: t('clear'), click: commands.clear },
            ])
          }}
        />
      </div>
    </ToolWindow>
  )
})
