// SPDX-License-Identifier: MIT
import $ from 'licia/$.js'
import { ToolbarFrame } from './frame.js'

export type IButtonState = '' | 'hover' | 'active'
export interface INumberOptions { min?: number; max?: number; step?: number }
type Content = string | HTMLElement
type Choices = Record<string, string>
type Handler = (...args: any[]) => void

function setContent(element: HTMLElement, content: Content) {
  if (typeof content === 'string') element.innerHTML = content
  else element.replaceChildren(content)
}

export default class Toolbar extends ToolbarFrame {
  private readonly items = new Set<LunaToolbarItem>()

  constructor(container: HTMLElement, options: { theme?: string } = {}) {
    super(container, { theme: options.theme ?? 'light' })
  }

  private append<T extends LunaToolbarItem>(item: T) {
    this.items.add(item)
    this.container.append(item.container)
    return item
  }

  remove(item: LunaToolbarItem) {
    if (this.items.delete(item)) item.detach()
  }

  clear() {
    for (const item of this.items) item.detach()
    this.items.clear()
  }

  destroy() {
    this.clear()
    super.destroy()
  }

  appendText(text: string) { return this.append(new LunaToolbarText(this, text)) }
  appendButton(content: Content, handler: Handler, state?: IButtonState) {
    return this.append(new LunaToolbarButton(this, content, handler, state))
  }
  appendHtml(html: Content) { return this.append(new LunaToolbarHtml(this, html)) }
  appendSelect(key: string, value: string, choices: Choices): LunaToolbarSelect
  appendSelect(key: string, value: string, title: string, choices: Choices): LunaToolbarSelect
  appendSelect(key: string, value: string, label: string | Choices, choices: Choices = {}) {
    const title = typeof label === 'string' ? label : ''
    return this.append(new LunaToolbarSelect(this, key, value, title, typeof label === 'string' ? choices : label))
  }
  appendNumber(key: string, value: number, options?: INumberOptions) {
    return this.append(new LunaToolbarNumber(this, key, value, options))
  }
  appendSeparator() { return this.append(new ToolbarSeparator(this)) }
  appendSpace() { return this.append(new LunaToolbarSpace(this)) }
  appendInput(key: string, value: string, placeholder = '') {
    return this.append(new LunaToolbarInput(this, key, value, placeholder))
  }
  appendCheckbox(key: string, value: boolean, label: string) {
    return this.append(new LunaToolbarCheckbox(this, key, value, label))
  }
}

export class LunaToolbarItem {
  readonly container: HTMLElement
  readonly $container: $.$
  constructor(readonly toolbar: Toolbar, readonly key: string, public value: any, type: string) {
    this.container = toolbar.container.ownerDocument.createElement('div')
    this.container.className = toolbar.c('item item-' + type)
    this.$container = $(this.container)
  }

  detach() { this.container.remove() }
  disable() { this.container.classList.add('luna-toolbar-disabled'); this.container.inert = true }
  enable() { this.container.classList.remove('luna-toolbar-disabled'); this.container.inert = false }

  protected control<K extends keyof HTMLElementTagNameMap>(tag: K) {
    const element = this.container.ownerDocument.createElement(tag)
    this.container.append(element)
    return element
  }

  protected onChange(value: any) {
    this.toolbar.emit('change', this.key, value, this.value)
    this.value = value
  }
}

export class LunaToolbarSelect extends LunaToolbarItem {
  private readonly select = this.control('select')
  constructor(toolbar: Toolbar, key: string, value: string, title: string, options: Choices) {
    super(toolbar, key, value, 'select')
    this.select.title = title
    this.setOptions(options)
    this.select.onchange = () => this.onChange(this.select.value)
  }

  setValue(value: string) {
    this.value = value
    this.select.value = value
  }

  setOptions(options: Choices) {
    this.select.replaceChildren()
    for (const [label, value] of Object.entries(options)) {
      const option = this.container.ownerDocument.createElement('option')
      option.value = value
      option.textContent = label
      option.selected = value === this.value
      this.select.append(option)
    }
  }
}

export class LunaToolbarInput extends LunaToolbarItem {
  constructor(toolbar: Toolbar, key: string, value: string, placeholder: string) {
    super(toolbar, key, value, 'input')
    const input = this.control('input')
    input.type = 'text'
    input.placeholder = placeholder
    input.value = value
    input.onchange = () => this.onChange(input.value)
  }
}

export class LunaToolbarNumber extends LunaToolbarItem {
  constructor(toolbar: Toolbar, key: string, value: number, options: INumberOptions = {}) {
    super(toolbar, key, value, 'number')
    const input = this.control('input')
    input.type = 'number'
    input.min = String(options.min ?? 0)
    input.max = String(options.max ?? 10)
    input.step = String(options.step ?? 1)
    input.value = String(value)
    input.onchange = () => this.onChange(Number(input.value))
  }
}

class ToolbarSeparator extends LunaToolbarItem {
  constructor(toolbar: Toolbar) { super(toolbar, '', '', 'separator') }
}

export class LunaToolbarSpace extends LunaToolbarItem {
  constructor(toolbar: Toolbar) { super(toolbar, '', '', 'space') }
}

export class LunaToolbarText extends LunaToolbarItem {
  constructor(toolbar: Toolbar, text: string) {
    super(toolbar, '', '', 'text')
    this.setText(text)
  }
  setText(text: string) { this.container.textContent = text }
}

export class LunaToolbarButton extends LunaToolbarItem {
  private readonly button = this.control('button')
  private handler?: Handler
  constructor(toolbar: Toolbar, content: Content, handler: Handler, state: IButtonState = '') {
    super(toolbar, '', '', 'button')
    this.button.type = 'button'
    setContent(this.button, content)
    this.setState(state)
    this.setHandler(handler)
  }
  setState(state: IButtonState) {
    this.button.classList.toggle('luna-toolbar-hover', state === 'hover')
    this.button.classList.toggle('luna-toolbar-active', state === 'active')
  }
  setHandler(handler: Handler) {
    const target = $(this.button)
    if (this.handler) target.off('click', this.handler)
    this.handler = handler
    target.on('click', handler)
  }
}

export class LunaToolbarHtml extends LunaToolbarItem {
  constructor(toolbar: Toolbar, html: Content) {
    super(toolbar, '', '', 'html')
    setContent(this.container, html)
  }
}

let nextCheckbox = 0
export class LunaToolbarCheckbox extends LunaToolbarItem {
  private readonly input = this.control('input')
  constructor(toolbar: Toolbar, key: string, value: boolean, label: string) {
    super(toolbar, key, value, 'checkbox')
    this.input.type = 'checkbox'
    this.input.id = 'luna-toolbar-checkbox-' + ++nextCheckbox
    this.input.checked = value
    this.input.onchange = () => this.onChange(this.input.checked)
    const caption = this.control('label')
    caption.htmlFor = this.input.id
    caption.textContent = label
  }
  setValue(value: boolean) {
    this.input.checked = value
    this.value = value
  }
}

// The historical CJS entry itself is constructible.
if (typeof module !== 'undefined' && typeof exports !== 'undefined' && exports.default === Toolbar) {
  module.exports = Object.assign(Toolbar, exports)
}
