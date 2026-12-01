// SPDX-License-Identifier: MIT
export interface IPosition {
  x: 'left' | 'center' | 'right'
  y: 'top' | 'bottom'
}

export interface INotifyOptions {
  duration?: number
  icon?: string
}

export interface IOptions {
  duration?: number
  position?: IPosition
  inline?: boolean
  theme?: string
}

const prefix = 'luna-notification'
const horizontal = { left: 'flex-start', center: 'center', right: 'flex-end' }
let nextId = 1

function element(doc: Document, tag: 'div' | 'span', part: string) {
  const node = doc.createElement(tag)
  node.className = `${prefix}-${part}`
  return node
}

export default class Notification {
  readonly container: HTMLElement
  private options: Required<IOptions>
  private cards = new Map<HTMLElement, number | undefined>()
  private media?: MediaQueryList
  private readonly originalLive: string | null
  private readonly originalAlign: string
  private readonly originalJustify: string
  private destroyed = false

  constructor(container: HTMLElement, options: IOptions = {}) {
    this.container = container
    this.options = {
      duration: options.duration ?? 2000,
      inline: options.inline ?? false,
      position: options.position ?? { x: 'right', y: 'bottom' },
      theme: options.theme ?? 'light',
    }
    this.originalLive = container.getAttribute('aria-live')
    this.originalAlign = container.style.alignItems
    this.originalJustify = container.style.justifyContent
    container.classList.add(prefix)
    container.setAttribute('aria-live', 'polite')
    this.updateLayout()
    this.updateTheme()
  }

  getOption<K extends keyof IOptions>(name: K): Required<IOptions>[K] {
    return this.options[name]
  }

  setOption<K extends keyof IOptions>(name: K, value: Required<IOptions>[K]): void
  setOption(options: IOptions): void
  setOption(name: keyof IOptions | IOptions, value?: IOptions[keyof IOptions]) {
    if (this.destroyed) return
    const changes = typeof name === 'string' ? { [name]: value } : name
    Object.assign(this.options, changes)
    if ('position' in changes || 'inline' in changes) this.updateLayout()
    if ('theme' in changes) this.updateTheme()
  }

  private updateLayout() {
    const { inline, position } = this.options
    this.container.classList.toggle(`${prefix}-full`, !inline)
    this.container.style.alignItems = horizontal[position.x]
    this.container.style.justifyContent = position.y === 'top' ? 'flex-start' : 'flex-end'
  }

  private applyTheme = () => {
    const dark = this.options.theme === 'dark' || (this.options.theme === 'auto' && this.media?.matches === true)
    this.container.classList.toggle(`${prefix}-theme-dark`, dark)
    this.container.classList.toggle(`${prefix}-theme-light`, !dark)
  }

  private updateTheme() {
    this.media?.removeEventListener('change', this.applyTheme)
    this.media = this.options.theme === 'auto'
      ? this.container.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')
      : undefined
    this.media?.addEventListener('change', this.applyTheme)
    this.applyTheme()
  }

  notify(content: string, options: INotifyOptions = {}) {
    if (this.destroyed) return
    const doc = this.container.ownerDocument
    const card = element(doc, 'div', 'item')
    card.id = `${prefix}-${nextId++}`
    const { icon } = options
    if (icon && icon !== 'none' && /^[\w-]+$/.test(icon)) {
      const badge = element(doc, 'div', 'icon-container')
      badge.classList.add(`${prefix}-${icon}`)
      badge.setAttribute('aria-hidden', 'true')
      const mark = element(doc, 'span', 'icon')
      const shape = icon === 'success' ? 'check' : icon === 'warning' ? 'warn' : icon
      mark.classList.add(`${prefix}-icon-${shape}`)
      badge.append(mark)
      card.append(badge)
    }
    const message = element(doc, 'div', 'content')
    // The existing API accepts formatted HTML. Callers escape interpolated file names.
    message.innerHTML = content
    card.append(message)
    this.container.append(card)
    const duration = options.duration ?? this.options.duration
    const timer = duration === 0 ? undefined : doc.defaultView?.setTimeout(() => {
      card.remove()
      this.cards.delete(card)
    }, duration)
    this.cards.set(card, timer)
  }

  dismissAll() {
    for (const [card, timer] of this.cards) {
      this.container.ownerDocument.defaultView?.clearTimeout(timer)
      card.remove()
    }
    this.cards.clear()
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.dismissAll()
    this.media?.removeEventListener('change', this.applyTheme)
    const host = this.container
    host.classList.remove(prefix, `${prefix}-full`, `${prefix}-theme-light`, `${prefix}-theme-dark`)
    host.style.alignItems = this.originalAlign
    host.style.justifyContent = this.originalJustify
    if (this.originalLive === null) host.removeAttribute('aria-live')
    else host.setAttribute('aria-live', this.originalLive)
  }
}

// Legacy CJS consumers construct either require(main) or require(main).default.
if (typeof module !== 'undefined' && typeof exports !== 'undefined') {
  module.exports = Object.assign(Notification, { default: Notification })
}
