// SPDX-License-Identifier: MIT
import $ from '@scrcpy-plus/utilities/$.js'
import Emitter from '@scrcpy-plus/utilities/Emitter.js'
import { platformClass } from './appearance.js'

interface Child {
  destroy(): void
  setOption(name: string, value: unknown): void
}

export class ToolbarFrame extends Emitter {
  readonly $container: $.$
  private readonly children = new Set<Child>()
  private readonly media
  private readonly platform = platformClass()
  private themeClass = ''
  private destroyed = false

  constructor(readonly container: HTMLElement, protected options: Record<string, any>) {
    super()
    this.$container = $(container)
    this.media = container.ownerDocument.defaultView?.matchMedia?.('(prefers-color-scheme: dark)')
    container.classList.add('ui-toolbar', this.platform)
    this.updateTheme()
    this.media?.addListener?.(this.updateTheme)
  }

  c = (value: string): string => {
    const qualify = (list: string) => (list.match(/\S+/g) ?? []).map(part =>
      part.includes('ui-toolbar-') ? part : part.replace(/[\w-]+/, 'ui-toolbar-$&')
    ).join(' ')
    if (!/<[^>]+>/.test(value)) return qualify(value)
    const fragment = this.container.ownerDocument.createElement('template')
    fragment.innerHTML = value
    for (const element of fragment.content.querySelectorAll('[class]')) {
      element.setAttribute('class', qualify(element.getAttribute('class')!))
    }
    return fragment.innerHTML
  }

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
    this.container.classList.remove('ui-toolbar', this.platform, this.themeClass)
    this.emit('destroy')
    this.removeAllListeners()
  }
}
