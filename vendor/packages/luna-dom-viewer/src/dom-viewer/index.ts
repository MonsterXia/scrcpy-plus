// SPDX-License-Identifier: MIT
import Component, { type IComponentOptions } from '../share/Component.js'

export interface IOptions extends IComponentOptions {
  node?: ChildNode
  ignore?: (node: ChildNode) => boolean
  ignoreAttr?: (el: Element, name: string, value: string) => boolean
  hotkey?: boolean
  observe?: boolean
  lowerCaseTagName?: boolean
  parent?: DomViewer | null
  isEndTag?: boolean
  rootContainer?: HTMLElement
  rootDomViewer?: DomViewer
}

export default class DomViewer extends Component<IOptions> {
  isExpanded = false
  childNodes: ChildNode[] = []
  childNodeDomViewers: DomViewer[] = []
  endTagDomViewer?: DomViewer
  private row: HTMLLIElement
  private disclosure: HTMLSpanElement
  private content: HTMLSpanElement
  private list: HTMLUListElement
  private root: DomViewer
  private active?: DomViewer
  private observer?: MutationObserver

  constructor(container: HTMLElement, options: IOptions = {}) {
    super(container, 'luna-dom-viewer', {
      theme: 'light', node: container.ownerDocument.documentElement, hotkey: true,
      observe: true, lowerCaseTagName: true, ignore: () => false, ignoreAttr: () => false, ...options,
    })
    this.root = options.rootDomViewer || this
    this.row = container.ownerDocument.createElement('li')
    this.row.className = this.c('tree-item')
    this.row.setAttribute('role', 'treeitem')
    this.row.tabIndex = -1
    this.disclosure = this.token('toggle', '')
    this.disclosure.setAttribute('aria-hidden', 'true')
    this.content = container.ownerDocument.createElement('span')
    this.row.append(this.content)
    this.list = container.ownerDocument.createElement('ul')
    this.list.className = this.c('children')
    this.list.setAttribute('role', 'group')
    this.list.hidden = true
    this.row.addEventListener('mousedown', this.press)
    this.row.addEventListener('click', this.click)
    this.row.addEventListener('dblclick', this.toggle)
    this.row.addEventListener('keydown', this.keydown)
    this.row.addEventListener('contextmenu', this.contextMenu)
    this.attach()
    this.label()
    this.watch()
    this.on('changeOption', (key: string, next) => {
      if (key === 'theme') {
        for (const child of this.childNodeDomViewers) child.setOption('theme', next)
        this.endTagDomViewer?.setOption('theme', next)
      } else if (this.root === this) {
        if (key === 'observe' || key === 'node') this.updateObservers()
        this.refresh()
      }
    })
  }

  private get node() { return this.options.node! }

  private children() {
    if (this.options.isEndTag) return []
    const nodes = Array.from(this.node.childNodes || [])
    const shadow = (this.node as Element).shadowRoot
    if (shadow) nodes.unshift(shadow as unknown as ChildNode)
    return nodes.filter(n => n !== this.root.container && !(n.nodeType === 3 && !n.nodeValue?.trim()) && !this.root.options.ignore?.(n))
  }

  private token(kind: string, value: string) {
    const span = this.container.ownerDocument.createElement('span')
    span.className = this.c(kind)
    span.textContent = value
    return span
  }

  private label() {
    const node = this.node
    this.content.replaceChildren()
    const expandable = this.children().length > 0
    if (expandable) {
      if (this.disclosure.parentNode !== this.row) this.row.prepend(this.disclosure)
      this.row.setAttribute('aria-expanded', String(this.isExpanded))
    } else {
      this.disclosure.remove()
      this.row.removeAttribute('aria-expanded')
    }
    this.row.classList.toggle(this.c('expanded'), this.isExpanded)
    if (node.nodeType !== 1) {
      const label = node.nodeType === 8 ? '<!-- ' + node.nodeValue + ' -->' : node.nodeValue || node.nodeName
      this.content.append(this.token(node.nodeType === 8 ? 'html-comment' : 'text', label))
      return
    }
    const el = node as Element
    const name = this.root.options.lowerCaseTagName ? el.tagName.toLowerCase() : el.tagName
    const open = this.token('html-tag', '')
    open.append('<', this.token('tag-name', (this.options.isEndTag ? '/' : '') + name))
    if (!this.options.isEndTag) {
      for (const attr of Array.from(el.attributes)) {
        if (this.root.options.ignoreAttr?.(el, attr.name, attr.value)) continue
        open.append(' ', this.token('attribute-name', attr.name), '="', this.token('attribute-value', attr.value), '"')
      }
    }
    open.append('>')
    this.content.append(open)
    if (!this.isExpanded && !this.options.isEndTag) {
      if (expandable) this.content.append('…')
      this.content.append(this.token('html-tag', '</' + name + '>'))
    }
  }

  private make(node: ChildNode, endTag = false) {
    const wrapper = this.list.ownerDocument.createElement('div')
    this.list.append(wrapper)
    return new DomViewer(wrapper, { ...this.root.options, parent: this, rootDomViewer: this.root,
      rootContainer: this.root.container, node, isEndTag: endTag })
  }

