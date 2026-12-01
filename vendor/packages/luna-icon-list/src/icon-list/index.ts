// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors
import DragSelector, { Widget } from 'luna-drag-selector'

export interface IIcon {
  src: string
  name: string
  style?: Record<string, string | number>
}

export interface IOptions {
  theme?: string
  size?: number
  selectable?: boolean
  multiSelections?: boolean
  filter?: string | RegExp | ((icon: Icon) => boolean)
}

const prefix = 'luna-icon-list-'
const defaultSize = 48

export class Icon {
  readonly container: HTMLElement
  private picture: HTMLElement
  private image: HTMLImageElement
  private name: HTMLElement
  private label: HTMLElement
  private renderedName?: string
  private renderedSrc?: string

  constructor(list: IconList, readonly data: IIcon) {
    const doc = list.container.ownerDocument
    this.container = doc.createElement('div')
    Object.assign(this.container, { className: prefix + 'item', icon: this })
    this.picture = doc.createElement('div')
    this.picture.className = prefix + 'icon'
    this.image = doc.createElement('img')
    this.image.draggable = false
    this.image.alt = ''
    this.picture.append(this.image)
    this.name = doc.createElement('div')
    this.name.className = prefix + 'name'
    this.label = doc.createElement('div')
    this.label.className = prefix + 'name-wrapper'
    this.name.append(this.label)
    this.container.append(this.picture, this.name)
    this.render()
    this.setSize(Number(list.getOption('size')) || defaultSize)
  }

  render() {
    // The public name field accepts markup. Application escapes device labels.
    if (this.data.name !== this.renderedName) {
      this.label.innerHTML = this.data.name
      this.name.title = this.label.textContent || ''
      this.renderedName = this.data.name
    }
    if (this.data.src !== this.renderedSrc) {
      let src = this.data.src
      if (src.includes('&')) {
        const decoder = this.container.ownerDocument.createElement('textarea')
        decoder.innerHTML = src
        src = decoder.value
      }
      this.image.setAttribute('src', src)
      this.renderedSrc = this.data.src
    }
    const style = this.image.style
    style.cssText = ''
    for (const [key, value] of Object.entries(this.data.style || {})) {
      const property = key.startsWith('--') ? key : key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())
      style.setProperty(property, String(value))
      if (typeof value === 'number' && !style.getPropertyValue(property)) {
        style.setProperty(property, value + 'px')
      }
    }
  }

  setSize(size: number) {
    this.container.style.width = (Number.isFinite(size) && size > 0 ? size : defaultSize) + 16 + 'px'
  }

  select() { this.container.classList.add(prefix + 'selected') }
  deselect() { this.container.classList.remove(prefix + 'selected') }
}

