// SPDX-License-Identifier: MIT
import type { IpcMappedKeys, MappingFailure, TouchBinding } from 'common/mappedKeys'

// Capture before either the native React key handler or ScreencastInput. A
// document loses its grant when keyboard focus leaves its own input surface.
export function listenMappedKeys(input: HTMLTextAreaElement, canvas: HTMLCanvasElement,
  id: string, rows: TouchBinding[], request: IpcMappedKeys, current: () => boolean,
  pointing: () => boolean, notice: (problem?: MappingFailure) => void, stop: (reason: MappingFailure) => void) {
  let active = true
  let composing = false
  let held: string | undefined
  let releasing = false
  const codes = new Set(rows.map(row => row.code))
  const consume = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation() }
  const blur = () => { if (active) stop('stopped') }
  const verify = () => {
    if (!active) return false
    if (!current() || document.hidden || !document.hasFocus() || document.activeElement !== input) {
      stop('changed')
      return false
    }
    return true
  }
  const send = async (action: 'down' | 'up', code: string) => {
    try {
      const { status } = await request({ action, code, id })
      if (!active) return
      if (status === 'pressed' && action === 'down') return
      if (status === 'released' && action === 'up') {
        held = undefined
        releasing = false
        notice()
      } else stop(status === 'busy' || status === 'timeout' || status === 'unavailable' ? status : 'changed')
    } catch { if (active) stop('unavailable') }
  }
  const press = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.target !== input || !verify()) return
    if (composing || event.isComposing || event.keyCode === 229 || event.key === 'Process' || event.key === 'Dead' ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !codes.has(event.code)) return
    consume(event)
    if (event.repeat || held === event.code) return
    if (held || pointing()) { notice('busy'); return }
    held = event.code
    notice()
    void send('down', held)
  }
  const release = (event: KeyboardEvent) => {
    if (!event.isTrusted || !held || held !== event.code || !verify()) return
    consume(event)
    if (releasing) return
    releasing = true
    void send('up', held)
  }
  const startIme = () => {
    composing = true
    if (held) stop('stopped')
  }
  const endIme = () => { composing = false }
  const block = (event: Event) => {
    if (held && event.target === canvas) { consume(event); notice('busy') }
  }
  const changed = () => { verify() }
  input.addEventListener('compositionstart', startIme, true)
  input.addEventListener('compositionend', endIme, true)
  input.addEventListener('blur', blur)
  window.addEventListener('blur', blur)
  window.addEventListener('pointerdown', block, true)
  window.addEventListener('wheel', block, { capture: true, passive: false })
  window.addEventListener('keydown', press, true)
  window.addEventListener('keyup', release, true)
  document.addEventListener('visibilitychange', changed)
  const interval = window.setInterval(changed, 150)
  return () => {
    active = false
    window.clearInterval(interval)
    document.removeEventListener('visibilitychange', changed)
    window.removeEventListener('keyup', release, true)
    window.removeEventListener('keydown', press, true)
    window.removeEventListener('pointerdown', block, true)
    window.removeEventListener('wheel', block, true)
    window.removeEventListener('blur', blur)
    input.removeEventListener('blur', blur)
    input.removeEventListener('compositionstart', startIme, true)
    input.removeEventListener('compositionend', endIme, true)
  }
}
