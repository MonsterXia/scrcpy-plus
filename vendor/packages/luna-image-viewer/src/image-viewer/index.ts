// SPDX-License-Identifier: MIT
import Component, { type IComponentOptions } from '../share/Component.js'

type Picture = HTMLImageElement | HTMLCanvasElement
export interface IOptions extends IComponentOptions {
  image: string | Picture
  initialCoverage?: number
  zoomOnWheel?: boolean
}
export interface IPivot { x: number; y: number }

export default class ImageViewer extends Component<IOptions> {
  private picture?: Picture
  private ratio: HTMLDivElement
  private timer?: ReturnType<typeof setTimeout>
  private observer?: ResizeObserver
  private scale = 1
  private angle = 0
  private left = 0
  private top = 0
  private intrinsic = { width: 0, height: 0 }
  private drag?: { pointer: number; target: HTMLElement; x: number; y: number }
  private size = ''
  private lastWheel = -Infinity

  constructor(container: HTMLElement, options: IOptions) {
    super(container, 'luna-image-viewer', { theme: 'light', initialCoverage: 0.9, zoomOnWheel: true, ...options })
    this.ratio = container.ownerDocument.createElement('div')
    this.ratio.className = this.c('ratio')
    container.append(this.ratio)
    container.addEventListener('wheel', this.wheel, { passive: false })
    container.addEventListener('pointerdown', this.down)
    container.addEventListener('pointermove', this.move)
    container.addEventListener('pointerup', this.up)
    container.addEventListener('pointercancel', this.up)
    container.addEventListener('lostpointercapture', this.up)
    const Observer = container.ownerDocument.defaultView?.ResizeObserver
    if (Observer) {
      this.observer = new Observer(() => {
        const size = container.clientWidth + 'x' + container.clientHeight
        if (size !== this.size && container.clientWidth && container.clientHeight) this.reset()
      })
      this.observer.observe(container)
    }
    this.on('changeOption', (key) => {
      if (key === 'image') this.install()
      if (key === 'initialCoverage') this.reset()
    })
    this.install()
  }

  private install() {
    this.releasePicture()
    const source = this.options.image
    if (!source) return
    const picture = typeof source === 'string' ? this.container.ownerDocument.createElement('img') : source
    this.picture = picture
    picture.classList.add(this.c('image'))
    picture.addEventListener('load', this.ready)
    picture.addEventListener('error', this.failed)
    picture.addEventListener('dragstart', this.preventDrag)
    this.container.insertBefore(picture, this.ratio)
    if (typeof source === 'string') (picture as HTMLImageElement).src = source
    this.ready()
  }

  private preventDrag = (event: Event) => event.preventDefault()
  private failed = (event: Event) => {
    if (event.currentTarget === this.picture) this.emit('error', event)
  }
  private ready = () => {
    this.reset()
    if (this.intrinsic.width && this.intrinsic.height) this.picture?.classList.add(this.c('image-transition'))
  }

  reset = () => {
    const p = this.picture
    if (!p) return
    const width = 'naturalWidth' in p ? p.naturalWidth : p.width
    const height = 'naturalHeight' in p ? p.naturalHeight : p.height
    this.intrinsic = { width, height }
    if (!width || !height) return
    const w = this.container.clientWidth, h = this.container.clientHeight
    if (!w || !h) return
    this.size = w + 'x' + h
    const coverage = this.options.initialCoverage ?? 0.9
    this.scale = Math.min(1, w * coverage / width, h * coverage / height)
    this.left = (w - width * this.scale) / 2
    this.top = (h - height * this.scale) / 2
    this.angle = 0
    this.paint()
  }

  rotate(degree: number) { this.rotateTo(this.angle + degree) }
  rotateTo(degree: number) {
    if (!Number.isFinite(degree)) return
    this.angle = degree
    this.paint()
  }

  zoom(ratio: number, pivot?: IPivot) {
    this.zoomTo(this.scale * (ratio < 0 ? 1 / (1 - ratio) : 1 + ratio), pivot)
  }

  zoomTo(ratio: number, pivot?: IPivot) {
    if (!this.picture || !Number.isFinite(ratio) || ratio <= 0 || !this.scale) return
    const anchor = pivot || {
      x: this.left + this.intrinsic.width * this.scale / 2,
      y: this.top + this.intrinsic.height * this.scale / 2,
    }
    const change = ratio / this.scale
    this.left = anchor.x + (this.left - anchor.x) * change
    this.top = anchor.y + (this.top - anchor.y) * change
    this.scale = ratio
    this.paint()
    this.ratio.textContent = Math.round(100 * ratio) + '%'
    this.ratio.hidden = false
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.ratio.hidden = true }, 1000)
  }

  private paint() {
    if (!this.picture) return
    Object.assign(this.picture.style, {
      width: this.intrinsic.width * this.scale + 'px',
      height: this.intrinsic.height * this.scale + 'px',
      marginLeft: this.left + 'px', marginTop: this.top + 'px',
      transform: 'rotate(' + this.angle + 'deg)',
    })
  }

  private wheel = (event: WheelEvent) => {
    if (!this.options.zoomOnWheel || !event.deltaY) return
    event.preventDefault()
    const now = this.container.ownerDocument.defaultView!.performance.now()
    if (now - this.lastWheel < 50) return
    this.lastWheel = now
    const box = this.container.getBoundingClientRect()
    this.zoom(event.deltaY > 0 ? -0.1 : 0.1, { x: event.clientX - box.left, y: event.clientY - box.top })
  }

  private down = (event: PointerEvent) => {
    if (event.button !== 0 || !this.picture || this.drag) return
    const target = event.target === this.picture ? this.picture : this.container
    this.drag = { pointer: event.pointerId, target, x: event.clientX - this.left, y: event.clientY - this.top }
    // Preserve the canvas hit target and keep clicks in the margins off the canvas.
    target.setPointerCapture?.(event.pointerId)
    this.picture.classList.remove(this.c('image-transition'))
  }
  private move = (event: PointerEvent) => {
    if (this.drag?.pointer !== event.pointerId || !this.drag) return
    this.left = event.clientX - this.drag.x
    this.top = event.clientY - this.drag.y
    this.paint()
  }
  private up = (event: PointerEvent) => {
    if (this.drag?.pointer !== event.pointerId) return
    this.drag = undefined
    this.picture?.classList.add(this.c('image-transition'))
  }

  private releasePicture() {
    const p = this.picture
    if (!p) return
    if (this.drag && this.drag.target.hasPointerCapture?.(this.drag.pointer))
      this.drag.target.releasePointerCapture(this.drag.pointer)
    this.drag = undefined
    p.removeEventListener('load', this.ready)
    p.removeEventListener('error', this.failed)
    p.removeEventListener('dragstart', this.preventDrag)
    p.classList.remove(this.c('image'), this.c('image-transition'))
    p.remove()
    this.intrinsic = { width: 0, height: 0 }
    this.picture = undefined
  }

  destroy() {
    this.observer?.disconnect()
    clearTimeout(this.timer)
    this.container.removeEventListener('wheel', this.wheel)
    this.container.removeEventListener('pointerdown', this.down)
    this.container.removeEventListener('pointermove', this.move)
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.container.removeEventListener(name, this.up as EventListener)
    this.releasePicture()
    this.ratio.remove()
    super.destroy()
  }
}

// The generated CommonJS main can be constructed directly as well as via .default.
if (typeof module !== 'undefined' && module.exports?.default === ImageViewer) {
  module.exports = Object.assign(ImageViewer, { default: ImageViewer })
}