export default class IconList extends Widget<IOptions> {
  private grid: HTMLElement
  private icons: Icon[] = []
  private visible: Icon[] = []
  private selected = new Set<Icon>()
  private anchor?: Icon
  private observer?: ResizeObserver
  private clickTimers = new Map<Icon, Set<ReturnType<typeof setTimeout>>>()
  private selector?: DragSelector
  private dragBase = new Set<Icon>()
  private extendDrag = false
  private swept = false

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'luna-icon-list', {
      size: options.size ?? defaultSize, filter: options.filter,
      selectable: options.selectable ?? true, multiSelections: options.multiSelections ?? false,
      theme: options.theme ?? 'light',
    })
    this.grid = container.ownerDocument.createElement('div')
    this.grid.className = prefix + 'icon-container'
    container.replaceChildren(this.grid)
    container.addEventListener('click', this.click)
    container.addEventListener('dblclick', this.doubleClick)
    container.addEventListener('contextmenu', this.contextMenu)
    container.addEventListener('pointerdown', this.prepareDrag, true)
    const Observer = container.ownerDocument.defaultView?.ResizeObserver
    if (Observer) {
      this.observer = new Observer(() => this.layout())
      this.observer.observe(this.grid)
    }
    this.on('changeOption', (key: keyof IOptions) => {
      if (key === 'filter') this.filter()
      if (key === 'size') {
        for (const icon of this.icons) icon.setSize(this.options.size ?? defaultSize)
        this.layout()
      }
      if (key === 'multiSelections' || key === 'selectable') {
        if (!this.options.selectable) this.select([])
        else if (!this.options.multiSelections) this.select([...this.selected].slice(-1))
        this.configureDrag()
      }
    })
    this.configureDrag()
  }

  setIcons(data: IIcon[]) {
    const top = this.container.scrollTop
    // A metadata update can arrive between the first click and its double-click
    // deadline. Keep the actual item and timer for every retained data record.
    const previous = new Map<IIcon, Icon[]>()
    for (let i = this.icons.length - 1; i >= 0; i--) {
      const icon = this.icons[i]
      const copies = previous.get(icon.data)
      if (copies) copies.push(icon)
      else previous.set(icon.data, [icon])
    }
    this.icons = data.map(entry => {
      const icon = previous.get(entry)?.pop()
      if (!icon) return new Icon(this, entry)
      icon.render()
      return icon
    })
    for (const copies of previous.values()) {
      for (const removed of copies) {
        this.cancelClicks(removed)
        removed.container.remove()
      }
    }
    this.filter()
    this.container.scrollTop = top
  }

  clear() {
    this.cancelClicks()
    this.select([])
    this.dragBase.clear()
    this.anchor = undefined
    this.icons = []
    this.visible = []
    this.grid.replaceChildren()
    this.layout()
  }

  append(data: IIcon) {
    const icon = new Icon(this, data)
    this.icons.push(icon)
    if (!this.matches(icon)) return
    this.visible.push(icon)
    this.grid.append(icon.container)
    this.layout()
  }

  private layout() {
    const size = Number(this.options.size) || defaultSize
    const columns = Math.max(1, Math.floor(this.grid.clientWidth / (size + 36)))
    this.grid.style.setProperty('--icon-columns', String(columns))
    this.grid.classList.toggle(prefix + 'grid', this.visible.length > columns)
  }

  private matches(icon: Icon) {
    const filter = this.options.filter
    if (typeof filter === 'function') return filter(icon)
    if (filter instanceof RegExp) return new RegExp(filter.source, filter.flags).test(icon.data.name)
    return !filter || icon.data.name.toLowerCase().includes(filter.trim().toLowerCase())
  }

  private filter() {
    const top = this.container.scrollTop
    this.visible = this.icons.filter(icon => this.matches(icon))
    const visible = new Set(this.visible)
    this.select([...this.selected].filter(icon => visible.has(icon)))
    for (const icon of this.dragBase) if (!visible.has(icon)) this.dragBase.delete(icon)
    if (this.anchor && !visible.has(this.anchor)) this.anchor = undefined
    for (const icon of this.icons) {
      if (!visible.has(icon)) {
        this.cancelClicks(icon)
        icon.container.remove()
      }
    }
    // Keep matching nodes in place so an unrelated filter update preserves focus.
    let cursor = this.grid.firstElementChild
    for (const icon of this.visible) {
      if (cursor === icon.container) cursor = cursor.nextElementSibling
      else this.grid.insertBefore(icon.container, cursor)
    }
    this.layout()
    this.container.scrollTop = top
  }

  private select(icons: Iterable<Icon>) {
    const previous = this.selected
    const next = new Set(icons)
    this.selected = next
    for (const icon of previous) if (!next.has(icon)) icon.deselect()
    for (const icon of next) {
      if (!previous.has(icon)) {
        icon.select()
        this.emit('select', icon)
      }
    }
    if (previous.size && !next.size) this.emit('deselect')
  }

  private hit(event: MouseEvent): Icon | undefined {
    const target = event.target as Element | null
    const region = target?.closest?.('.' + prefix + 'icon, .' + prefix + 'name')
    const item = region?.parentElement as (HTMLElement & { icon?: Icon }) | null
    if (item?.parentNode === this.grid) return item.icon
  }

  private selectClick(icon: Icon, event: MouseEvent) {
    if (!this.options.selectable) return
    if (this.options.multiSelections && event.shiftKey && this.anchor) {
      const a = this.visible.indexOf(this.anchor)
      const b = this.visible.indexOf(icon)
      this.select(this.visible.slice(Math.min(a, b), Math.max(a, b) + 1))
    } else if (this.options.multiSelections && (event.ctrlKey || event.metaKey)) {
      const next = new Set(this.selected)
      if (!next.delete(icon)) next.add(icon)
      this.select(next)
      this.anchor = icon
    } else {
      this.select([icon])
      this.anchor = icon
    }
  }

  private click = (event: MouseEvent) => {
    if (this.swept) { this.swept = false; return }
    const icon = this.hit(event)
    if (!icon) {
      this.select([])
      this.anchor = undefined
      return
    }
    event.stopPropagation()
    this.selectClick(icon, event)
    let timers = this.clickTimers.get(icon)
    if (!timers) this.clickTimers.set(icon, timers = new Set())
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (!timers.size) this.clickTimers.delete(icon)
      if (icon.container.parentElement === this.grid) this.emit('click', event, icon)
    }, 200)
    timers.add(timer)
  }

  private cancelClicks(icon?: Icon) {
    for (const [item, timers] of this.clickTimers) {
      if (icon && item !== icon) continue
      for (const timer of timers) clearTimeout(timer)
      this.clickTimers.delete(item)
    }
  }

  private doubleClick = (event: MouseEvent) => {
    const icon = this.hit(event)
    if (!icon) return
    event.stopPropagation()
    this.cancelClicks(icon)
    this.emit('dblclick', event, icon)
  }

  private contextMenu = (event: MouseEvent) => {
    const icon = this.hit(event)
    if (!icon) return
    event.preventDefault()
    event.stopPropagation()
    if (this.options.selectable && !this.selected.has(icon)) this.select([icon])
    this.anchor = icon
    this.emit('contextmenu', event, icon)
  }

  private prepareDrag = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.swept = false
    this.dragBase = new Set(this.selected)
    this.extendDrag = event.ctrlKey || event.metaKey
  }

  private configureDrag() {
    if (!this.options.multiSelections || !this.options.selectable) {
      if (this.selector) {
        this.removeSubComponent(this.selector)
        this.selector.destroy()
        this.selector = undefined
      }
      return
    }
    if (this.selector) return
    const selector = new DragSelector(this.container)
    this.selector = selector
    this.addSubComponent(selector)
    selector.on('select', () => {
      const area = this.container.querySelector<HTMLElement>('.luna-drag-selector-select-area')
      if (!this.swept && Math.max(parseFloat(area?.style.width || '0'), parseFloat(area?.style.height || '0')) < 4) return
      this.swept = true
      const hits = this.visible.filter(icon => selector.isSelected(icon.container))
      this.select(this.extendDrag ? [...this.dragBase, ...hits] : hits)
    })
    selector.on('cancel', () => {
      if (this.swept) this.select(this.dragBase)
      this.dragBase.clear()
    })
    selector.on('change', () => this.dragBase.clear())
  }

  destroy() {
    this.container.removeEventListener('click', this.click)
    this.container.removeEventListener('dblclick', this.doubleClick)
    this.container.removeEventListener('contextmenu', this.contextMenu)
    this.container.removeEventListener('pointerdown', this.prepareDrag, true)
    this.observer?.disconnect()
    this.cancelClicks()
    this.grid.remove()
    this.icons = []
    this.visible = []
    this.selected.clear()
    this.dragBase.clear()
    this.anchor = undefined
    super.destroy()
  }

  static Icon = Icon
  static default = IconList
}

export { IconList as 'module.exports' }
if (typeof module !== 'undefined' && typeof exports !== 'undefined') Object.assign(module, { exports: IconList })
