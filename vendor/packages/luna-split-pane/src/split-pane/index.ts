// SPDX-License-Identifier: MIT
import Component, { type IComponentOptions } from '../share/Component.js'

export interface IOptions extends IComponentOptions { direction?: 'horizontal' | 'vertical' }
export interface IElOptions { minSize?: number; weight?: number; visible?: boolean }
interface Pane extends Required<IElOptions> { el: HTMLElement; size: number }
interface Drag { first: Pane; second: Pane; origin: number; initial: number; span: number; id: number; changed: boolean }

// Reserve each constrained pane's minimum, then share the remaining space by weight.
function distribute(panes: Pane[], space: number) {
  const minimum = panes.reduce((sum, pane) => sum + pane.minSize, 0)
  if (minimum >= space && minimum > 0) {
    for (const pane of panes) pane.size = space * pane.minSize / minimum
    return
  }
  let free = panes.slice()
  while (free.length) {
    const weight = free.reduce((sum, pane) => sum + pane.weight, 0)
    const constrained = free.filter(pane => space * pane.weight / weight < pane.minSize)
    if (!constrained.length) {
      for (const pane of free) pane.size = space * pane.weight / weight
      break
    }
    for (const pane of constrained) { pane.size = pane.minSize; space -= pane.size }
    free = free.filter(pane => !constrained.includes(pane))
  }
}

export default class SplitPane extends Component<IOptions> {
  private panes: Pane[] = []
  private bars: HTMLElement[] = []
  private drag?: Drag
  private observer?: ResizeObserver

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'luna-split-pane', { theme: 'light', direction: 'horizontal', ...options })
    const Observer = container.ownerDocument.defaultView?.ResizeObserver
    if (Observer) {
      this.observer = new Observer(() => this.layout())
      this.observer.observe(container)
    }
    this.on('changeOption', key => { if (key === 'direction') this.rebuild() })
    container.addEventListener('pointerdown', this.start)
    this.rebuild()
  }

  append(el: HTMLElement, options: IElOptions = {}) {
    if (this.panes.some(pane => pane.el === el)) { this.update(el, options); return }
    const last = this.panes.at(-1)
    let weight = options.weight
    if (!(weight && weight > 0 && Number.isFinite(weight))) {
      weight = last ? last.weight / 2 : 100
      if (last) last.weight = weight
    }
    this.panes.push({ el, size: 0, weight, minSize: Math.max(0, options.minSize ?? 24), visible: options.visible ?? true })
    if (el.parentNode !== this.container) this.container.append(el)
    this.rebuild()
  }

  update(el: HTMLElement, options: IElOptions) {
    const pane = this.panes.find(item => item.el === el)
    if (!pane) return
    if (Number.isFinite(options.weight) && options.weight! > 0) pane.weight = options.weight!
    if (Number.isFinite(options.minSize)) pane.minSize = Math.max(0, options.minSize!)
    if (options.visible !== undefined && options.visible !== pane.visible) {
      pane.visible = options.visible
      this.rebuild()
    } else this.layout()
  }

  remove(el: HTMLElement, detach = true) {
    const index = this.panes.findIndex(pane => pane.el === el)
    if (index < 0) return
    this.panes.splice(index, 1)
    if (detach) el.remove()
    this.rebuild()
  }

  private get horizontal() { return this.options.direction !== 'vertical' }
  private get visible() { return this.panes.filter(pane => pane.visible) }

  private rebuild() {
    this.stop()
    this.bars.forEach(bar => bar.remove())
    this.bars = []
    this.container.classList.toggle(this.c('vertical'), !this.horizontal)
    this.container.classList.toggle(this.c('horizontal'), this.horizontal)
    for (const pane of this.panes) pane.el.hidden = !pane.visible
    for (const [index, pane] of this.visible.slice(0, -1).entries()) {
      const bar = this.container.ownerDocument.createElement('div')
      bar.className = this.c('resizer')
      bar.dataset.idx = String(index)
      pane.el.after(bar)
      this.bars.push(bar)
    }
    this.layout()
  }

  private layout() {
    if (this.drag || this.disposed) return
    const panes = this.visible
    distribute(panes, this.horizontal ? this.container.clientWidth : this.container.clientHeight)
    this.position(panes)
  }

  private position(panes: Pane[]) {
    let edge = 0
    panes.forEach((pane, index) => {
      edge += pane.size
      pane.el.style.width = this.horizontal ? pane.size + 'px' : ''
      pane.el.style.height = this.horizontal ? '' : pane.size + 'px'
      const bar = this.bars[index]
      if (bar) {
        bar.style.left = this.horizontal ? (edge - 2) + 'px' : ''
        bar.style.top = this.horizontal ? '' : (edge - 2) + 'px'
      }
    })
  }

  private start = (event: PointerEvent) => {
    if (event.button !== 0 || this.drag) return
    const index = this.bars.indexOf(event.target as HTMLElement)
    if (index < 0) return
    const panes = this.visible, first = panes[index], second = panes[index + 1]
    this.drag = { first, second, origin: this.horizontal ? event.clientX : event.clientY, initial: first.size,
      span: first.size + second.size, id: event.pointerId, changed: false }
    event.preventDefault()
    const doc = this.container.ownerDocument
    doc.addEventListener('pointermove', this.move)
    doc.addEventListener('pointerup', this.finish)
    doc.addEventListener('pointercancel', this.cancel)
    doc.defaultView?.addEventListener('blur', this.cancel)
  }

  private move = (event: PointerEvent) => {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.id || drag.span < drag.first.minSize + drag.second.minSize) return
    const delta = (this.horizontal ? event.clientX : event.clientY) - drag.origin
    drag.first.size = Math.min(drag.span - drag.second.minSize, Math.max(drag.first.minSize, drag.initial + delta))
    drag.second.size = drag.span - drag.first.size
    drag.changed = drag.first.size !== drag.initial
    this.position(this.visible)
  }

  private finish = (event: PointerEvent) => {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.id) return
    this.move(event)
    this.stop()
    if (drag.changed && drag.span) {
      const total = drag.first.weight + drag.second.weight
      drag.first.weight = total * drag.first.size / drag.span
      drag.second.weight = total - drag.first.weight
    }
    this.layout()
    this.emit('resize', this.panes.map(pane => pane.weight))
  }

  private cancel = () => { this.stop(); this.layout() }
  private stop() {
    this.drag = undefined
    const doc = this.container.ownerDocument
    doc.removeEventListener('pointermove', this.move)
    doc.removeEventListener('pointerup', this.finish)
    doc.removeEventListener('pointercancel', this.cancel)
    doc.defaultView?.removeEventListener('blur', this.cancel)
  }

  destroy(keepElements = false) {
    this.stop()
    this.observer?.unobserve(this.container)
    this.observer?.disconnect?.()
    this.container.removeEventListener('pointerdown', this.start)
    for (const bar of this.bars) bar.remove()
    if (!keepElements) for (const pane of this.panes) pane.el.remove()
    this.bars = []
    this.panes = []
    super.destroy()
  }
}

// The generated CommonJS main can be constructed directly as well as via .default.
if (typeof module !== 'undefined' && module.exports?.default === SplitPane) {
  module.exports = Object.assign(SplitPane, { default: SplitPane })
}
