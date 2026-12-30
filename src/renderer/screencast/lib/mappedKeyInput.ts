// SPDX-License-Identifier: MIT
import { mappingCode, type IpcMappedKeys, type MappingFailure, type TouchBinding } from 'common/mappedKeys'

const consume = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation() }
const processing = (event: KeyboardEvent) =>
  event.isComposing || event.keyCode === 229 || event.key === 'Process' || event.key === 'Dead'

// A held key can keep repeating after cancellation, or in another pane. Only
// repeat letter/digit presses that reached this input's ordinary key handlers.
// A consumed mapping never bubbles to remember(), even after it is disabled.
export function guardMirrorRepeats() {
  const ordinary = new Set<string>()
  const matches = (event: KeyboardEvent) => event.isTrusted && mappingCode(event.code) &&
    event.target === document.activeElement &&
    document.activeElement?.matches('textarea[data-mapping-input], textarea.screencast-keyboard-input')
  const check = (event: KeyboardEvent) => {
    if (!matches(event)) return
    if (!event.repeat) ordinary.delete(event.code)
    else if (!ordinary.has(event.code) && !processing(event)) consume(event)
  }
  const remember = (event: KeyboardEvent) => {
    if (matches(event) && !event.repeat && !processing(event)) ordinary.add(event.code)
  }
  const release = (event: KeyboardEvent) => { ordinary.delete(event.code) }
  const clear = () => ordinary.clear()
  window.addEventListener('keydown', check, true)
  window.addEventListener('keydown', remember)
  window.addEventListener('keyup', release, true)
  window.addEventListener('focusout', clear, true)
  window.addEventListener('blur', clear)
  return () => {
    window.removeEventListener('keydown', check, true)
    window.removeEventListener('keydown', remember)
    window.removeEventListener('keyup', release, true)
    window.removeEventListener('focusout', clear, true)
    window.removeEventListener('blur', clear)
  }
}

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
    if (composing || processing(event) || event.altKey || event.ctrlKey || event.metaKey ||
        (event.shiftKey && event.key === 'Tab')) return
    if (!codes.has(event.code) || event.shiftKey) {
      // A buffered iOS up can take as long as the gesture. An ordinary key
      // during that interval must not reach the transport's failure path.
      if (held && event.key !== 'Shift') { consume(event); notice('busy') }
      return
    }
    consume(event)
    if (event.repeat || (held === event.code && !releasing)) return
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
