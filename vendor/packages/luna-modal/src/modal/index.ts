// SPDX-License-Identifier: MIT
import I18n from 'licia/I18n.js'
import { ModalFrame } from './frame.js'

type Content = string | Node
export interface IOptions {
  theme?: string
  title?: string
  content?: Content
  footer?: Content
  width?: number
  showClose?: boolean
}

export function defaultWidth(viewport: number) {
  return viewport < 500 ? Math.max(0, viewport - 32) : 500
}

function populate(container: HTMLElement, content: Content) {
  if (typeof content === 'string') container.innerHTML = content
  else container.replaceChildren(content)
}

let customContainer: HTMLElement | undefined
let dialog: Modal | undefined
let inUse = false
const waiting: Array<() => void> = []

function helper() {
  if (!dialog) {
    const host = customContainer ?? document.body.appendChild(document.createElement('div'))
    dialog = new Modal(host, { showClose: false })
  }
  return dialog
}

function request<T>(open: (modal: Modal, finish: (result: T) => void) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const next = () => {
      const start = waiting.shift()
      if (start) start()
      else inUse = false
    }
    const start = () => {
      inUse = true
      try {
        const modal = helper()
        let active = true
        open(modal, result => {
          if (!active) return
          active = false
          modal.hide()
          resolve(result)
          next()
        })
      } catch (error) {
        reject(error)
        next()
      }
    }
    if (inUse) waiting.push(start)
    else start()
  })
}

export default class Modal extends ModalFrame {
  static i18n = new I18n(globalThis.navigator?.language === 'zh-CN' ? 'zh-CN' : 'en-US', {
    'en-US': { ok: 'OK', cancel: 'Cancel' },
    'zh-CN': { ok: '确定', cancel: '取消' },
  })

  private readonly body: HTMLDivElement
  private readonly heading: HTMLDivElement
  private readonly content: HTMLDivElement
  private readonly footer: HTMLDivElement
  private readonly closeButton: HTMLButtonElement

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, {
      theme: 'light', title: '', content: '', footer: '', showClose: true,
      width: defaultWidth(container.ownerDocument.defaultView!.innerWidth),
      ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)),
    })
    const doc = container.ownerDocument
    const section = (name: string) => {
      const div = doc.createElement('div')
      div.className = this.c(name)
      return div
    }
    this.body = section('body')
    this.body.setAttribute('role', 'dialog')
    this.body.setAttribute('aria-modal', 'true')
    this.closeButton = doc.createElement('button')
    this.closeButton.type = 'button'
    this.closeButton.className = this.c('icon icon-close')
    this.closeButton.onclick = () => this.hide()
    this.heading = section('title')
    this.content = section('content')
    this.footer = section('footer')
    this.body.append(this.closeButton, this.heading, this.content, this.footer)
    container.replaceChildren(this.body)
    this.on('changeOption', (name: string) => this.updatePart(name))
    for (const name of Object.keys(this.options)) this.updatePart(name)
    this.hide()
  }

  private updatePart(name: string) {
    switch (name) {
      case 'title':
        this.heading.textContent = this.options.title
        this.body.classList.toggle(this.c('no-title'), !this.options.title)
        this.body.setAttribute('aria-label', this.options.title)
        break
      case 'width': this.body.style.width = this.options.width + 'px'; break
      case 'showClose': this.closeButton.hidden = !this.options.showClose; break
      case 'content': this.renderContent(); break
      case 'footer':
        populate(this.footer, this.options.footer)
        this.footer.hidden = !this.options.footer
        this.body.classList.toggle(this.c('no-footer'), this.footer.hidden)
        break
    }
  }

  renderContent() { populate(this.content, this.options.content) }
  show() {
    this.renderContent()
    this.closeButton.setAttribute('aria-label', Modal.i18n.t('cancel'))
    this.container.classList.remove(this.c('hidden'))
  }
  hide() { this.container.classList.add(this.c('hidden')) }
  destroy() {
    this.container.classList.remove(this.c('hidden'))
    super.destroy()
  }

  static setContainer(container: HTMLElement) {
    if (customContainer === container) return
    // Like the published API, the custom host is selected before the first request.
    if (!dialog) customContainer = container
  }

  private static actions(modal: Modal, accept: () => void, cancel?: () => void) {
    const doc = modal.container.ownerDocument
    const group = doc.createElement('div')
    group.className = modal.c('button-group')
    function add(key: string, style: string, action: () => void) {
      const control = doc.createElement('button')
      control.type = 'button'
      control.className = modal.c('button ' + style)
      control.textContent = Modal.i18n.t(key)
      control.onclick = action
      group.append(control)
    }
    if (cancel) add('cancel', 'secondary', cancel)
    add('ok', 'primary', accept)
    return group
  }

  private present(title: string, content: Content, footer: HTMLElement) {
    this.setOption({ title, content, footer, width: defaultWidth(this.container.ownerDocument.defaultView!.innerWidth) })
    this.show()
  }
  static alert(message: Content) {
    return request<void>((modal, finish) =>
      modal.present('', message, Modal.actions(modal, () => finish())))
  }
  static confirm(message: Content) {
    return request<boolean>((modal, finish) =>
      modal.present('', message, Modal.actions(modal, () => finish(true), () => finish(false))))
  }
  static prompt(title = '', defaultText = '') {
    return request<string | null>((modal, finish) => {
      const input = modal.container.ownerDocument.createElement('input')
      input.className = modal.c('input')
      input.value = defaultText
      const accept = () => finish(input.value)
      input.onkeypress = event => {
        if (event.key === 'Enter' && !event.isComposing) accept()
      }
      modal.present(title, input, Modal.actions(modal, accept, () => finish(null)))
      input.focus()
    })
  }
}

if (typeof module !== 'undefined' && typeof exports !== 'undefined' && exports.default === Modal) {
  module.exports = Object.assign(Modal, exports)
}
