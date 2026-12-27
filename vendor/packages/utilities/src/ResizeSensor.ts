// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.29.0
 * callMode: legacy
 */
import SingleEmitter = require('./SingleEmitter')
import h = require('./h')
import $event = require('./$event')
import $css = require('./$css')
import contain = require('./contain')
import extend = require('./extend')
import root = require('./root')

declare const UTILITY_TEST_FALLBACK: boolean

declare class ResizeSensor extends SingleEmitter {
  constructor(el: HTMLElement)
  destroy(): void
}

type SensorTarget = HTMLElement & { _resizeSensor?: ResizeSensor }
interface SensorInstance extends ResizeSensor {
  _el: SensorTarget
  callSuper(parent: typeof SingleEmitter, method: 'initialize'): void
}
interface ObserverSensor extends SensorInstance {
  _resizeObserver: ResizeObserver
}
interface ScrollSensor extends SensorInstance {
  _expandEl: HTMLElement
  _expandChildEl: HTMLElement
  _shrinkEl: HTMLElement
  _resizeSensorEl: HTMLElement
  _appendResizeSensor(): void
  _bindEvent(): void
  _onScroll(): void
  _resetExpandShrink(): void
}

const host = root as { ResizeObserver: typeof ResizeObserver }
// Use Class's constructor protocol: an initializer may return the existing
// sensor and the resulting prototype inherits from SingleEmitter.
const emitter = SingleEmitter as typeof SingleEmitter & { extend(methods: object): typeof ResizeSensor }
const Sensor = host.ResizeObserver && !UTILITY_TEST_FALLBACK ? emitter.extend({
  initialize: function ResizeSensor(this: ObserverSensor, el: SensorTarget) {
    if (el._resizeSensor) return el._resizeSensor
    this.callSuper(SingleEmitter, 'initialize')

    const observer = new host.ResizeObserver(() => this.emit())
    observer.observe(el)
    el._resizeSensor = this
    this._resizeObserver = observer
    this._el = el
  },
  destroy(this: ObserverSensor) {
    const el = this._el
    if (el._resizeSensor !== this) return
    this.rmAllListeners()
    delete el._resizeSensor
    this._resizeObserver.unobserve(el)
  },
}) : emitter.extend({
  // Legacy scroll probes detect size changes without ResizeObserver.
  initialize: function ResizeSensor(this: ScrollSensor, el: SensorTarget) {
    if (el._resizeSensor) return el._resizeSensor
    this.callSuper(SingleEmitter, 'initialize')

    this._el = el
    el._resizeSensor = this
    if (!contain(['absolute', 'relative', 'fixed', 'sticky'], $css(el, 'position'))) {
      $css(el, 'position', 'relative')
    }
    this._appendResizeSensor()
    this._bindEvent()
  },
  destroy(this: ScrollSensor) {
    const el = this._el
    if (el._resizeSensor !== this) return
    this.rmAllListeners()
    delete el._resizeSensor
    el.removeChild(this._resizeSensorEl)
  },
  _appendResizeSensor(this: ScrollSensor) {
    const el = this._el
    const style = {
      pointerEvents: 'none', position: 'absolute', left: '0px', top: '0px', right: '0px', bottom: '0px',
      overflow: 'hidden', zIndex: '-1', visibility: 'hidden', maxWidth: '100%',
    }
    const childStyle = { position: 'absolute', left: '0px', top: '0px', transition: '0s' }
    const expandChild = h('div', { style: childStyle })
    const expand = h('div.resize-sensor-expand', { style }, expandChild)
    const shrink = h('div.resize-sensor-shrink', { style },
      h('div', { style: extend({ width: '200%', height: '200%' }, childStyle) }))
    const probe = h('div.resize-sensor', { dir: 'ltr', style }, expand, shrink)

    this._expandEl = expand
    this._expandChildEl = expandChild
    this._shrinkEl = shrink
    this._resizeSensorEl = probe
    el.appendChild(probe)
    this._resetExpandShrink()
  },
  _bindEvent(this: ScrollSensor) {
    $event.on(this._expandEl, 'scroll', () => this._onScroll())
    $event.on(this._shrinkEl, 'scroll', () => this._onScroll())
  },
  _onScroll(this: ScrollSensor) {
    this.emit()
    this._resetExpandShrink()
  },
  _resetExpandShrink(this: ScrollSensor) {
    const el = this._el
    const width = el.offsetWidth
    const height = el.offsetHeight
    $css(this._expandChildEl, { width: width + 10, height: height + 10 })
    extend(this._expandEl, { scrollLeft: width + 10, scrollTop: height + 10 })
    extend(this._shrinkEl, { scrollLeft: width + 10, scrollTop: height + 10 })
  },
})

type Sensor = ResizeSensor
export = Sensor
