// SPDX-License-Identifier: MIT
export interface IMenuItemOptions {
  type?: 'normal' | 'separator' | 'submenu' | 'checkbox' | 'radio'
  label?: string
  enabled?: boolean
  checked?: boolean
  click?: () => void
  submenu?: Menu | IMenuItemOptions[]
}

type Presenter = (items: IMenuItemOptions[], x: number, y: number) => void
const prefix = 'luna-menu-'
let openRoot: Menu | undefined

export default class Menu {
  static present?: Presenter
  readonly container = document.createElement('div')
  private items: IMenuItemOptions[] = []
  private child?: Menu
  private parent?: Menu
  private opener?: HTMLElement
  private theme = 'auto'
  private buttons: HTMLButtonElement[] = []

  constructor() {
    this.container.className = 'luna-menu'
    this.container.setAttribute('role', 'menu')
    this.container.tabIndex = -1
    this.container.addEventListener('keydown', this.onKey)
  }

  static build(items: IMenuItemOptions[]) {
    const menu = new Menu()
    for (const item of items) menu.append(item)
    return menu
  }

  append(item: IMenuItemOptions) { this.insert(this.items.length, item) }

  insert(index: number, item: IMenuItemOptions) {
    this.items.splice(index, 0, { ...item })
  }

  setOption(key: string | { theme?: string }, value?: string) {
    const theme = typeof key === 'object' ? key.theme : key === 'theme' ? value : undefined
    if (theme !== undefined) this.theme = theme
    this.container.dataset.theme = this.theme
  }

  getOption(key: string) { if (key === 'theme') return this.theme }

  private template(): IMenuItemOptions[] {
    return this.items.map(item => item.submenu instanceof Menu
      ? { ...item, submenu: item.submenu.template() } : { ...item })
  }

  show(x: number, y: number, parent?: Menu) {
    if (!parent && Menu.present) {
      Menu.present(this.template(), x, y)
      return
    }
    if (!parent) {
      openRoot?.hide()
      openRoot = this
      this.opener = document.activeElement as HTMLElement
      document.addEventListener('pointerdown', this.outside, true)
      window.addEventListener('blur', this.hideAll)
    }
    this.parent = parent
    this.buttons = []
    this.container.replaceChildren()
    this.container.dataset.theme = this.theme
    this.items.forEach((item, index) => this.addItem(item, index))
    document.body.append(this.container)
    const bounds = this.container.getBoundingClientRect()
    this.container.style.left = Math.max(0, Math.min(x, window.innerWidth - bounds.width)) + 'px'
    this.container.style.top = Math.max(0, Math.min(y, window.innerHeight - bounds.height)) + 'px'
    this.container.focus({ preventScroll: true })
  }

  private outside = (event: Event) => {
    for (let menu: Menu | undefined = this; menu; menu = menu.child) {
      if (menu.container.contains(event.target as Node)) return
    }
    this.hideAll()
  }

  private addItem(item: IMenuItemOptions, index: number) {
    if (item.type === 'separator') {
      const line = document.createElement('div')
      line.className = prefix + 'separator'
      line.setAttribute('role', 'separator')
      this.container.append(line)
      return
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.tabIndex = -1
    button.className = prefix + 'item'
    button.disabled = item.enabled === false
    button.textContent = item.label ?? ''
    const checkable = item.type === 'checkbox' || item.type === 'radio'
    button.setAttribute('role', checkable ? 'menuitem' + item.type : 'menuitem')
    if (checkable) button.setAttribute('aria-checked', String(!!item.checked))
    if (item.submenu) button.setAttribute('aria-haspopup', 'menu')
    const openChild = () => {
      if (this.child && button.getAttribute('aria-expanded') === 'true') return
      this.child?.hide()
      if (button.disabled || !item.submenu) return
      this.child = item.submenu instanceof Menu ? item.submenu : Menu.build(item.submenu)
      this.child.opener = button
      this.child.setOption('theme', this.theme)
      button.setAttribute('aria-expanded', 'true')
      const rect = button.getBoundingClientRect()
      this.child.show(rect.right, rect.top, this)
    }
    button.addEventListener('mouseenter', openChild)
    button.onclick = () => {
      if (item.submenu) return openChild()
      if (item.type === 'checkbox') item.checked = !item.checked
      if (item.type === 'radio') {
        let first = index
        while (first > 0 && this.items[first - 1].type === 'radio') first--
        for (let i = first; this.items[i]?.type === 'radio'; i++) this.items[i].checked = i === index
      }
      this.hideAll()
      item.click?.()
    }
    this.container.append(button)
    if (!button.disabled) this.buttons.push(button)
  }

  private onKey = (event: KeyboardEvent) => {
    const i = this.buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') this.hideAll()
    else if (event.key === 'ArrowLeft' && this.parent) this.hide()
    else if (event.key === 'ArrowRight' && this.buttons[i]?.hasAttribute('aria-haspopup')) this.buttons[i].click()
    else if (event.key === 'ArrowDown') this.buttons[(i + 1) % this.buttons.length]?.focus()
    else if (event.key === 'ArrowUp') this.buttons[(i < 1 ? this.buttons.length : i) - 1]?.focus()
    else return
    event.preventDefault()
  }

  hide = () => {
    if (!this.container.isConnected) return
    const restore = this.container.contains(document.activeElement) || !!this.child
    this.child?.hide()
    this.container.remove()
    this.container.replaceChildren()
    this.buttons = []
    if (this.parent) {
      this.parent.child = undefined
      this.parent = undefined
      this.opener?.setAttribute('aria-expanded', 'false')
    } else {
      document.removeEventListener('pointerdown', this.outside, true)
      window.removeEventListener('blur', this.hideAll)
      if (openRoot === this) openRoot = undefined
    }
    if (restore && this.opener?.isConnected) this.opener.focus({ preventScroll: true })
    this.opener = undefined
  }

  hideAll = () => { if (this.parent) this.parent.hideAll(); else this.hide() }

  destroy() {
    this.hide()
    this.items = []
    this.container.removeEventListener('keydown', this.onKey)
  }
}

// The historical CommonJS API is a directly constructible default export.
if (typeof module !== 'undefined' && typeof exports !== 'undefined') {
  module.exports = Object.assign(Menu, { default: Menu })
}
