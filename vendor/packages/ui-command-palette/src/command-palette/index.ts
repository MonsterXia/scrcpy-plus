// SPDX-License-Identifier: MIT
import { Widget, publishConstructor } from '@scrcpy-plus/ui-controls'
import keyCode from '@scrcpy-plus/utilities/keyCode.js'
import fuzzySearch from '@scrcpy-plus/utilities/fuzzySearch.js'

export interface ICommand {
  title: string
  shortcut?: string
  handler: (event?: KeyboardEvent) => void
}
export interface IOptions { theme?: string; commands?: ICommand[]; placeholder?: string; shortcut?: string }

function shortcutMatches(binding: string | undefined, event: KeyboardEvent) {
  if (!binding) return false
  const pressed = new Set<string>()
  const legacyKey = keyCode(event.keyCode)
  const key = event.key?.toLowerCase() || legacyKey
  if (!key) return false
  if (event.ctrlKey) pressed.add('ctrl')
  if (event.altKey) pressed.add('alt')
  if (event.shiftKey) pressed.add('shift')
  if (event.metaKey) pressed.add('meta')
  return binding.toLowerCase().split(',').some(chord => {
    const keys = chord.split('+').map(key => key.trim())
    const modifiers = new Set(pressed)
    const last = keys.find(part => part === key || part === legacyKey)
    if (!last) return false
    modifiers.add(last)
    return keys.length === modifiers.size && keys.every(part => modifiers.has(part))
  })
}

export default class CommandPalette extends Widget {
  private input: HTMLInputElement
  private list: HTMLUListElement
  private matches: ICommand[] = []
  private active = -1

  constructor(container: HTMLElement, options: IOptions = {}, private requestClose?: () => void) {
    super(container, 'command-palette', options, { shortcut: 'Ctrl+P', commands: [], placeholder: 'Type a command' })
    container.replaceChildren()
    const body = this.element('div', 'body', container)
    this.input = this.element('input', 'input', body)
    this.input.type = 'text'
    this.input.placeholder = this.getOption('placeholder')
    this.list = this.element('ul', 'list hidden', body)
    this.hide()
    const { signal } = this.life
    this.input.addEventListener('input', () => this.refresh(), { signal })
    this.input.addEventListener('keydown', event => {
      const count = this.matches.length
      const key = event.key || keyCode(event.keyCode)
      switch (key) {
        case 'down':
        case 'up':
        case 'ArrowDown':
        case 'ArrowUp':
          if (count) this.highlight((this.active + (key === 'ArrowDown' || key === 'down' ? 1 : -1) + count) % count)
          event.preventDefault()
          break
        case 'enter':
        case 'Enter': this.invoke(this.active); break
        case 'esc':
        case 'Escape': this.dismiss(); break
      }
    }, { signal })
    this.list.addEventListener('click', event => {
      const row = (event.target as Element).closest<HTMLElement>('li[data-idx]')
      if (row) this.invoke(Number(row.dataset.idx))
    }, { signal })
    body.addEventListener('click', event => event.stopPropagation(), { signal })
    container.addEventListener('click', event => {
      if (event.target === container) this.dismiss()
    }, { signal })
    container.ownerDocument.addEventListener('keydown', event => {
      if (shortcutMatches(this.getOption('shortcut'), event)) this.show(event)
      for (const command of this.commands()) {
        if (shortcutMatches(command.shortcut, event)) command.handler(event)
      }
    }, { signal })
    this.on('changeOption', key => {
      if (key === 'commands') this.refresh()
      if (key === 'placeholder') this.input.placeholder = this.getOption(key) ?? ''
    })
  }

  show = (event?: { preventDefault(): void }) => {
    event?.preventDefault()
    this.refresh()
    this.container.classList.remove(this.c('hidden'))
    this.input.focus()
  }

  hide = () => { this.container.classList.add(this.c('hidden')) }

  private dismiss() {
    if (this.requestClose) this.requestClose()
    else this.hide()
  }

  private commands(): ICommand[] { return this.getOption('commands') ?? [] }

  private invoke(index: number) {
    const command = this.matches[index]
    if (command) {
      command.handler()
      this.dismiss()
    }
  }

  private refresh() {
    const query = this.input.value.trim()
    this.matches = query ? fuzzySearch(query, this.commands(), { key: 'title' }) : this.commands()
    this.list.replaceChildren()
    this.matches.forEach((command, index) => {
      const row = this.element('li', '', this.list)
      row.dataset.idx = String(index)
      this.element('span', 'title', row).textContent = command.title
      if (command.shortcut) this.element('span', 'shortcut', row).textContent = command.shortcut
    })
    this.list.classList.toggle(this.c('hidden'), !this.matches.length)
    this.highlight(this.matches.length ? 0 : -1)
  }

  private highlight(index: number) {
    this.list.children.item(this.active)?.classList.remove(this.c('active'))
    this.active = index
    const row = this.list.children.item(index) as HTMLElement | null
    if (!row) return
    row.classList.add(this.c('active'))
    if (row.offsetTop < this.list.scrollTop || row.offsetTop + row.offsetHeight > this.list.scrollTop + this.list.clientHeight) {
      row.scrollIntoView?.({ block: 'nearest' })
    }
  }
}

if (typeof exports !== 'undefined' && typeof module !== 'undefined') publishConstructor(module, CommandPalette)
