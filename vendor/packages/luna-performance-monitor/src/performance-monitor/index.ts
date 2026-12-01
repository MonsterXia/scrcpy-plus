// SPDX-License-Identifier: MIT
import Component from '../share/Component.js'

export interface IOptions<Value extends number | string = number> {
  title: string
  data: () => Value
  theme?: string
  color?: string
  unit?: string
  smooth?: boolean
  height?: number
  max?: number
}

type Sample = { time: number; value: number; label: string }
const interval = 500
const pixelsPerSecond = 10

export default class PerformanceMonitor<
  Value extends number | string = number,
> extends Component<IOptions<Value>> {
  private header: HTMLDivElement
  private title: HTMLSpanElement
  private value: HTMLSpanElement
  private chart: HTMLCanvasElement
  private observer: ResizeObserver
  private samples: Sample[] = []
  private pausedAt = performance.now()
  private timer?: ReturnType<typeof setInterval>
  private frame?: number

  constructor(container: HTMLElement, options: IOptions<Value>) {
    super(container, 'luna-performance-monitor', {
      theme: 'light',
      unit: '',
      height: 100,
      smooth: true,
      max: 0,
      color: '#1a73e8',
      ...options,
    })
    const doc = container.ownerDocument
    this.header = doc.createElement('div')
    this.title = doc.createElement('span')
    this.value = doc.createElement('span')
    this.chart = doc.createElement('canvas')
    this.header.className = this.c('header')
    this.title.className = this.c('title')
    this.value.className = this.c('value')
    this.chart.className = this.c('chart')
    this.header.append(this.title, this.value)
    container.append(this.header, this.chart)
    this.observer = new ResizeObserver(() => this.draw())
    this.observer.observe(this.chart)
    this.on('changeOption', () => this.configure())
    this.configure()
  }

  private configure() {
    this.title.textContent = this.options.title
    this.value.style.color = this.options.color || '#1a73e8'
    this.chart.style.height = Math.max(1, this.options.height || 100) + 'px'
    this.label()
    this.draw()
  }

  private label() {
    const sample = this.samples[this.samples.length - 1]
    this.value.textContent = sample
      ? sample.label + (this.options.unit || '')
      : ''
  }

  private sample = () => {
    const reading = this.options.data()
    const value = Number(reading)
    if (this.disposed || !Number.isFinite(value)) return
    const time = performance.now()
    this.samples.push({ time, value, label: String(reading) })
    // Keep spare history for wider windows and zooming out. Trim in batches,
    // independently of the samples used for the current chart's axis.
    const visibleMs = (this.chart.clientWidth * 1000) / pixelsPerSecond
    const reserve = Math.max(2, Math.ceil((2 * visibleMs) / interval))
    if (this.samples.length > 2 * reserve)
      this.samples.splice(0, this.samples.length - reserve)
    this.label()
  }

  private animate = () => {
    if (this.disposed || this.timer === undefined) return
    this.draw()
    this.frame = requestAnimationFrame(this.animate)
  }

  start() {
    if (this.disposed || this.timer !== undefined) return
    this.timer = setInterval(this.sample, interval)
    this.sample()
    this.animate()
  }

  stop() {
    if (this.timer !== undefined) this.pausedAt = performance.now()
    clearInterval(this.timer)
    this.timer = undefined
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
  }

  private draw() {
    if (this.disposed) return
    const canvas = this.chart
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio || 1
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const dark = this.container.classList.contains(this.c('theme-dark'))
    ctx.strokeStyle = dark ? '#52565c' : '#dddddd'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (const y of [0.5, height / 2, height - 0.5]) {
      ctx.moveTo(0, y)
      ctx.lineTo(width, y)
    }
    ctx.stroke()
    if (!this.samples.length) return
    const now = this.timer === undefined ? this.pausedAt : performance.now()
    const leftEdge = now - (width * 1000) / pixelsPerSecond - interval
    let first = this.samples.length - 1
    while (first > 0 && this.samples[first].time >= leftEdge) first--
    let peak = 0
    for (let i = first; i < this.samples.length; i++)
      peak = Math.max(peak, this.samples[i].value)
    const step = peak ? 2 * 10 ** Math.floor(Math.log10(peak)) : 1
    const autoMax =
      peak && this.samples.length > 1 ? Math.ceil(peak / step) * step : 10
    const ceiling =
      this.options.max && this.options.max > 0 ? this.options.max : autoMax
    ctx.strokeStyle = this.options.color || '#1a73e8'
    ctx.fillStyle = ctx.strokeStyle
    ctx.lineWidth = 1.5
    const x = (s: Sample) => width - ((now - s.time) * pixelsPerSecond) / 1000
    const y = (s: Sample) =>
      height - 1 - Math.min(1, Math.max(0, s.value / ceiling)) * (height - 2)
    let previous = this.samples[first]
    ctx.beginPath()
    ctx.moveTo(x(previous), y(previous))
    for (let i = first + 1; i < this.samples.length; i++) {
      const next = this.samples[i]
      if (this.options.smooth) {
        const mid = (x(previous) + x(next)) / 2
        ctx.bezierCurveTo(mid, y(previous), mid, y(next), x(next), y(next))
      } else {
        ctx.lineTo(x(previous), y(next))
        ctx.lineTo(x(next), y(next))
      }
      previous = next
    }
    ctx.lineTo(width, y(previous))
    ctx.stroke()
    ctx.lineTo(width, height)
    ctx.lineTo(x(this.samples[first]), height)
    ctx.closePath()
    ctx.globalAlpha = 0.16
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = dark ? '#bdbdbd' : '#5c6268'
    ctx.font = '10px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const [fraction, labelY] of [
      [1, 0],
      [0.5, height / 2],
    ]) {
      ctx.fillText(
        String(Number((ceiling * fraction).toPrecision(6))) +
          (this.options.unit || ''),
        2,
        labelY,
      )
    }
    const wallTime = performance.timeOrigin + now
    const tick = 10000
    const rightTick = Math.floor(wallTime / tick) * tick
    ctx.textBaseline = 'bottom'
    ctx.textAlign = 'center'
    for (let time = rightTick; ; time -= tick) {
      const at = width - ((wallTime - time) * pixelsPerSecond) / 1000
      if (at < 25) break
      if (at > width - 25) continue
      const date = new Date(time)
      const clock = [date.getHours(), date.getMinutes(), date.getSeconds()]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
      ctx.fillText(clock, at, height)
    }
  }

  destroy() {
    this.stop()
    this.observer.disconnect()
    this.samples = []
    this.header.remove()
    this.chart.remove()
    super.destroy()
  }
}
// The historical CommonJS entry is directly constructible as well as .default.
if (
  typeof exports !== 'undefined' &&
  typeof module !== 'undefined' &&
  exports.default === PerformanceMonitor
) {
  module.exports = Object.assign(PerformanceMonitor, {
    default: PerformanceMonitor,
  })
}
