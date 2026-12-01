// SPDX-License-Identifier: MIT
import Selection from './Selection.js'
type Listener = (...args: any[]) => void
export interface IComponentOptions {
  theme?: string
}

export default class Component<Options extends IComponentOptions> {
  private listeners = new Map<string, Listener[]>()
  private subcomponents = new Set<{ destroy(): void }>()
  private media?: MediaQueryList
  readonly $container: Selection
  protected options: Options
  protected disposed = false

  constructor(public container: HTMLElement, private prefix: string, options: Options) {
    this.$container = new Selection([container])
    this.options = options
    container.classList.add(prefix)
    const agent = container.ownerDocument.defaultView?.navigator.userAgent || ''
    const platform = /Windows/i.test(agent) ? 'windows' : /Mac/i.test(agent) ? 'mac' : 'linux'
    container.classList.add(this.c('platform-' + platform))
    this.media = container.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')
    this.media?.addEventListener?.('change', this.applyTheme)
    this.applyTheme()
  }

  c = (name: string): string => {
    const prefix = this.prefix + '-'
    const scope = (word: string) => word.startsWith(prefix) ? word : prefix + word
    if (name.trimStart().startsWith('<')) {
      const template = this.container.ownerDocument.createElement('template')
      template.innerHTML = name
      for (const el of Array.from(template.content.querySelectorAll('[class]'))) {
        el.setAttribute('class', Array.from(el.classList, scope).join(' '))
      }
      return template.innerHTML
    }
    return name.trim().split(/\s+/).map(token =>
      token.replace(/^([.#]?)([\w-]+)/, (_, marker, value) => marker + scope(value))).join(' ')
  }

  private applyTheme = () => {
    const dark = this.options.theme === 'dark' || (this.options.theme === 'auto' && this.media?.matches)
    this.container.classList.toggle(this.c('theme-dark'), Boolean(dark))
    this.container.classList.toggle(this.c('theme-light'), !dark)
  }

  on(event: string, listener: Listener) {
    const list = this.listeners.get(event) || []
    list.push(listener)
    this.listeners.set(event, list)
    return this
  }

  off(event: string, listener: Listener) {
    this.listeners.set(event, (this.listeners.get(event) || []).filter(entry => entry !== listener))
    return this
  }

  once(event: string, listener: Listener) {
    const run: Listener = (...args) => {
      this.off(event, run)
      listener(...args)
    }
    return this.on(event, run)
  }

  emit(event: string, ...args: any[]) {
    for (const listener of this.listeners.get(event)?.slice() || []) listener.apply(this, args)
    return this
  }

  removeAllListeners(event?: string) {
    if (event === undefined) this.listeners.clear()
    else this.listeners.delete(event)
    return this
  }

  setOption(name: string | Partial<Options>, value?: any) {
    for (const [field, next] of Object.entries(typeof name === 'string' ? { [name]: value } : name)) {
      const key = field as keyof Options
      const previous = this.options[key]
      if (this.disposed || previous === next) continue
      this.options[key] = next
      if (field === 'theme') this.applyTheme()
      this.emit('changeOption', field, next, previous)
    }
  }

  getOption(name: string) {
    return this.options[name as keyof Options]
  }

  addSubComponent(child: { destroy(): void }) { this.subcomponents.add(child) }
  removeSubComponent(child: { destroy(): void }) { this.subcomponents.delete(child) }
  destroySubComponents() {
    for (const child of this.subcomponents) child.destroy()
    this.subcomponents.clear()
  }

  destroy() {
    if (this.disposed) return
    this.disposed = true
    this.media?.removeEventListener?.('change', this.applyTheme)
    this.destroySubComponents()
    this.emit('destroy')
    this.removeAllListeners()
    for (const token of Array.from(this.container.classList)) {
      if (token === this.prefix || token.startsWith(this.prefix + '-')) this.container.classList.remove(token)
    }
  }
}
