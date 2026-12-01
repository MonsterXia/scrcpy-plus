// SPDX-License-Identifier: MIT
import { Widget, publishConstructor } from '@scrcpy-plus/luna-controls'
import $ from 'licia/$.js'
import { markdown, matches, progress } from './format.js'

type ButtonHandler = (this: HTMLElement, ...args: any[]) => void

export interface INumberOptions { min?: number; max?: number; step?: number; range?: boolean }
export interface IOptions {
  theme?: string
  separatorCollapse?: boolean
  filter?: string | RegExp | ((item: LunaSettingItem) => boolean)
}

export default class Setting extends Widget {
  private items: LunaSettingItem[] = []
  private selected?: LunaSettingItem

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'setting', options, { separatorCollapse: true, filter: '' })
    container.addEventListener('click', event => {
      const row = (event.target as Element).closest(this.c('.item'))
      const item = this.items.find(item => item.container === row)
      if (!item) return
      this.selected?.deselect()
      this.selected = item
      item.select()
    }, { signal: this.life.signal })
    this.on('changeOption', key => {
      if (key === 'filter') {
        for (const item of this.items) {
          if (this.visible(item)) this.container.append(item.container)
          else item.detach()
        }
      }
    })
  }

  private visible(item: LunaSettingItem) {
    const filter = this.getOption('filter')
    return typeof filter === 'function' ? filter(item) : matches(item.text(), filter)
  }

  private add<T extends LunaSettingItem>(item: T): T {
    this.items.push(item)
    if (this.visible(item)) this.container.append(item.container)
    return item
  }

  appendTitle(title: string, level = 1) { return this.add(new LunaSettingTitle(this, title, level)) }
  appendMarkdown(source: string) { return this.add(new LunaSettingMarkdown(this, source)) }
  appendHtml(html: string | HTMLElement) { return this.add(new LunaSettingHtml(this, html)) }

  appendSeparator() {
    const last = this.items.at(-1)
    if (this.getOption('separatorCollapse') && last instanceof LunaSettingSeparator) return last
    return this.add(new LunaSettingSeparator(this))
  }

  appendButton(label: string, handler: ButtonHandler): LunaSettingButton
  appendButton(title: string, description: string, handler: ButtonHandler): LunaSettingButton
  appendButton(label: string, description: string | ButtonHandler, handler?: ButtonHandler) {
    if (typeof description === 'function') return this.add(new LunaSettingButton(this, '', label, description))
    return this.add(new LunaSettingButton(this, label, description, handler!))
  }

  appendInput(key: string, value: string, title: string, description = '') {
    return this.add(new LunaSettingInput(this, key, value, title, description))
  }

  appendCheckbox(key: string, value: boolean, title: string, description?: string) {
    return this.add(new LunaSettingCheckbox(this, key, value, description ? title : '', description || title))
  }

  appendSelect(key: string, value: string, title: string, description: string | Record<string, string>, options?: Record<string, string>) {
    return this.add(new LunaSettingSelect(this, key, value, title,
      typeof description === 'string' ? description : '', typeof description === 'string' ? options || {} : description))
  }

  appendNumber(key: string, value: number, title: string, description: string | INumberOptions = '', options?: INumberOptions) {
    return this.add(new LunaSettingNumber(this, key, value, title,
      typeof description === 'string' ? description : '', typeof description === 'string' ? options : description))
  }

  remove(item: LunaSettingItem) {
    const index = this.items.indexOf(item)
    if (index < 0) return
    if (this.selected === item) { item.deselect(); this.selected = undefined }
    this.items.splice(index, 1)
    item.detach()
  }

  clear() {
    this.selected?.deselect()
    this.selected = undefined
    for (const item of this.items) item.detach()
    this.items = []
  }

  destroy() { this.clear(); super.destroy() }
}

export class LunaSettingItem {
  container: HTMLDivElement
  $container: ReturnType<typeof $>
  protected control?: HTMLInputElement | HTMLSelectElement | HTMLButtonElement

  constructor(public setting: Setting, public key: string, public value: any, type: string) {
    this.container = setting.element('div', 'item item-' + type)
    this.container.tabIndex = 0
    Object.assign(this.container, { settingItem: this })
    this.$container = $(this.container)
  }

  select() { this.container.classList.add(this.setting.c('selected')) }
  deselect() { this.container.classList.remove(this.setting.c('selected')) }
  detach() { this.container.remove() }
  text() { return this.container.textContent || '' }
  disable() { this.toggle(true) }
  enable() { this.toggle(false) }

  private toggle(disabled: boolean) {
    this.container.classList.toggle(this.setting.c('disabled'), disabled)
    if (this.control) this.control.disabled = disabled
  }

  protected field(title: string, description?: string) {
    this.setting.element('div', 'title', this.container).textContent = title
    if (description !== undefined) this.setting.element('div', 'description', this.container).innerHTML = markdown(description)
    return this.setting.element('div', 'control', this.container)
  }

