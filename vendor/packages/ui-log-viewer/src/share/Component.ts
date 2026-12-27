// SPDX-License-Identifier: MIT
import Emitter from '@scrcpy-plus/utilities/Emitter.js'
import $ from '@scrcpy-plus/utilities/$.js'
type Child = { destroy(): void; setOption(name: string, value: any): void }

export default class Component<
  Options extends { theme?: string },
> extends Emitter {
  readonly $container: ReturnType<typeof $>
  private platformClass: string
  private children = new Set<Child>()
  private scheme: MediaQueryList | undefined
  protected disposed = false

  constructor(
    readonly container: HTMLElement,
    private prefix: string,
    protected options: Options,
  ) {
    super()
    this.$container = $(container)
    const platform =
      container.ownerDocument.defaultView?.navigator.platform || ''
    this.platformClass = this.c(
      'platform-' +
        (/win/i.test(platform)
          ? 'windows'
          : /mac/i.test(platform)
            ? 'mac'
            : 'linux'),
    )
    container.classList.add(this.platformClass)
    this.scheme = container.ownerDocument.defaultView?.matchMedia?.(
      '(prefers-color-scheme: dark)',
    )
    this.scheme?.addEventListener('change', this.applyTheme)
    container.classList.add(prefix)
    this.applyTheme()
  }

  c = (names: string): string => {
    const qualify = (value: string) =>
      value.replace(/\S+/g, (token) =>
        token.replace(/[\w-]+/, (word) =>
          word.startsWith(this.prefix + '-') ? word : this.prefix + '-' + word,
        ),
      )
    if (!names.trimStart().startsWith('<')) return qualify(names)
    const template = this.container.ownerDocument.createElement('template')
    template.innerHTML = names
    for (const el of template.content.querySelectorAll('[class]')) {
      el.setAttribute('class', qualify(el.getAttribute('class') || ''))
    }
    return template.innerHTML
  }

  private applyTheme = () => {
    const requested = this.options.theme || 'light'
    const dark =
      requested === 'dark' || (requested === 'auto' && !!this.scheme?.matches)
    this.container.classList.toggle(this.c('theme-dark'), dark)
    this.container.classList.toggle(this.c('theme-light'), !dark)
    for (const child of this.children) child.setOption('theme', requested)
  }

  getOption<K extends keyof Options>(name: K): Options[K]
  getOption(name: string): any
  getOption(name: string) {
    return this.options[name as keyof Options]
  }

  setOption(name: string | Partial<Options>, value?: any) {
    if (typeof name !== 'string') {
      for (const [key, item] of Object.entries(name)) this.setOption(key, item)
      return
    }
    const key = name as keyof Options
    const previous = this.options[key]
    if (this.disposed || Object.is(previous, value)) return
    this.options[key] = value
    if (name === 'theme') this.applyTheme()
    this.emit('changeOption', name, value, previous)
  }

  addSubComponent(child: Child) {
    this.children.add(child)
    child.setOption('theme', this.options.theme || 'light')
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
    this.scheme?.removeEventListener('change', this.applyTheme)
    this.destroySubComponents()
    this.container.classList.remove(
      this.prefix,
      this.platformClass,
      this.c('theme-dark'),
      this.c('theme-light'),
    )
    this.emit('destroy')
    this.removeAllListeners()
  }
}
