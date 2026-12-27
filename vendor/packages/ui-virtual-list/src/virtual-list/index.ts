// SPDX-License-Identifier: MIT
import Component from '../share/Component.js'

export interface IOptions {
  autoScroll?: boolean
  theme?: string
}

// Row offsets are cumulative CSS pixels. Unknown rows use an estimate until
// measured in the same width and CSS context as the visible rows.
export default class VirtualList extends Component<IOptions> {
  private items: HTMLElement[] = []
  private heights = new WeakMap<HTMLElement, number>()
  private widths = new WeakMap<HTMLElement, number>()
  private widest = 0
  private offsets = [0]
  private measuredThrough = 0
  private frame = 0
  private explicitEnd = false
  private following = true
  private heldAt?: number
  private anchor?: HTMLElement
  private width = -1
  private extent: HTMLDivElement
  private visible: HTMLDivElement
  private measure: HTMLDivElement
  private resize: ResizeObserver

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'ui-virtual-list', {
      theme: 'light',
      autoScroll: false,
      ...options,
    })
    const doc = container.ownerDocument
    this.extent = doc.createElement('div')
    this.visible = doc.createElement('div')
    this.measure = doc.createElement('div')
    this.extent.className = this.c('items-space')
    this.visible.className = this.c('items')
    this.measure.className = this.c('fake-items')
    this.measure.setAttribute('aria-hidden', 'true')
    this.extent.append(this.visible, this.measure)
    container.append(this.extent)
    container.addEventListener('scroll', this.scroll, { passive: true })
    container.addEventListener('pointerdown', this.hold)
    container.addEventListener('click', this.hold)
    this.resize = new ResizeObserver(() => {
      if (this.width !== container.clientWidth) this.update()
      else this.schedule()
    })
    this.resize.observe(container)
    this.on('changeOption', () => this.schedule())
  }

  clear() {
    this.setItems([])
  }

  append(el: HTMLElement) {
    this.items.push(el)
    this.schedule()
  }

  setItems(elements: HTMLElement[]) {
    this.anchor = undefined
    this.items = elements.slice()
    this.widest = 0
    this.widths = new WeakMap()
    this.offsets = [0]
    this.measuredThrough = 0
    if (!elements.length) {
      this.visible.replaceChildren()
      this.extent.style.height = '0px'
      this.following = true
      this.heldAt = undefined
    }
    this.schedule()
  }

  remove(el: HTMLElement) {
    const index = this.items.indexOf(el)
    if (index < 0) return
    this.items.splice(index, 1)
    const width = this.widths.get(el)
    this.widths.delete(el)
    this.heights.delete(el)
    if (width === this.widest) this.recalculateWidth()
    this.invalidate(index)
    this.schedule()
  }

  update(el?: HTMLElement) {
    if (el) {
      const i = this.items.indexOf(el)
      if (i < 0) return
      this.heights.delete(el)
      const width = this.widths.get(el)
      this.widths.delete(el)
      if (width === this.widest) this.recalculateWidth()
      this.invalidate(i)
    } else {
      this.width = this.container.clientWidth
      this.heights = new WeakMap()
      this.widths = new WeakMap()
      this.widest = 0
      this.measuredThrough = 0
      this.offsets = [0]
    }
    this.schedule()
  }

  scrollToEnd() {
    this.anchor = undefined
    this.heldAt = undefined
    this.explicitEnd = true
    this.following = true
    this.layoutOffsets()
    this.container.scrollTop = this.container.scrollHeight
    this.schedule()
  }

  // Keep the requested row in view while estimated heights above it settle.
  scrollToItem(item: HTMLElement) {
    if (!this.items.includes(item)) return
    this.hold()
    this.anchor = item
    this.container.scrollLeft = 0
    this.schedule()
  }

  private invalidate(index: number) {
    this.measuredThrough = Math.min(index, this.measuredThrough)
    this.offsets.length = Math.min(index + 1, this.offsets.length)
  }

  private hold = () => {
    this.anchor = undefined
    this.heldAt = this.container.scrollTop
    this.following = false
    this.explicitEnd = false
  }

  private scroll = () => {
    const { scrollHeight, scrollTop, clientHeight } = this.container
    if (this.heldAt === scrollTop) return
    this.anchor = undefined
    this.heldAt = undefined
    this.following = scrollHeight - scrollTop - clientHeight <= 2
    if (!this.following) this.explicitEnd = false
    this.schedule()
  }

  private schedule() {
    if (!this.frame && !this.disposed)
      this.frame = requestAnimationFrame(this.render)
  }

  private layoutOffsets() {
    for (let i = this.offsets.length - 1; i < this.items.length; i++) {
      this.offsets.push(
        this.offsets[i] + (this.heights.get(this.items[i]) ?? 20),
      )
    }
    this.extent.style.height = this.offsets[this.items.length] + 'px'
    this.extent.style.setProperty('--row-width', this.widest + 'px')
  }

  private recalculateWidth() {
    this.widest = this.items.reduce(
      (max, row) => Math.max(max, this.widths.get(row) || 0),
      0,
    )
    this.extent.style.setProperty('--row-width', this.widest + 'px')
  }

  private rowAt(pixel: number) {
    let low = 0,
      high = this.items.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.offsets[mid + 1] <= pixel) low = mid + 1
      else high = mid
    }
    return low
  }

  private render = () => {
    this.frame = 0
    const host = this.container
    if (!host.clientWidth || !host.clientHeight) return
    this.layoutOffsets()
    const anchor = this.anchor ? this.items.indexOf(this.anchor) : -1
    if (anchor >= 0) {
      host.scrollTop = Math.max(0, this.offsets[anchor] - host.clientHeight / 4)
      this.heldAt = host.scrollTop
    }
    const follow =
      this.explicitEnd || (this.following && this.options.autoScroll)
    const top = follow
      ? Math.max(0, this.offsets[this.items.length] - host.clientHeight)
      : host.scrollTop
    const first = this.rowAt(Math.max(0, top - host.clientHeight))
    const end = Math.min(
      this.items.length,
      1 + this.rowAt(top + 2 * host.clientHeight),
    )
    const rows = this.items.slice(first, end)
    const keep = new Set(rows)
    for (const child of Array.from(this.visible.children)) {
      if (!keep.has(child as HTMLElement)) child.remove()
    }
    let cursor = this.visible.firstElementChild
    for (const row of rows) {
      if (row !== cursor) this.visible.insertBefore(row, cursor)
      else cursor = cursor.nextElementSibling
    }
    const background: HTMLElement[] = []
    const start = this.measuredThrough
    while (
      this.measuredThrough < this.items.length &&
      background.length < 192
    ) {
      const row = this.items[this.measuredThrough++]
      if (!keep.has(row)) background.push(row)
    }
    this.measure.append(...background)
    let dirty = this.items.length
    for (const row of rows.concat(background)) {
      const height = row.getBoundingClientRect().height
      const width = Math.max(row.offsetWidth, row.scrollWidth)
      this.widths.set(row, width)
      this.widest = Math.max(this.widest, width)
      if (this.heights.get(row) !== height) {
        this.heights.set(row, height)
        dirty = Math.min(dirty, keep.has(row) ? first : start)
      }
    }
    this.measure.replaceChildren()
    this.extent.style.setProperty('--row-width', this.widest + 'px')
    if (dirty < this.items.length) {
      this.offsets.length = dirty + 1
      this.layoutOffsets()
    }
    this.visible.style.top = this.offsets[first] + 'px'
    if (follow) host.scrollTop = host.scrollHeight
    if (dirty < this.items.length || this.measuredThrough < this.items.length)
      this.schedule()
    else {
      this.explicitEnd = false
      this.anchor = undefined
    }
  }

  destroy() {
    this.resize.disconnect()
    this.container.removeEventListener('scroll', this.scroll)
    this.container.removeEventListener('pointerdown', this.hold)
    this.container.removeEventListener('click', this.hold)
    cancelAnimationFrame(this.frame)
    this.items = []
    this.extent.remove()
    super.destroy()
  }
}
// The historical CommonJS entry is directly constructible as well as .default.
if (
  typeof exports !== 'undefined' &&
  typeof module !== 'undefined' &&
  exports.default === VirtualList
) {
  module.exports = Object.assign(VirtualList, { default: VirtualList })
}
