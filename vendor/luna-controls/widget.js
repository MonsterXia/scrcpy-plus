// SPDX-License-Identifier: MIT
import $ from 'licia/$.js'
import Emitter from 'licia/Emitter.js'
import detectOs from 'licia/detectOs.js'

export function platform() {
  const name = detectOs()
  return name === 'os x' ? 'mac' : name
}

// The private packages expose a callable constructor in their physical CommonJS main.
export function publishConstructor(target, ctor) {
  if (target) target.exports = Object.assign(ctor, { default: ctor })
}

export class Widget extends Emitter {
  #owned = new Set()
  #themeClass = ''
  #destroyed = false

  constructor(container, name, options, defaults = {}) {
    super()
    this.container = container
    this.$container = $(container)
    this.name = 'luna-' + name
    this.options = { theme: 'light', ...defaults }
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined) this.options[key] = value
    }
    this.life = new container.ownerDocument.defaultView.AbortController()
    this.scheme = container.ownerDocument.defaultView.matchMedia?.('(prefers-color-scheme: dark)')
    container.classList.add(this.name, this.c('platform-' + platform()))
    this.c = this.c.bind(this)
    this.applyTheme()
    this.scheme?.addEventListener('change', () => this.applyTheme(), { signal: this.life.signal })
    this.on('changeOption', (key, value) => {
      if (key === 'theme' && value) {
        this.applyTheme()
        for (const widget of this.#owned) widget.setOption(key, value)
      }
    })
  }

  c(value) {
    const prefix = this.name + '-'
    const qualify = tokens => tokens.trim().split(/\s+/).map(token =>
      token.includes(prefix) ? token : token.replace(/[\w-]+/, word => prefix + word)
    ).join(' ')
    if (!/<[a-z][^>]*>/i.test(value)) return qualify(value)
    const template = this.container.ownerDocument.createElement('template')
    template.innerHTML = value
    for (const child of template.content.querySelectorAll('[class]')) {
      child.setAttribute('class', qualify(child.getAttribute('class')))
    }
    return template.innerHTML
  }

  element(tag, part, parent) {
    const node = this.container.ownerDocument.createElement(tag)
    if (part) node.className = this.c(part)
    parent?.append(node)
    return node
  }

  applyTheme() {
    const requested = this.getOption('theme')
    const theme = requested === 'auto' ? (this.scheme?.matches ? 'dark' : 'light') : requested
    if (this.#themeClass) this.container.classList.remove(this.#themeClass)
    this.#themeClass = this.c('theme-' + (theme || 'light'))
    this.container.classList.add(this.#themeClass)
  }

  getOption(key) { return this.options[key] }

  setOption(key, value) {
    const updates = typeof key === 'string' ? { [key]: value } : key
    for (const [name, next] of Object.entries(updates)) {
      const previous = this.options[name]
      if (next === previous) continue
      this.options[name] = next
      this.emit('changeOption', name, next, previous)
    }
  }

  addSubComponent(widget) {
    widget.setOption('theme', this.getOption('theme'))
    this.#owned.add(widget)
  }

  removeSubComponent(widget) { this.#owned.delete(widget) }

  destroySubComponents() {
    for (const widget of this.#owned) widget.destroy()
    this.#owned.clear()
  }

  destroy() {
    if (this.#destroyed) return
    this.#destroyed = true
    this.life.abort()
    this.destroySubComponents()
    this.container.replaceChildren()
    for (const token of [...this.container.classList]) {
      if (token === this.name || token.startsWith(this.name + '-')) this.container.classList.remove(token)
    }
    this.emit('destroy')
    this.removeAllListeners()
  }
}