  protected changed(value: any) {
    if (this.value === value) return
    const old = this.value
    this.setting.emit('change', this.key, value, old)
    this.value = value
  }
}

export class LunaSettingTitle extends LunaSettingItem {
  constructor(setting: Setting, title: string, level: number) {
    super(setting, '', '', 'title')
    this.container.classList.add(setting.c('level-' + level))
    this.container.textContent = title
  }
}
export class LunaSettingSeparator extends LunaSettingItem {
  constructor(setting: Setting) { super(setting, '', '', 'separator') }
}
export class LunaSettingHtml extends LunaSettingItem {
  constructor(setting: Setting, html: string | HTMLElement) {
    super(setting, '', '', 'html')
    if (typeof html === 'string') this.container.innerHTML = html
    else this.container.append(html)
  }
}
export class LunaSettingMarkdown extends LunaSettingItem {
  constructor(setting: Setting, source: string) {
    super(setting, '', '', 'markdown')
    this.container.innerHTML = markdown(source)
  }
}
export class LunaSettingButton extends LunaSettingItem {
  constructor(setting: Setting, title: string, description: string, handler: ButtonHandler) {
    super(setting, '', '', 'button')
    const button = setting.element('button', '', this.field(description ? title : ''))
    button.type = 'button'
    button.textContent = description || title
    $(button).on('click', handler)
    this.control = button
  }
}

export class LunaSettingInput extends LunaSettingItem {
  private input: HTMLInputElement
  constructor(setting: Setting, key: string, value: string, title: string, description = '') {
    super(setting, key, value, 'input')
    this.input = setting.element('input', '', this.field(title, description))
    this.input.type = 'text'
    this.control = this.input
    this.setValue(value)
    this.input.addEventListener('change', () => this.changed(this.input.value))
  }
  setValue(value: string) { this.value = this.input.value = value }
}

let checkboxId = 0
export class LunaSettingCheckbox extends LunaSettingItem {
  private input: HTMLInputElement
  constructor(setting: Setting, key: string, value: boolean, title: string, description: string) {
    super(setting, key, value, 'checkbox')
    const field = this.field(title)
    this.input = setting.element('input', '', field)
    this.input.type = 'checkbox'
    this.input.id = setting.c('checkbox-' + ++checkboxId)
    const label = setting.element('label', '', field)
    label.htmlFor = this.input.id
    label.innerHTML = markdown(description)
    this.control = this.input
    this.setValue(value)
    this.input.addEventListener('change', () => this.changed(this.input.checked))
  }
  setValue(value: boolean) { this.input.checked = this.value = value }
}

export class LunaSettingSelect extends LunaSettingItem {
  private selectInput: HTMLSelectElement
  constructor(setting: Setting, key: string, value: string, title: string, description: string, options: Record<string, string>) {
    super(setting, key, value, 'select')
    this.selectInput = setting.element('select', '', setting.element('div', 'select', this.field(title, description)))
    this.control = this.selectInput
    this.setOptions(options)
    this.selectInput.addEventListener('change', () => this.changed(this.selectInput.value))
  }
  setOptions(values: Record<string, string>) {
    this.selectInput.replaceChildren()
    for (const [label, value] of Object.entries(values)) {
      const option = this.setting.element('option', '', this.selectInput)
      option.value = value
      option.textContent = label
      option.selected = value === this.value
    }
  }
  setValue(value: string) { this.value = this.selectInput.value = value }
}

export class LunaSettingNumber extends LunaSettingItem {
  private input: HTMLInputElement
  private display?: HTMLElement
  private bar?: HTMLElement

  constructor(setting: Setting, key: string, value: number, title: string, description: string, options: INumberOptions = {}) {
    super(setting, key, value, 'number')
    const { min = 0, max = 10, step = 1, range } = options
    const field = this.field(title, description)
    let parent = field
    if (range) {
      field.append(String(min))
      parent = setting.element('div', 'range-container', field)
      const track = setting.element('div', 'range-track', parent)
      this.bar = setting.element('div', 'range-track-progress', setting.element('div', 'range-track-bar', track))
      this.display = setting.element('span', 'value', field)
      field.append('/' + max)
    }
    this.input = setting.element('input', '', parent)
    Object.assign(this.input, { type: range ? 'range' : 'number', min, max, step })
    this.control = this.input
    this.setValue(value)
    this.input.addEventListener('input', () => this.refresh())
    this.input.addEventListener('change', () => this.changed(Number(this.input.value)))
  }
  setValue(value: number) {
    this.value = value
    this.input.value = String(value)
    this.refresh()
  }
  private refresh() {
    if (this.display) this.display.textContent = this.input.value
    if (this.bar) this.bar.style.width = progress(Number(this.input.value), Number(this.input.min), Number(this.input.max))
  }
}

if (typeof exports !== 'undefined' && typeof module !== 'undefined') publishConstructor(module, Setting)
