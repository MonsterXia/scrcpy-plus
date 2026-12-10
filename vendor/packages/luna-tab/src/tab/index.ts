// SPDX-License-Identifier: MIT
import { Widget, publishConstructor } from '@scrcpy-plus/luna-controls'

export interface ITab { id: string; title: string; closeable?: boolean }
export interface IOptions { theme?: string; height?: number }

export default class Tab extends Widget {
  private strip: HTMLDivElement
  private slider: HTMLDivElement
  private frame: HTMLDivElement

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'tab', options, { height: 30 })
    container.replaceChildren()
    this.frame = this.element('div', 'tabs-container', container)
    this.strip = this.element('div', 'tabs', this.frame)
    this.slider = this.element('div', 'slider', container)
    const { signal } = this.life
    this.strip.addEventListener('click', event => {
      const node = event.target as Element
      const row = node.closest<HTMLElement>('[data-id]')
      if (!row) return
      if (node.closest(this.c('.close'))) {
        event.stopPropagation()
        this.remove(row.dataset.id!)
      } else {
        this.select(row.dataset.id!)
      }
    }, { signal })
    this.strip.addEventListener('wheel', event => {
      event.preventDefault()
      this.strip.scrollLeft += event.deltaY
    }, { passive: false, signal })
    this.strip.addEventListener('scroll', () => this.indicate(), { signal })
    this.on('changeOption', name => { if (name === 'height') this.size() })
    this.size()
  }

  get length() { return this.strip.childElementCount }

  insert(pos: number, tab: ITab) {
    const row = this.element('div', 'item')
    row.dataset.id = tab.id
    this.element('span', 'title', row)
    this.describe(row, tab)
    this.strip.insertBefore(row, this.strip.children.item(pos))
    this.indicate()
  }

  update(tab: ITab) {
    const row = this.rows().find(item => item.dataset.id === tab.id)
    if (row) this.describe(row, tab)
    this.indicate()
  }

  private describe(row: HTMLElement, tab: ITab) {
    row.querySelector(this.c('.title'))!.textContent = tab.title
    if (tab.closeable && !row.dataset.closeable) {
      row.dataset.closeable = 'true'
      const area = this.element('div', 'close-container', row)
      this.element('span', 'icon-close', this.element('div', 'close', area))
    } else if (!tab.closeable && row.dataset.closeable) {
      delete row.dataset.closeable
      row.querySelector(this.c('.close-container'))?.remove()
    }
  }

  append(tab: ITab) { this.insert(this.length, tab) }

  remove(id: string) {
    if (this.length > 1) this.removeRow(id)
  }

  // React owns the lifetime of its children, including the final item.
  removeRow(id: string, notifyClose = true) {
    for (const row of this.rows()) {
      if (row.dataset.id !== id) continue
      const neighbour = (row.nextElementSibling || row.previousElementSibling) as HTMLElement | null
      row.remove()
      if (row.classList.contains(this.c('selected'))) {
        if (neighbour) this.select(neighbour.dataset.id!)
        else this.deselect()
      }
      if (notifyClose && row.dataset.closeable) this.emit('close', id)
    }
    this.indicate()
  }

  select(id: string) {
    for (const row of this.rows()) {
      const match = row.dataset.id === id
      row.classList.toggle(this.c('selected'), match)
      if (match) {
        const start = row.offsetLeft
        const end = start + row.offsetWidth
        if (start < this.strip.scrollLeft) this.strip.scrollLeft = start
        else if (end > this.strip.scrollLeft + this.strip.clientWidth) this.strip.scrollLeft = end - this.strip.clientWidth
        this.emit('select', id)
      }
    }
    this.indicate()
  }

  deselect() {
    for (const row of this.rows()) row.classList.remove(this.c('selected'))
    this.indicate()
    this.emit('deselect')
  }

  private rows() { return Array.from(this.strip.children) as HTMLElement[] }

  private size() {
    this.frame.style.height = (this.getOption('height') ?? 30) + 'px'
    this.indicate()
  }

  private indicate() {
    const row = this.strip.querySelector<HTMLElement>(this.c('.selected'))
    this.slider.style.width = (row?.offsetWidth || 0) + 'px'
    if (row) this.slider.style.left = (row.offsetLeft - this.strip.scrollLeft) + 'px'
  }
}

if (typeof exports !== 'undefined' && typeof module !== 'undefined') publishConstructor(module, Tab)
