// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors
import { Widget } from './widget.js'

export { Widget }
type Point = { x: number; y: number }

export default class DragSelector extends Widget<{ theme?: string }> {
  private area: HTMLDivElement
  private gesture?: { id: number; anchor: Point; cursor: Point }
  private bounds?: { left: number; right: number; top: number; bottom: number }

  constructor(container: HTMLElement, options: { theme?: string } = {}) {
    super(container, 'luna-drag-selector', { theme: options.theme ?? 'light' })
    this.area = container.ownerDocument.createElement('div')
    this.area.className = this.c('select-area')
    container.addEventListener('pointerdown', this.start)
  }

  private contentOrigin(): Point {
    const host = this.container
    const rect = host.getBoundingClientRect()
    return { x: rect.left + host.clientLeft - host.scrollLeft, y: rect.top + host.clientTop - host.scrollTop }
  }

  private start = (event: PointerEvent) => {
    if (event.button !== 0 || this.gesture) return
    const { x, y } = this.contentOrigin()
    this.gesture = {
      id: event.pointerId,
      anchor: { x: event.clientX - x, y: event.clientY - y },
      cursor: { x: event.clientX, y: event.clientY },
    }
    this.container.append(this.area)
    const doc = this.container.ownerDocument
    doc.addEventListener('pointermove', this.move)
    doc.addEventListener('pointerup', this.end)
    doc.addEventListener('pointercancel', this.cancelPointer)
    doc.defaultView?.addEventListener('blur', this.cancel)
    doc.addEventListener('scroll', this.paint, true)
    this.emit('start', event)
    this.paint()
  }

  private move = (event: PointerEvent) => {
    if (!this.gesture || event.pointerId !== this.gesture.id) return
    this.gesture.cursor = { x: event.clientX, y: event.clientY }
    this.paint()
  }

  private paint = () => {
    if (!this.gesture) return
    const { anchor, cursor } = this.gesture
    const origin = this.contentOrigin()
    const x = cursor.x - origin.x
    const y = cursor.y - origin.y
    const left = Math.min(anchor.x, x)
    const top = Math.min(anchor.y, y)
    Object.assign(this.area.style, {
      left: left + 'px', top: top + 'px',
      width: Math.abs(anchor.x - x) + 'px', height: Math.abs(anchor.y - y) + 'px',
    })
    this.bounds = {
      left: origin.x + left, right: origin.x + Math.max(anchor.x, x),
      top: origin.y + top, bottom: origin.y + Math.max(anchor.y, y),
    }
    this.emit('select')
  }

  isSelected(element: HTMLElement) {
    if (!this.bounds) return false
    const item = element.getBoundingClientRect()
    const box = this.bounds
    return item.right > box.left && item.left < box.right && item.bottom > box.top && item.top < box.bottom
  }

  private end = (event: PointerEvent) => {
    if (!this.gesture || this.gesture.id !== event.pointerId) return
    if (event.clientX !== this.gesture.cursor.x || event.clientY !== this.gesture.cursor.y) this.move(event)
    this.area.remove()
    try { this.emit('change') } finally { this.release() }
  }

  private cancelPointer = (event: PointerEvent) => {
    if (event.pointerId === this.gesture?.id) this.cancel()
  }

  private cancel = () => {
    if (!this.gesture) return
    this.release()
    this.emit('cancel')
  }

  private release() {
    this.gesture = undefined
    this.bounds = undefined
    this.area.remove()
    const doc = this.container.ownerDocument
    doc.removeEventListener('pointermove', this.move)
    doc.removeEventListener('pointerup', this.end)
    doc.removeEventListener('pointercancel', this.cancelPointer)
    doc.defaultView?.removeEventListener('blur', this.cancel)
    doc.removeEventListener('scroll', this.paint, true)
  }

  destroy() {
    this.container.removeEventListener('pointerdown', this.start)
    this.release()
    super.destroy()
  }

  static Widget = Widget
  static default = DragSelector
}

// Both published module formats support the constructor as the CommonJS value.
export { DragSelector as 'module.exports' }
if (typeof module !== 'undefined' && typeof exports !== 'undefined') Object.assign(module, { exports: DragSelector })
