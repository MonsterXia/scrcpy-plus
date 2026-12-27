// SPDX-License-Identifier: MIT
import { developerToolsChord } from 'common/workspaceShortcut'

// Keep a deliberately small set of physical keys. In particular, Shift+1 may
// produce "!" and AltGr may be reported as Ctrl+Alt.
export function shortcutChord(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || ['Dead', 'Process', 'Unidentified'].includes(event.key)) return
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph'].includes(event.key)) return
  const key = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(event.code)
  const code = key ? key[1] || key[2] : event.key.toUpperCase()
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && code === 'K') return 'search'
  if (event.altKey || event.metaKey || /^F\d+$/.test(event.key) ||
      event.ctrlKey && !event.shiftKey || ['Escape', 'Delete', 'Tab', 'Space'].includes(event.code)) return 'reserved'
  if (!event.ctrlKey || !event.shiftKey || !/^[A-Z0-9]$/.test(code)) return 'invalid'
  const chord = 'Ctrl+Shift+' + code
  return chord === developerToolsChord ? 'reserved' : chord
}

export function modalOpen() {
  if (document.querySelector('dialog[open]')) return true
  const overlays = document.querySelectorAll('[aria-modal="true"]:not(dialog)')
  return Array.from(overlays).some(node => !node.closest('[inert], [hidden], [aria-hidden="true"]'))
}

export function editable(element: EventTarget | null) {
  return element instanceof window.Element &&
    !!element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], .xterm')
}
