// SPDX-License-Identifier: MIT
import $ from 'licia/$.js'
import Emitter from 'licia/Emitter.js'
import { platformClass } from './appearance.js'

interface Child {
  destroy(): void
  setOption(name: string, value: unknown): void
}

export class ToolbarFrame extends Emitter {
  readonly $container
  private readonly children = new Set<Child>()
  private readonly media
  private readonly platform = platformClass()
  private themeClass = ''
  private destroyed = false

  constructor(readonly container: HTMLElement, protected options: Record<string, any>) {
    super()
    this.$container = $(container)
    this.media = container.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')
    container.classList.add('luna-toolbar', this.platform)
    this.updateTheme()
    this.media?.addListener?.(this.updateTheme)
  }

  c = (selector: string) => selector.replace(/([.#]?)([\w-]+)/g, (_match, marker, token) =>
    marker + (token.startsWith('luna-') ? token : 'luna-toolbar-' + token))

  private updateTheme = () => {
    const configured = this.options.theme
    const resolved = configured === 'auto' ? (this.media?.matches ? 'dark' : 'light') : configured
    if (this.themeClass) this.container.classList.remove(this.themeClass)
    this.themeClass = this.c('theme-' + resolved)
    this.container.classList.add(this.themeClass)
  }

  getOption(name: string) {
    return this.options[name]
  }

  setOption(name: string | Record<string, any>, value?: any) {
    const changes = typeof name === 'string' ? { [name]: value } : name
    for (const [key, next] of Object.entries(changes)) {
      const previous = this.options[key]
      if (previous === next) continue
      this.options[key] = next
      if (key === 'theme') {
        this.updateTheme()
        for (const child of this.children) child.setOption('theme', next)
      }
      this.emit('changeOption', key, next, previous)
    }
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
    if (this.destroyed) return
    this.destroyed = true
    this.media?.removeListener?.(this.updateTheme)
    this.destroySubComponents()
    this.container.replaceChildren()
    this.container.classList.remove('luna-toolbar', this.platform, this.themeClass)
    this.emit('destroy')
    this.removeAllListeners()
  }
}
