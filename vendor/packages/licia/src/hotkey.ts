// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import isFn = require('./isFn')
import keyCode = require('./keyCode')
import trim = require('./trim')
import type types = require('./types')

declare namespace hotkey {
  interface IOptions {
    element?: HTMLElement
  }
}

type Registration = { listener: (event: KeyboardEvent) => void; origin: types.AnyFn }
type Registrations = Record<string, Registration[] | undefined>
type HotkeyElement = HTMLElement & { _hotkeyListeners?: Registrations }

interface Subscribe {
  (key: string, options: hotkey.IOptions, listener: types.AnyFn): void
  (key: string, listener: types.AnyFn): void
}

function chord(key: string): string {
  const parts: string[] = []
  for (const token of key.split('+')) {
    const part = trim(token)
    if (parts.indexOf(part) < 0) parts.push(part)
  }
  return parts.sort().join('+')
}

function eventChord(event: KeyboardEvent): string {
  const modifiers: string[] = []
  if (event.ctrlKey) modifiers.push('ctrl')
  if (event.shiftKey) modifiers.push('shift')
  // join treats unmapped codes as empty; Alt and Meta are not modifiers here.
  modifiers.push(keyCode(event.keyCode))
  return chord(modifiers.join('+'))
}

function bind(element: HotkeyElement, key: string, callback: types.AnyFn): void {
  const table = element._hotkeyListeners || {}
  element._hotkeyListeners = table
  const list = table[key] || (table[key] = [])
  const listener = (event: KeyboardEvent) => {
    if (key === eventChord(event)) callback(event)
  }
  list.push({ listener, origin: callback })
  element.addEventListener('keydown', listener)
}

function unbind(element: HotkeyElement, key: string, callback: types.AnyFn): void {
  const list = element._hotkeyListeners && element._hotkeyListeners[key]
  if (!list) return
  let nativeListener: Registration['listener'] | undefined
  // Preserve the legacy fixed-length scan: splicing before the final slot can
  // throw before the native listener is detached. Do not alter it in a rewrite.
  for (let index = 0, end = list.length; index < end; index++) {
    const registration = list[index]
    if (registration.origin !== callback) continue
    nativeListener = registration.listener
    list.splice(index, 1)
  }
  if (nativeListener) element.removeEventListener('keydown', nativeListener)
}

const emitter = new Emitter()

function subscribe(action: 'on' | 'off', local: typeof bind): Subscribe {
  return (keys, options: hotkey.IOptions | types.AnyFn, listener?: types.AnyFn) => {
    const shorthand = isFn(options)
    const settings = shorthand ? {} : options as hotkey.IOptions
    const callback = (shorthand ? options : listener) as types.AnyFn
    for (const shortcut of keys.split(',')) {
      const key = chord(shortcut)
      const element = settings.element
      if (element) local(element, key, callback)
      else emitter[action](key, callback)
    }
  }
}

const hotkey: { on: Subscribe; off: Subscribe } = {
  on: subscribe('on', bind),
  off: subscribe('off', unbind),
}

document.addEventListener('keydown', event => { emitter.emit(eventChord(event), event) })

export = hotkey