  private syncChildren() {
    const nodes = this.children()
    const previous = new Map(this.childNodeDomViewers.map(viewer => [viewer.node, viewer]))
    this.childNodes = nodes
    this.childNodeDomViewers = nodes.map(node => {
      const viewer = previous.get(node) || this.make(node)
      previous.delete(node)
      return viewer
    })
    for (const viewer of previous.values()) { viewer.destroy(); viewer.container.remove() }
    if (this.node.nodeType === 1 && !this.endTagDomViewer) this.endTagDomViewer = this.make(this.node, true)
    const order = [...this.childNodeDomViewers]
    if (this.endTagDomViewer) order.push(this.endTagDomViewer)
    order.forEach((viewer, index) => {
      const current = this.list.children[index]
      if (viewer.container !== current) this.list.insertBefore(viewer.container, current || null)
    })
  }

  private refresh() {
    this.label()
    if (!this.isExpanded && !this.childNodeDomViewers.length && !this.endTagDomViewer) return
    this.syncChildren()
    for (const viewer of this.childNodeDomViewers) viewer.refresh()
    this.endTagDomViewer?.label()
  }

  private watch() {
    this.observer?.disconnect()
    const win = this.container.ownerDocument.defaultView
    const boundary = this === this.root || (this.node.nodeType === 11 && 'host' in this.node)
    if (boundary && this.root.options.observe && win && this.node instanceof win.Node) {
      this.observer = new win.MutationObserver(records => {
        if (!this.disposed && records.some(record => !this.container.contains(record.target))) this.refresh()
      })
      this.observer.observe(this.node, { subtree: true, attributes: true, childList: true, characterData: true })
    }
  }

  private updateObservers() {
    this.watch()
    for (const child of this.childNodeDomViewers) child.updateObservers()
  }

  expand = (recursive = false) => {
    if (!this.children().length) return
    this.isExpanded = true
    this.syncChildren()
    this.label()
    this.list.hidden = false
    if (recursive) for (const child of this.childNodeDomViewers) child.expand(true)
  }

  collapse = (recursive = false) => {
    if (recursive) for (const child of this.childNodeDomViewers) child.collapse(true)
    this.isExpanded = false
    this.list.hidden = true
    this.label()
  }

  toggle = () => { if (this.isExpanded) this.collapse(); else this.expand() }

  select(node?: ChildNode) {
    if (!node || node === this.node) { this.focusRow(); return }
    const path: Node[] = []
    let current: Node | null = node
    while (current && current !== this.node) {
      path.push(current)
      current = current.parentNode || (current as ShadowRoot).host || null
    }
    if (!current) return
    let viewer: DomViewer = this
    for (const child of path.reverse()) {
      if (!viewer.isExpanded) viewer.expand()
      const next = viewer.childNodeDomViewers.find(entry => entry.node === child)
      if (!next) return
      viewer = next
    }
    viewer.focusRow()
  }

  private focusRow() {
    const previous = this.root.active
    if (previous === this) return
    if (previous) {
      previous.row.classList.remove(this.c('selected'))
      previous.row.tabIndex = -1
      previous.row.setAttribute('aria-selected', 'false')
    }
    this.root.active = this
    this.row.tabIndex = 0
    this.row.classList.add(this.c('selected'))
    this.row.setAttribute('aria-selected', 'true')
    this.row.focus()
    this.root.emit('select', this.node)
  }

  private click = (event: MouseEvent) => {
    this.focusRow()
    if ((event.target as HTMLElement).closest('.' + this.c('toggle'))) this.toggle()
  }

  private press = (event: MouseEvent) => { if (event.button === 0) this.focusRow() }

  private contextMenu = (event: MouseEvent) => this.root.emit('contextmenu', event, this.node)

  private visibleRows(): DomViewer[] {
    if (!this.isExpanded) return [this]
    return [this, ...this.childNodeDomViewers.flatMap(child => child.visibleRows()),
      ...(this.endTagDomViewer ? [this.endTagDomViewer] : [])]
  }

  private keydown = (event: KeyboardEvent) => {
    if (!this.root.options.hotkey) return
    const rows = this.root.visibleRows()
    const index = rows.indexOf(this)
    switch (event.key) {
      case 'ArrowUp': rows[index - 1]?.focusRow(); break
      case 'ArrowDown': rows[index + 1]?.focusRow(); break
      case 'ArrowLeft':
        if (this.isExpanded) this.collapse()
        else this.options.parent?.focusRow()
        break
      case 'ArrowRight':
        if (this.isExpanded) this.childNodeDomViewers[0]?.focusRow()
        else this.expand()
        break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  attach() { if (!this.isAttached()) this.container.append(this.row, this.list) }
  isAttached() { return this.row.parentNode === this.container }
  detach() { this.row.remove(); this.list.remove() }

  destroy() {
    if (this.disposed) return
    this.observer?.disconnect()
    for (const child of this.childNodeDomViewers) child.destroy()
    this.endTagDomViewer?.destroy()
    if (this.root.active === this) {
      this.root.active = undefined
      this.root.emit('deselect')
    }
    this.row.removeEventListener('click', this.click)
    this.row.removeEventListener('mousedown', this.press)
    this.row.removeEventListener('dblclick', this.toggle)
    this.row.removeEventListener('keydown', this.keydown)
    this.row.removeEventListener('contextmenu', this.contextMenu)
    this.detach()
    this.childNodeDomViewers = []
    this.childNodes = []
    super.destroy()
  }
}

// The generated CommonJS main can be constructed directly as well as via .default.
if (typeof module !== 'undefined' && module.exports?.default === DomViewer) {
  module.exports = Object.assign(DomViewer, { default: DomViewer })
}
