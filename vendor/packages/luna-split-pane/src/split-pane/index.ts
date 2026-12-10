// SPDX-License-Identifier: MIT
import Component, { type IComponentOptions } from '../share/Component.js'

export interface IOptions extends IComponentOptions { direction?: 'horizontal' | 'vertical'; separatorLabel?: string }
export interface IElOptions { minSize?: number; weight?: number; visible?: boolean }
interface Pane extends Required<IElOptions> { el: HTMLElement; size: number }
interface Drag { first: Pane; second: Pane; origin: number; initial: number; span: number; id: number; changed: boolean }
let nextPaneId = 0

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
    this.on('changeOption', key => {
      if (key === 'direction') this.rebuild()
      if (key === 'separatorLabel') this.labelBars()
    })
    container.addEventListener('pointerdown', this.start)
    container.addEventListener('keydown', this.keyDown)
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
    const minSize = options.minSize ?? 24
    this.panes.push({ el, size: 0, weight, minSize: Number.isFinite(minSize) ? Math.max(0, minSize) : 24,
      visible: options.visible ?? true })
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
      bar.tabIndex = 0
      bar.setAttribute('role', 'separator')
      bar.setAttribute('aria-orientation', this.horizontal ? 'vertical' : 'horizontal')
      if (!pane.el.id) {
        const doc = this.container.ownerDocument
        let id: string
        do { id = 'luna-split-pane-' + ++nextPaneId } while (doc.getElementById(id))
        pane.el.id = id
      }
      bar.setAttribute('aria-controls', pane.el.id)
      pane.el.after(bar)
      this.bars.push(bar)
    }
    this.labelBars()
    this.layout()
  }

  private labelBars() {
    for (const bar of this.bars) {
      if (this.options.separatorLabel) bar.setAttribute('aria-label', this.options.separatorLabel)
      else bar.removeAttribute('aria-label')
    }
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
        const second = panes[index + 1]
        const span = pane.size + second.size
        const percent = (size: number) => String(span ? Math.round(100 * size / span) : 0)
        const able = span > pane.minSize + second.minSize
        bar.setAttribute('aria-valuenow', percent(pane.size))
        bar.setAttribute('aria-valuemin', percent(able ? pane.minSize : pane.size))
        bar.setAttribute('aria-valuemax', percent(able ? span - second.minSize : pane.size))
        bar.setAttribute('aria-disabled', String(!able))
      }
    })
  }

  private keyDown = (event: KeyboardEvent) => {
    const index = this.bars.indexOf(event.target as HTMLElement)
    if (index < 0 || this.drag) return
    const decrease = this.horizontal ? 'ArrowLeft' : 'ArrowUp'
    const increase = this.horizontal ? 'ArrowRight' : 'ArrowDown'
    if (![decrease, increase, 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const panes = this.visible, first = panes[index], second = panes[index + 1]
    const span = first.size + second.size
    if (span <= first.minSize + second.minSize) return
    const step = event.shiftKey ? 40 : 10
    const min = first.minSize, max = span - second.minSize
    const desired = event.key === 'Home' ? min : event.key === 'End' ? max :
      first.size + (event.key === decrease ? -step : step)
    const size = Math.max(min, Math.min(max, desired))
    if (size === first.size) return
    const total = first.weight + second.weight
    const weight = total * size / span
    // Zero pixels can be reached with the keyboard. Keep positive weights so
    // future layout passes can redistribute these panes safely.
    first.weight = Math.max(Number.EPSILON, weight)
    second.weight = Math.max(Number.EPSILON, total - weight)
    this.layout()
    this.emit('resize', this.panes.map(pane => pane.weight))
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
    this.container.removeEventListener('keydown', this.keyDown)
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
