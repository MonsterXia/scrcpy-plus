// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { MirrorDisplay } from 'common/types'
import { mappedDisplay, sameMappedDisplay, type IpcMappedKeys, type MappingFailure, type TouchBinding } from 'common/mappedKeys'
import { guardMirrorRepeats, listenMappedKeys } from '../lib/mappedKeyInput'
import Status from '../../components/MirrorStatus.module.scss'
import Toolbar from './Toolbar.module.scss'
import Editor from './MappedKeysEditor'
import Style from './MappedKeys.module.scss'

interface Props {
  connected: boolean
  ios?: boolean
  display(): MirrorDisplay | undefined
  frame(): HTMLCanvasElement | undefined
  pointing(): boolean
  collapse(): void
  request: IpcMappedKeys
}
interface View {
  app: string
  display: MirrorDisplay
  canvas: HTMLCanvasElement
  bindings: TouchBinding[]
  key: string
}

function keyboard() {
  return document.querySelector<HTMLTextAreaElement>('textarea[data-mapping-input], textarea.screencast-keyboard-input')
}

function message(problem: MappingFailure) {
  if (problem === 'busy') return t('mirrorMappingBusy')
  if (problem === 'timeout') return t('mirrorMappingTimeout')
  if (problem === 'stopped') return t('mirrorMappingStopped')
  if (problem === 'changed') return t('mirrorMappingChanged')
  return t('mirrorMappingUnavailable')
}

function available(props: Props, view: Pick<View, 'canvas' | 'display'>) {
  return props.connected && props.frame() === view.canvas && view.canvas.isConnected &&
    view.canvas.dataset.crop === undefined && view.canvas.dataset.cropEditing === undefined &&
    sameMappedDisplay(view.display, props.display())
}

export default observer(function MappedKeys(props: Props) {
  const latest = useRef(props)
  const saved = useRef(new Map<string, TouchBinding[]>())
  const pending = useRef<symbol | undefined>(undefined)
  const active = useRef<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<MappingFailure>()
  const [editing, setEditing] = useState<View>()
  const [enabled, setEnabled] = useState<View & { id: string }>()
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(guardMirrorRepeats, [])

  const cancel = () => {
    pending.current = undefined
    setBusy(false)
    setEditing(undefined)
  }
  const stop = (reason: MappingFailure) => {
    const id = active.current
    active.current = undefined
    if (id) void latest.current.request({ action: 'stop', id }).catch(() => {})
    setEnabled(undefined)
    setProblem(reason)
  }
  useLayoutEffect(() => {
    const offBusy = main.on('mappedKeysBusy', () => setProblem('busy'))
    const unsubscribe = main.on('mappedKeysStopped', (id: string, reason: MappingFailure) => {
      if (id === active.current) {
        active.current = undefined
        setEnabled(undefined)
        setProblem(reason)
      }
    })
    return () => {
      offBusy()
      unsubscribe()
      pending.current = undefined
      const id = active.current
      active.current = undefined
      if (id) void latest.current.request({ action: 'stop', id }).catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    if (!enabled) return
    const { id, canvas, bindings } = enabled
    const current = () => active.current === id && available(latest.current, enabled)
    const input = keyboard()
    if (!input || !current()) { stop('changed'); return }
    input.focus({ preventScroll: true })
    return listenMappedKeys(input, canvas, id, bindings, props.request, current,
      () => latest.current.pointing(), setProblem, stop)
  }, [enabled])

  useLayoutEffect(() => {
    if (!editing) return
    const check = () => {
      if (!available(latest.current, editing)) { cancel(); setProblem('changed') }
    }
    const timer = window.setInterval(check, 150)
    return () => window.clearInterval(timer)
  }, [editing])

  const open = async () => {
    if (pending.current || active.current) return
    const display = props.display()
    const canvas = props.frame()
    if (!mappedDisplay(display) || !canvas || !keyboard() || props.pointing() || !available(props, { display, canvas })) {
      setProblem('unavailable')
      return
    }
    const token = pending.current = Symbol()
    setBusy(true)
    setProblem(undefined)
    try {
      const reply = await props.request({ action: 'inspect', display })
      if (pending.current !== token) return
      if (reply.status !== 'app' || !available(latest.current, { display, canvas })) {
        setProblem(reply.status === 'busy' ? 'busy' : 'unavailable')
        return
      }
      const key = [reply.app, display.rotation, display.width > display.height].join('/')
      const bindings = saved.current.get(key) ?? [{ code: 'KeyA', x: .5, y: .5 }]
      props.collapse()
      setEditing({ display, canvas, bindings, app: reply.app, key })
    } catch {
      if (pending.current === token) setProblem('unavailable')
    } finally {
      if (pending.current === token) { pending.current = undefined; setBusy(false) }
    }
  }

  const enable = async (bindings: TouchBinding[]) => {
    if (!editing || pending.current || !available(props, editing)) return
    const { app, display, key } = editing
    const token = pending.current = Symbol()
    setBusy(true)
    setProblem(undefined)
    try {
      const reply = await props.request({ action: 'enable', app, display, bindings })
      if (reply.status === 'enabled') {
        if (pending.current !== token || !available(latest.current, editing)) {
          void props.request({ action: 'stop', id: reply.id }).catch(() => {})
          if (pending.current === token) setProblem('changed')
          return
        }
        if (saved.current.size >= 16 && !saved.current.has(key)) saved.current.delete(saved.current.keys().next().value!)
        saved.current.set(key, bindings)
        active.current = reply.id
        setEnabled({ ...editing, id: reply.id, bindings })
        setEditing(undefined)
      } else if (pending.current === token) setProblem(reply.status === 'changed' ? 'changed' : 'unavailable')
    } catch {
      if (pending.current === token) setProblem('unavailable')
    } finally {
      if (pending.current === token) { pending.current = undefined; setBusy(false) }
    }
  }

  const parent = (enabled?.canvas ?? props.frame())?.parentElement
  return <>
    <button type="button" data-mapping-edit="" className={Toolbar.resetQuality}
      disabled={busy || !props.connected} onClick={() => enabled ? stop('stopped') : void open()}>
      {t(enabled ? 'mirrorMappingStop' : busy ? 'mirrorMappingCheck' : 'mirrorMappingEdit')}
    </button>
    {problem && !editing && !parent && <span role="status" className={Toolbar.modeHint}>{message(problem)}</span>}
    {parent && (enabled || problem) && !editing && createPortal(
      <button type="button" data-mapping-status="" data-active={!!enabled} className={Style.status}
        onPointerDown={event => { if (enabled) event.preventDefault() }}
        aria-live="polite" onClick={() => enabled ? stop('stopped') : setProblem(undefined)}>
        {problem && <span>{message(problem)} </span>}
        {enabled ? t('mirrorMappingActive', { keys: enabled.bindings.map(row => row.code.slice(-1)).join(' · ') }) : t('close')}
      </button>, parent)}
    {editing && createPortal(<div className={Status.theme}>
      <Editor {...editing} busy={busy} ios={!!props.ios} error={problem && message(problem)} enable={enable}
        cancel={() => { cancel(); setProblem(undefined) }} restore={() => {
          if (active.current) keyboard()?.focus({ preventScroll: true })
          else document.querySelector<HTMLElement>('button[aria-controls$="-tools"]')?.focus()
        }} />
    </div>, document.body)}
  </>
})
