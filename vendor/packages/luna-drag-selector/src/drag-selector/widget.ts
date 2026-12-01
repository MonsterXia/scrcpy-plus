// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors
type Listener = (...args: any[]) => void
type Child = { destroy(): void; setOption(name: string, value: any): void }

export class Widget<Options extends { theme?: string }> {
  private listeners = new Map<string, Set<Listener>>()
  private children = new Set<Child>()
  private ownedClasses = new Set<string>()
  private appliedTheme = ''
  private media?: MediaQueryList
  protected disposed = false

  constructor(readonly container: HTMLElement, private prefix: string, protected options: Options) {
    this.addClass(prefix)
    const platform = container.ownerDocument.defaultView?.navigator.platform || ''
    const platformName = /win/i.test(platform) ? 'windows' : /mac/i.test(platform) ? 'mac' : 'linux'
    this.addClass(this.c('platform-' + platformName))
    this.media = container.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')
    this.media?.addEventListener('change', this.updateTheme)
    this.updateTheme()
  }

  c = (names: string) => names.replace(/[\w-]+/g, name =>
    name.startsWith(this.prefix + '-') ? name : this.prefix + '-' + name)

  private addClass(name: string) {
    if (!this.container.classList.contains(name)) this.ownedClasses.add(name)
    this.container.classList.add(name)
  }

  private updateTheme = () => {
    let theme = this.options.theme || 'light'
    if (theme === 'auto') theme = this.media?.matches ? 'dark' : 'light'
    const next = this.c('theme-' + theme)
    if (this.appliedTheme === next) return
    if (this.ownedClasses.delete(this.appliedTheme)) this.container.classList.remove(this.appliedTheme)
    this.appliedTheme = next
    this.addClass(next)
  }

  getOption(name: string) {
    return this.options[name as keyof Options]
  }

  setOption(name: string | Partial<Options>, value?: any) {
    if (this.disposed) return
    if (typeof name === 'object') {
      for (const [key, val] of Object.entries(name)) this.setOption(key, val)
      return
    }
    const key = name as keyof Options
    const previous = this.options[key]
    if (Object.is(previous, value)) return
    this.options[key] = value
    if (name === 'theme') {
      this.updateTheme()
      for (const child of this.children) child.setOption(name, value)
    }
    this.emit('changeOption', name, value, previous)
  }

  on(event: string, listener: Listener) {
    let callbacks = this.listeners.get(event)
    if (!callbacks) this.listeners.set(event, callbacks = new Set())
    callbacks.add(listener)
    return this
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener)
    return this
  }

  once(event: string, listener: Listener) {
    const once = (...args: any[]) => {
      this.off(event, once)
      listener.apply(this, args)
    }
    return this.on(event, once)
  }

  emit(event: string, ...args: any[]) {
    for (const fn of Array.from(this.listeners.get(event) || [])) fn.apply(this, args)
    return this
  }

  removeAllListeners(event?: string) {
    if (event === undefined) this.listeners.clear()
    else this.listeners.delete(event)
    return this
  }

  addSubComponent(child: Child) {
    this.children.add(child)
    child.setOption('theme', this.options.theme)
  }

  removeSubComponent(child: Child) {
    this.children.delete(child)
  }

  destroySubComponents() {
    for (const child of this.children) child.destroy()
    this.children.clear()
  }

  destroy() {
    if (this.disposed) return
    this.disposed = true
    this.media?.removeEventListener('change', this.updateTheme)
    this.destroySubComponents()
    this.container.classList.remove(...this.ownedClasses)
    this.emit('destroy')
    this.removeAllListeners()
  }
}
