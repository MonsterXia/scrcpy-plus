// SPDX-License-Identifier: MIT
type ElementHandler = (this: HTMLElement, event: Event) => unknown
interface Binding { event: string; selector?: string; callback: ElementHandler; listener: EventListener }
const bindings = new WeakMap<HTMLElement, Binding[]>()
const visibleDisplay = new WeakMap<HTMLElement, string>()
const cssKey = (key: string) => key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())

// The public $container selection is also used by consumers to bind delegated events.
export default class Selection {
  [i: number]: HTMLElement
  readonly length: number
  constructor(private elements: HTMLElement[]) {
    this.length = elements.length
    Object.assign(this, elements)
  }
  each(fn: (this: HTMLElement, index: number, el: HTMLElement) => unknown) {
    this.elements.forEach((el, i) => fn.call(el, i, el))
    return this
  }
  get(i: number) { return this.elements.at(i) }
  eq(i: number) { const el = this.get(i); return new Selection(el ? [el] : []) }
  first() { return this.eq(0) }
  last() { return this.eq(-1) }
  parent() { return new Selection([...new Set(this.elements.map(el => el.parentElement).filter(el => el !== null))]) }
  find(selector: string) {
    return new Selection([...new Set(this.elements.flatMap(el => Array.from(el.querySelectorAll<HTMLElement>(selector))))])
  }
  offset() {
    const el = this[0], box = el.getBoundingClientRect(), win = el.ownerDocument.defaultView
    return { left: box.left + (win?.scrollX || 0), top: box.top + (win?.scrollY || 0), width: box.width, height: box.height }
  }
  addClass(name: string | string[]) {
    const tokens = (Array.isArray(name) ? name.join(' ') : name).split(/\s+/).filter(Boolean)
    return this.each((_, el) => el.classList.add(...tokens))
  }
  rmClass(name: string) { return this.each((_, el) => el.classList.remove(...name.split(/\s+/).filter(Boolean))) }
  hasClass(name: string) { return Boolean(this[0]?.classList.contains(name)) }
  toggleClass(name: string) { return this.each((_, el) => el.classList.toggle(name)) }
  hide() {
    return this.each((_, el) => {
      if (el.style.display !== 'none') visibleDisplay.set(el, el.style.display)
      el.style.display = 'none'
    })
  }
  show() { return this.each((_, el) => { el.style.display = visibleDisplay.get(el) || '' }) }
  remove() { return this.each((_, el) => el.remove()) }
  rmAttr(name: string) { return this.each((_, el) => el.removeAttribute(name)) }

  html(): string
  html(value: string): this
  html(value?: string) {
    if (value === undefined) return this[0]?.innerHTML
    return this.each((_, el) => { el.innerHTML = value })
  }
  text(): string
  text(value: string): this
  text(value?: string) {
    if (value === undefined) return this[0]?.textContent
    return this.each((_, el) => { el.textContent = value })
  }
  val(): string
  val(value: string): this
  val(value?: string) {
    if (value === undefined) return (this[0] as HTMLInputElement)?.value
    return this.each((_, el) => { (el as HTMLInputElement).value = value })
  }

  attr(name: string): string | null
  attr(name: string | Record<string, string>, value?: string): this
  attr(name: string | Record<string, string>, value?: string) {
    if (typeof name === 'string' && value === undefined) return this[0]?.getAttribute(name)
    const entries = Object.entries(typeof name === 'string' ? { [name]: value! } : name)
    return this.each((_, el) => { for (const [key, val] of entries) el.setAttribute(key, val) })
  }
  data(name: string): string | undefined
  data(name: string | Record<string, string>, value?: string): this
  data(name: string | Record<string, string>, value?: string) {
    if (typeof name === 'string' && value === undefined) return this[0]?.dataset[name]
    return this.each((_, el) => Object.assign(el.dataset, typeof name === 'string' ? { [name]: value } : name))
  }
  css(name: string): string | undefined
  css(name: string | Record<string, number | string>, value?: number | string): this
  css(name: string | Record<string, number | string>, value?: number | string) {
    if (typeof name === 'string' && value === undefined) {
      const el = this[0]
      return el?.ownerDocument.defaultView?.getComputedStyle(el).getPropertyValue(cssKey(name))
    }
    const props = typeof name === 'string' ? { [name]: value! } : name
    return this.each((_, el) => {
      for (const [key, val] of Object.entries(props)) {
        const px = typeof val === 'number' && /^(width|height|top|left|right|bottom|margin|padding|font-size|border.*width)/.test(cssKey(key))
        el.style.setProperty(cssKey(key), String(val) + (px ? 'px' : ''))
      }
    })
  }

  private insert(position: InsertPosition, value: string | Element) {
    return this.each((index, el) => {
      if (typeof value === 'string') el.insertAdjacentHTML(position, value)
      else el.insertAdjacentElement(position, index ? value.cloneNode(true) as Element : value)
    })
  }
  append(value: string | Element) { return this.insert('beforeend', value) }
  prepend(value: string | Element) { return this.insert('afterbegin', value) }
  before(value: string | Element) { return this.insert('beforebegin', value) }
  after(value: string | Element) { return this.insert('afterend', value) }

  on(event: string, selector: string | ElementHandler, handler?: ElementHandler) {
    const filter = typeof selector === 'string' ? selector : undefined
    const callback = typeof selector === 'function' ? selector : handler!
    return this.each((_, el) => {
      const listener: EventListener = e => {
        const target = filter ? (e.target as HTMLElement)?.closest?.<HTMLElement>(filter) : el
        if (target && el.contains(target) && callback.call(target, e) === false) {
          e.preventDefault()
          e.stopPropagation()
        }
      }
      const list = bindings.get(el) || []
      list.push({ event, selector: filter, callback, listener })
      bindings.set(el, list)
      el.addEventListener(event, listener)
    })
  }
  off(event: string, selector: string | ElementHandler, handler?: ElementHandler) {
    const filter = typeof selector === 'string' ? selector : undefined
    const callback = typeof selector === 'function' ? selector : handler
    return this.each((_, el) => {
      const keep = (bindings.get(el) || []).filter(binding => {
        if (binding.event !== event || binding.selector !== filter || binding.callback !== callback) return true
        el.removeEventListener(event, binding.listener)
        return false
      })
      bindings.set(el, keep)
    })
  }
}
